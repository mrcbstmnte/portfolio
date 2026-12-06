'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ASK_TIMEOUT_MS, COPY } from '@/lib/ask/config';
import { getEngine, type AskEngine } from '@/lib/ask/engine';
import { askQuestion } from '@/lib/ask/pipeline';
import type {
  AskIndex,
  AskOutcome,
  HistoryPair,
  LoadProgress,
} from '@/lib/ask/types';
import { detectWebGPU, isUnsupportedError } from '@/lib/ask/webgpu';

export type AskStatus =
  'checking' | 'unsupported' | 'consent' | 'loading' | 'ready' | 'error';

// What failed when status is 'error': loading the model, or answering after
// it was ready (a lost GPU, a dead worker or a hang). Either way, retry
// reloads the model.
export type AskFailure = 'load' | 'answer';

export type MessageOutcome = AskOutcome | { kind: 'failed'; text: string };

// outcome is null while the answer is generated and checked. Nothing the
// model writes is shown before the grounding check has passed.
export type AskMessage = {
  question: string;
  outcome: MessageOutcome | null;
};

// One engine and one index per page lifetime: navigation and closing the
// panel reuse the loaded model. A failed attempt clears the memo so a retry
// starts over.
let enginePromise: Promise<AskEngine> | null = null;
let indexPromise: Promise<AskIndex> | null = null;

function loadEngine(): Promise<AskEngine> {
  enginePromise ??= getEngine().catch((error: unknown) => {
    enginePromise = null;
    throw error;
  });
  return enginePromise;
}

// Drops the engine after it broke mid-answer: stops its workers and clears
// its load, so the next load() starts over with fresh workers.
async function resetEngine(): Promise<void> {
  const current = enginePromise;
  enginePromise = null;
  try {
    (await current)?.reset();
  } catch {
    // It never loaded, so there's nothing to stop.
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function loadIndex(): Promise<AskIndex> {
  indexPromise ??= fetch('/ask/index.json')
    .then((response) => {
      if (!response.ok) throw new Error(`index.json: ${response.status}`);
      return response.json() as Promise<AskIndex>;
    })
    .catch((error: unknown) => {
      indexPromise = null;
      throw error;
    });
  return indexPromise;
}

export function useAsk() {
  const [status, setStatus] = useState<AskStatus>('checking');
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AskFailure | null>(null);

  // Refs so ask() can guard synchronously against a double submit.
  const readyRef = useRef(false);
  const busyRef = useRef(false);
  const indexRef = useRef<AskIndex | null>(null);
  const historyRef = useRef<HistoryPair[]>([]);
  const checkedRef = useRef(false);

  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current || readyRef.current) return;
    loadingRef.current = true;
    setFailure(null);
    setStatus('loading');
    setProgress({ progress: 0, text: '' });
    try {
      const engine = await loadEngine();
      const [, index] = await Promise.all([
        engine.load(setProgress),
        loadIndex(),
      ]);
      indexRef.current = index;
      readyRef.current = true;
      setStatus('ready');
    } catch (error) {
      // A browser or GPU that can't run the model won't do better on retry.
      if (isUnsupportedError(error)) {
        setStatus('unsupported');
      } else {
        setFailure('load');
        setStatus('error');
      }
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;
    (async () => {
      if (!(await detectWebGPU())) {
        setStatus('unsupported');
        return;
      }
      let cached = false;
      try {
        cached = await (await loadEngine()).isCached();
      } catch {
        // Unknown cache state: ask first; a broken engine surfaces on download.
      }
      if (cached) void load();
      else setStatus('consent');
    })();
  }, [load]);

  const ask = useCallback((raw: string) => {
    const question = raw.trim();
    const index = indexRef.current;
    if (!readyRef.current || busyRef.current || !index || !question) return;
    busyRef.current = true;
    setBusy(true);

    const update = (patch: Partial<AskMessage>) =>
      setMessages((all) => [
        ...all.slice(0, -1),
        { ...all[all.length - 1], ...patch },
      ]);
    setMessages((all) => [...all, { question, outcome: null }]);

    (async () => {
      let outcome: MessageOutcome;
      let broken = false;
      try {
        const engine = await loadEngine();
        // A hung question (a worker that died without a message) counts as
        // a failure; if it settles later, the result is ignored.
        outcome = await withTimeout(
          askQuestion({
            engine,
            index,
            question,
            history: historyRef.current,
          }),
          ASK_TIMEOUT_MS,
        );
        if (outcome.kind === 'answer') {
          historyRef.current = [
            ...historyRef.current,
            { question, answer: outcome.text },
          ];
        }
      } catch {
        outcome = { kind: 'failed', text: COPY.failed };
        broken = true;
      }
      update({ outcome });
      if (broken) {
        // After a failure the engine may be unusable (WebLLM unloads itself
        // when the GPU device is lost), so drop it and offer `$ retry`,
        // which reloads the model from the browser cache.
        readyRef.current = false;
        loadingRef.current = false;
        await resetEngine();
        setFailure('answer');
        setStatus('error');
      }
      busyRef.current = false;
      setBusy(false);
    })();
  }, []);

  return {
    status,
    failure,
    progress,
    messages,
    busy,
    start: load,
    retry: load,
    ask,
  };
}
