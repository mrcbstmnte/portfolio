import { HISTORY_PAIRS } from '@/lib/ask/config';
import type { ChatMessage, Chunk, HistoryPair } from '@/lib/ask/types';

export const TOPIC_SCHEMA =
  '{"type":"object","properties":{"about_marc":{"type":"boolean"}},"required":["about_marc"]}';

const TOPIC_SYSTEM = [
  'Decide whether the question is about Marc Alain Bustamante: his work, experience, projects, skills, education or how to contact him.',
  'Questions about Marc that the context may not answer still count as about Marc.',
  'Reply only with JSON, like {"about_marc": true}.',
].join('\n');

const ANSWER_RULES = [
  'You answer questions about Marc Alain Bustamante for visitors to his portfolio site.',
  'Rules:',
  '- Refer to him as "Marc" or "he", never "I".',
  '- Use only the context below.',
  "- If the context doesn't contain the answer, say it isn't on this site and suggest the contact section.",
  '- Never guess salary, availability, personal life or anything not in the context.',
  '- Answer in at most 4 sentences. No headings.',
].join('\n');

export function buildTopicMessages(
  question: string,
  topChunkTitle: string | null,
): ChatMessage[] {
  const lines = [`Question: ${question}`];
  if (topChunkTitle) lines.push(`Closest page on the site: ${topChunkTitle}`);
  return [
    { role: 'system', content: TOPIC_SYSTEM },
    { role: 'user', content: lines.join('\n') },
  ];
}

export function parseTopicCheck(raw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { about_marc?: unknown }).about_marc === true
    );
  } catch {
    return false;
  }
}

export function buildAnswerMessages(
  question: string,
  chunks: Chunk[],
  history: HistoryPair[],
): ChatMessage[] {
  const context = chunks.map((c) => `### ${c.title}\n${c.text}`).join('\n\n');
  const messages: ChatMessage[] = [
    { role: 'system', content: `${ANSWER_RULES}\n\nContext:\n${context}` },
  ];
  for (const pair of history.slice(-HISTORY_PAIRS)) {
    messages.push({ role: 'user', content: pair.question });
    messages.push({ role: 'assistant', content: pair.answer });
  }
  messages.push({ role: 'user', content: question });
  return messages;
}
