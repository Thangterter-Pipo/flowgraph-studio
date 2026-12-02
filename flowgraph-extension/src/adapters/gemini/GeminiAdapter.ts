export interface GeminiEnhanceOptions {
  style?: "CINEMATIC" | "REALISTIC" | "ARTISTIC" | "ADVERTISING" | "ANIME" | "CUSTOM";
  customInstruction?: string;
  /** Per-node AI Gateway model; falls back to the adapter default (Studio settings). */
  model?: string;
  abortSignal?: AbortSignal;
}

export interface GeminiAdapter {
  enhancePrompt(prompt: string, options?: GeminiEnhanceOptions): Promise<string>;
}
