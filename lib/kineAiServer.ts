import { supabaseServer } from './supabaseServer';
import { hasClipsPlus } from './plus';
import { isAdminUser } from './apiUser';
import {
  KINE_AI_CONSENT_VERSION,
  kineAiAccess,
  kineAiAnswer,
  kineAiDrawAccess,
  kineAiDrawConfig,
  kineAiDrawLimits,
  kineAiChains,
  kineAiDayStart,
  kineAiHttp,
  kineAiLimits,
  kineAiMonthStart,
  kineAiProAccess,
  kineAiProLimits,
  type KineAiAccess,
  type KineAiChains,
  type KineAiConfig,
  type KineAiDrawAccess,
  type KineAiPart,
  type KineAiProAccess,
  type KineAiThinking,
} from './kineAi';

/**
 * Serverová část Kine AI a sběru vzorků (routy app/api/desktop/ai-*). Čistá logika je
 * v lib/kineAi.ts; tady jsou dotazy do databáze a úložiště.
 *
 * Tabulky a úložiště zakládá supabase-migration-ai-data.sql. Dokud migrace neproběhla,
 * všechno se chová, jako by Kine AI nebyla nastavená (appka ji nenabízí). Kine AI Pro (minuty
 * videa) potřebuje navíc supabase-migration-ai-pro.sql (sloupce kind a seconds v ai_requests);
 * bez ní běží Kine AI dál jako dřív a Pro se nenabízí.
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

export type KineAiState = {
  consent: AiConsent;
  ready: boolean;
  plus: boolean;
  /** Správce Kine (role admin): Kine AI i Pro bez limitů - na zkoušení. */
  admin: boolean;
  /** První AI, která píše plán (null = Kine AI není nastavená). */
  config: KineAiConfig | null;
  access: KineAiAccess;
  /** Kine AI Pro: první AI, která zhlédne video (Gemini / OpenRouter), a minuty. */
  proConfig: KineAiConfig | null;
  pro: KineAiProAccess;
  /** Kdo co dělá a zálohy (KINE_AI_PLAN, KINE_AI_WATCH, KINE_AI_SECOND). */
  chains: KineAiChains;
  /** Dokreslení do zastaveného snímku (obrázkový model Gemini) a kolik ho hráč smí. */
  drawConfig: KineAiConfig | null;
  draw: KineAiDrawAccess;
};

let skippedLogged = '';

/**
 * Kolik sestřihů (plánů) dnes: řádky ai_requests druhu "edit". Bez migrace ai-pro sloupec kind
 * není - pak se počítá všechno jako dřív (kousky Pro bez migrace stejně vzniknout nemůžou).
 */
async function countEdits(userId: string | null, since: string): Promise<{ count: number; error: boolean }> {
  const query = () => {
    const q = supabaseServer.from('ai_requests').select('id', { count: 'exact', head: true }).gte('created_at', since);
    return userId ? q.eq('user_id', userId) : q;
  };
  const withKind = await query().eq('kind', 'edit');
  if (!withKind.error) return { count: withKind.count ?? 0, error: false };
  const plain = await query();
  return { count: plain.count ?? 0, error: !!plain.error };
}

/** Počet záznamů daného druhu (dokreslení) od `since` - hráče, nebo všech; chyba = 0. */
async function countKind(kind: 'draw', userId: string | null, since: string | null): Promise<number> {
  let q = supabaseServer.from('ai_requests').select('id', { count: 'exact', head: true }).eq('kind', kind);
  if (userId) q = q.eq('user_id', userId);
  if (since) q = q.gte('created_at', since);
  const { count, error } = await q;
  return error ? 0 : count ?? 0;
}

/** Součet vteřin videa, které Gemini zhlédla (kousky Pro); `ready: false` = migrace ai-pro neproběhla. */
async function watchedSeconds(filter: { userId?: string; since?: string }): Promise<{ seconds: number; ready: boolean }> {
  let q = supabaseServer.from('ai_requests').select('seconds').eq('kind', 'watch').limit(20000);
  if (filter.userId) q = q.eq('user_id', filter.userId);
  if (filter.since) q = q.gte('created_at', filter.since);
  const { data, error } = await q;
  if (error) return { seconds: 0, ready: false };
  return { seconds: ((data ?? []) as { seconds?: number | null }[]).reduce((sum, r) => sum + (Number(r.seconds) || 0), 0), ready: true };
}

