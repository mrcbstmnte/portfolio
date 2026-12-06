'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { COPY } from '@/lib/ask/config';
import { getEngine, type AskEngine } from '@/lib/ask/engine';
import { askQuestion } from '@/lib/ask/pipeline';
import type {
  AskIndex,
  AskOutcome,
  HistoryPair,
  LoadProgress,
} from '@/lib/ask/types';
import { detectWebGPU } from '@/lib/ask/webgpu';

export type AskStatus =
  'checking' | 'unsupported' | 'consent' | 'loading' | 'ready' | 'error';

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
    } catch {
      setStatus('error');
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
      try {
        const engine = await loadEngine();
        outcome = await askQuestion({
          engine,
          index,
          question,
          history: historyRef.current,
        });
        if (outcome.kind === 'answer') {
          historyRef.current = [
            ...historyRef.current,
            { question, answer: outcome.text },
          ];
        }
      } catch {
        outcome = { kind: 'failed', text: COPY.failed };
      }
      update({ outcome });
      busyRef.current = false;
      setBusy(false);
    })();
  }, []);

  return { status, progress, messages, busy, start: load, retry: load, ask };
}
