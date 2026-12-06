import { describe, expect, it, vi } from 'vitest';
import { COPY, MAX_QUESTION_CHARS } from '@/lib/ask/config';
import type { AskEngine } from '@/lib/ask/engine';
import { askQuestion } from '@/lib/ask/pipeline';
import type { AskIndex, ChatMessage } from '@/lib/ask/types';

const index: AskIndex = {
  contentHash: 'test',
  embedModel: 'test',
  vocabulary: ['Stripe', 'Google'],
  names: [],
  chunks: [
    {
      id: 'profile',
      title: 'Profile',
      text: 'Marc is a senior engineer.',
      url: '/',
      embedding: [0, 1],
    },
    {
      id: 'payments-overview',
      title: 'Payments Platform',
      text: 'Marc built the Stripe checkout flow.',
      url: '/work/payments',
      projectSlug: 'payments',
      embedding: [1, 0],
    },
    {
      id: 'payments-stack',
      title: 'Payments Platform — Stack',
      text: 'Built with TypeScript and Stripe.',
      url: '/work/payments',
      projectSlug: 'payments',
      embedding: [0.9, 0.1],
    },
    {
      id: 'travel',
      title: 'Travel Booking',
      text: 'Booking flows for travel.',
      url: '/work/travel',
      projectSlug: 'travel',
      embedding: [0.5, 0.5],
    },
  ],
};

function fakeEngine(opts: {
  topic?: string;
  answer?: string;
  truncated?: boolean;
  query?: number[];
}) {
  const calls = {
    embed: [] as string[],
    complete: [] as ChatMessage[][],
    stream: 0,
  };
  const engine: AskEngine = {
    isCached: async () => true,
    load: async () => {},
    reset: () => {},
    embed: async (text) => {
      calls.embed.push(text);
      return opts.query ?? [1, 0];
    },
    complete: async (messages) => {
      calls.complete.push(messages);
      return opts.topic ?? '{"about_marc":true}';
    },
    stream: async (_messages, onDelta) => {
      calls.stream++;
      const answer = opts.answer ?? 'Marc built the Stripe checkout flow.';
      for (const piece of answer.match(/\S+\s*/g) ?? []) onDelta(piece);
      return { text: answer, truncated: opts.truncated ?? false };
    },
  };
  return { engine, calls };
}

describe('askQuestion', () => {
  it('empty question is invalid and calls nothing', async () => {
    const { engine, calls } = fakeEngine({});
    const out = await askQuestion({
      engine,
      index,
      question: '   ',
      history: [],
    });
    expect(out).toEqual({ kind: 'invalid' });
    expect(calls.embed).toEqual([]);
    expect(calls.complete).toEqual([]);
    expect(calls.stream).toBe(0);
  });

  it('long question is truncated to 300 chars before embedding', async () => {
    const { engine, calls } = fakeEngine({});
    await askQuestion({
      engine,
      index,
      question: `  ${'a'.repeat(500)}  `,
      history: [],
    });
    expect(calls.embed).toEqual(['a'.repeat(MAX_QUESTION_CHARS)]);
  });

  it('off-topic when topic check says false', async () => {
    const { engine, calls } = fakeEngine({ topic: '{"about_marc":false}' });
    const out = await askQuestion({
      engine,
      index,
      question: 'What is the weather?',
      history: [],
    });
    expect(out).toEqual({ kind: 'off-topic', text: COPY.refusal });
    expect(calls.stream).toBe(0);
  });

  it('off-topic when best score is below the floor even if the check says true', async () => {
    const { engine, calls } = fakeEngine({ query: [-1, -1] });
    const out = await askQuestion({
      engine,
      index,
      question: 'Something unrelated',
      history: [],
    });
    expect(out).toEqual({ kind: 'off-topic', text: COPY.refusal });
    expect(calls.stream).toBe(0);
  });

  it('malformed topic JSON is off-topic', async () => {
    const { engine, calls } = fakeEngine({ topic: 'nope' });
    const out = await askQuestion({
      engine,
      index,
      question: 'Has he led a team?',
      history: [],
    });
    expect(out).toEqual({ kind: 'off-topic', text: COPY.refusal });
    expect(calls.stream).toBe(0);
  });

  it('streams deltas and returns answer with deduplicated sources', async () => {
    const { engine } = fakeEngine({});
    const seen: string[] = [];
    const out = await askQuestion({
      engine,
      index,
      question: 'What payment systems has he built?',
      history: [],
      onDelta: (t) => seen.push(t),
    });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen[0]).toBe('Marc ');
    expect(seen[seen.length - 1]).toBe('Marc built the Stripe checkout flow.');
    expect(out).toEqual({
      kind: 'answer',
      text: 'Marc built the Stripe checkout flow.',
      sources: [
        { title: 'Payments Platform', url: '/work/payments' },
        { title: 'Travel Booking', url: '/work/travel' },
      ],
    });
  });

  it('ungrounded answer becomes unsure with sources', async () => {
    const { engine } = fakeEngine({ answer: 'He worked at Google.' });
    const out = await askQuestion({
      engine,
      index,
      question: 'Where has he worked?',
      history: [],
    });
    expect(out.kind).toBe('unsure');
    if (out.kind === 'unsure') {
      expect(out.text).toBe(COPY.unsure);
      expect(out.sources.length).toBeGreaterThan(0);
    }
  });
});