/** Všechno, podle čeho se rozhoduje, jestli hráč smí Kine AI (a Pro) použít: souhlas, plán, dnešní počty, minuty. */
export async function kineAiState(userId: string): Promise<KineAiState> {
  const since = kineAiDayStart();
  const [consent, profile, mine, all, month, trial, today, admin, drawMonth, drawTotal, drawToday] = await Promise.all([
    loadConsent(userId),
    supabaseServer.from('profiles').select('plan, plan_until').eq('id', userId).maybeSingle(),
    countEdits(userId, since),
    countEdits(null, since),
    watchedSeconds({ userId, since: kineAiMonthStart() }),
    watchedSeconds({ userId }),
    watchedSeconds({ since }),
    isAdminUser(userId).catch(() => false),
    countKind('draw', userId, kineAiMonthStart()),
    countKind('draw', userId, null),
    countKind('draw', null, since),
  ]);
  const p = profile.data as { plan?: string | null; plan_until?: string | null } | null;
  const plus = hasClipsPlus(p?.plan, p?.plan_until);
  const ready = consent.ready && !mine.error && !all.error;
  const chains = kineAiChains(process.env);
  // Překlep v proměnných se řekne v protokolu (jednou za běh serveru, bez klíčů).
  if (chains.skipped.length > 0 && chains.skipped.join('|') !== skippedLogged) {
    skippedLogged = chains.skipped.join('|');
    console.warn(`kine-ai: přeskočeno v nastavení: ${chains.skipped.join('; ')}`);
  }
  const config = ready ? chains.plan[0] ?? null : null;
  const access = kineAiAccess({
    configured: !!config,
    adult: consent.adult,
    share: consent.share,
    plus,
    usedToday: mine.count,
    globalToday: all.count,
    limits: kineAiLimits(process.env),
    admin,
  });
  const proConfig = ready && month.ready ? chains.watch[0] ?? null : null;
  const pro = kineAiProAccess({
    configured: !!proConfig,
    adult: consent.adult,
    share: consent.share,
    plus,
    monthSeconds: month.seconds,
    trialSeconds: trial.seconds,
    globalTodaySeconds: today.seconds,
    limits: kineAiProLimits(process.env),
    admin,
  });
  const drawConfig = ready && month.ready ? kineAiDrawConfig(process.env) : null;
  const draw = kineAiDrawAccess({
    configured: !!drawConfig,
    adult: consent.adult,
    share: consent.share,
    plus,
    admin,
    monthCount: drawMonth,
    totalCount: drawTotal,
    globalToday: drawToday,
    limits: kineAiDrawLimits(process.env),
  });
  return { consent: { adult: consent.adult, share: consent.share, version: consent.version }, ready, plus, admin, config, access, proConfig, pro, chains, drawConfig, draw };
}

/** Co o Kine AI smí vědět appka (žádné klíče, jen stav). */
export function publicState(s: KineAiState) {
  return {
    adult: s.consent.adult,
    share: s.consent.share,
    version: s.consent.version,
    currentVersion: KINE_AI_CONSENT_VERSION,
    plus: s.plus,
    admin: s.admin,
    kineAi: { configured: !!s.config, allowed: s.access.allowed, reason: s.access.reason, limit: s.access.limit, used: s.access.used },
    pro: { configured: !!s.proConfig, allowed: s.pro.allowed, reason: s.pro.reason, limitMinutes: s.pro.limitMinutes, usedMinutes: s.pro.usedMinutes, trial: s.pro.trial },
    draw: { configured: !!s.drawConfig, allowed: s.draw.allowed, reason: s.draw.reason, limit: s.draw.limit, used: s.draw.used, trial: s.draw.trial },
  };
}

/**
 * Zápis pokusu do ai_requests (dřív, než se zavolá AI - souběžné požadavky tak strop neobejdou).
 * Bez migrace ai-pro sloupce kind a seconds nejsou: sestřih se pak zapíše bez nich, kousek Pro ne.
 */
export async function startAiRequest(row: { user_id: string; provider: string; model: string; frames?: number; kind: 'edit' | 'watch' | 'draw'; seconds?: number }): Promise<number | null> {
  const full = await supabaseServer.from('ai_requests').insert({ ...row, frames: row.frames ?? 0, seconds: row.seconds ?? 0, ok: false }).select('id').single();
  if (!full.error && full.data) return (full.data as { id: number }).id;
  // Kousek Pro a dokreslení bez migrace nejdou zapsat (sloupec kind / povolený druh 'draw') - nepočítaly by se.
  if (row.kind !== 'edit') return null;
  const { kind: _kind, seconds: _seconds, ...old } = row;
  const plain = await supabaseServer.from('ai_requests').insert({ ...old, frames: row.frames ?? 0, ok: false }).select('id').single();
  return plain.error || !plain.data ? null : (plain.data as { id: number }).id;
}

/** Neúspěch: `status` = HTTP kód poskytovatele, `timeout` = nestihl odpovědět včas. */
export type KineAiCall = { ok: true; text: string; inputTokens: number; outputTokens: number } | { ok: false; status?: number; timeout?: boolean };

/**
 * Proč AI neodpověděla - kód pro appku (ta podle něj řekne hráči, co dělat):
 * ai-timeout = nestihla to (moc dat / pomalý model), ai-busy = poskytovatel přetížený nebo došel
 * limit klíče (HTTP 429 / 503), ai-failed = jiná chyba (klíč, model, výpadek).
 */
export function aiFailureCode(f: { status?: number; timeout?: boolean }): 'ai-timeout' | 'ai-busy' | 'ai-failed' {
  if (f.timeout) return 'ai-timeout';
  if (f.status === 429 || f.status === 503 || f.status === 529) return 'ai-busy';
  return 'ai-failed';
}

