'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLanguage } from '@/lib/i18n';

/**
 * "Díky za stažení": kam vede tlačítko Stáhnout na /download. Stažení se tu spustí samo
 * (odkaz na /download/windows|mac|linux, který přesměruje na instalátor) a stránka mezitím
 * řekne, co dál - otevřít instalátor, projít nastavení, pustit hru a zmáčknout F8.
 *
 * `to` smí být jen naše cesta ke stažení (nic jiného se nikdy neotevře).
 */
const SAFE_TO = /^\/download\/(windows|mac|linux)(\?[a-z0-9=&-]{0,60})?$/;

function ThanksInner() {
  const { t } = useLanguage();
  const raw = useSearchParams().get('to') ?? '';
  const to = SAFE_TO.test(raw) ? raw : '/download/windows';
  const windows = to.startsWith('/download/windows');
  const [started, setStarted] = useState(false);

  useEffect(() => {
    // Chvilka, ať je stránka vidět dřív, než prohlížeč ukáže stahování.
    const timer = window.setTimeout(() => {
      setStarted(true);
      window.location.href = to;
    }, 700);
    return () => window.clearTimeout(timer);
  }, [to]);

  const steps = [
    { title: t('thanksStep1'), text: started ? t('thanksStep1Text') : t('thanksStep1Wait'), done: started },
    { title: t('thanksStep2'), text: windows ? `${t('thanksStep2Text')} ${t('thanksWinNote')}` : t('thanksStep2Text'), done: false },
    { title: t('thanksStep3'), text: t('thanksStep3Text'), done: false },
    { title: t('thanksStep4'), text: t('thanksStep4Text'), done: false },
  ];

  return (
    <div className="th-page">
      <div className="th-main">
        <h1 className="th-title">{t('thanksTitle')}</h1>
        <p className="th-sub">{t('thanksSub')}</p>
        <ol className="th-steps">
          {steps.map((s, i) => (
            <li key={s.title} className={`th-step ${s.done ? 'done' : ''}`}>
              <span className="th-num" aria-hidden="true">
                {s.done ? (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <div>
                <p className="th-step-title">{s.title}</p>
                <p className="th-step-text">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="th-retry">
          {t('thanksRetry')}{' '}
          <a href={to} className="reaction-btn th-retry-btn">
            {t('thanksRetryButton')}
          </a>{' '}
          <Link href="/download">{t('thanksBack')}</Link>
        </p>
      </div>
      {/* Ukázka toho, co appka dělá: klávesa F8 a okénko "Klip uložen" (jen kresba v CSS, žádné video). */}
      <div className="th-demo" aria-hidden="true">
        <div className="th-screen">
          <div className="th-glow" />
          <div className="th-key">F8</div>
          <div className="th-toast">
            <span className="th-dot" />
            {t('thanksDemoToast')}
          </div>
          <div className="th-bar">
            <span />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DownloadThanksPage() {
  return (
    <Suspense fallback={null}>
      <ThanksInner />
    </Suspense>
  );
}
