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
        className="border-accent bg-bg text-accent hover:bg-surface fixed right-4 bottom-4 z-40 rounded border px-3 py-1.5 font-mono text-sm shadow-lg transition-colors print:hidden"
      >
        <span aria-hidden="true">
          $ ask<span className="cursor-blink">_</span>
        </span>
      </button>
      {mounted && <AskPanel open={open} onClose={close} />}
    </>
  );
}
