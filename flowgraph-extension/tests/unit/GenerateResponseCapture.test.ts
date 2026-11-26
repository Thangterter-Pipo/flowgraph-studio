import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractGeneratedMediaIds, isFlowGenerateRequest } from '../../src/background/swGenerateResponseCapture';

const NEW = '5fb7e812-faf3-45c6-8a6c-65ff27ec2b95';
const INPUT = '1af0753d-f117-458b-9f09-a3d52db56936';
const OP = '0caf85bb-1a4d-47c5-99b9-bc085d46e314';

describe('Flow Generate response capture', () => {
  it('recognises generate POSTs only', () => {
    expect(isFlowGenerateRequest('https://aisandbox-pa.googleapis.com/v1/video:batchAsyncGenerateVideoStartImage', 'POST')).toBe(true);
    expect(isFlowGenerateRequest('https://aisandbox-pa.googleapis.com/v1/video:batchAsyncGenerateVideoStartImage', 'GET')).toBe(false);
    expect(isFlowGenerateRequest('https://www.google.com/recaptcha/enterprise/reload', 'POST')).toBe(false);
    expect(isFlowGenerateRequest('https://flow.google.com/log?format=json', 'POST')).toBe(false);
  });
  it('takes the media id from media-ish keys and skips operation names and inputs', () => {
    const body = JSON.stringify({
      operations: [{ operation: { name: `operations/${OP}` }, mediaGenerationId: NEW, status: 'PENDING' }],
      request: { startImage: { mediaId: INPUT } },
    });
    expect(extractGeneratedMediaIds(body, [INPUT])).toEqual([NEW]);
  });
  it('handles the XSSI prefix and non-JSON bodies', () => {
    expect(extractGeneratedMediaIds(`)]}'\n${JSON.stringify({ media: [{ name: NEW }] })}`, [])).toEqual([NEW]);
    expect(extractGeneratedMediaIds('<html>nope</html>', [])).toEqual([]);
  });
});

describe('video wait loop uses the captured id instead of opening the clip', () => {
  const sw = readFileSync(resolve(__dirname, '../../src/background/service-worker.ts'), 'utf8');
  it('listens to Network events around submit and reads the generate response body', () => {
    expect(sw).toContain("chrome.debugger.sendCommand(target, 'Network.getResponseBody'");
    expect(sw).toContain('extractGeneratedMediaIds(');
    expect(sw).toContain('chrome.debugger.onEvent.removeListener(onGenerateNetwork)');
  });
  it('accepts one fresh generate id on the gallery and does not open the player', () => {
    expect(sw).toMatch(/const responseId = freshUnclaimed\.length === 1 \? freshUnclaimed\[0\] : undefined;/);
    expect(sw).toMatch(/for \(const index of \(matched \? \[\] : verdict\.candidates\)\)/);
    expect(sw).toContain('Opening the tile plays');
    expect(sw).toContain('no-open:');
  });
});