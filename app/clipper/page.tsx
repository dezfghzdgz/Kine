'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/lib/i18n';
import { editorText } from '@/lib/editor/text';
import { detectDownloadOs, isInDesktopApp } from '@/lib/desktopRelease';

/**
 * Stránka Kine Clipperu: co appka umí, na jednom místě a k vyzkoušení. Nahoře ukázka, kde F8 (nebo
 * klik na klávesu) opravdu "uloží klip", pod ní náznak editoru, u kterého jde vypínat stopy zvuku,
 * a změřený dopad na hru. Vše je nakreslené v CSS / SVG, čísla jsou z vlastního měření
 * (jeden počítač, jedna hra - tak to na stránce i stojí).
 */

/** Křivka zvuku nakreslená z čísel - pokaždé stejná, ať se server a prohlížeč shodnou. */
function wave(seed: number, count: number, quiet: number): number[] {
  let x = seed;
  return Array.from({ length: count }, (_, i) => {
    x = (x * 16807) % 2147483647;
    const burst = Math.sin(i / 7 + seed) > quiet ? 1 : 0.14;
    return Math.max(0.06, Math.min(1, (0.35 + (x / 2147483647) * 0.65) * burst));
  });
}
const LANES = [
  { id: 'game', color: 'rgb(var(--brand-rgb))', bars: wave(11, 96, -0.7) },
  { id: 'mic', color: '#ffb454', bars: wave(37, 96, 0.25) },
  { id: 'chat', color: '#8c9eff', bars: wave(83, 96, 0.4) },
] as const;

/** Změřeno 12/2026: Cyberpunk 2077, 1440p, Radeon RX 7900 XTX, průměr FPS. */
const FPS = [
  { key: 'clpFpsOff', value: 122 },
  { key: 'clpFps30', value: 119 },
  { key: 'clpFps60', value: 112 },
] as const;

export default function ClipperPage() {
  const { t, lang } = useLanguage();
  const te = editorText(lang);
  const [saved, setSaved] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [href, setHref] = useState('/download');
  const [inApp, setInApp] = useState(false);
  const timer = useRef(0);

  const clip = useCallback(() => {
    setPressed(true);
    setSaved((n) => n + 1);
    setShowToast(true);
    window.setTimeout(() => setPressed(false), 140);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShowToast(false), 2400);
  }, []);

  useEffect(() => {
    setInApp(isInDesktopApp());
    // Windows stahuje rovnou; ostatní systémy mají na výběr víc souborů, ty vybere stránka ke stažení.
    if (detectDownloadOs(navigator.userAgent) === 'windows') setHref(`/download/thanks?to=${encodeURIComponent('/download/windows?variant=clipper')}`);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F8' || e.repeat) return;
      e.preventDefault();
      clip();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer.current);
    };
  }, [clip]);

  const laneName = { game: t('clpLaneGame'), mic: t('clpLaneMic'), chat: t('clpLaneChat') };
  const cta = inApp ? null : (
    <a href={href} className="reaction-btn active clp-cta">
      {t('downloadClipperButton')}
    </a>
  );
  const faq = [
    [t('clpFaq1'), t('clpFaq1Text')],
    [t('clpFaq2'), t('clpFaq2Text')],
    [t('clpFaq3'), t('clpFaq3Text')],
    [t('clpFaq4'), t('clpFaq4Text')],
  ];

  return (
    <div className="clp">
      <section className="clp-hero">
        <div>
          <h1>{t('clpTitle')}</h1>
          <p className="clp-lead">{t('clpLead')}</p>
          <div className="clp-actions">
            {cta}
            <Link href="/download" className="clp-link">
              {t('clpOtherSystems')}
            </Link>
          </div>
        </div>
        <div className="clp-demo">
          <div className={`clp-game ${pressed ? 'flash' : ''}`} aria-hidden="true">
            <span className="clp-sun" />
            <span className="clp-ridge back" />
            <span className="clp-ridge" />
            <span className="clp-road" />
            <span className={`clp-toast ${showToast ? 'on' : ''}`}>{t('thanksDemoToast')}</span>
          </div>
          <div className="clp-try">
            <button type="button" className={`clp-key ${pressed ? 'down' : ''}`} onClick={clip}>
              F8
            </button>
            <p aria-live="polite">{saved === 0 ? t('clpTry') : t('clpTrySaved').replace('{count}', String(saved))}</p>
          </div>
        </div>
      </section>

      <section className="clp-block">
        <h2>{t('clpEditTitle')}</h2>
        <p className="clp-lead">{t('clpEditText')}</p>
        <div className="clp-editor">
          <div className="clp-film" aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} style={{ '--i': i } as React.CSSProperties} />
            ))}
          </div>
          {LANES.map((lane) => (
            <div key={lane.id} className={`clp-lane ${off[lane.id] ? 'off' : ''}`} style={{ color: lane.color }}>
              <button type="button" aria-pressed={!off[lane.id]} onClick={() => setOff((o) => ({ ...o, [lane.id]: !o[lane.id] }))}>
                {laneName[lane.id]}
              </button>
              <svg viewBox="0 0 384 40" preserveAspectRatio="none" aria-hidden="true">
                {lane.bars.map((h, i) => (
                  <rect key={i} x={i * 4} y={(20 - h * 18).toFixed(2)} width="2.4" height={(h * 36).toFixed(2)} rx="1" fill="currentColor" />
                ))}
              </svg>
            </div>
          ))}
          <span className="clp-range" aria-hidden="true" />
        </div>
        <ul className="clp-points">
          <li><b>{t('clpPoint1')}</b> {t('clpPoint1Text')}</li>
          <li><b>{t('clpPoint2')}</b> {t('clpPoint2Text')}</li>
          <li><b>{t('clpPoint3')}</b> {t('clpPoint3Text')}</li>
        </ul>
      </section>

      <section className="clp-block clp-split">
        <div>
          <h2>{t('clpFpsTitle')}</h2>
          <p className="clp-lead">{t('clpFpsText')}</p>
        </div>
        <div>
          <dl className="clp-fps">
            {FPS.map((row) => (
              <div key={row.key}>
                <dt>{t(row.key)}</dt>
                <dd>
                  <span style={{ width: `${(row.value / 122) * 100}%` }} />
                  <b>{row.value} FPS</b>
                </dd>
              </div>
            ))}
          </dl>
          <p className="clp-note">{t('clpFpsNote')}</p>
        </div>
      </section>

      <section className="clp-block clp-split">
        <h2>{te('clpTitle')}</h2>
        <div>
          <p className="clp-lead">{te('clpText')}</p>
          <Link href="/editor" className="reaction-btn active clp-cta">{te('clpOpen')}</Link>
        </div>
      </section>

      <section className="clp-block clp-split">
        <h2>{t('clpFaqTitle')}</h2>
        <div>
          {faq.map(([q, a]) => (
            <details key={q} className="clp-faq">
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      {!inApp && (
        <section className="clp-end">
          <h2>{t('clpEndTitle')}</h2>
          {cta}
          <p className="clp-note">{t('clpEndNote')}</p>
        </section>
      )}
    </div>
  );
}
