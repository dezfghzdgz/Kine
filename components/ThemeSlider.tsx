'use client';

import { useRef, useState } from 'react';

type Theme = 'dark' | 'gray' | 'light';
const POSITIONS: Theme[] = ['dark', 'gray', 'light'];
const TRACK_WIDTH = 72;
const KNOB_SIZE = 18;
const MAX_LEFT = TRACK_WIDTH - KNOB_SIZE - 4; // padding 2px each side

function themeToLeft(theme: Theme) {
  const index = POSITIONS.indexOf(theme);
  return (index / (POSITIONS.length - 1)) * MAX_LEFT + 2;
}

function leftToTheme(left: number): Theme {
  const ratio = (left - 2) / MAX_LEFT;
  const index = Math.round(ratio * (POSITIONS.length - 1));
  return POSITIONS[Math.min(Math.max(index, 0), POSITIONS.length - 1)];
}

/**
 * Přepínač motivu (tmavý / střední / světlý) v nabídce profilu.
 *
 * Dřív měla dráha přechod z černé do bílé, takže pravý konec svítil bíle a
 * působilo to lacině ("bílá vpravo"). Teď je dráha jednolitá a na koncích jsou
 * malý měsíc a sluníčko - čím víc doprava, tím světlejší motiv. Puntík je vidět
 * na tmavém i světlém.
 */
export default function ThemeSlider({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (t: Theme) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragLeft, setDragLeft] = useState<number | null>(null);

  const currentLeft = dragLeft !== null ? dragLeft : themeToLeft(theme);

  function updateFromClientX(clientX: number) {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    let left = clientX - rect.left - KNOB_SIZE / 2;
    left = Math.min(Math.max(left, 2), MAX_LEFT + 2);
    setDragLeft(left);
  }

  function handlePointerDown(e: React.PointerEvent) {
    setDragging(true);
    (e.target as Element).setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  }

  function handlePointerUp() {
    if (dragLeft !== null) {
      const nextTheme = leftToTheme(dragLeft);
      onChange(nextTheme);
    }
    setDragging(false);
    setDragLeft(null);
  }

  // Klávesnicí: šipky posouvají o stupeň (dráha je ovládací prvek "slider").
  function handleKeyDown(e: React.KeyboardEvent) {
    const index = POSITIONS.indexOf(theme);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (index > 0) onChange(POSITIONS[index - 1]);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (index < POSITIONS.length - 1) onChange(POSITIONS[index + 1]);
    }
  }

  return (
    <div
      ref={trackRef}
      className="theme-slider-track"
      role="slider"
      tabIndex={0}
      aria-valuemin={0}
      aria-valuemax={POSITIONS.length - 1}
      aria-valuenow={POSITIONS.indexOf(theme)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => dragging && handlePointerUp()}
      onKeyDown={handleKeyDown}
    >
      <svg className="theme-slider-end left" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
      <svg className="theme-slider-end right" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" />
        <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
      </svg>
      <div className="theme-slider-knob" style={{ left: currentLeft }} />
    </div>
  );
}
