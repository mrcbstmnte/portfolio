import type { ChatMessage, LoadProgress } from './types';

export interface AskEngine {
  isCached(): Promise<boolean>;
  load(onProgress: (p: LoadProgress) => void): Promise<void>;
  // Stops the workers and forgets the load, so the next load() starts over
  // (from the browser cache once the model has been downloaded).
  reset(): void;
  embed(text: string): Promise<number[]>;
  // onToken only signals progress (for the watchdog); it carries no text.
  complete(
    messages: ChatMessage[],
    jsonSchema: string,
    onToken?: () => void,
  ): Promise<string>;
  // truncated: the reply hit the token cap and stopped mid-answer.
  stream(
    messages: ChatMessage[],
    onDelta: (delta: string) => void,
  ): Promise<{ text: string; truncated: boolean }>;
}

declare global {
  interface Window {
    __askEngine?: AskEngine;
  }
}

export async function getEngine(): Promise<AskEngine> {
  if (typeof window !== 'undefined' && window.__askEngine) {
    return window.__askEngine;
  }
  const { createWebEngine } = await import('./web-engine');
  return createWebEngine();
}
