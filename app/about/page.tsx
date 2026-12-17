'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useLanguage } from '@/lib/i18n';
import { DESKTOP_APP_NAMES } from '@/lib/desktopRelease';
import { PAYMENTS_ENABLED } from '@/lib/payments';

/**
 * O Kine - veřejná stránka pro kohokoli (i bez přihlášení): co Kine je,
 * co děláme a naše appky - Kine na webu, Kine do PC a Kine Clipper.
 * Odkaz je v menu (O Kine), v nabídce profilu a na stránce Stáhnout.
 *
 * Od 0169 je to "zážitková" stránka pro nově příchozí: mění se, jak člověk
 * sjíždí dolů (úvod s letícími kartami videí, připíchnutý příběh ve čtyřech
 * kapitolách, text, který se rozsvěcí, ukázka klipování na F9, kterou si jde
 * vyzkoušet, a výběr barvy, který přebarví celou stránku). Všechno je
 * nakreslené v CSS / na plátně - žádné obrázky ani videa ke stažení, žádná
 * vymyšlená čísla. Kdo má v systému omezené animace, dostane klidnou verzi.
 */

function Icon({ name }: { name: 'video' | 'live' | 'fair' | 'earn' | 'safe' | 'look' }) {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'video':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M10 9.5v5l4.5-2.5z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'live':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2" />
          <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 18.7a9.5 9.5 0 0 1 0-13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4" />
        </svg>
      );
    case 'fair':
      return (
        <svg {...common}>
          <path d="M12 4v16M5 8h14M7 8l-3 6a3 3 0 0 0 6 0zM17 8l-3 6a3 3 0 0 0 6 0z" />
        </svg>
      );
    case 'earn':
      return (
        <svg {...common}>
          <path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z" />
        </svg>
      );
    case 'safe':
      return (
        <svg {...common}>
          <path d="M12 3l8 4v5c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V7z" />
          <path d="M8.5 12l2.5 2.5 4.5-5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 3.5v17M3.5 12h17" opacity="0.5" />
          <circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none" opacity="0.5" />
        </svg>
      );
  }
}

function AppMark({ kind }: { kind: 'web' | 'full' | 'clipper' }) {
  return (
    <svg className="about-app-mark" width="52" height="52" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#0a0a0b" />
      <rect width="64" height="64" rx="14" fill="var(--brand)" fillOpacity="0.16" />
      {kind === 'clipper' ? (
        <>
          <path d="M19.5 17 H13 V47 H19.5" fill="none" stroke="var(--brand)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M44.5 17 H51 V47 H44.5" fill="none" stroke="var(--brand)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M26.5 23 L42.5 32 L26.5 41 Z" fill="var(--brand)" />
        </>
      ) : kind === 'full' ? (
        <>
          <rect x="12" y="15" width="40" height="27" rx="4" fill="none" stroke="var(--brand)" strokeWidth="3" />
          <path d="M26 21.5 L38 28.5 L26 35.5 Z" fill="var(--brand)" />
          <path d="M24 49h16M32 42v7" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <path d="M24 18 L46 32 L24 46 Z" fill="var(--brand)" />
      )}
    </svg>
  );
}

const COLORS: { name: string; hex: string; rgb: string }[] = [
  { name: 'teal', hex: '#00c9a7', rgb: '0, 201, 167' },
  { name: 'violet', hex: '#8b5cf6', rgb: '139, 92, 246' },
  { name: 'pink', hex: '#ff4d8d', rgb: '255, 77, 141' },
  { name: 'orange', hex: '#ff8a1f', rgb: '255, 138, 31' },
  { name: 'blue', hex: '#3b9dff', rgb: '59, 157, 255' },
  { name: 'lime', hex: '#a3e635', rgb: '163, 230, 53' },
];

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Nejbližší předek, který se posouvá (obsah appky), jinak okno. */
function scrollParent(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return window;
}

