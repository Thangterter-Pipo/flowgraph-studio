import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * Extracts the 20-layer allenk FDnCNN Color Conv3x3 weights from the bundled ONNX
 * model into a compact FP16 binary (~1.34 MB) consumed natively by our WebGPU/WebGL2
 * denoiser — eliminating ~44.6 MB of duplicate ONNX Runtime WASM and legacy iframe files.
 */

const MAGIC = 0x4e574746; // 'FGWN'
const VERSION = 1;

function readVarint(buf, pos) {
  let val = 0;
  let shift = 0;
  let p = pos;
  while (p < buf.length) {
    const b = buf[p++];
    val += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return [val, p];
    shift += 7;
  }
  throw new Error('Unexpected EOF reading protobuf varint');
}

function* iterFields(buf, start = 0, end = buf.length) {
  let p = start;
  while (p < end) {
    const [tag, nextP] = readVarint(buf, p);
    p = nextP;
    const fieldNum = Math.floor(tag / 8);
    const wireType = tag & 7;
    if (wireType === 0) {
      const [val, np] = readVarint(buf, p);
      p = np;
      yield [fieldNum, wireType, val];
    } else if (wireType === 2) {
      const [len, np] = readVarint(buf, p);
      p = np;
      yield [fieldNum, wireType, [p, p + len]];
      p += len;
    } else if (wireType === 5) {
      yield [fieldNum, wireType, [p, p + 4]];
      p += 4;
    } else if (wireType === 1) {
      yield [fieldNum, wireType, [p, p + 8]];
      p += 8;
    } else {
      throw new Error(`Unsupported protobuf wire type: ${wireType}`);
    }
  }
}

function parseTensorProto(buf, start, end) {
  const dims = [];
  let name = '';
  let dataType = 0;
  let rawRange = null;
  for (const [fn, wt, val] of iterFields(buf, start, end)) {
    if (fn === 1) {
      if (wt === 0) {
        dims.push(val);
      } else if (wt === 2) {
        let [p, pe] = val;
        while (p < pe) {
          const [d, np] = readVarint(buf, p);
          dims.push(d);
          p = np;
        }
      }
    } else if (fn === 2 && wt === 0) {
      dataType = val;
    } else if (fn === 8 && wt === 2) {
      name = buf.subarray(val[0], val[1]).toString('utf8');
    } else if (fn === 9 && wt === 2) {
      rawRange = val;
    }
  }
  if (!rawRange || dataType !== 1) return null;
  const byteLen = rawRange[1] - rawRange[0];
  const copy = new Uint8Array(byteLen);
  copy.set(buf.subarray(rawRange[0], rawRange[1]));
  return { name, dims, data: new Float32Array(copy.buffer) };
}

const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);

function float32ToFloat16(val) {
  f32View[0] = val;
  const x = u32View[0];
  const sign = (x >> 16) & 0x8000;
  const exp = ((x >> 23) & 0xff) - 127 + 15;
  const mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const m = (mant | 0x800000) >> (14 - exp);
    return sign | ((m + 1) >> 1);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

function extractFdncnnLayers(onnxBuf) {
  const tensors = new Map();
  const nodes = [];
  for (const [fn, wt, val] of iterFields(onnxBuf)) {
    if (fn !== 7 || wt !== 2) continue;
    for (const [gfn, gwt, gval] of iterFields(onnxBuf, val[0], val[1])) {
      if (gfn === 5 && gwt === 2) {
        const t = parseTensorProto(onnxBuf, gval[0], gval[1]);
        if (t) tensors.set(t.name, t);
      } else if (gfn === 1 && gwt === 2) {
        let op = '';
        const inputs = [];
        const outputs = [];
        for (const [nfn, nwt, nval] of iterFields(onnxBuf, gval[0], gval[1])) {
          const text = onnxBuf.subarray(nval[0], nval[1]).toString('utf8');
          if (nfn === 1 && nwt === 2) inputs.push(text);
          else if (nfn === 2 && nwt === 2) outputs.push(text);
          else if (nfn === 4 && nwt === 2) op = text;
        }
        nodes.push({ op, inputs, outputs });
      }
    }
  }

  const layers = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.op !== 'Conv') continue;
    const w = tensors.get(node.inputs[1]);
    const b = tensors.get(node.inputs[2]);
    if (!w || !b || w.dims.length !== 4) {
      throw new Error(`Invalid Conv layer weights at node ${i}`);
    }
    const nextNode = nodes[i + 1];
    const hasRelu = Boolean(nextNode && nextNode.op === 'Relu' && nextNode.inputs[0] === node.outputs[0]);
    layers.push({
      outCh: w.dims[0],
      inCh: w.dims[1],
      kH: w.dims[2],
      kW: w.dims[3],
      relu: hasRelu ? 1 : 0,
      weights: w.data,
      bias: b.data,
    });
  }
  if (layers.length !== 20 || layers[0].inCh !== 4 || layers[19].outCh !== 3) {
    throw new Error(`Unexpected FDnCNN topology: ${layers.length} layers`);
  }
  return layers;
}

function packFdncnnFp16(layers) {
  let totalBytes = 16;
  for (const l of layers) {
    // 12-byte layer header + FP16 weights + FP32 biases (aligned to 4 bytes)
    const wBytes = l.weights.length * 2;
    const wPadded = (wBytes + 3) & ~3;
    totalBytes += 12 + wPadded + l.bias.length * 4;
  }
  const out = new ArrayBuffer(totalBytes);
  const dv = new DataView(out);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, VERSION, true);
  dv.setUint32(8, layers.length, true);
  dv.setUint32(12, 1, true); // flags: bit0 = fp16 weights

  let offset = 16;
  for (const l of layers) {
    dv.setUint16(offset, l.outCh, true);
    dv.setUint16(offset + 2, l.inCh, true);
    dv.setUint16(offset + 4, l.kH, true);
    dv.setUint16(offset + 6, l.kW, true);
    dv.setUint8(offset + 8, l.relu);
    dv.setUint8(offset + 9, 0);
    dv.setUint16(offset + 10, 0, true);
    offset += 12;

    for (let i = 0; i < l.weights.length; i++) {
      dv.setUint16(offset + i * 2, float32ToFloat16(l.weights[i]), true);
    }
    offset += ((l.weights.length * 2) + 3) & ~3;

    for (let i = 0; i < l.bias.length; i++) {
      dv.setFloat32(offset + i * 4, l.bias[i], true);
    }
    offset += l.bias.length * 4;
  }
  return new Uint8Array(out);
}

const root = resolve('node_modules/@pilio/gemini-watermark-remover');
const dst = resolve('public/watermark-engine');
const onnxSrc = resolve(root, 'dist/models/allenk-fdncnn/model_core_fp32_104.onnx');

// Clean legacy 46 MB iframe/WASM/multi-model assets before writing the compact 1.34 MB FP16 binary
await rm(dst, { recursive: true, force: true });
await mkdir(dst, { recursive: true });

const onnxBuf = await readFile(onnxSrc);
const layers = extractFdncnnLayers(onnxBuf);
const packed = packFdncnnFp16(layers);

await Promise.all([
  writeFile(resolve(dst, 'fdncnn-color-fp16.bin'), packed),
  copyFile(resolve(root, 'LICENSE'), resolve(dst, 'LICENSE')),
]);

console.log(
  `[FlowGraph] Compact native FDnCNN FP16 weights ready: ${(packed.byteLength / 1024 / 1024).toFixed(2)} MB (${layers.length} layers) at ${dst}`,
);
