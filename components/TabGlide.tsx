'use client';

import { useEffect } from 'react';

/**
 * Záložky: podtržení (nebo podbarvení) po kliknutí doklouže ze staré záložky na novou.
 *
 * Jedno místo pro celý web - stránky o tom nevědí. Před kliknutím se zapamatuje, kde je vybraná
 * záložka, a po překreslení se na chvilku přidá proužek, který přejede na novou. Jindy záložky
 * vypadají přesně jako bez toho, takže se nic nerozbije při změně velikosti okna.
 */
const GROUPS = '.tab-row, .dl-os';
const ACTIVE = '.active';

export default function TabGlide() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target.closest('button') : null;
      const group = target?.closest<HTMLElement>(GROUPS);
      if (!target || !group || typeof group.animate !== 'function') return;
      if (document.documentElement.dataset.calm === '1' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const old = group.querySelector<HTMLElement>(ACTIVE);
      if (!old || old === target) return;
      const from = { x: old.offsetLeft, y: old.offsetTop, w: old.offsetWidth, h: old.offsetHeight };
      // React překreslí po obsluze kliknutí - další snímek už má novou vybranou záložku.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const now = group.isConnected ? group.querySelector<HTMLElement>(ACTIVE) : null;
        if (!now || now === old) return;
        group.querySelector(':scope > .glide-pill')?.remove();
        const pill = document.createElement('i');
        pill.className = 'glide-pill';
        pill.setAttribute('aria-hidden', 'true');
        group.append(pill);
        group.classList.add('gliding');
        const frame = (r: typeof from) => ({ transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.w}px`, height: `${r.h}px` });
        const done = () => {
          pill.remove();
          if (!group.querySelector(':scope > .glide-pill')) group.classList.remove('gliding');
        };
        const run = pill.animate([frame(from), frame({ x: now.offsetLeft, y: now.offsetTop, w: now.offsetWidth, h: now.offsetHeight })], { duration: 220, easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)' });
        run.onfinish = done;
        run.oncancel = done;
      }));
    };
    // Zachytit dřív než React - ten by vybranou záložku mezitím přepnul.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  return null;
}