/** Úvod: karty videí letí z dálky k divákovi; myš posouvá střed. */
function HeroCanvas({ rgb, calm }: { rgb: string; calm: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const rgbRef = useRef(rgb);
  rgbRef.current = rgb;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let running = true;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    type Card = { x: number; y: number; z: number; tall: boolean; hue: number };
    const spawn = (z: number): Card => ({ x: (Math.random() - 0.5) * 2.6, y: (Math.random() - 0.5) * 1.8, z, tall: Math.random() < 0.3, hue: Math.random() });
    const cards: Card[] = Array.from({ length: 46 }, (_, i) => spawn(0.08 + (i / 46) * 0.92));
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const draw = (move: boolean) => {
      ctx.clearRect(0, 0, w, h);
      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;
      const cx = w / 2 + mouse.x * w * 0.08;
      const cy = h / 2 + mouse.y * h * 0.08;
      cards.sort((a, b) => b.z - a.z);
      for (const c of cards) {
        if (move) c.z -= 0.0022;
        if (c.z <= 0.03) Object.assign(c, spawn(1));
        const k = 1 / c.z;
        const cw = (c.tall ? 0.05 : 0.11) * w * k * 0.32;
        const ch = c.tall ? cw * 1.78 : cw * 0.5625;
        const x = cx + c.x * w * 0.3 * k - cw / 2;
        const y = cy + c.y * h * 0.3 * k - ch / 2;
        if (x > w || y > h || x + cw < 0 || y + ch < 0) continue;
        const near = clamp01(1 - c.z);
        const alpha = clamp01(near * 1.4) * clamp01(c.z * 9) * 0.9;
        const r = Math.min(cw, ch) * 0.14;
        ctx.beginPath();
        ctx.roundRect(x, y, cw, ch, r);
        ctx.fillStyle = `rgba(${rgbRef.current}, ${(0.05 + c.hue * 0.12) * alpha})`;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${rgbRef.current}, ${0.5 * alpha})`;
        ctx.stroke();
        if (cw > 26) {
          // trojúhelník "přehrát" uprostřed karty
          const s = Math.min(cw, ch) * 0.16;
          ctx.beginPath();
          ctx.moveTo(x + cw / 2 - s * 0.7, y + ch / 2 - s);
          ctx.lineTo(x + cw / 2 + s, y + ch / 2);
          ctx.lineTo(x + cw / 2 - s * 0.7, y + ch / 2 + s);
          ctx.closePath();
          ctx.fillStyle = `rgba(255, 255, 255, ${0.5 * alpha})`;
          ctx.fill();
        }
      }
    };
    const loop = () => {
      if (!running) return;
      draw(true);
      raf = requestAnimationFrame(loop);
    };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.tx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
      mouse.ty = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2;
    };
    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (calm) draw(false);
    });
    ro.observe(canvas);
    // Mimo obrazovku se nekreslí (šetří baterii a výkon).
    const io = new IntersectionObserver(([entry]) => {
      const visible = entry.isIntersecting;
      if (visible && !running && !calm) {
        running = true;
        loop();
      } else if (!visible) {
        running = false;
        cancelAnimationFrame(raf);
      }
    });
    io.observe(canvas);
    window.addEventListener('pointermove', onMove, { passive: true });
    if (calm) {
      running = false;
      draw(false);
    } else loop();
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
    };
  }, [calm]);
  return <canvas ref={ref} className="ab-hero-canvas" aria-hidden="true" />;
}

/** Ukázka klipování: terče létají, klik je sestřelí, F9 / tlačítko "uloží klip" na poličku. */
function ClipDemo({ rgb, calm, labels }: { rgb: string; calm: boolean; labels: { button: string; saved: string; shelf: string; empty: string; hits: string } }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rgbRef = useRef(rgb);
  rgbRef.current = rgb;
  const [clips, setClips] = useState<{ id: number; src: string; hits: number }[]>([]);
  const [flash, setFlash] = useState(0);
  const [hits, setHits] = useState(0);
  const hitsRef = useRef(0);
  const visibleRef = useRef(false);
  const nextId = useRef(1);

  const save = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let src = '';
    try {
      src = canvas.toDataURL('image/jpeg', 0.7);
    } catch {
      src = '';
    }
    setClips((list) => [{ id: nextId.current++, src, hits: hitsRef.current }, ...list].slice(0, 4));
    setFlash((n) => n + 1);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let running = false;
    type Target = { x: number; y: number; vx: number; vy: number; r: number };
    type Spark = { x: number; y: number; vx: number; vy: number; life: number };
    const targets: Target[] = [];
    const sparks: Spark[] = [];
    const aim = { x: -100, y: -100 };
    const addTarget = () => targets.push({ x: 0.15 + Math.random() * 0.7, y: 0.2 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.004, vy: (Math.random() - 0.5) * 0.004, r: 0.035 + Math.random() * 0.02 });
    for (let i = 0; i < 5; i++) addTarget();
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const draw = (move: boolean) => {
      const c = rgbRef.current;
      ctx.fillStyle = '#08080b';
      ctx.fillRect(0, 0, w, h);
      // podlaha v perspektivě
      ctx.strokeStyle = `rgba(${c}, 0.16)`;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 12; i++) {
        const x = (i / 12) * w;
        ctx.beginPath();
        ctx.moveTo(w / 2 + (x - w / 2) * 0.15, h * 0.55);
        ctx.lineTo(w / 2 + (x - w / 2) * 2.2, h);
        ctx.stroke();
      }
      for (let i = 0; i < 6; i++) {
        const y = h * 0.55 + Math.pow(i / 6, 1.8) * h * 0.45;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (const t of targets) {
        if (move) {
          t.x += t.vx;
          t.y += t.vy;
          if (t.x < 0.08 || t.x > 0.92) t.vx *= -1;
          if (t.y < 0.12 || t.y > 0.8) t.vy *= -1;
        }
        const R = t.r * Math.min(w, h) * 1.6;
        for (let ring = 3; ring >= 1; ring--) {
          ctx.beginPath();
          ctx.arc(t.x * w, t.y * h, (R * ring) / 3, 0, Math.PI * 2);
          ctx.fillStyle = ring % 2 ? `rgba(${c}, 0.9)` : '#101014';
          ctx.fill();
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.25;
        s.life -= 0.03;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(${c}, ${s.life})`;
        ctx.fillRect(s.x, s.y, 3, 3);
      }
      // zaměřovač
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(aim.x - 10, aim.y);
      ctx.lineTo(aim.x - 3, aim.y);
      ctx.moveTo(aim.x + 3, aim.y);
      ctx.lineTo(aim.x + 10, aim.y);
      ctx.moveTo(aim.x, aim.y - 10);
      ctx.lineTo(aim.x, aim.y - 3);
      ctx.moveTo(aim.x, aim.y + 3);
      ctx.lineTo(aim.x, aim.y + 10);
      ctx.stroke();
    };
    const loop = () => {
      if (!running) return;
      draw(true);
      raf = requestAnimationFrame(loop);
    };
    const point = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => {
      const p = point(e);
      aim.x = p.x;
      aim.y = p.y;
      if (!running) draw(false);
    };
    const onDown = (e: PointerEvent) => {
      const p = point(e);
      aim.x = p.x;
      aim.y = p.y;
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        const R = t.r * Math.min(w, h) * 1.6;
        if (Math.hypot(t.x * w - p.x, t.y * h - p.y) <= R) {
          targets.splice(i, 1);
          for (let k = 0; k < 18; k++) sparks.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 9, vy: (Math.random() - 0.7) * 9, life: 1 });
          hitsRef.current += 1;
          setHits(hitsRef.current);
          setTimeout(addTarget, 500);
          break;
        }
      }
      if (!running) draw(false);
    };
    resize();
    draw(false);
    const ro = new ResizeObserver(() => {
      resize();
      draw(false);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visibleRef.current = entry.isIntersecting;
      if (entry.isIntersecting && !running && !calm) {
        running = true;
        loop();
      } else if (!entry.isIntersecting) {
        running = false;
        cancelAnimationFrame(raf);
      }
    }, { threshold: 0.35 });
    io.observe(canvas);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onDown);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
    };
  }, [calm]);

  // F9 funguje, jen když je ukázka vidět (jinde na stránce klávesu nebereme).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F9' || !visibleRef.current) return;
      e.preventDefault();
      save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  return (
    <div className="ab-demo">
      <div className="ab-demo-screen">
        <canvas ref={canvasRef} className="ab-demo-canvas" />
        <span className="ab-demo-rec" aria-hidden="true">
          <i /> REC
        </span>
        <span className="ab-demo-hits" aria-live="polite">
          {labels.hits}: {hits}
        </span>
        <span className="ab-demo-buffer" aria-hidden="true">
          <i />
        </span>
        {flash > 0 && <span key={flash} className="ab-demo-flash" aria-hidden="true" />}
        {flash > 0 && (
          <span key={`t${flash}`} className="ab-demo-toast" role="status">
            ✓ {labels.saved}
          </span>
        )}
      </div>
      <div className="ab-demo-side">
        <button type="button" className="ab-key" onClick={save} aria-label={labels.button}>
          <kbd>F9</kbd>
          <span>{labels.button}</span>
        </button>
        <p className="ab-demo-shelf-title">{labels.shelf}</p>
        <div className="ab-demo-shelf">
          {clips.length === 0 ? (
            <p className="ab-demo-empty">{labels.empty}</p>
          ) : (
            clips.map((c) => (
              <div key={c.id} className="ab-demo-clip">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.src ? <img src={c.src} alt="" /> : <span />}
                <b>0:15</b>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function AboutPage() {
  const { t } = useLanguage();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const storyRef = useRef<HTMLElement | null>(null);
  const wordsRef = useRef<HTMLParagraphElement | null>(null);
  const [chapter, setChapter] = useState(0);
  const [color, setColor] = useState<(typeof COLORS)[number] | null>(null);
  const [calm, setCalm] = useState(false);
  const [brandRgb, setBrandRgb] = useState('0, 201, 167');

  const features: { icon: Parameters<typeof Icon>[0]['name']; title: string; text: string }[] = [
    { icon: 'video', title: t('aboutFeatVideoTitle'), text: t('aboutFeatVideoText') },
    { icon: 'live', title: t('aboutFeatLiveTitle'), text: t('aboutFeatLiveText') },
    { icon: 'fair', title: t('aboutFeatFairTitle'), text: t('aboutFeatFairText') },
    { icon: 'earn', title: t('aboutFeatEarnTitle'), text: t('aboutFeatEarnText') },
    { icon: 'safe', title: t('aboutFeatSafeTitle'), text: t('aboutFeatSafeText') },
    { icon: 'look', title: t('aboutFeatLookTitle'), text: t('aboutFeatLookText') },
  ];
  const chapters = [
    { kicker: t('aboutCh1Kicker'), title: t('aboutCh1Title'), text: t('aboutCh1Text') },
    { kicker: t('aboutCh2Kicker'), title: t('aboutCh2Title'), text: t('aboutCh2Text') },
    { kicker: t('aboutCh3Kicker'), title: t('aboutCh3Title'), text: t('aboutCh3Text') },
    { kicker: t('aboutCh4Kicker'), title: t('aboutCh4Title'), text: t('aboutCh4Text') },
  ];
  const manifesto = t('aboutManifesto').split(/\s+/).filter(Boolean);

  // Barva značky, jak ji má divák nastavenou (plátna ji potřebují jako čísla).
  useEffect(() => {
    setCalm(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const rgb = getComputedStyle(document.documentElement).getPropertyValue('--brand-rgb').trim();
    if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(rgb)) setBrandRgb(rgb);
  }, []);

  // Posun stránky řídí úvod, kapitoly příběhu a rozsvěcení textu; prvky s data-reveal najedou, když jsou vidět.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scroller = scrollParent(root);
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      const hero = root.querySelector<HTMLElement>('.ab-hero');
      if (hero) {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty('--hp', clamp01(-r.top / Math.max(1, r.height * 0.8)).toFixed(3));
      }
      const story = storyRef.current;
      if (story) {
        const r = story.getBoundingClientRect();
        const p = clamp01(-r.top / Math.max(1, r.height - vh));
        story.style.setProperty('--sp', p.toFixed(3));
        setChapter(Math.min(3, Math.floor(p * 4)));
      }
      const words = wordsRef.current;
      if (words) {
        const r = words.getBoundingClientRect();
        const p = clamp01((vh * 0.85 - r.top) / Math.max(1, vh * 0.55 + r.height));
        const list = words.children;
        const lit = Math.round(p * list.length);
        for (let i = 0; i < list.length; i++) list[i].classList.toggle('lit', i < lit);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) e.target.classList.add('in');
      },
      { threshold: 0.08 }
    );
    root.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, []);

  // Karta se naklání za myší a svítí tam, kde myš je.
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    if (calm) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(1, r.width);
    const y = (e.clientY - r.top) / Math.max(1, r.height);
    el.style.setProperty('--rx', `${((0.5 - y) * 10).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((x - 0.5) * 12).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  };
  const untilt = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty('--rx', '0deg');
    e.currentTarget.style.setProperty('--ry', '0deg');
  };

  const rgb = color?.rgb ?? brandRgb;
  const style = (color ? { '--brand': color.hex, '--brand-rgb': color.rgb, '--brand-soft': `rgba(${color.rgb}, 0.16)` } : {}) as CSSProperties;

  return (
    <div className={`about-page ab${calm ? ' ab-calm' : ''}`} ref={rootRef} style={style}>
      <section className="ab-hero">
        <HeroCanvas rgb={rgb} calm={calm} />
        <span className="ab-hero-vignette" aria-hidden="true" />
        <div className="ab-hero-inner">
          <p className="about-kicker">{t('aboutKicker')}</p>
          <h1>{t('aboutTitle')}</h1>
          <p className="about-tagline">{t('aboutTagline')}</p>
          <div className="about-cta">
            <Link href="/" className="streams-btn primary about-cta-main">
              {t('aboutStartWatching')}
            </Link>
            <Link href="/download" className="streams-btn">
              {t('aboutGetApps')}
            </Link>
          </div>
        </div>
        <span className="ab-scroll-hint" aria-hidden="true">
          {t('aboutScrollHint')}
          <i />
        </span>
      </section>

      <section className="ab-story" ref={storyRef} data-chapter={chapter}>
        <div className="ab-story-pin">
          <div className="ab-story-text">
            {chapters.map((c, i) => (
              <div key={c.kicker} className={`ab-chapter${i === chapter ? ' on' : ''}`} aria-hidden={i !== chapter}>
                <p className="ab-chapter-kicker">
                  <b>0{i + 1}</b> {c.kicker}
                </p>
                <h2>{c.title}</h2>
                <p>{c.text}</p>
              </div>
            ))}
            <div className="ab-story-dots" aria-hidden="true">
              {chapters.map((c, i) => (
                <i key={c.kicker} className={i === chapter ? 'on' : ''} />
              ))}
            </div>
          </div>
          <div className="ab-stage" aria-hidden="true">
            <span className="ab-stage-glow" />
            <div className="ab-screen">
              <span className="ab-screen-scene" />
              <span className="ab-screen-play" />
              <span className="ab-screen-bar">
                <i />
              </span>
              <span className="ab-screen-live">LIVE</span>
              <span className="ab-screen-heart">♥</span>
              <span className="ab-screen-heart two">♥</span>
              <span className="ab-screen-heart three">♥</span>
              <span className="ab-screen-cross" />
              <span className="ab-screen-flash" />
              <span className="ab-screen-toast">✓ {t('aboutTrySaved')}</span>
            </div>
            <div className="ab-thumbs">
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="ab-chat">
              <span>gg 🔥</span>
              <span>😂😂</span>
              <span className="tip">💛 wow</span>
              <span>let&apos;s gooo</span>
            </div>
            <span className="ab-keycap">F9</span>
          </div>
        </div>
      </section>

      <section className="ab-manifesto">
        <p ref={wordsRef}>
          {manifesto.map((w, i) => (
            <span key={`${w}-${i}`}>{w} </span>
          ))}
        </p>
      </section>

      <section className="ab-section ab-try" data-reveal>
        <p className="ab-eyebrow">{t('aboutTryKicker')}</p>
        <h2>{t('aboutTryTitle')}</h2>
        <p className="about-lead">{t('aboutTryText')}</p>
        <ClipDemo rgb={rgb} calm={calm} labels={{ button: t('aboutTryButton'), saved: t('aboutTrySaved'), shelf: t('aboutTryShelf'), empty: t('aboutTryEmpty'), hits: t('aboutTryHits') }} />
      </section>

      <section className="ab-section ab-color" data-reveal>
        <h2>{t('aboutColorTitle')}</h2>
        <p className="about-lead">{t('aboutColorText')}</p>
        <div className="ab-swatches" role="group" aria-label={t('aboutColorTitle')}>
          {COLORS.map((c) => (
            <button key={c.name} type="button" className={`ab-swatch${color?.name === c.name ? ' on' : ''}`} style={{ '--sw': c.hex } as CSSProperties} aria-label={c.name} aria-pressed={color?.name === c.name} onClick={() => setColor(color?.name === c.name ? null : c)} />
          ))}
        </div>
      </section>

      <section className="ab-section">
        <h2 data-reveal>{t('aboutDoTitle')}</h2>
        <div className="about-features ab-features">
          {features.map((f, i) => (
            <div key={f.title} className="about-feature panel ab-tilt" data-reveal style={{ '--d': `${i * 70}ms` } as CSSProperties} onPointerMove={tilt} onPointerLeave={untilt}>
              <span className="about-feature-icon">
                <Icon name={f.icon} />
              </span>
              <p className="about-feature-title">{f.title}</p>
              <p className="about-feature-text">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="ab-section">
        <h2 data-reveal>{t('aboutAppsTitle')}</h2>
        <div className="about-apps">
          <div className="about-app panel" data-reveal style={{ '--d': '0ms' } as CSSProperties}>
            <AppMark kind="web" />
            <p className="about-app-name">Kine</p>
            <p className="about-app-kind">{t('aboutWebKind')}</p>
            <p className="about-app-text">{t('aboutWebText')}</p>
            <Link href="/" className="streams-btn">
              {t('aboutWebButton')}
            </Link>
          </div>
          <div className="about-app panel primary" data-reveal style={{ '--d': '90ms' } as CSSProperties}>
            <AppMark kind="full" />
            <p className="about-app-name">{t('downloadFullTitle')}</p>
            <p className="about-app-kind">{t('aboutPcKind')}</p>
            <p className="about-app-text">{t('aboutFullText')}</p>
            <a href="/download/windows" className="streams-btn primary">
              {t('downloadFullButton')}
            </a>
          </div>
          <div className="about-app panel" data-reveal style={{ '--d': '180ms' } as CSSProperties}>
            <AppMark kind="clipper" />
            <p className="about-app-name">{DESKTOP_APP_NAMES.clipper}</p>
            <p className="about-app-kind">{t('aboutPcKind')}</p>
            <p className="about-app-text">{t('aboutClipperText')}</p>
            <a href="/download/windows?variant=clipper" className="streams-btn">
              {t('aboutClipperButton')}
            </a>
          </div>
        </div>
        <p className="about-note">
          {t('aboutAppsNote')} <Link href="/download">{t('aboutAppsMore')} →</Link>
        </p>
      </section>

      <section className="ab-end" data-reveal>
        <span className="ab-end-glow" aria-hidden="true" />
        <h2>{t('aboutEndTitle')}</h2>
        <div className="about-cta">
          <Link href="/" className="streams-btn primary about-cta-main">
            {t('aboutStartWatching')}
          </Link>
          <Link href="/download" className="streams-btn">
            {t('aboutGetApps')}
          </Link>
        </div>
      </section>

      <section className="about-section about-beta panel" data-reveal>
        <h2>{t('aboutBetaTitle')}</h2>
        <p>{t('aboutBetaText')}</p>
        <div className="about-links">
          <a href="mailto:kinesupport@gmail.com" className="streams-btn">
            ✉ {t('aboutContact')}
          </a>
          {PAYMENTS_ENABLED && (
            <Link href="/donate" className="streams-btn">
              💛 {t('aboutSupportKine')}
            </Link>
          )}
          <Link href="/plus" className="streams-btn">
            ✦ Kine Plus
          </Link>
        </div>
        <p className="about-legal">
          <Link href="/rules">{t('rulesLink')}</Link> · <Link href="/terms">{t('termsLink')}</Link> · <Link href="/privacy">{t('privacyLink')}</Link> ·{' '}
          <Link href="/copyright">{t('copyrightLink')}</Link> · <Link href="/supporters">{t('fansLink')}</Link>
        </p>
      </section>
    </div>
  );
}
