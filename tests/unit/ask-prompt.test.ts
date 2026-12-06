import { describe, expect, it } from 'vitest';
import {
  buildAnswerMessages,
  buildTopicMessages,
  parseTopicCheck,
  TOPIC_SCHEMA,
} from '@/lib/ask/prompt';
import type { Chunk, HistoryPair } from '@/lib/ask/types';

const chunks: Chunk[] = [
  { id: 'a', title: 'Payments work', text: 'Built checkout.', url: '/a' },
  { id: 'b', title: 'Travel tech', text: 'Booking flows.', url: '/b' },
];

describe('parseTopicCheck', () => {
  it('is true only for about_marc === true', () => {
    expect(parseTopicCheck('{"about_marc":true}')).toBe(true);
    expect(parseTopicCheck('{"about_marc":false}')).toBe(false);
    expect(parseTopicCheck('not json')).toBe(false);
    expect(parseTopicCheck('{}')).toBe(false);
    expect(parseTopicCheck('{"about_marc":"yes"}')).toBe(false);
    expect(parseTopicCheck('null')).toBe(false);
  });

  it('exposes a valid JSON schema string', () => {
    expect(JSON.parse(TOPIC_SCHEMA).required).toEqual(['about_marc']);
  });
});

describe('buildAnswerMessages', () => {
  it('answer prompt contains the rules and every chunk title', () => {
    const [system] = buildAnswerMessages('What did he build?', chunks, []);
    expect(system.role).toBe('system');
    expect(system.content).toContain('"Marc" or "he"');
    expect(system.content).toContain('never "I"');
    expect(system.content).toContain('only the context');
    expect(system.content).toContain('contact section');
    expect(system.content).toContain('salary');
    expect(system.content).toContain('at most 4 sentences');
    expect(system.content).toContain('No headings');
    expect(system.content).toContain('Write one fact per sentence.');
    expect(system.content).toContain('exact verb the context uses');
    expect(system.content).toContain("write 'spearheaded', not 'led'");
    expect(system.content).toContain(
      "Copy numbers exactly as written, including '~' or '+'",
    );
    expect(system.content).toContain("never 'over ₱10 million'");
    expect(system.content).toContain('### Payments work\nBuilt checkout.');
    expect(system.content).toContain('### Travel tech\nBooking flows.');
  });

  it('answer prompt keeps only the last 2 history pairs', () => {
    const history: HistoryPair[] = [
      { question: 'oldest q', answer: 'oldest a' },
      { question: 'middle q', answer: 'middle a' },
      { question: 'newest q', answer: 'newest a' },
    ];
    const messages = buildAnswerMessages('final?', chunks, history);
    expect(JSON.stringify(messages)).not.toContain('oldest');
    expect(messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages.at(-1)?.content).toBe('final?');
  });
});

describe('buildTopicMessages', () => {
  it('topic prompt includes the question and the top chunk title', () => {
    const messages = buildTopicMessages('Does he like tea?', 'Travel tech');
    const all = messages.map((m) => m.content).join('\n');
    expect(messages[0].role).toBe('system');
    expect(all).toContain('Marc Alain Bustamante');
    expect(all).toContain('only with JSON');
    expect(all).toContain('Does he like tea?');
    expect(all).toContain('Travel tech');
  });

  it('handles a missing top chunk', () => {
    const all = buildTopicMessages('hi', null)
      .map((m) => m.content)
      .join('\n');
    expect(all).toContain('hi');
    expect(all).not.toContain('null');
  });
});
