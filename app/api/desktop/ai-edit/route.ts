import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { outdatedAppResponse } from '@/lib/desktopGate';
import { KINE_AI_MAX_BODY_BYTES, kineAiPrompt, parseKinePlan, sanitizeKineAiRequest } from '@/lib/kineAi';
import { callKineAi, desktopUserId, kineAiState, startAiRequest } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';
/** AI s desítkami snímků odpovídá i půl minuty. */
export const maxDuration = 60;

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, code, ...extra }, { status, headers: noStore });

/**
 * Kine AI: plán střihů z přepisu řeči a zmenšených snímků (appka Kine Clipper). U Kine AI Pro
 * přijde místo snímků přepis a popis dění od Gemini (/api/desktop/ai-watch) - jen text.
 * Volitelně s přáním hráče ("rychlé střihy, přibliž na killy...").
 *
 * Tohle stojí peníze (volá placené API poskytovatele AI), proto: jen přihlášený hráč, jen
 * aktuální appka, jen s potvrzeným věkem a buď se sdílením dat, nebo s Klipy Plus, denní strop
 * na hráče i celkový (lib/kineAi.ts). Každý pokus se zapíše do ai_requests dřív, než se zavolá
 * AI - souběžné požadavky tak strop neobejdou.
 *
 * Obsah požadavku (přepis, snímky, přání) se tady neukládá - jen počet snímků a spotřeba.
 */
export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`ai-edit:${userId}`, 4, 60_000)) return tooManyRequests(30);
  const outdated = await outdatedAppResponse(req);
  if (outdated) return outdated;

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > KINE_AI_MAX_BODY_BYTES) return fail(413, 'too-large', 'Požadavek je moc velký.');
  const text = await req.text().catch(() => '');
  if (!text || text.length > KINE_AI_MAX_BODY_BYTES) return fail(413, 'too-large', 'Požadavek je moc velký.');

  const state = await kineAiState(userId);
  if (!state.access.allowed || !state.config) {
    const status = state.access.reason === 'not-configured' ? 503 : state.access.reason === 'quota' || state.access.reason === 'busy' ? 429 : 403;
    return fail(status, state.access.reason, 'Kine AI teď nejde použít.', { limit: state.access.limit, used: state.access.used });
  }

  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail(400, 'bad-request', 'Požadavek není JSON.');
  }
  const request = sanitizeKineAiRequest(raw);
  if (!request) return fail(400, 'bad-request', 'V požadavku není žádný použitelný klip.');
  const frames = request.clips.reduce((sum, c) => sum + c.frames.length, 0);

  const cfg = state.config;
  const requestId = await startAiRequest({ user_id: userId, provider: cfg.provider, model: cfg.model, frames, kind: 'edit' });
  if (requestId === null) return fail(503, 'not-ready', 'Kine AI ještě není připravená.');

  // Výběr momentů chce trochu přemýšlení, ale ne nejvyšší (pomalejší a dražší) - "medium".
  const answer = await callKineAi(cfg, kineAiPrompt(request), { thinking: 'medium', timeoutMs: 52_000 });
  if (!answer.ok) {
    // Když AI vůbec neodpoví (výpadek, přetížení), pokus se hráči do denního stropu nepočítá - nic nestál.
    await supabaseServer.from('ai_requests').delete().eq('id', requestId);
    return fail(502, 'ai-failed', 'AI teď neodpověděla. Zkus to za chvíli.');
  }
  const plan = parseKinePlan(answer.text, request);
  await supabaseServer.from('ai_requests').update({ ok: !!plan, input_tokens: answer.inputTokens, output_tokens: answer.outputTokens }).eq('id', requestId);
  if (!plan) return fail(502, 'ai-bad-answer', 'AI odpověděla, ale ne použitelným plánem střihů.');
  return NextResponse.json({ plan, provider: cfg.provider, limit: state.access.limit, used: state.access.used + 1 }, { headers: noStore });
}
