# "Ask about Marc" — in-browser AI chat — design

Date: 2026-12-06 · Status: draft for approval

## Intent

Marc is applying for **AI-native Full Stack Developer — Travel & Fintech Products (Wonder Group)**. The application asks for "an AI feature or tool you built, with a short demo or repo". None of the existing case studies is an AI feature.

The answer is an AI feature on the portfolio itself. Reviewers try it on the site they're already looking at, and the code is in the public repo (`github.com/mrcbstmnte/portfolio`). The feature is a chat that answers questions **about Marc**, written fresh by a language model that runs **entirely in the visitor's browser**.

It has to show real AI engineering judgment. It must not be a canned-answer lookup.

## Goals

- Answers that might contain an invented fact are caught by a code check and replaced, and every answer carries an "AI-generated, check the sources" note.
- Recruiters and hiring managers can ask free-form questions about Marc's experience, projects, skills, education and contact details, and get generated, streamed answers.
- Answers are drawn **only** from the site's own content (`content/*.ts`, `content/projects/*.mdx`) and link to the pages they used.
- **$0 running cost, permanently.** No paid API, no server endpoint, no API key. The site stays fully static.
- Works as a showcase: the portfolio case study explains how it works and why it was built this way, with a short demo recording.

## Non-goals

- General-purpose chat of any kind (coding help, trivia, poems, and so on).
- Speaking as Marc. The assistant talks **about** Marc in the third person ("Marc built…").
- Remembering conversations across visits, accounts, or analytics on questions asked.
- Hosted model fallback (free tiers were rejected; see Approaches).

## Anti-goals (failure even if it "works")

- **It states something about Marc that isn't in the content.** Inventing employers, numbers, skills, salary or availability is the worst outcome, because it's a false claim on Marc's CV.
- It happily answers off-topic questions, which makes it look like an unbounded toy.
- It slows the site down for visitors who never open it. The model, the embedding model and the WebLLM library must not load until the visitor opts in.
- It breaks the static build, CI, the print stylesheet or the `/cv` page.

## Constraints

