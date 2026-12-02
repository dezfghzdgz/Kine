'use client';

import { ADS_ENABLED } from '@/lib/ads';
import { useLanguage } from '@/lib/i18n';

/**
 * Místo pro reklamu. Dokud reklamy nejsou zapnuté (NEXT_PUBLIC_ADS=1),
 * nevykreslí nic. Kdo má reklamy vypnuté (Kine Plus, člen kanálu, vlastní
 * video, video pro děti - lib/ads.ts), místo nedostane ani po zapnutí -
 * stránka posílá `adFree` z lib/useViewerPerks.ts. Dokud se výhody
 * načítají (null), místo se taky neukáže (radši žádná reklama než omylem
 * reklama tomu, kdo si platí).
 */
export default function AdSlot({ placement, adFree, className }: { placement: 'watch-below' | 'watch-side' | 'feed'; adFree: boolean | null; className?: string }) {
  const { t } = useLanguage();
  if (!ADS_ENABLED || adFree !== false) return null;
  return (
    <aside className={`ad-slot ad-slot-${placement}${className ? ` ${className}` : ''}`} data-ad-placement={placement} aria-label={t('adLabel')}>
      <span className="ad-slot-label">{t('adLabel')}</span>
    </aside>
  );
}
