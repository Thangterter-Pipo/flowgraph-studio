// GeminiEnhanceExecutor — calls the AI Gateway (gpt-5.6-luna / Gemini) to expand and enhance prompt text.
import type { NodeExecutor, NodeExecutorOutput, NodeExecutionContext, ValidationResult } from '../../engine/execution/NodeExecutor';
import type { GeminiAdapter, GeminiEnhanceOptions } from '../../adapters/gemini/GeminiAdapter';
import { textValue, asText } from '../RuntimeValue';
import { RuntimeError } from '../RuntimeError';

export interface GeminiEnhanceExecutorOptions {
  adapter: GeminiAdapter;
}

export class GeminiEnhanceExecutor implements NodeExecutor {
  readonly kind = 'gemini';
  private adapter: GeminiAdapter;

  constructor(options: GeminiEnhanceExecutorOptions) {
    this.adapter = options.adapter;
  }

  validate(context: NodeExecutionContext): ValidationResult {
    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '').trim();
    if (!prompt) {
      return { valid: false, errors: ['Gemini Enhance requires an input prompt from a connected Prompt node or configured prompt.'] };
    }
    return { valid: true, errors: [] };
  }

  async execute(context: NodeExecutionContext): Promise<NodeExecutorOutput> {
    context.context.throwIfAborted();
    const prompt = asText(context.inputs.prompt) ?? String(context.config.prompt ?? '').trim();
    if (!prompt) {
      throw new RuntimeError('INVALID_INPUT', 'Gemini Enhance received no prompt text.', { nodeId: context.nodeId });
    }

    const style = (context.config.style || 'CINEMATIC') as GeminiEnhanceOptions['style'];
    const customInstruction = context.config.customInstruction || '';

    let enhanced: string;
    try {
      // Gateway ids have no spaces; legacy palette labels (e.g. 'Gemini 2.5 Pro') fall back to the settings model.
      const rawModel = String(context.config.model ?? '').trim();
      const model = rawModel && !/\s/.test(rawModel) ? rawModel : undefined;
      enhanced = await this.adapter.enhancePrompt(String(prompt), { style, customInstruction: String(customInstruction || ''), model });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI Gateway request failed.';
      const timedOut = /HTTP 524|timeout|timed out|quá hạn/i.test(message);
      // Upstream work may have continued even after Cloudflare returned 524.
      // Never automatically replay a possibly charged or in-flight model call.
      throw new RuntimeError(timedOut ? 'TIMEOUT' : 'PROVIDER_ERROR', message, {
        nodeId: context.nodeId, retryable: false,
      });
    }

    context.context.throwIfAborted();

    return {
      outputs: {
        enhancedPrompt: textValue(enhanced),
        prompt: textValue(enhanced)
      },
      result: {
        type: 'text',
        previewUrl: '',
        text: enhanced
      } as unknown as NodeExecutorOutput['result']
    };
  }
}