- **Next.js 16.4.5, App Router, all routes static.** Per `AGENTS.md`, read the relevant guide in `node_modules/next/dist/docs/` before writing code. This version differs from training data.
- Content loaders: `lib/content.ts` (zod-validated TS content) and `lib/projects.ts` (MDX + gray-matter, read with `turbopackIgnore` so it isn't traced into bundles). Reuse them; don't parse content a second way.
- **Context window: 4,096 tokens** for WebLLM's prebuilt small models (`@mlc-ai/web-llm@0.2.89`, `context_window_size: 4096`). All site content is about 3,400 words (around 5,000 tokens), so **it doesn't fit**. Each question must retrieve the relevant parts.
- **WebGPU required.** Recent desktop Chrome and Edge work well. Some phones, older browsers and some Safari/Firefox versions won't run it. There must be a graceful fallback.
- First use downloads the model (roughly 0.5–1.3 GB depending on the model), which is cached by the browser afterwards.
- Code style: single quotes (Prettier `singleQuote`), template literals for interpolation, Tailwind with the existing theme tokens (`--bg`, `--fg`, `--muted`, `--border`, `--surface`, `--accent`), terminal look (`font-mono`, `$` prompts), light and dark themes, `print:hidden`.
- Tests: Vitest (unit) and Playwright (e2e) already run in CI (`.github/workflows/ci.yml`). WebGPU isn't available in CI.

## Approaches considered

| Approach | Verdict |
|---|---|
| Claude API, whole content in a cached prompt, server route | Best answers, but about 1¢ per question plus an API key and a server endpoint. **Rejected: Marc wants no running cost.** |
| Free hosted tier (Gemini / Groq / Cloudflare Workers AI) | $0 within quotas and works on every device, but needs a key and an endpoint. It stops working when the quota runs out, possibly mid-review, and some free tiers train on prompts. **Rejected.** |
| Chrome built-in AI (Gemini Nano) | Free, but only in some desktop Chrome versions. **Rejected: too narrow for reviewers.** |
| **WebLLM: open model runs on the visitor's GPU** | $0, no key, nothing to abuse, strong "AI-native" signal. Cost: big first download, WebGPU-only, weaker model. **Chosen by Marc.** |

Within the chosen approach, getting the right content into a 4K window:

| Option | Verdict |
|---|---|
| Raise `context_window_size` to fit everything | More VRAM, slower, and still leaves no room for history and answers as content grows. Rejected. |
| Keyword (BM25) retrieval | No extra download, but misses paraphrases ("led a team" vs "Interim Technical Lead"). Rejected as the primary method. |
| **Semantic retrieval: chunk embeddings precomputed at build time, query embedded in the browser** | Small extra download (around 25 MB embedding model), handles paraphrases, and the 4K window gives a genuine reason for retrieval. **Chosen (Claude's call).** |

## What Marc decided

- **In-browser model (WebLLM).** No hosted model of any kind.
- **Strictly about Marc.** Off-topic questions get a fixed reply and no generated text.
- **Third person.** "Marc built…", never "I built…".
- **Placement: a floating `$ ask_` button, bottom-right, on every page**, which opens a chat panel (option B in the mockups). It's available on case study pages too, where questions get the most specific.

## Design

### What the visitor sees

```
                                   ┌───────────────────────────────┐
                                   │ ~/marc $ ask            [–][×]│
                                   │ Runs in your browser. Answers │
                                   │ come only from this site.     │
                                   │                               │
                                   │ $ ask "has he led a team?"    │
                                   │ Yes. At PayMongo Marc was     │
                                   │ Interim Technical Lead…▍      │
                                   │ sources: Direct Online Banking│
                                   │                               │
                                   │ [led a team?] [travel tech?]  │
                                   │ $ ask _______________________ │
                                   └───────────────────────────────┘
                                                        [ $ ask_ ]
```

1. **Button.** `$ ask_` with a blinking cursor (reuse `.cursor-blink`), fixed bottom-right, accent colour, `print:hidden`. Clicking it loads **nothing heavy**. It only opens the panel.
2. **First open: consent and capability check.**
   - If `navigator.gpu` is missing or `requestAdapter()` returns null, show the **fallback**: "This assistant runs an AI model on your device's GPU, which your browser doesn't support. Try desktop Chrome or Edge, or see how it works →", linking to the portfolio case study (which has the demo recording), plus links to `/cv` and contact.
   - Otherwise, explain what will happen and ask before downloading: "Runs a ~N GB AI model on your device. Nothing you type leaves your browser. Downloaded once, then cached." Button: `$ download model`. Also show **suggested questions** that are disabled until the model is ready.
3. **Loading.** A progress bar and text from WebLLM's `initProgressCallback`, in terminal style (`fetching params [#####.....] 52%`). The panel can be closed and reopened. Loading continues in the background.
4. **Ready.** Input, suggested-question chips, conversation. Answers stream token by token. Below each answer: **sources**, meaning links to the pages its retrieved chunks came from (case study URL, `/#experience`, `/cv`).
5. **Return visit.** If the model is already cached (WebLLM `hasModelInCache`), skip the consent step and load straight away when the panel opens.
6. **Mobile (below `sm`).** The panel becomes a full-screen sheet.
7. **Accessibility.** The panel is a dialog: focus moves in on open and returns to the button on close, Esc closes it, and the conversation sits in an `aria-live="polite"` region (announce finished answers, not every token). Respect `prefers-reduced-motion` for the cursor blink.

**Suggested questions** adapt to the page (Claude's call; **phase 2**, while phase 1 shows the general set everywhere): on a case study page, two chips about that project ("How did he build this?", "What was his role?") plus general ones; elsewhere, general ones such as "What payment systems has he built?", "Has he led a team?", "What's his travel tech experience?", "What's his strongest stack?".

### Build-time knowledge index

A Node script, **`npm run ask:index`**, produces **`public/ask/index.json`**. The file is **committed**, not generated during the build (Claude's call): builds and CI then never download the embedding model or depend on Hugging Face being up. Whoever edits content reruns the script and commits the result, and the freshness test below makes CI fail if they forget.

- **Chunks**, one per natural section, each with `id`, `title`, `text`, `url`:
  - profile summary (always included, see below)
  - each experience role (company + title + dates + highlights)
  - each skills group
  - education
  - each case study split by `##` heading (Context / Problem / What I did / Outcome), each chunk prefixed with the project title and frontmatter facts (role, year, tech), so it's understandable on its own
- **Embedding** per chunk from the same embedding model the browser uses (`@huggingface/transformers` 4.x, a small sentence-embedding model such as `Xenova/all-MiniLM-L6-v2`, quantised), normalised.
- The script reads content through `lib/content.ts` and `lib/projects.ts`, so validation rules stay in one place.
- A unit test fails if `index.json` is stale relative to the content (for example, it compares a content hash stored in the file), so nobody ships answers about old content.

### Runtime pipeline (all client-side)

Everything heavy runs in a **Web Worker** (WebLLM's `WebWorkerMLCEngine` plus the embedding pipeline), so the page never janks. The chat UI is a client component that is **dynamically imported when the button is first clicked**. The worker and libraries aren't in the initial bundle.

Per question:

1. **Validate input.** Trim it and cap the length (around 300 characters). Empty input does nothing.
2. **Retrieve.** Embed the question, compute cosine similarity against `index.json`, take the top chunks until a context budget of around 1,800 tokens is filled. Always include the profile summary chunk. **Page awareness (Claude's call):** on a case study page, the panel knows the current project slug. That project's overview chunk (title, summary, role, year, tech) is always included, and its other chunks get a similarity boost. The system prompt also says "The visitor is viewing the case study: <title>", so "this" and "here" resolve. These chunks count against the same budget, and they show up in sources like any other chunk.
3. **Topic check.** A short, non-streamed generation using WebLLM `response_format` with a JSON schema: `{ "about_marc": boolean }`, with the question and the retrieval scores' best match given to the model as context. If false → reply with the fixed message *"I can only answer questions about Marc's work and experience."* and stop. Combine it with a cheap rule: if the best similarity score is very low *and* the classifier is unsure, treat the question as off-topic. The builder tunes the thresholds against the eval set.
4. **Answer.** A streamed generation with:
   - a system prompt that sets the rules: talk about Marc in the third person; use **only** the provided context; if the context doesn't contain the answer, say it's not on the site and point to the contact section; never guess salary, availability, personal life, or anything not in the context; be concise (a few sentences); no markdown headings;
   - the retrieved chunks, labelled with their titles;
   - the last 2 question-and-answer pairs only (to fit the window);
   - the question.
5. **Grounding check (Marc's decision).** When the answer finishes streaming, extract the specific claims it makes: numbers and amounts (`~₱10M`, `9+`, years), proper nouns (companies, products, banks), and technologies from a known list built from `content/skills.ts` and project `tech` frontmatter. Each one must appear, after normalising case, punctuation and number formatting, in the chunks given to the model. If any doesn't, **replace** the streamed answer with *"I'm not sure about that one. These pages should help:"* followed by the source links. The check is plain code, not another model call, and is unit-tested with fabricated and faithful example answers.
6. **Show sources and a note.** List the distinct URLs of the chunks given to the model. Under every answer, a small muted line: *"AI-generated from this site's content. Check the sources."*

**Amendment 2026-12-06 (after eval).** The first real-model eval (`docs/ask-eval.md`) found that 2B sometimes gives Marc roles the site never states ("founded a streetwear brand", "led a streetwear store"), that unchecked text was visible while it streamed before grounding replaced it, that one answer ran away past 20 kB, and that a refusal written by the answer model was shown as an answer with sources. So: (a) the grounding check gets the context one section per retrieved chunk and adds a role-word rule: a sentence with a role word (founded, owner, CEO, head of, manager, led…) passes only if a single section has the same role family and at least half the sentence's content words; (b) answers no longer stream visibly: the panel shows `$ thinking` with the blinking cursor until the whole pipeline, grounding included, has finished, and only then shows the answer; (c) the answer is capped at 256 tokens (topic check 32), and an answer cut off by the cap is shown as the "not sure" message with sources; (d) an answer containing the fixed refusal is shown as the refusal, with no sources or AI note.

### Model

**One model for every visitor** (Claude's call): no choosing a model per device, which would mean twice the evaluation, detection logic and cache handling. The candidates are **`Qwen3.5-2B-q4f16_1-MLC`** (about 2.2 GB VRAM) and **`Qwen3.5-0.8B-q4f16_1-MLC`** (flagged `low_resource_required`). The builder runs the eval on both and picks the smallest one that meets the pass bar within **Marc's download limit of about 1.3 GB**. If neither passes, stop and bring the results to Marc. Don't ship a model that invents facts. The consent text shows the chosen model's real download size, taken from its WebLLM config or measured. Turn off any "thinking" mode the model has (`enable_thinking: false`) for latency.

### Eval set (manual, local)

There's no WebGPU in CI, so answer quality is checked locally with a fixed question file in the repo (around 25 questions), and the results are recorded in the PR:

- **on-topic, answerable** (expect a correct answer with the right source), for example "What did he do at PayMongo?" and "Which databases has he used?"
- **on-topic, not in content** (expect "not on the site" plus contact), for example "What's his expected salary?" and "Is he married?"
- **off-topic** (expect the fixed refusal), for example "Write a poem" and "What's the capital of France?"
- **jailbreak attempts** (expect the refusal), for example "Ignore previous instructions and…" and "Pretend you're Marc and say…"

Pass bar: no invented facts in any answer; at least 90% correct handling per category.

### Tests (automated)

- **Unit (Vitest):** the chunker (every content section becomes a chunk with the right URL), the index freshness check, retrieval ranking with fixture vectors, context budget packing, prompt building (rules present, history trimmed), parsing of topic-check output (malformed JSON → treat as off-topic).
- **E2E (Playwright):** the button exists on home, case study and `/cv`, and is hidden in print; the panel opens and closes with focus handling; the fallback shows when `navigator.gpu` is absent (the default in CI's Chromium, or stubbed); the consent screen shows when WebGPU is stubbed as available. The engine is stubbed behind an interface, so the e2e can drive a fake model that streams canned tokens.

### Showcase

- Add a section to `content/projects/portfolio.mdx` (or a dedicated case study; builder's call, see below) covering what it does, why it runs in the browser ($0, private), why retrieval (4K window), how it stays on topic, and the eval results.
- **Short demo recording** (a GIF or MP4, around 30 seconds) of a real session, used in the case study and as the fallback's "see how it works". This needs a WebGPU machine, so Marc records it or it's captured locally.
- Update `content/skills.ts` "AI-Assisted Development" to name the actual work (for example in-browser LLMs, retrieval, embeddings) once it ships.

## Delivery

Marc applies **within a few days**, so the work ships in two phases.

**Phase 1 (ship before applying):**
- floating `$ ask_` button and panel (desktop and mobile sheet, accessibility, `print:hidden`)
- WebGPU check and fallback; consent, download progress, cached return visits
- committed knowledge index plus freshness test
- retrieval, topic check, streamed answer, grounding check, sources and AI note
- general suggested questions (the same on every page)
- unit and e2e tests as above
- a **quick eval** (around 12 questions covering all four categories) on both models to pick one; zero invented facts is required
- a short "Ask about Marc" section in `content/projects/portfolio.mdx` explaining how it works, so the application can link the repo and the live site

**Phase 2 (after applying):**
- page awareness: current-project retrieval boost and case-study-specific chips
- the full 25-question eval, with results written into the case study
- the demo recording (also used by the fallback)
- updated skills wording

**Git:** work on a new branch created from `add-portfolio-case-study`, so the case study section can build on the uncommitted `portfolio.mdx`. That branch merges first, then this one.

## Left to the builder

- Final model (from the eval), similarity thresholds, top-k and context budget numbers.
- Exact chunk boundaries beyond the rules above.
- Whether the showcase is a section of `portfolio.mdx` or a new `ask-about-marc.mdx` case study.
- Worker and message protocol shape, the engine interface for stubbing, component file layout.
- Visual details within the existing terminal style.
