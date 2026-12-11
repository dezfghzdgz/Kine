import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { outdatedAppResponse } from '@/lib/desktopGate';
import { KINE_AI_DRAW_MAX_IMAGE_CHARS, kineAiDrawHttp, parseKineDrawAnswer, sanitizeKineAiDrawRequest } from '@/lib/kineAi';
import { aiFailureCode, desktopUserId, kineAiState, startAiRequest } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';
/** Obrázkový model odpovídá obvykle do 10-20 s. */
export const maxDuration = 60;

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, code, ...extra }, { status, headers: noStore });

/**
 * Dokreslení do zastaveného snímku (Kine Clipper 0.26.0, AI sestřih): appka pošle jeden snímek
 * z klipu (JPEG) a co do něj dokreslit ("obří korunu na hráče"); obrázkový model Gemini vrátí
 * upravený obrázek. Appka ho pak ve videu na chvíli podrží (obraz stojí, hudba hraje dál).
 *
 * Kdo smí (lib/kineAi.ts -> kineAiDrawAccess): potvrzený věk; s Klipy Plus měsíční počet, bez Plus
 * pár dokreslení na vyzkoušení se sdílením dat; správce bez limitu. Potřebuje migraci
 * supabase-migration-ai-draw.sql (druh 'draw' v ai_requests) - bez ní odpoví "not-ready".
 *
 * Snímek se NEUKLÁDÁ - jde rovnou ke Googlu a po odpovědi zmizí z paměti. Do ai_requests jde jen
 * záznam o použití a spotřeba.
 *
 * POST { jpeg (base64), prompt, language } -> { image (base64), mime, draw: { used, limit } }
 */
export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`ai-draw:${userId}`, 10, 60_000)) return tooManyRequests(30);
  const outdated = await outdatedAppResponse(req);
  if (outdated) return outdated;

  const limit = KINE_AI_DRAW_MAX_IMAGE_CHARS + 4000;
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > limit) return fail(413, 'too-large', 'Snímek je moc velký.');
  const text = await req.text().catch(() => '');
  if (!text || text.length > limit) return fail(413, 'too-large', 'Snímek je moc velký.');

  const state = await kineAiState(userId);
  if (!state.draw.allowed || !state.drawConfig) {
    const reason = state.draw.reason;
    const status = reason === 'not-configured' ? 503 : reason === 'quota' || reason === 'busy' || reason === 'plus' ? 429 : 403;
    return fail(status, reason, 'Dokreslení teď nejde použít.', { limit: state.draw.limit, used: state.draw.used });
  }

  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail(400, 'bad-request', 'Požadavek není JSON.');
  }
  const request = sanitizeKineAiDrawRequest(raw);
  if (!request) return fail(400, 'bad-request', 'V požadavku není použitelný snímek nebo přání.');

  const cfg = state.drawConfig;
  const requestId = await startAiRequest({ user_id: userId, provider: cfg.provider, model: cfg.model, kind: 'draw', frames: 1 });
  if (requestId === null) return fail(503, 'not-ready', 'Dokreslení ještě není připravené.');

  let answer: ReturnType<typeof parseKineDrawAnswer> = null;
  let reached = false;
  let failure: { status?: number; timeout?: boolean } = {};
  try {
    const http = kineAiDrawHttp(cfg, request);
    const res = await fetch(http.url, { method: 'POST', headers: http.headers, body: http.body, cache: 'no-store', signal: AbortSignal.timeout(50_000) });
    reached = true;
    if (!res.ok) {
      failure = { status: res.status };
      console.error(`kine-ai: draw ${cfg.model} -> HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
    }
    else answer = parseKineDrawAnswer(await res.json().catch(() => null));
  } catch (e) {
    failure = { timeout: (e as Error).name === 'TimeoutError' };
    console.error(`kine-ai: draw ${cfg.model} -> ${(e as Error).name}`);
  }
  if (!answer) {
    // Bez obrázku se dokreslení do stropu nepočítá (nic nevzniklo).
    await supabaseServer.from('ai_requests').delete().eq('id', requestId);
    return fail(502, reached && !failure.status ? 'ai-bad-answer' : aiFailureCode(failure), 'AI teď obrázek nedokreslila. Zkus to za chvíli.', { detail: failure.status ?? null });
  }
  await supabaseServer.from('ai_requests').update({ ok: true, input_tokens: answer.inputTokens, output_tokens: answer.outputTokens }).eq('id', requestId);
  return NextResponse.json({ image: answer.image, mime: answer.mime, draw: { used: state.draw.used + 1, limit: state.draw.limit } }, { headers: noStore });
}
