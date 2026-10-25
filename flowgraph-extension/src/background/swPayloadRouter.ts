// swPayloadRouter.ts — Maps a GeneratePayload to its provider endpoint and
// request body. Pure routing/assembly logic extracted from service-worker.ts:
// no module-level state, no I/O. DO NOT import service-worker.ts from here.
import {
  buildExtendRequest,
  buildI2vRequest,
  buildInterpolationRequest,
  buildReferenceRequest,
  buildT2iRequest,
  buildT2vRequest,
  buildUpsampleRequest,
  clientContext,
} from '../shared/flowPayloads';
import type { GeneratePayload } from '../shared/bridge';
import { bridgeError } from './swHelpers';

const ENDPOINT_BY_KIND: Record<string, string> = {
  t2i: 'projects/{projectId}/flowMedia:batchGenerateImages',
  i2v: 'video:batchAsyncGenerateVideoStartImage',
  t2v: 'video:batchAsyncGenerateVideoText',
  extend: 'video:batchAsyncGenerateVideoEditVideo',
  interpolation: 'video:batchAsyncGenerateVideoStartAndEndImage',
  reference: 'video:batchAsyncGenerateVideoReferenceImages',
  upscale: 'video:batchAsyncGenerateVideoUpsampleVideo',
  videoUpscale: 'video:batchAsyncGenerateVideoUpsampleVideo',
  imageUpscale: 'flow/upsampleImage',
};

/** Provider endpoint path for a generation payload, with projectId substituted. */
export function endpointFor(payload: GeneratePayload): string {
  const template = ENDPOINT_BY_KIND[payload.kind];
  return template.replace('{projectId}', payload.projectId);
}

/**
 * Assemble the provider request body for a generation payload. Throws a
 * normalized INVALID_INPUT bridge error when required inputs for a kind are
 * missing, and UNSUPPORTED_KIND for unknown kinds. Verified payload shapes only.
 */
export function buildRequestPayload(payload: GeneratePayload): Record<string, unknown> {
  const ctx = clientContext(payload.projectId, payload.recaptchaToken ?? '');
  const batchId = crypto.randomUUID();
  switch (payload.kind) {
    case 't2i':
      return buildT2iRequest(payload, ctx, batchId);
    case 'i2v': {
      if (!payload.startImage)
        throw bridgeError('INVALID_INPUT', 'i2v requires a start image mediaId', false);
      return buildI2vRequest(
        payload as GeneratePayload & { startImage: { mediaId: string } },
        ctx,
        batchId,
      );
    }
    case 't2v':
      return buildT2vRequest(payload, ctx, batchId);
    case 'extend': {
      if (!payload.videoInput)
        throw bridgeError('INVALID_INPUT', 'extend requires a video input mediaId', false);
      return buildExtendRequest(
        payload as GeneratePayload & { videoInput: { mediaId: string } },
        ctx,
        batchId,
      );
    }
    case 'interpolation': {
      if (!payload.startImage || !payload.endImage)
        throw bridgeError('INVALID_INPUT', 'interpolation requires start and end images', false);
      return buildInterpolationRequest(
        payload as GeneratePayload & {
          startImage: { mediaId: string };
          endImage: { mediaId: string };
        },
        ctx,
        batchId,
      );
    }
    case 'reference': {
      const refs = payload.imageRefs ?? [];
      if (!refs.length)
        throw bridgeError('INVALID_INPUT', 'reference requires at least one image', false);
      return buildReferenceRequest(
        payload as GeneratePayload & {
          imageRefs: Array<{ mediaId: string; imageUsageType?: string }>;
        },
        ctx,
        batchId,
      );
    }
    case 'upscale':
    case 'videoUpscale': {
      if (!payload.videoInput)
        throw bridgeError('INVALID_INPUT', 'upscale requires a video input mediaId', false);
      return buildUpsampleRequest(
        payload as GeneratePayload & { videoInput: { mediaId: string } },
        ctx,
        batchId,
      );
    }
    case 'imageUpscale': {
      const mediaId =
        payload.imageRefs?.[0]?.mediaId || (payload as { mediaId?: string }).mediaId;
      if (!mediaId)
        throw bridgeError('INVALID_INPUT', 'imageUpscale requires an image mediaId', false);
      let targetResolution = payload.targetResolution || 'UPSAMPLE_IMAGE_RESOLUTION_2K';
      if (targetResolution === '2K') targetResolution = 'UPSAMPLE_IMAGE_RESOLUTION_2K';
      if (targetResolution === '4K') targetResolution = 'UPSAMPLE_IMAGE_RESOLUTION_4K';
      return {
        mediaId,
        targetResolution,
        clientContext: ctx,
      };
    }
    default:
      throw bridgeError('UNSUPPORTED_KIND', `Unsupported generation kind: ${payload.kind}`, false);
  }
}