/**
 * Jedno volání poskytovatele AI. Když model odmítne nastavení přemýšlení (starší model ho nezná -
 * HTTP 400 se zmínkou o thinking / reasoning), zkusí to ještě jednou bez něj. Do protokolu jde jen
 * stav a začátek hlášky poskytovatele - žádný obsah požadavku, žádný klíč.
 */
export async function callKineAi(cfg: KineAiConfig, prompt: { system: string; parts: KineAiPart[] }, opts: { thinking?: KineAiThinking; maxOutputTokens?: number; timeoutMs: number }): Promise<KineAiCall> {
  const started = Date.now();
  let thinking = opts.thinking ?? null;
  let retriedBusy = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    let http: ReturnType<typeof kineAiHttp>;
    try {
      http = kineAiHttp(cfg, prompt, { thinking, maxOutputTokens: opts.maxOutputTokens });
    } catch (e) {
      console.error(`kine-ai: ${cfg.provider} ${cfg.model} -> ${(e as Error).message}`);
      return { ok: false };
    }
    try {
      const left = opts.timeoutMs - (Date.now() - started);
      if (left < 3000) return { ok: false };
      const res = await fetch(http.url, { method: 'POST', headers: http.headers, body: http.body, cache: 'no-store', signal: AbortSignal.timeout(left) });
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 300);
        console.error(`kine-ai: ${cfg.provider} ${cfg.model} -> HTTP ${res.status} ${detail}`);
        if (res.status === 400 && thinking && /thinking|reasoning/i.test(detail)) {
          thinking = null;
          continue;
        }
        // Přetížení (429 / 503) bývá na chvilku - jednou to zkusit znovu, když je na to čas.
        if ((res.status === 429 || res.status === 503 || res.status === 529) && !retriedBusy && opts.timeoutMs - (Date.now() - started) > 25_000) {
          retriedBusy = true;
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        return { ok: false, status: res.status };
      }
      const answer = kineAiAnswer(cfg.provider, await res.json().catch(() => null));
      return { ok: true, ...answer };
    } catch (e) {
      const name = (e as Error).name;
      console.error(`kine-ai: ${cfg.provider} ${cfg.model} -> ${name} po ${Math.round((Date.now() - started) / 1000)} s`);
      return { ok: false, timeout: name === 'TimeoutError' || name === 'AbortError' };
    }
  }
  return { ok: false };
}

export type KineAiChainCall<T> = { ok: true; value: T; cfg: KineAiConfig; inputTokens: number; outputTokens: number; tried: number } | { ok: false; tried: number; inputTokens: number; outputTokens: number; status?: number; timeout?: boolean };

/**
 * Řetěz se zálohou: zkusí první AI; když neodpoví, nebo odpoví nepoužitelně (`accept` vrátí
 * null), zkusí další - dokud zbývá čas do `deadline`. První pokus nechá dalším aspoň 15 s.
 * Spotřeba se sčítá ze všech pokusů (i nepovedené něco stály).
 */
export async function callKineAiChain<T>(
  chain: readonly KineAiConfig[],
  prompt: { system: string; parts: KineAiPart[] },
  opts: { thinking?: KineAiThinking; maxOutputTokens?: number; deadline: number; accept: (text: string) => T | null }
): Promise<KineAiChainCall<T>> {
  let inputTokens = 0;
  let outputTokens = 0;
  let tried = 0;
  let last: { status?: number; timeout?: boolean } = {};
  for (let i = 0; i < chain.length; i++) {
    const left = opts.deadline - Date.now();
    if (left < 8000) {
      if (tried > 0) last = { ...last, timeout: last.timeout || !last.status };
      break;
    }
    const reserve = i < chain.length - 1 ? 15_000 : 0;
    const timeoutMs = Math.max(Math.min(left, 25_000), left - reserve);
    tried++;
    const answer = await callKineAi(chain[i], prompt, { thinking: opts.thinking, maxOutputTokens: opts.maxOutputTokens, timeoutMs });
    if (!answer.ok) {
      last = { status: answer.status, timeout: answer.timeout };
      continue;
    }
    inputTokens += answer.inputTokens;
    outputTokens += answer.outputTokens;
    const value = opts.accept(answer.text);
    if (value !== null) return { ok: true, value, cfg: chain[i], inputTokens, outputTokens, tried };
    console.error(`kine-ai: ${chain[i].provider} ${chain[i].model} -> unusable answer`);
  }
  return { ok: false, tried, inputTokens, outputTokens, ...last };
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

/** Smaže hudbu hráče v cloudu (lib/sounds.ts): soubory z úložiště i řádky. Tabulka ještě není = nic. */
export async function deleteSounds(userId: string): Promise<number> {
  const { data, error } = await supabaseServer.from('sound_library').select('id, path').eq('user_id', userId).limit(500);
  if (error || !data) return 0;
  const rows = data as { id: string; path: string }[];
  for (let i = 0; i < rows.length; i += 100) await supabaseServer.storage.from('sounds').remove(rows.slice(i, i + 100).map((r) => r.path));
  if (rows.length > 0) await supabaseServer.from('sound_library').delete().eq('user_id', userId);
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
