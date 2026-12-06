import {
  CreateWebWorkerMLCEngine,
  hasModelInCache,
  type WebWorkerMLCEngine,
} from '@mlc-ai/web-llm';
import { MAX_ANSWER_TOKENS, MAX_TOPIC_TOKENS, MODEL_ID } from './config';
import type { AskEngine } from './engine';
import type { ChatMessage, LoadProgress } from './types';

type EmbedReply =
  | { type: 'ready' }
  | { type: 'embedding'; id: number; vector: number[] }
  | { type: 'error'; id?: number; message: string };

type Pending = {
  resolve: (vector: number[]) => void;
  reject: (error: Error) => void;
};

// With enable_thinking: false, WebLLM seeds the reply with an empty
// "<think>\n\n</think>\n\n" block and returns it as part of the content.
const THINK_OPEN = '<think>';
const THINK_BLOCK = /^\s*<think>[\s\S]*?<\/think>\s*/;

// Returns the reply without its leading think block, or '' while the raw
// text could still be (part of) that block.
function withoutThinking(raw: string): string {
  const start = raw.trimStart();
  if (THINK_OPEN.startsWith(start)) return '';
  if (start.startsWith(THINK_OPEN) && !start.includes('</think>')) return '';
  return raw.replace(THINK_BLOCK, '');
}

function toError(error: unknown): Error {
  // WebLLM rejects with plain strings for some failures.
  return error instanceof Error ? error : new Error(String(error));
}

function workerError(event: ErrorEvent | Event, label: string): Error {
  const message = event instanceof ErrorEvent ? event.message : '';
  return new Error(message || `${label} worker failed`);
}

export function createWebEngine(): AskEngine {
  let llmWorker: Worker | null = null;
  let embedWorker: Worker | null = null;
  let engine: WebWorkerMLCEngine | null = null;
  let loading: Promise<void> | null = null;
  let nextId = 0;
  const pending = new Map<number, Pending>();

  function rejectPending(error: Error) {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  }

  function teardown() {
    rejectPending(new Error('Embedding worker stopped'));
    llmWorker?.terminate();
    embedWorker?.terminate();
    llmWorker = null;
    embedWorker = null;
    engine = null;
  }

  function startEmbedWorker(): Promise<void> {
    const worker = new Worker(new URL('./embed.worker.ts', import.meta.url), {
      type: 'module',
    });
    embedWorker = worker;

    return new Promise<void>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<EmbedReply>) => {
        const data = event.data;
        if (data.type === 'ready') {
          resolve();
          return;
        }
        if (data.type === 'embedding') {
          pending.get(data.id)?.resolve(data.vector);
          pending.delete(data.id);
          return;
        }
        const error = new Error(data.message);
        if (data.id === undefined) {
          // The pipeline failed to load.
          reject(error);
          rejectPending(error);
        } else {
          pending.get(data.id)?.reject(error);
          pending.delete(data.id);
        }
      };
      worker.onerror = (event) => {
        const error = workerError(event, 'Embedding');
        reject(error);
        rejectPending(error);
      };
    });
  }

  async function startLlm(onProgress: (p: LoadProgress) => void) {
    const worker = new Worker(new URL('./llm.worker.ts', import.meta.url), {
      type: 'module',
    });
    llmWorker = worker;

    // CreateWebWorkerMLCEngine never settles if the worker script itself
    // fails, so race it against the worker's error event.
    const crashed = new Promise<never>((_, reject) => {
      worker.addEventListener('error', (event) =>
        reject(workerError(event, 'Model')),
      );
    });
    engine = await Promise.race([
      CreateWebWorkerMLCEngine(worker, MODEL_ID, {
        initProgressCallback: ({ progress, text }) =>
          onProgress({ progress, text }),
      }),
      crashed,
    ]);
  }

  async function doLoad(onProgress: (p: LoadProgress) => void) {
    teardown();
    try {
      await Promise.all([startLlm(onProgress), startEmbedWorker()]);
    } catch (error) {
      teardown();
      throw toError(error);
    }
  }

  function requireEngine(): WebWorkerMLCEngine {
    if (!engine) throw new Error('Model not loaded');
    return engine;
  }

  return {
    isCached() {
      return hasModelInCache(MODEL_ID);
    },

    load(onProgress) {
      if (!loading) {
        loading = doLoad(onProgress).catch((error: unknown) => {
          // Allow a retry to start over with fresh workers.
          loading = null;
          throw error;
        });
      }
      return loading;
    },

    reset() {
      loading = null;
      teardown();
    },

    embed(text) {
      const worker = embedWorker;
      if (!worker || !engine) {
        return Promise.reject(new Error('Model not loaded'));
      }
      const id = nextId++;
      return new Promise<number[]>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: 'embed', id, text });
      });
    },

    async complete(
      messages: ChatMessage[],
      jsonSchema: string,
      onToken?: () => void,
    ) {
      // Streamed only so each token can signal progress; the reply is used
      // whole, as before.
      const chunks = await requireEngine().chat.completions.create({
        messages,
        stream: true,
        response_format: { type: 'json_object', schema: jsonSchema },
        temperature: 0,
        max_tokens: MAX_TOPIC_TOKENS,
        extra_body: { enable_thinking: false },
      });
      let raw = '';
      for await (const chunk of chunks) {
        raw += chunk.choices[0]?.delta.content ?? '';
        onToken?.();
      }
      return withoutThinking(raw);
    },

    async stream(messages: ChatMessage[], onDelta: (delta: string) => void) {
      const chunks = await requireEngine().chat.completions.create({
        messages,
        stream: true,
        temperature: 0.3,
        max_tokens: MAX_ANSWER_TOKENS,
        extra_body: { enable_thinking: false },
      });
      let raw = '';
      let text = '';
      let truncated = false;
      for await (const chunk of chunks) {
        const choice = chunk.choices[0];
        raw += choice?.delta.content ?? '';
        // The final chunk says why generation stopped; 'length' is the cap.
        if (choice?.finish_reason === 'length') truncated = true;
        const next = withoutThinking(raw);
        if (next.length > text.length) {
          const delta = next.slice(text.length);
          text = next;
          onDelta(delta);
        }
      }
      return { text, truncated };
    },
  };
}
