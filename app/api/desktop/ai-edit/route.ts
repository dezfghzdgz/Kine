import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { outdatedAppResponse } from '@/lib/desktopGate';
import { KINE_AI_MAX_BODY_BYTES, kineAiJudgePrompt, kineAiPlanProblems, kineAiPlanThinking, kineAiProblemScore, kineAiReviewPrompt, kineAiPrompt, parseKinePlan, sanitizeKineAiRequest, type KineAiPlan } from '@/lib/kineAi';
import { aiFailureCode, callKineAi, callKineAiChain, desktopUserId, kineAiState, startAiRequest } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';
/**
 * AI s desítkami snímků a efekty odpovídá i minutu. Víc než 60 s jde jen s Fluid compute
 * (Vercel -> Settings -> Functions; u nových projektů zapnuté samo, Hobby do 300 s).
 */
export const maxDuration = 120;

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
 * Kdo plán píše, nastavuje správce ve Vercelu (lib/kineAi.ts kineAiChains): první AI z KINE_AI_PLAN,
 * když neodpoví (nebo nepoužitelně), další. S KINE_AI_SECOND napíše vlastní plán i druhá AI
 * a první z obou vybere / složí lepší ("druhý názor") - když na to zbude čas, jinak platí první plán.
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

  const started = Date.now();
  const deadline = started + 110_000;
  const cfg = state.config;
  const second = state.chains.second;
  const requestId = await startAiRequest({ user_id: userId, provider: cfg.provider, model: second ? `${cfg.model}+${second.provider}:${second.model}`.slice(0, 120) : cfg.model, frames, kind: 'edit' });
  if (requestId === null) return fail(503, 'not-ready', 'Kine AI ještě není připravená.');

  // Výběr momentů chce trochu přemýšlení, ale ne nejvyšší (pomalejší a dražší) - "medium".
  const prompt = kineAiPrompt(request);
  // Velké zadání nebo druhý pokus appky: méně přemýšlení, ať se plán stihne do limitu.
  const thinking = kineAiPlanThinking(request);
  const accept = (text: string) => parseKinePlan(text, request);
  let plan: KineAiPlan | null = null;
  let answered = false;
  let usedProvider = cfg.provider;
  let inputTokens = 0;
  let outputTokens = 0;
  let failure: { status?: number; timeout?: boolean } = {};
  if (second) {
    // Druhý názor: oba plány naráz (každý nejvýš ~75 s), pak rozhodnutí, když na něj zbude čas.
    const [a, b] = await Promise.all([
      callKineAiChain(state.chains.plan, prompt, { thinking, maxOutputTokens: 16000, deadline: started + 78_000, accept }),
      callKineAi(second, prompt, { thinking, maxOutputTokens: 16000, timeoutMs: 75_000 }),
    ]);
    if (!a.ok) failure = { status: a.status, timeout: a.timeout };
    inputTokens += a.inputTokens + (b.ok ? b.inputTokens : 0);
    outputTokens += a.outputTokens + (b.ok ? b.outputTokens : 0);
    const planA = a.ok ? a.value : null;
    const planB = b.ok ? parseKinePlan(b.text, request) : null;
    answered = a.ok || b.ok;
    if (a.ok) usedProvider = a.cfg.provider;
    if (planA && planB && deadline - Date.now() >= 12_000) {
      const judged = await callKineAiChain(state.chains.plan, kineAiJudgePrompt(request, [planA, planB]), { thinking: 'low', deadline, accept });
      inputTokens += judged.inputTokens;
      outputTokens += judged.outputTokens;
      // Rozhodčí neřeší, co chybí a co je v titulcích špatně - opravy titulků (nezávisí na střizích) zůstanou z prvního plánu.
      plan = judged.ok ? { subs: planA.subs ?? planB.subs, ...judged.value } : planA;
    } else plan = planA ?? planB;
    if (!a.ok && planB) usedProvider = second.provider;
  } else {
    // Přemýšlení se počítá do výstupních tokenů - 16 000, ať na plán s efekty zbude místo.
    const result = await callKineAiChain(state.chains.plan, prompt, { thinking, maxOutputTokens: 16000, deadline, accept });
    if (!result.ok) failure = { status: result.status, timeout: result.timeout };
    inputTokens += result.inputTokens;
    outputTokens += result.outputTokens;
    answered = result.ok || result.inputTokens > 0;
    if (result.ok) {
      plan = result.value;
      usedProvider = result.cfg.provider;
    }
  }
  // Kontrola vlastního plánu (0176): chyby se změří z přepisu a AI je opraví. Jen když nějaké jsou (dotaz navíc
  // stojí limit klíče) a zbývá čas. Oprava platí, jen když má chyb měřitelně míň - jinak zůstane první plán (u KINE_AI_REVIEW stačí, že jich nemá víc).
  if (plan && !request.fast && deadline - Date.now() >= 25_000) {
    const problems = kineAiPlanProblems(request, plan);
    // KINE_AI_REVIEW = jiná AI jako střihač (třeba Claude po Gemini) - ta plán dotáhne i bez změřených chyb.
    const reviewer = state.chains.review;
    if (problems.length > 0 || (reviewer && !request.music)) {
      const fixed = await callKineAiChain(reviewer ? [reviewer] : state.chains.plan.slice(0, 1), kineAiReviewPrompt(request, plan, problems), { thinking: 'low', maxOutputTokens: 12000, deadline, accept });
      inputTokens += fixed.inputTokens;
      outputTokens += fixed.outputTokens;
      const after = fixed.ok ? kineAiProblemScore(kineAiPlanProblems(request, fixed.value)) : Infinity;
      if (fixed.ok && (after < kineAiProblemScore(problems) || (reviewer && after === kineAiProblemScore(problems)))) {
        plan = { subs: plan.subs, needs: fixed.value.cuts.length === plan.cuts.length ? plan.needs : plan.needs?.filter((n) => n.kind === 'music'), ...fixed.value, title: fixed.value.title || plan.title, description: fixed.value.description || plan.description, hashtags: fixed.value.hashtags.length > 0 ? fixed.value.hashtags : plan.hashtags };
      }
    }
  }
  if (!plan && !answered) {
    // Když AI vůbec neodpoví (výpadek, přetížení), pokus se hráči do denního stropu nepočítá - nic nestál.
    await supabaseServer.from('ai_requests').delete().eq('id', requestId);
    const code = aiFailureCode(failure);
    return fail(502, code, code === 'ai-timeout' ? 'AI nestihla odpovědět včas.' : code === 'ai-busy' ? 'Poskytovatel AI je přetížený nebo došel limit klíče.' : 'AI teď neodpověděla. Zkus to za chvíli.', { detail: failure.status ?? (failure.timeout ? 'timeout' : null), seconds: Math.round((Date.now() - started) / 1000) });
  }
  await supabaseServer.from('ai_requests').update({ ok: !!plan, input_tokens: inputTokens, output_tokens: outputTokens }).eq('id', requestId);
  if (!plan) return fail(502, 'ai-bad-answer', 'AI odpověděla, ale ne použitelným plánem střihů.');
  return NextResponse.json({ plan, provider: usedProvider, limit: state.access.limit, used: state.access.used + 1 }, { headers: noStore });
}
