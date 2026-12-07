import { supabaseServer } from './supabaseServer';
import { hasClipsPlus } from './plus';
import { KINE_AI_CONSENT_VERSION, kineAiAccess, kineAiConfig, kineAiDayStart, kineAiLimits, type KineAiAccess, type KineAiConfig } from './kineAi';

/**
 * Serverová část Kine AI a sběru vzorků (routy app/api/desktop/ai-*). Čistá logika je
 * v lib/kineAi.ts; tady jsou dotazy do databáze a úložiště.
 *
 * Tabulky a úložiště zakládá supabase-migration-ai-data.sql. Dokud migrace neproběhla,
 * všechno se chová, jako by Kine AI nebyla nastavená (appka ji nenabízí).
 */

export const AI_BUCKET = 'ai-data';

/** Přihlášený hráč z appky (Bearer token Supabase), jinak null. */
export async function desktopUserId(req: Request): Promise<string | null> {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data, error } = await supabaseServer.auth.getUser(token);
  return error || !data.user ? null : data.user.id;
}

export type AiConsent = { adult: boolean; share: boolean; version: string | null };

/** Souhlas hráče; `ready: false` = tabulka ještě není (migrace neproběhla). */
export async function loadConsent(userId: string): Promise<AiConsent & { ready: boolean }> {
  const { data, error } = await supabaseServer.from('ai_consents').select('adult, share, version').eq('user_id', userId).maybeSingle();
  if (error) return { adult: false, share: false, version: null, ready: false };
  const row = data as { adult?: boolean; share?: boolean; version?: string | null } | null;
  return { adult: row?.adult === true, share: row?.share === true, version: row?.version ?? null, ready: true };
}

export async function saveConsent(userId: string, next: { adult: boolean; share: boolean }): Promise<boolean> {
  const { error } = await supabaseServer
    .from('ai_consents')
    .upsert({ user_id: userId, adult: next.adult, share: next.share, version: KINE_AI_CONSENT_VERSION, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  return !error;
}

export type KineAiState = { consent: AiConsent; ready: boolean; plus: boolean; config: KineAiConfig | null; access: KineAiAccess };

/** Všechno, podle čeho se rozhoduje, jestli hráč smí Kine AI použít (souhlas, plán, dnešní počty). */
export async function kineAiState(userId: string): Promise<KineAiState> {
  const since = kineAiDayStart();
  const [consent, profile, mine, all] = await Promise.all([
    loadConsent(userId),
    supabaseServer.from('profiles').select('plan, plan_until').eq('id', userId).maybeSingle(),
    supabaseServer.from('ai_requests').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since),
    supabaseServer.from('ai_requests').select('id', { count: 'exact', head: true }).gte('created_at', since),
  ]);
  const p = profile.data as { plan?: string | null; plan_until?: string | null } | null;
  const plus = hasClipsPlus(p?.plan, p?.plan_until);
  const ready = consent.ready && !mine.error && !all.error;
  const config = ready ? kineAiConfig(process.env) : null;
  const access = kineAiAccess({
    configured: !!config,
    adult: consent.adult,
    share: consent.share,
    plus,
    usedToday: mine.count ?? 0,
    globalToday: all.count ?? 0,
    limits: kineAiLimits(process.env),
  });
  return { consent: { adult: consent.adult, share: consent.share, version: consent.version }, ready, plus, config, access };
}

/** Co o Kine AI smí vědět appka (žádné klíče, jen stav). */
export function publicState(s: KineAiState) {
  return {
    adult: s.consent.adult,
    share: s.consent.share,
    version: s.consent.version,
    currentVersion: KINE_AI_CONSENT_VERSION,
    plus: s.plus,
    kineAi: { configured: !!s.config, allowed: s.access.allowed, reason: s.access.reason, limit: s.access.limit, used: s.access.used },
  };
}

/**
 * Smaže všechny vzorky hráče: soubory z úložiště i řádky. Řádek po sobě nechá jen id vzorku
 * v ai_deleted (spoušť v databázi) - podle něj se vzorek smaže i z kopie stažené k trénování.
 */
export async function deleteSamples(userId: string): Promise<number> {
  const { data, error } = await supabaseServer.from('ai_samples').select('id, video_path, frames_path').eq('user_id', userId).limit(5000);
  if (error || !data) return 0;
  const rows = data as { id: string; video_path: string | null; frames_path: string | null }[];
  const paths = rows.flatMap((r) => [r.video_path, r.frames_path]).filter((p): p is string => !!p);
  for (let i = 0; i < paths.length; i += 100) await supabaseServer.storage.from(AI_BUCKET).remove(paths.slice(i, i + 100));
  if (rows.length > 0) await supabaseServer.from('ai_samples').delete().eq('user_id', userId);
  return rows.length;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Jak dlouho se drží sdílené vzorky a záznamy o použití Kine AI (viz Ochrana osobních údajů). */
export const AI_SAMPLE_KEEP_DAYS = 3 * 365;
export const AI_REQUEST_KEEP_DAYS = 365;

/**
 * Denní úklid (pouští ho /api/videos/sweep): vzorky starší tří let pryč i se soubory, záznamy
 * o použití Kine AI starší roku pryč. Bez migrace se tiše nestane nic.
 */
export async function sweepAiData(now = Date.now()): Promise<{ samples: number; requests: number } | null> {
  const oldSamples = await supabaseServer
    .from('ai_samples')
    .select('id, video_path, frames_path')
    .lt('created_at', new Date(now - AI_SAMPLE_KEEP_DAYS * DAY_MS).toISOString())
    .limit(500);
  if (oldSamples.error) return null;
  const rows = (oldSamples.data ?? []) as { id: string; video_path: string | null; frames_path: string | null }[];
  const paths = rows.flatMap((r) => [r.video_path, r.frames_path]).filter((p): p is string => !!p);
  for (let i = 0; i < paths.length; i += 100) await supabaseServer.storage.from(AI_BUCKET).remove(paths.slice(i, i + 100));
  if (rows.length > 0) await supabaseServer.from('ai_samples').delete().in('id', rows.map((r) => r.id));
  const requests = await supabaseServer
    .from('ai_requests')
    .delete({ count: 'exact' })
    .lt('created_at', new Date(now - AI_REQUEST_KEEP_DAYS * DAY_MS).toISOString());
  return { samples: rows.length, requests: requests.error ? 0 : requests.count ?? 0 };
}
