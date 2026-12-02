'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/lib/i18n';
import UiIcon from './UiIcon';
import {
  SPONSOR_SKIP_EVENT,
  formatClock,
  readSponsorSkipPref,
  segmentAction,
  segmentAt,
  skipTarget,
  type SegmentAction,
  type SponsorSkipPref,
  type VideoSegment,
} from '@/lib/videoSegments';

/**
 * Úseky ve videu (lib/videoSegments.ts) přes přehrávač:
 *  - na začátku videa s placenou propagací upozornění pro všechny,
 *  - v úseku placené propagace štítek „Placená propagace“; Kine Plus
 *    tlačítko „Přeskočit“, nebo se přeskočí samo (Nastavení -> Přehrávání)
 *    s možností „Vrátit“,
 *  - v úvodu „Přeskočit úvod“ pro všechny.
 * Úsek, který divák vrátil (chce ho vidět), se znovu nepřeskakuje.
 */
export default function SegmentSkip({
  segments,
  player,
  kinePlus,
  paidPromotion,
  upsell,
  hidden = false,
}: {
  segments: VideoSegment[];
  player: any;
  /** Kine Plus (null = ještě se načítá - do té doby se nic nepřeskakuje samo). */
  kinePlus: boolean | null;
  /** Tvůrce označil, že video obsahuje placenou propagaci. */
  paidPromotion: boolean;
  /** Nabídnout Kine Plus u štítku (placení běží). */
  upsell: boolean;
  /** Konec videa / mini přehrávač - nic neukazovat. */
  hidden?: boolean;
}) {
  const { t } = useLanguage();
  const [pref, setPref] = useState<SponsorSkipPref>('button');
  const [active, setActive] = useState<{ seg: VideoSegment; action: SegmentAction } | null>(null);
  const [atStart, setAtStart] = useState(true);
  const [notice, setNotice] = useState<{ from: number; key: string } | null>(null);
  const dismissedRef = useRef(new Set<string>());
  const autoSkippedRef = useRef(new Set<string>());
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPref(readSponsorSkipPref());
    const onPref = (e: Event) => setPref(((e as CustomEvent).detail as SponsorSkipPref) ?? readSponsorSkipPref());
    window.addEventListener(SPONSOR_SKIP_EVENT, onPref);
    return () => window.removeEventListener(SPONSOR_SKIP_EVENT, onPref);
  }, []);

  // Nové video = nic přeskočeného ani vráceného.
  useEffect(() => {
    dismissedRef.current = new Set();
    autoSkippedRef.current = new Set();
    setNotice(null);
  }, [segments]);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  useEffect(() => {
    if (!player) return;
    const tick = () => {
      const now = Number(player.currentTime ?? 0);
      setAtStart(now < 8);
      const seg = segments.length ? segmentAt(segments, now) : null;
      const key = seg ? `${seg.kind}:${seg.start}` : '';
      let action = segmentAction(seg, { kinePlus: kinePlus === true, pref, dismissed: !!seg && dismissedRef.current.has(key) });
      // Automatika přeskočí úsek jednou - kdo se do něj sám vrátí (posuvníkem), chce ho vidět: jen tlačítko.
      if (action === 'auto' && autoSkippedRef.current.has(key)) action = 'button';
      if (action === 'auto' && seg) {
        autoSkippedRef.current.add(key);
        try {
          player.currentTime = skipTarget(segments, seg);
        } catch {
          // přehrávač ještě není připravený - zkusí se při dalším tiku
          autoSkippedRef.current.delete(key);
          return;
        }
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        setNotice({ from: seg.start, key });
        noticeTimer.current = setTimeout(() => setNotice(null), 6000);
        setActive(null);
        return;
      }
      setActive((prev) => {
        if (!seg || action === 'none') return prev ? null : prev;
        if (prev && prev.seg === seg && prev.action === action) return prev;
        return { seg, action };
      });
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [player, segments, kinePlus, pref]);

  if (hidden) return null;

  function skip(seg: VideoSegment) {
    try {
      player.currentTime = skipTarget(segments, seg);
    } catch {
      // nic - tlačítko zůstane
    }
  }

  function undo() {
    if (!notice) return;
    dismissedRef.current.add(notice.key);
    try {
      player.currentTime = notice.from;
    } catch {
      // nic
    }
    setNotice(null);
  }

  const sponsorLabel = active && active.seg.kind === 'sponsor';
  // Upozornění na začátku i během úvodu (tlačítko úvodu je vpravo dole, štítek vlevo nahoře).
  const showDisclosure = paidPromotion && atStart && !sponsorLabel && !notice;

  return (
    <>
      {(showDisclosure || sponsorLabel) && (
        <div className="player-promo-label" role="note">
          <UiIcon name="megaphone" size={15} />
          <span>{sponsorLabel ? t('promoSegmentLabel').replace('{time}', formatClock(active!.seg.end)) : t('paidPromotionNote')}</span>
          {sponsorLabel && active!.action === 'label' && upsell && kinePlus === false && (
            <Link href="/plus" className="player-promo-upsell" onClick={(e) => e.stopPropagation()}>
              {t('promoSkipWithPlus')}
            </Link>
          )}
        </div>
      )}
      {active && active.action === 'button' && (
        <button
          type="button"
          className="player-skip-btn"
          onClick={(e) => {
            e.stopPropagation();
            skip(active.seg);
          }}
        >
          <span>{active.seg.kind === 'intro' ? t('skipIntro') : t('skipPaidPromotion')}</span>
          <UiIcon name="skip" size={16} />
        </button>
      )}
      {notice && (
        <div className="player-skip-notice" role="status">
          <UiIcon name="check" size={15} />
          <span>{t('paidPromotionSkipped')}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              undo();
            }}
          >
            <UiIcon name="undo" size={14} />
            {t('promoUndo')}
          </button>
        </div>
      )}
    </>
  );
}
