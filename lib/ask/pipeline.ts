import { COPY, MAX_QUESTION_CHARS, OFF_TOPIC_FLOOR } from './config';
import type { AskEngine } from './engine';
import { findUngroundedClaims } from './grounding';
import {
  buildAnswerMessages,
  buildTopicMessages,
  parseTopicCheck,
  TOPIC_SCHEMA,
} from './prompt';
import { retrieve } from './retrieve';
import type {
  AskIndex,
  AskOutcome,
  HistoryPair,
  IndexedChunk,
  Source,
} from './types';

function sourcesOf(chunks: IndexedChunk[]): Source[] {
  const nonProfile = chunks.filter((c) => c.id !== 'profile');
  const pool = nonProfile.length ? nonProfile : chunks;
  const seen = new Set<string>();
  const sources: Source[] = [];
  for (const c of pool) {
    if (seen.has(c.url)) continue;
    seen.add(c.url);
    const title = c.projectSlug ? c.title.split(' — ')[0] : c.title;
    sources.push({ title, url: c.url });
  }
  return sources;
}

export async function askQuestion(args: {
  engine: AskEngine;
  index: AskIndex;
  question: string;
  history: HistoryPair[];
  onDelta?: (textSoFar: string) => void;
  // Called on every sign of life (embedding done, each topic or answer
  // token), for a watchdog. It carries no text.
  onProgress?: () => void;
}): Promise<AskOutcome> {
  const { engine, index, history, onDelta } = args;
  const onProgress = args.onProgress ?? (() => {});
  const question = args.question.trim().slice(0, MAX_QUESTION_CHARS);
  if (!question) return { kind: 'invalid' };

  const queryVector = await engine.embed(question);
  onProgress();
  const { chunks, bestScore } = retrieve(index, queryVector);

  const topChunk = chunks.find((c) => c.id !== 'profile');
  const topic = await engine.complete(
    buildTopicMessages(question, topChunk ? topChunk.title : null),
    TOPIC_SCHEMA,
    onProgress,
  );
  if (!parseTopicCheck(topic) || bestScore < OFF_TOPIC_FLOOR) {
    return { kind: 'off-topic', text: COPY.refusal };
  }

  let soFar = '';
  const { text: answer, truncated } = await engine.stream(
    buildAnswerMessages(question, chunks, history),
    (delta) => {
      onProgress();
      soFar += delta;
      onDelta?.(soFar);
    },
  );

  // The answer model was told to refuse with this exact text.
  if (answer.replace(/’/g, "'").includes(COPY.refusal)) {
    return { kind: 'off-topic', text: COPY.refusal };
  }

  const sources = sourcesOf(chunks);
  // A capped answer stopped mid-sentence; don't show half a claim. An empty
  // one (only whitespace or a think block) has nothing to show.
  if (truncated || !answer.trim()) {
    return { kind: 'unsure', text: COPY.unsure, sources };
  }

  const context = chunks.map((c) => `${c.title}\n${c.text}`);
  const ungrounded = findUngroundedClaims(
    answer,
    context,
    index.vocabulary,
    index.names,
  );
  if (ungrounded.length) {
    return { kind: 'unsure', text: COPY.unsure, sources };
  }
  // The panel shows plain text, so drop bold/italic markers the model adds.
  return { kind: 'answer', text: answer.replace(/\*\*|__/g, ''), sources };
}
