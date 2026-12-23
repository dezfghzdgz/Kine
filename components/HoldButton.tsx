'use client';

import { useEffect, useRef, useState } from 'react';

/** Jak dlouho se drží (ms). Stejně dlouho jako v Clipperu (src/renderer/ui.ts HOLD_MS). */
export const HOLD_MS = 900;

/**
 * Tlačítko, které se musí podržet: při držení se plní a teprve plné udělá, co má. Na smazání,
 * které nejde vrátit - omylem se nezmáčkne.
 *
 * Myš a prst: podržet. Klávesnice: podržet Enter nebo mezerník. Čtečky obrazovky posílají jen
 * "klik" bez držení - ten platí hned (před tlačítkem je vždycky dotaz s vysvětlením).
 */
export default function HoldButton({ onConfirm, children, className = '', style }: { onConfirm: () => void; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const [holding, setHolding] = useState(false);
  const [nudge, setNudge] = useState(false);
  const timer = useRef(0);
  const pointer = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function start() {
    window.clearTimeout(timer.current);
    setNudge(false);
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  }
  function cancel() {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = 0;
    setHolding(false);
    // Jen ťuknutí: tlačítko se pohne, ať je vidět, že se má podržet.
    setNudge(true);
  }
  const isKey = (e: React.KeyboardEvent) => e.key === 'Enter' || e.key === ' ';

  return (
    <button
      type="button"
      className={`hold-btn ${holding ? 'holding' : ''} ${nudge ? 'nudge' : ''} ${className}`}
      style={{ ...style, '--hold-ms': `${HOLD_MS}ms` } as React.CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        pointer.current = true;
        start();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onAnimationEnd={() => setNudge(false)}
      onKeyDown={(e) => {
        if (!isKey(e)) return;
        e.preventDefault();
        if (!e.repeat) start();
      }}
      onKeyUp={(e) => {
        if (!isKey(e)) return;
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        const byPointer = pointer.current;
        pointer.current = false;
        if (!byPointer && e.detail === 0) onConfirm();
      }}
    >
      {children}
    </button>
  );
}
