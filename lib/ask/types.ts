export type Chunk = {
  id: string;
  title: string;
  text: string;
  url: string;
  projectSlug?: string;
};

export type IndexedChunk = Chunk & { embedding: number[] };

export type AskIndex = {
  contentHash: string;
  embedModel: string;
  vocabulary: string[];
  names: string[];
  chunks: IndexedChunk[];
};

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type HistoryPair = { question: string; answer: string };

export type LoadProgress = { progress: number; text: string };

export type Source = { title: string; url: string };

export type AskOutcome =
  | { kind: 'invalid' }
  | { kind: 'off-topic'; text: string }
  | { kind: 'answer'; text: string; sources: Source[] }
  | { kind: 'unsure'; text: string; sources: Source[] };
