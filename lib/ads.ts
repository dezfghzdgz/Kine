/**
 * Reklamy na Kine - pravidla, kdo je uvidí. Reklamy zatím nejsou
 * (NEXT_PUBLIC_ADS=1 je zapne, až bude reklamní síť); pravidla platí už
 * teď, ať se po zapnutí nikomu, kdo si platí, reklama neukáže omylem.
 *
 * Bez reklam:
 *  - Kine Plus (celá platforma) - lib/plus.ts hasKinePlus,
 *  - člen kanálu (předplatné u tvůrce, channel_subscriptions) - na
 *    videích toho tvůrce (i na videích, kde je spolutvůrcem),
 *  - tvůrce na svých vlastních videích,
 *  - videa pro děti (made_for_kids) - personalizované reklamy u nich
 *    stejně nejdou a Kine na nich nechce vydělávat.
 *
 * Čistá logika (test). Prohlížeč se ptá přes lib/useViewerPerks.ts,
 * reklamní síť / server přes /api/ads/eligibility (rozhoduje server).
 */
import { hasKinePlus } from './plus';

export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS === '1';

export type AdReason = 'ads-off' | 'kine-plus' | 'member' | 'own-video' | 'kids' | null;

export type AdViewer = {
  id: string | null;
  plan?: string | null;
  planUntil?: string | null;
  /** Tvůrci, u kterých má divák platné předplatné (id). */
  memberOf?: readonly string[];
};

export type AdVideo = {
  ownerId: string;
  /** Spolutvůrci (přijatí) - člen kteréhokoli z nich reklamy nevidí. */
  collaboratorIds?: readonly string[];
  madeForKids?: boolean | null;
};

/** Platí předplatné u tvůrce právě teď? (aktivní a období neskončilo; bez konce = platí) */
export function membershipActive(row: { status?: string | null; current_period_end?: string | null } | null | undefined, now = Date.now()): boolean {
  if (!row || row.status !== 'active') return false;
  if (!row.current_period_end) return true;
  const end = new Date(row.current_period_end).getTime();
  // Webhook ze Stripe chodí se zpožděním - den rezervy, ať člen nepřijde o výhodu kvůli prodlevě.
  return Number.isFinite(end) && end + 24 * 3600 * 1000 > now;
}

/** Proč divák u videa reklamy nevidí (null = uvidí je). */
export function adFreeReason(viewer: AdViewer, video: AdVideo, opts: { enabled?: boolean; now?: number } = {}): AdReason {
  if (!(opts.enabled ?? ADS_ENABLED)) return 'ads-off';
  if (video.madeForKids) return 'kids';
  if (viewer.id && hasKinePlus(viewer.plan, viewer.planUntil, opts.now)) return 'kine-plus';
  const creators = [video.ownerId, ...(video.collaboratorIds ?? [])];
  if (viewer.id && creators.includes(viewer.id)) return 'own-video';
  if (viewer.memberOf?.some((id) => creators.includes(id))) return 'member';
  return null;
}

export function showAds(viewer: AdViewer, video: AdVideo, opts: { enabled?: boolean; now?: number } = {}): boolean {
  return adFreeReason(viewer, video, opts) === null;
}
