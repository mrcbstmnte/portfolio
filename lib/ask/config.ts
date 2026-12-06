export const MODEL_ID = 'Qwen3.5-2B-q4f16_1-MLC';
export const MODEL_DOWNLOAD_LABEL = '1.1 GB';
export const EMBED_MODEL_ID = 'Xenova/all-MiniLM-L6-v2';

export const CONTEXT_BUDGET_TOKENS = 1800;
export const MAX_QUESTION_CHARS = 300;
export const HISTORY_PAIRS = 2;
export const OFF_TOPIC_FLOOR = 0.15;
// Token caps: a capped answer is shown as unsure, never cut off mid-claim.
export const MAX_ANSWER_TOKENS = 256;
export const MAX_TOPIC_TOKENS = 32;
// Watchdog for a question. Silence this long (no embedding finished, no
// token generated) means a lost GPU or a dead worker; past the total cap the
// question fails even if tokens trickle in. Either way retry reloads the model.
// Real answers take 17-38 s on an Apple GPU, the first one longer.
export const ASK_IDLE_MS = 45_000;
export const ASK_TOTAL_MS = 180_000;

export const COPY = {
  refusal: "I can only answer questions about Marc's work and experience.",
  unsure: "I'm not sure about that one. These pages should help:",
  note: "AI-generated from this site's content. Check the sources.",
  subtitle: 'Runs in your browser. Answers come only from this site.',
  consent: `Runs a ~${MODEL_DOWNLOAD_LABEL} AI model on your device. Nothing you type leaves your browser. Downloaded once, then cached.`,
  fallback:
    "This assistant runs an AI model on your device's GPU, which your browser doesn't support. Try desktop Chrome or Edge, or see how it works →",
  loadFailed:
    "The model couldn't load. Check your connection and free storage, then try again.",
  failed: 'Something went wrong. Please try again.',
};

export const SUGGESTED_QUESTIONS = [
  'What payment systems has he built?',
  'Has he led a team?',
  "What's his travel tech experience?",
  "What's his strongest stack?",
];