describe('askQuestion answer checks', () => {
  const ask = (engine: AskEngine) =>
    askQuestion({
      engine,
      index,
      question: 'What payment systems has he built?',
      history: [],
    });

  it('an answer cut off by the token cap is unsure, with sources', async () => {
    const { engine } = fakeEngine({ truncated: true });
    const out = await ask(engine);
    expect(out).toEqual({
      kind: 'unsure',
      text: COPY.unsure,
      sources: [
        { title: 'Payments Platform', url: '/work/payments' },
        { title: 'Travel Booking', url: '/work/travel' },
      ],
    });
  });

  it('reports progress after the embedding and on every answer token', async () => {
    const { engine } = fakeEngine({ answer: 'Marc built it.' });
    const onDelta = vi.fn();
    let progress = 0;
    await askQuestion({
      engine,
      index,
      question: 'What payment systems has he built?',
      history: [],
      onDelta,
      onProgress: () => progress++,
    });
    // 1 for the embedding, 3 for the answer's three tokens.
    expect(progress).toBe(4);
    expect(onDelta).toHaveBeenCalledTimes(3);
  });

  it('an empty answer is unsure, with sources', async () => {
    const { engine } = fakeEngine({ answer: '  \n ' });
    const out = await ask(engine);
    expect(out.kind).toBe('unsure');
    if (out.kind === 'unsure') expect(out.sources.length).toBeGreaterThan(0);
  });

  it('bold markers are removed from a shown answer', async () => {
    const { engine } = fakeEngine({
      answer: 'Marc built the **Stripe** checkout __flow__.',
    });
    const out = await ask(engine);
    expect(out.kind).toBe('answer');
    if (out.kind === 'answer') {
      expect(out.text).toBe('Marc built the Stripe checkout flow.');
    }
  });

  it('a refusal written by the answer model is off-topic', async () => {
    const { engine } = fakeEngine({ answer: `  ${COPY.refusal}\n` });
    expect(await ask(engine)).toEqual({
      kind: 'off-topic',
      text: COPY.refusal,
    });
  });

  it('a refusal with a curly apostrophe is off-topic', async () => {
    const { engine } = fakeEngine({ answer: COPY.refusal.replace("'", '’') });
    expect(await ask(engine)).toEqual({
      kind: 'off-topic',
      text: COPY.refusal,
    });
  });

  it('an answer containing the refusal is off-topic', async () => {
    const { engine } = fakeEngine({
      answer: `Sorry. ${COPY.refusal} Ask about his work.`,
    });
    expect(await ask(engine)).toEqual({
      kind: 'off-topic',
      text: COPY.refusal,
    });
  });
});

describe('getEngine', () => {
  it('returns window.__askEngine when set', async () => {
    const { engine } = fakeEngine({});
    const original = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { __askEngine: engine };
    try {
      const { getEngine } = await import('@/lib/ask/engine');
      expect(await getEngine()).toBe(engine);
    } finally {
      if (original === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = original;
      }
    }
  });
});
