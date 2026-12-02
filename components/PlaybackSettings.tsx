'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { dataSaverPref, setDataSaverPref, type DataSaverPref } from '@/lib/netQuality';
import { APPEARANCE_EVENT, readAppearance, saveAppearance } from '@/lib/appearance';
import { PanelHeading, WithHelp } from './HelpTip';
import UiIcon, { type UiIconName } from './UiIcon';
import Link from 'next/link';
import { SPONSOR_SKIP_EVENT, readSponsorSkipPref, saveSponsorSkipPref, type SponsorSkipPref } from '@/lib/videoSegments';
import { useViewerPerks } from '@/lib/useViewerPerks';
import { PAYMENTS_ENABLED } from '@/lib/payments';

const OPTIONS: { value: DataSaverPref; icon: UiIconName; key: 'playbackQualityAuto' | 'playbackQualitySave' | 'playbackQualityBest' }[] = [
  { value: 'auto', icon: 'sparkle', key: 'playbackQualityAuto' },
  { value: 'save', icon: 'leaf', key: 'playbackQualitySave' },
  { value: 'best', icon: 'film', key: 'playbackQualityBest' },
];

/**
 * Přehrávání (Nastavení -> Přehrávání): kvalita videa podle připojení
 * (lib/netQuality.ts) a náhledy po najetí myší (uložené se vzhledem,
 * lib/appearance.ts - dřív byly ve Vzhledu). Platí pro toto zařízení
 * (telefon na datech, počítač na wifi), proto se neukládá k účtu.
 */
export default function PlaybackSettings() {
  const { t } = useLanguage();
  const [pref, setPref] = useState<DataSaverPref>('auto');
  const [previews, setPreviews] = useState(true);
  // Placená propagace ve videích (Kine Plus): tlačítko Přeskočit, nebo přeskakovat samo.
  const [skipPref, setSkipPref] = useState<SponsorSkipPref>('button');
  const perks = useViewerPerks(null);

  useEffect(() => {
    setPref(dataSaverPref());
    const sync = () => setPreviews(readAppearance().previews);
    sync();
    window.addEventListener(APPEARANCE_EVENT, sync);
    setSkipPref(readSponsorSkipPref());
    const onSkip = () => setSkipPref(readSponsorSkipPref());
    window.addEventListener(SPONSOR_SKIP_EVENT, onSkip);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, sync);
      window.removeEventListener(SPONSOR_SKIP_EVENT, onSkip);
    };
  }, []);

  function choose(value: DataSaverPref) {
    setPref(value);
    setDataSaverPref(value);
  }

  function changePreviews(on: boolean) {
    setPreviews(on);
    saveAppearance({ ...readAppearance(), previews: on });
  }

  return (
    <div className="panel" id="playback">
      <PanelHeading icon="play" title={t('playbackHeading')} help={t('playbackQualityHelp')} />
      <div className="settings-choices settings-choices-3" role="radiogroup" aria-label={t('playbackHeading')}>
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={pref === o.value}
            className={`settings-choice${pref === o.value ? ' active' : ''}`}
            onClick={() => choose(o.value)}
          >
            <UiIcon name={o.icon} size={18} />
            <span>{t(o.key)}</span>
          </button>
        ))}
      </div>
      <WithHelp help={t('appearancePreviewsHint')} className="settings-option">
        <label className="settings-check">
          <input type="checkbox" className="appearance-previews" checked={previews} onChange={(e) => changePreviews(e.target.checked)} />
          <UiIcon name="play" size={16} />
          <span>{t('appearancePreviews')}</span>
        </label>
      </WithHelp>
      <WithHelp help={t('sponsorSkipHelp')} className="settings-option">
        <p className="settings-option-title" style={{ margin: '14px 0 8px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <UiIcon name="megaphone" size={16} />
          {t('sponsorSkipTitle')}
        </p>
      </WithHelp>
      <div className="settings-choices" role="radiogroup" aria-label={t('sponsorSkipTitle')}>
        {(['button', 'auto'] as SponsorSkipPref[]).map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={skipPref === value}
            className={`settings-choice${skipPref === value ? ' active' : ''}`}
            onClick={() => {
              setSkipPref(value);
              saveSponsorSkipPref(value);
            }}
          >
            <UiIcon name={value === 'auto' ? 'skip' : 'arrowRight'} size={18} />
            <span>{t(value === 'auto' ? 'sponsorSkipAuto' : 'sponsorSkipButton')}</span>
          </button>
        ))}
      </div>
      {perks.kinePlus === false && (
        <p className="settings-note" style={{ marginTop: 8, fontSize: 12.5, color: 'var(--text-dim)' }}>
          {t('sponsorSkipPlusOnly')}
          {PAYMENTS_ENABLED && (
            <>
              {' '}
              <Link href="/plus">{t('promoSkipWithPlus')}</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
