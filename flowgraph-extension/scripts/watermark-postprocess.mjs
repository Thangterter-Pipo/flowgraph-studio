#!/usr/bin/env node
/**
 * FlowGraph local, opt-in watermark post-processor.
 * Keeps input untouched. Use only for media you are authorized to modify.
 * Algorithm: @pilio/gemini-watermark-remover (MIT), version pinned in package-lock.
 */
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve, dirname, extname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { removeWatermarkFromBuffer, removeVideoWatermarkFromFile } from '@pilio/gemini-watermark-remover/node';

const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
const usage = 'Usage: npm run watermark:remove -- --input <image-or-video> [--output <output>] [--json]';
const args = process.argv.slice(2);
function arg(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  if (args.includes('--help')) {
    console.log(usage);
    return;
  }
  const inputArg = arg('--input');
  if (!inputArg) throw Error(usage);
  const input = resolve(inputArg);
  await access(input);
  const type = extname(input).toLowerCase();
  if (!VIDEO_EXT.has(type) && !IMAGE_EXT.has(type)) {
    throw Error('Unsupported file extension. Expected PNG, JPEG, WebP, AVIF, MP4, WebM, or MOV.');
  }
  const isVideo = VIDEO_EXT.has(type);
  const preferredExt = isVideo ? '.mp4' : '.png';
  const output = resolve(arg('--output') || join(dirname(input), basename(input, type) + '-watermark-clean' + preferredExt));
  if (input.toLowerCase() === output.toLowerCase()) throw Error('Output must differ from input; originals are preserved.');
  if (extname(output).toLowerCase() !== preferredExt) {
    throw Error('Output must be ' + preferredExt + ' for reliable encoding.');
  }
  // No clobbering existing files (including generated outputs from earlier runs).
  try { await access(output); throw Error('Output already exists: ' + output); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(dirname(output), { recursive: true });
  const sourceBytes = (await stat(input)).size;
  let result;
  if (isVideo) {
    const processed = await removeVideoWatermarkFromFile(input, {
      outputPath: output,
      allowLowConfidence: false,
      onProgress: (progress) => {
        if (!args.includes('--json')) console.error('[watermark:video]', progress.phase || progress.status, progress.progressText || '');
      },
    });
    const info = await stat(output);
    if (info.size < 1024) throw Error('Video output is unexpectedly small.');
    result = { status: 'processed', applied: processed.meta?.status ?? 'unverified', meta: processed.meta, outputBytes: info.size };
  } else {
    const inputBuffer = await readFile(input);
    const processed = await removeWatermarkFromBuffer(inputBuffer, {
      mimeType: type === '.png' ? 'image/png' : type === '.webp' ? 'image/webp' : type === '.avif' ? 'image/avif' : 'image/jpeg',
      adaptiveMode: 'auto',
      decodeImageData: async (buf) => {
        const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
      },
      encodeImageData: async ({ width, height, data }) =>
        sharp(Buffer.from(data), { raw: { width, height, channels: 4 } }).png().toBuffer(),
    });
    if (!processed.meta.applied) {
      result = { status: 'skipped', applied: false, reason: processed.meta.skipReason, decisionTier: processed.meta.decisionTier };
    } else {
      await writeFile(output, processed.buffer, { flag: 'wx' });
      result = { status: 'processed', applied: true, decisionTier: processed.meta.decisionTier, outputBytes: processed.buffer.length };
    }
  }
  const report = {
    processor: '@pilio/gemini-watermark-remover',
    license: 'MIT',
    at: new Date().toISOString(),
    type: isVideo ? 'video' : 'image',
    source: input,
    sourceBytes,
    output: result.status === 'processed' ? output : null,
    ...result,
  };
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else console.log('[FlowGraph watermark]', JSON.stringify(report, null, 2));
  if (result.status === 'skipped') process.exitCode = 2;
}
main().catch((error) => {
  console.error('[FlowGraph watermark] ERROR:', error?.message || String(error));
  process.exitCode = 1;
});
