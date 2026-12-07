'use client';

import dynamic from 'next/dynamic';
import { useCallback, useRef, useState } from 'react';

// The panel (and through it the engine) loads only after the first click.
const AskPanel = dynamic(() => import('./ask-panel'), { ssr: false });

export function AskLauncher() {
  // mounted stays true after the first open: closing only hides the panel,
  // so the conversation and any answer in progress survive.
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Ask about Marc"
        aria-expanded={open}
        aria-controls={mounted ? 'ask-panel' : undefined}
        onClick={() => {
          setMounted(true);
          setOpen((wasOpen) => !wasOpen);
        }}
        className="bg-accent text-bg fixed right-4 bottom-4 z-40 flex cursor-pointer items-center gap-2 rounded-full px-5 py-3 font-mono text-sm font-semibold shadow-[0_0_0_1px_var(--accent),0_8px_24px_-4px_var(--accent)] transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-[0_0_0_1px_var(--accent),0_12px_32px_-2px_var(--accent)] active:translate-y-0 print:hidden"
      >
        {/* An attention ring until the visitor first opens the panel. */}
        {!mounted && (
          <span
            aria-hidden="true"
            className="ask-ping border-accent pointer-events-none absolute inset-0 rounded-full border-2"
          />
        )}
        <span aria-hidden="true">
          $ ask about marc<span className="cursor-blink">_</span>
        </span>
      </button>
      {mounted && <AskPanel open={open} onClose={close} />}
    </>
  );
}
