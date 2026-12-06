'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  COPY,
  MAX_QUESTION_CHARS,
  SUGGESTED_QUESTIONS,
} from '@/lib/ask/config';
import type { LoadProgress } from '@/lib/ask/types';
import { useAsk, type AskMessage } from './use-ask';

const linkClass = 'text-accent underline-offset-2 hover:underline';
const commandClass =
  'border-border text-accent hover:border-accent rounded border px-2 py-1 font-mono text-sm transition-colors';

function progressLine({ progress }: LoadProgress): string {
  const filled = Math.round(Math.min(Math.max(progress, 0), 1) * 10);
  const bar = `${'#'.repeat(filled)}${'.'.repeat(10 - filled)}`;
  return `fetching [${bar}] ${Math.round(progress * 100)}%`;
}

function Question({ text }: { text: string }) {
  return (
    <p className="break-words">
      <span className="text-accent">$ ask</span> &quot;{text}&quot;
    </p>
  );
}

function Finished({ message }: { message: AskMessage }) {
  const outcome = message.outcome;
  if (!outcome || outcome.kind === 'invalid') return null;
  return (
    <li className="space-y-1">
      <Question text={message.question} />
      <p className="break-words whitespace-pre-wrap">{outcome.text}</p>
      {(outcome.kind === 'answer' || outcome.kind === 'unsure') && (
        <p className="text-muted break-words">
          sources:{' '}
          {outcome.sources.map((source, i) => (
            <span key={source.url}>
              {i > 0 && ', '}
              <Link href={source.url} className={linkClass}>
                {source.title}
              </Link>
            </span>
          ))}
        </p>
      )}
      {outcome.kind === 'answer' && (
        <p className="text-muted text-xs">{COPY.note}</p>
      )}
    </li>
  );
}

export default function AskPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { status, failure, progress, messages, busy, start, retry, ask } =
    useAsk();
  const [draft, setDraft] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const pending = messages.at(-1)?.outcome === null ? messages.at(-1) : null;
  const finished = pending ? messages.slice(0, -1) : messages;
  const chipsEnabled = status === 'ready' && !busy;

  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  // Focus the main control when the panel opens, and again when its state
  // changes, unless the visitor has since moved focus out to the page.
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    const active = document.activeElement;
    const focusElsewhere =
      active && active !== document.body && !panelRef.current?.contains(active);
    if (!justOpened && focusElsewhere) return;
    if (status === 'ready') {
      // Reopened mid-answer: the input is disabled, so park focus on Close;
      // it moves on to the input when the answer finishes.
      if (!busy) inputRef.current?.focus();
      else if (justOpened) closeRef.current?.focus();
    } else {
      (primaryRef.current ?? closeRef.current)?.focus();
    }
  }, [open, status, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // On a phone the panel is a full-screen sheet: stop the page behind it
  // from scrolling while it's open.
  useEffect(() => {
    if (!open || !window.matchMedia('(max-width: 639.98px)').matches) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || busy) return;
    ask(draft);
    setDraft('');
  }

  return (
    <div
      ref={panelRef}
      id="ask-panel"
      role="dialog"
      aria-modal="false"
      aria-label="Ask about Marc"
      hidden={!open}
      // Following a link (a source, the fallback's pages) closes the panel so
      // the page it opens is visible, on phones especially.
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('a')) onClose();
      }}
      className="bg-bg text-fg sm:border-border fixed inset-0 z-50 flex flex-col font-mono text-sm sm:inset-auto sm:right-4 sm:bottom-16 sm:max-h-[70vh] sm:w-96 sm:rounded sm:border sm:shadow-lg print:hidden"
    >
      <div className="border-border flex items-start justify-between gap-2 border-b px-4 py-3">
        <div>
          <p className="text-accent font-semibold">~/marc $ ask</p>
          <p className="text-muted text-xs">{COPY.subtitle}</p>
        </div>
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="text-muted hover:text-accent px-1 transition-colors"
        >
          [×]
        </button>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3"
      >
        {/* The conversation stays visible while a broken model is retried. */}
        {(status === 'ready' || messages.length > 0) && (
          <>
            <ol aria-live="polite" className="space-y-4">
              {finished.map((message, i) => (
                <Finished key={i} message={message} />
              ))}
            </ol>
            {pending && (
              <div className="space-y-1">
                <Question text={pending.question} />
                <p className="text-muted">
                  $ thinking
                  <span className="cursor-blink" aria-hidden="true">
                    ▍
                  </span>
                </p>
              </div>
            )}
          </>
        )}

        {status === 'checking' && <p className="text-muted">checking…</p>}

        {status === 'unsupported' && (
          <div className="space-y-2">
            <p>{COPY.fallback}</p>
            <ul className="space-y-1">
              <li>
                <Link href="/projects/portfolio" className={linkClass}>
                  → how it works
                </Link>
              </li>
              <li>
                <Link href="/cv" className={linkClass}>
                  → cv
                </Link>
              </li>
              <li>
                <Link href="/#contact" className={linkClass}>
                  → contact
                </Link>
              </li>
            </ul>
          </div>
        )}

        {status === 'consent' && (
          <div className="space-y-3">
            <p>{COPY.consent}</p>
            <button
              ref={primaryRef}
              type="button"
              onClick={start}
              className={commandClass}
            >
              $ download model
            </button>
          </div>
        )}

        {status === 'loading' && progress && (
          <div className="space-y-1">
            <p className="whitespace-pre">{progressLine(progress)}</p>
            {progress.text && (
              <p className="text-muted text-xs break-words">{progress.text}</p>
            )}
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-3">
            {/* After a failed answer, that answer already says what happened. */}
            {failure === 'load' && <p>{COPY.loadFailed}</p>}
            <button
              ref={primaryRef}
              type="button"
              onClick={retry}
              className={commandClass}
            >
              $ retry
            </button>
          </div>
        )}
      </div>

      {status !== 'unsupported' && (
        <div className="border-border space-y-2 border-t px-4 py-3">
          <ul className="flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  disabled={!chipsEnabled}
                  onClick={() => ask(question)}
                  className="border-border text-muted enabled:hover:border-accent enabled:hover:text-accent rounded border px-2 py-0.5 text-xs transition-colors disabled:opacity-50"
                >
                  {question}
                </button>
              </li>
            ))}
          </ul>
          {status === 'ready' && (
            <form onSubmit={submit} className="flex items-center gap-2">
              <label htmlFor="ask-input" className="text-accent shrink-0">
                $ ask
              </label>
              <input
                ref={inputRef}
                id="ask-input"
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={MAX_QUESTION_CHARS}
                disabled={busy}
                autoComplete="off"
                // 16px on phones, so focusing it doesn't make iOS zoom in.
                className="text-fg min-w-0 flex-1 bg-transparent text-base disabled:opacity-50 sm:text-sm"
              />
            </form>
          )}
        </div>
      )}
    </div>
  );
}
