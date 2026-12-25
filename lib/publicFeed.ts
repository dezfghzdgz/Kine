import type { SupabaseClient } from '@supabase/supabase-js';
import { FEED_BATCH } from './homeRecommendation';

/**
 * Část hlavní stránky, která je pro všechny stejná: první stránka časové osy a společní kandidáti
 * (oblíbené za týden, naplánované, nejlépe hodnocené). Server ji spočítá nejvýš jednou za minutu
 * (/api/feed/public, mezipaměť Vercelu) - tisíc návštěv naráz je pro databázi pár dotazů místo
 * několika tisíc. Co je osobní (odběry, zájmy, zhlédnuté), si prohlížeč dál bere sám, a když cesta
 * selže, vezme si sám i tohle (app/page.tsx).
 */
export const VIDEO_COLUMNS =
  'id, title, thumbnail_url, views, duration_seconds, width, height, created_at, category, hashtags, owner_id, cloudflare_video_id, scheduled_at, is_premiere, profiles!videos_owner_id_fkey(username, display_name, avatar_url)';
export const RANK_COLUMNS = `${VIDEO_COLUMNS}, language, engagement`;
/** Kolik videí z časové osy si stránka vezme napoprvé. */
export const FIRST_PAGE = FEED_BATCH * 2;

export type PublicFeed = { cutoff: string; rank: boolean; page: any[]; candidates: any[] };

/** Chybí sloupec (migrace ještě není spuštěná)? */
export function isMissingColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  return !!error && (error.code === '42703' || /column .* does not exist/i.test(error.message ?? ''));
}

/** Veřejná hotová videa do `cutoff` (základ všech dotazů hlavní stránky). */
export function feedQuery(db: SupabaseClient, cutoff: string, rank: boolean) {
  return db
    .from('videos')
    .select(rank ? RANK_COLUMNS : VIDEO_COLUMNS)
    .eq('status', 'ready')
    .eq('visibility', 'public')
    .lte('created_at', cutoff)
    .or(`scheduled_at.is.null,scheduled_at.lte.${cutoff},is_premiere.eq.true`);
}

/**
 * Jedna stránka časové osy (od `from`, videa do `cutoff`). Druhé řazení podle id drží stránky
 * pevné i u videí nahraných ve stejnou chvíli (jinak by se mezi stránkami mohla prohodit).
 */
export function pageQuery(db: SupabaseClient, from: number, size: number, cutoff: string, rank: boolean) {
  return feedQuery(db, cutoff, rank)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + size - 1);
}

export const daysAgo = (cutoff: string, days: number) => new Date(Date.parse(cutoff) - days * 24 * 3600 * 1000).toISOString();

/** Kandidáti stejní pro všechny diváky. */
export function commonCandidateQueries(db: SupabaseClient, cutoff: string, rank: boolean) {
  const out: PromiseLike<{ data: any[] | null; error: any }>[] = [
    feedQuery(db, cutoff, rank).gte('created_at', daysAgo(cutoff, 7)).order('views', { ascending: false }).limit(24),
    feedQuery(db, cutoff, rank)
      .not('scheduled_at', 'is', null)
      .gte('scheduled_at', daysAgo(cutoff, 7))
      .lte('scheduled_at', cutoff)
      .order('scheduled_at', { ascending: false })
      .limit(16),
  ];
  if (rank) out.push(feedQuery(db, cutoff, rank).gte('created_at', daysAgo(cutoff, 90)).not('engagement', 'is', null).order('engagement', { ascending: false }).limit(24));
  return out;
}

/** Odpověď serveru, které se dá věřit (čerstvá a celá), nebo null - pak se ptá prohlížeč sám. */
export function usablePublicFeed(body: unknown, now: number): PublicFeed | null {
  const b = (body && typeof body === 'object' ? body : {}) as Partial<PublicFeed>;
  const at = Date.parse(String(b.cutoff ?? ''));
  if (!Number.isFinite(at) || now - at > 10 * 60 * 1000 || at - now > 5 * 60 * 1000) return null;
  if (!Array.isArray(b.page) || !Array.isArray(b.candidates) || b.page.length === 0) return null;
  return { cutoff: String(b.cutoff), rank: b.rank !== false, page: b.page, candidates: b.candidates };
}
