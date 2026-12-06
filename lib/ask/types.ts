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
  chunks: IndexedChunk[];
};

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type HistoryPair = { question: string; answer: string };
