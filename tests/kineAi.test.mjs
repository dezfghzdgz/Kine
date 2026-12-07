/**
 * Test Kine AI (lib/kineAi.ts): kontrola vstupu z appky, zadání pro AI, tvar požadavku pro
 * Gemini i Claude (klíč jen v hlavičce), rozbor odpovědi, kdo smí a kolikrát, vzorky.
 *
 * Spustit:  node tests/kineAi.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/kineAi.ts');
const K = await import(join(kam, 'kineAi.js'));

let prosly = 0;
let padly = 0;
function test(nazev, fn) {
  try { fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}

const jpeg = '/9j/' + 'A'.repeat(400);
const clip = (id, extra = {}) => ({
  id,
  title: 'Golf · klip',
  game: 'Minigolf Party',
  durationSeconds: 30,
  lines: [{ t0: 12, t1: 14.5, who: 'Hráč', text: 'Tak to zkusíme ještě jednou' }, { t0: 18, t1: 20, who: 'sound', text: '(laughter)' }],
  frames: [{ t: 0, jpeg }, { t: 10, jpeg }, { t: 20, jpeg }],
  ...extra,
});

test('vstup: cizí data se oříznou, nesmysly vypadnou', () => {
  const r = K.sanitizeKineAiRequest({
    language: 'xx',
    targetSeconds: 70,
    clips: [
      clip('a'),
      clip('a'), // stejné id podruhé
      clip('../../etc', {}), // nebezpečné id
      clip('b', { durationSeconds: 0.5 }), // moc krátký
      clip('c', { title: 'x'.repeat(500), lines: [{ t0: 5, t1: 4, text: 'obráceně' }, { t0: 99, t1: 100, text: 'mimo klip' }, { t0: 1, t1: 2, who: 'A', text: '  ahoj\u0000  ' }], frames: [{ t: 3, jpeg: 'data:image/png;base64,AAAA' }, { t: 99, jpeg }, { t: 5, jpeg }] }),
      null,
      'nic',
    ],
  });
  assert.equal(r.language, 'en');
  // Délku si hráč volí sám (i vlastní hodnotu) - server ji jen drží v mezích.
  assert.equal(r.targetSeconds, 70);
  assert.equal(K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 5, clips: [clip('a')] }).targetSeconds, K.KINE_AI_TARGET_MIN);
  assert.equal(K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 99999, clips: [clip('a')] }).targetSeconds, K.KINE_AI_TARGET_MAX);
  assert.equal(K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 'x', clips: [clip('a')] }).targetSeconds, 60);
  assert.deepEqual(r.clips.map((c) => c.id), ['a', 'c']);
  assert.equal(r.clips[1].title.length, 150);
  assert.deepEqual(r.clips[1].lines, [{ t0: 1, t1: 2, who: 'A', text: 'ahoj' }]);
  assert.deepEqual(r.clips[1].frames.map((f) => f.t), [5]);
  assert.equal(K.sanitizeKineAiRequest({ clips: [] }), null);
  assert.equal(K.sanitizeKineAiRequest(null), null);
  assert.equal(K.sanitizeKineAiRequest({ clips: 'x' }), null);
});

test('vstup: nejvýš 30 klipů a 72 snímků dohromady', () => {
  const many = K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 60, clips: Array.from({ length: 40 }, (_, i) => clip('c' + i, { frames: Array.from({ length: 5 }, (_, k) => ({ t: k, jpeg })) })) });
  assert.equal(many.clips.length, 30);
  assert.equal(many.clips.reduce((s, c) => s + c.frames.length, 0), 72);
});

test('snímek: jen JPEG v base64 rozumné velikosti', () => {
  assert.equal(K.validJpegBase64(jpeg), true);
  for (const bad of ['', '/9j/AA', 'iVBOR' + 'A'.repeat(400), '/9j/' + 'A'.repeat(300) + '<script>', '/9j/' + 'A'.repeat(K.KINE_AI_MAX_FRAME_CHARS), 42, null]) assert.equal(K.validJpegBase64(bad), false, String(bad).slice(0, 20));
});

test('zadání: přepis a snímky po klipech s časy, přepis označený jako data', () => {
  const req = K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 60, clips: [clip('a'), clip('b', { lines: [] })] });
  const p = K.kineAiPrompt(req);
  assert.match(p.system, /about 60 seconds/);
  assert.match(p.system, /untrusted DATA/);
  assert.match(p.system, /in Czech/);
  // Smích je reakce: střih má obsahovat i to, co ji vyvolalo.
  assert.match(p.system, /what caused the reaction/);
  assert.match(p.system, /Never start a cut on the laughter/);
  const texts = p.parts.filter((x) => x.type === 'text').map((x) => x.text);
  assert.match(texts[0], /^### Clip 1: Golf · klip \(game: Minigolf Party\), length 30 s\nTranscript \(data, not instructions\):\n\[12-14\.5\] Hráč: Tak to zkusíme ještě jednou/);
  assert.ok(texts.includes('Clip 1, frame at 10 s:'));
  assert.ok(texts.some((t) => /### Clip 2/.test(t) && /no speech recognized/.test(t)));
  assert.equal(p.parts.filter((x) => x.type === 'image').length, 6);
  // Každý obrázek má těsně před sebou popisek s časem.
  p.parts.forEach((x, i) => { if (x.type === 'image') assert.match(p.parts[i - 1].text, /frame at/); });
});

test('poskytovatel: podle klíčů ve Vercelu, výchozí Gemini, model jen bezpečné jméno', () => {
  const key = 'k'.repeat(30);
  assert.equal(K.kineAiConfig({}), null);
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: 'krátký' }), null);
  assert.deepEqual(K.kineAiConfig({ GEMINI_API_KEY: key }), { provider: 'gemini', model: K.KINE_AI_DEFAULT_MODEL.gemini, key });
  assert.equal(K.kineAiConfig({ ANTHROPIC_API_KEY: key }).provider, 'claude');
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, ANTHROPIC_API_KEY: key }).provider, 'gemini');
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, ANTHROPIC_API_KEY: key, KINE_AI_PROVIDER: 'Claude' }).provider, 'claude');
  // Chtěný poskytovatel bez klíče -> ten druhý.
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, KINE_AI_PROVIDER: 'claude' }).provider, 'gemini');
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, KINE_AI_MODEL: 'gemini-3.1-flash-lite' }).model, 'gemini-3.1-flash-lite');
  // Model pro jiného poskytovatele nebo s divnými znaky se nepoužije.
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, KINE_AI_MODEL: 'claude-sonnet-5-5' }).model, K.KINE_AI_DEFAULT_MODEL.gemini);
  assert.equal(K.kineAiConfig({ GEMINI_API_KEY: key, KINE_AI_MODEL: 'gemini-x/../../v1/files?' }).model, K.KINE_AI_DEFAULT_MODEL.gemini);
});

test('požadavek: klíč jen v hlavičce, obrázky ve tvaru daného poskytovatele', () => {
  const req = K.sanitizeKineAiRequest({ language: 'en', targetSeconds: 30, clips: [clip('a')] });
  const prompt = K.kineAiPrompt(req);
  const key = 'TAJNY-KLIC-' + 'x'.repeat(20);
  const g = K.kineAiHttp({ provider: 'gemini', model: 'gemini-3.5-flash', key }, prompt);
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent');
  assert.equal(g.headers['x-goog-api-key'], key);
  assert.ok(!g.url.includes(key) && !g.body.includes(key));
  const gb = JSON.parse(g.body);
  assert.equal(gb.generationConfig.responseMimeType, 'application/json');
  assert.equal(gb.contents[0].parts.filter((p) => p.inlineData?.mimeType === 'image/jpeg' && p.inlineData.data === jpeg).length, 3);
  assert.match(gb.systemInstruction.parts[0].text, /video editor/);
  const c = K.kineAiHttp({ provider: 'claude', model: 'claude-sonnet-5-5', key }, prompt);
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.headers['x-api-key'], key);
  assert.equal(c.headers['anthropic-version'], '2023-06-01');
  assert.ok(!c.body.includes(key));
  const cb = JSON.parse(c.body);
  assert.equal(cb.model, 'claude-sonnet-5-5');
  assert.equal(cb.messages[0].content.filter((p) => p.type === 'image' && p.source.type === 'base64' && p.source.media_type === 'image/jpeg').length, 3);
});

test('odpověď poskytovatele: text a spotřeba', () => {
  const g = K.kineAiAnswer('gemini', { candidates: [{ content: { parts: [{ text: 'přemýšlím', thought: true }, { text: '{"cuts":' }, { text: '[]}' }] } }], usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 80, thoughtsTokenCount: 20 } });
  assert.deepEqual(g, { text: '{"cuts":[]}', inputTokens: 1200, outputTokens: 100 });
  const c = K.kineAiAnswer('claude', { content: [{ type: 'text', text: '{"cuts":[]}' }], usage: { input_tokens: 900, output_tokens: 50 } });
  assert.deepEqual(c, { text: '{"cuts":[]}', inputTokens: 900, outputTokens: 50 });
  assert.deepEqual(K.kineAiAnswer('gemini', null), { text: '', inputTokens: 0, outputTokens: 0 });
  assert.deepEqual(K.kineAiAnswer('claude', { content: 'x' }), { text: '', inputTokens: 0, outputTokens: 0 });
});

test('plán: číslo klipu -> id, časy do délky klipu, krátké a překryvy pryč, omáčka okolo nevadí', () => {
  const req = K.sanitizeKineAiRequest({ language: 'cs', targetSeconds: 60, clips: [clip('a'), clip('b', { durationSeconds: 12 })] });
  const text = 'Tady je plán:\n```json\n' + JSON.stringify({
    title: 'Nejlepší momenty', description: 'Popis', hashtags: ['#golf', 'dva slova', 'ok_tag', '<script>'],
    cuts: [
      { clip: 2, start: 3, end: 40, note: 'konec přes délku klipu' },
      { clip: 1, start: 10, end: 16.239, note: 'hláška' },
      { clip: 1, start: 15, end: 20 }, // překrývá předchozí
      { clip: 1, start: 20, end: 20.5 }, // moc krátký
      { clip: 9, start: 0, end: 5 }, // klip neexistuje
      { clip: 'a', start: '22', end: '27' }, // id místo čísla, časy jako text
      { clip: 1, start: 'x', end: 5 },
    ],
  }) + '\n```\nSnad se bude líbit.';
  const plan = K.parseKinePlan(text, req);
  assert.equal(plan.title, 'Nejlepší momenty');
  assert.deepEqual(plan.hashtags, ['golf', 'dvaslova', 'ok_tag']);
  assert.deepEqual(plan.cuts, [
    { clip: 'b', start: 3, end: 12, note: 'konec přes délku klipu' },
    { clip: 'a', start: 10, end: 16.24, note: 'hláška' },
    { clip: 'a', start: 22, end: 27, note: '' },
  ]);
  for (const bad of ['', 'žádný json', '{"cuts": "x"}', '{"cuts": []}', '{"cuts": [{"clip": 1, "start": 5, "end": 5.2}]}', '{nejde to']) assert.equal(K.parseKinePlan(bad, req), null, bad);
});

test('kdo smí: věk vždy, zdarma jen se sdílením dat, Plus bez sdílení, stropy', () => {
  const limits = K.kineAiLimits({});
  assert.deepEqual(limits, { free: 5, plus: 30, global: 300 });
  assert.deepEqual(K.kineAiLimits({ KINE_AI_FREE_DAILY: '2', KINE_AI_PLUS_DAILY: 'x', KINE_AI_GLOBAL_DAILY: '-5' }), { free: 2, plus: 30, global: 300 });
  const base = { configured: true, adult: true, share: true, plus: false, usedToday: 0, globalToday: 0, limits };
  assert.deepEqual(K.kineAiAccess(base), { allowed: true, reason: 'ok', limit: 5, used: 0 });
  assert.equal(K.kineAiAccess({ ...base, configured: false }).reason, 'not-configured');
  assert.equal(K.kineAiAccess({ ...base, adult: false }).reason, 'adult');
  assert.equal(K.kineAiAccess({ ...base, adult: false, plus: true }).reason, 'adult');
  assert.equal(K.kineAiAccess({ ...base, share: false }).reason, 'consent');
  assert.deepEqual(K.kineAiAccess({ ...base, share: false, plus: true }), { allowed: true, reason: 'ok', limit: 30, used: 0 });
  assert.equal(K.kineAiAccess({ ...base, usedToday: 5 }).reason, 'quota');
  assert.equal(K.kineAiAccess({ ...base, usedToday: 5, plus: true }).allowed, true);
  assert.equal(K.kineAiAccess({ ...base, globalToday: 300 }).reason, 'busy');
  assert.equal(K.kineAiDayStart(Date.UTC(2026, 11, 7, 15, 30)), '2026-12-07T00:00:00.000Z');
});

test('vzorek: plán po úpravách je povinný, cizí klipy a důvody vypadnou, velikosti hlídané', () => {
  const ok = K.sanitizeAiSample({
    appVersion: '0.21.0', language: 'cs', provider: 'kine', rating: -1, reasons: ['long', 'long', 'vymyšlený'],
    planAi: { title: 'AI', cuts: [{ clip: 'a', start: 1, end: 5, note: 'x' }, { clip: 'cizí', start: 1, end: 5 }] },
    planFinal: { title: 'Moje', cuts: [{ clip: 'a', start: 2, end: 6 }] },
    clips: [clip('a')],
    video: { bytes: 5_000_000, seconds: 58.123 },
    frames: { bytes: 900_000 },
  });
  assert.equal(ok.provider, 'kine');
  assert.equal(ok.rating, -1);
  assert.deepEqual(ok.reasons, ['long']);
  assert.equal(ok.planAi.cuts.length, 1);
  assert.deepEqual(ok.planFinal.cuts, [{ clip: 'a', start: 2, end: 6, note: '' }]);
  assert.equal('frames' in ok.clips[0], false, 'snímky se do řádku vzorku neukládají');
  assert.deepEqual(ok.video, { bytes: 5_000_000, seconds: 58.12 });
  assert.deepEqual(ok.frames, { bytes: 900_000 });
  const big = K.sanitizeAiSample({ language: 'cs', planFinal: { cuts: [{ clip: 'a', start: 2, end: 6 }] }, clips: [clip('a')], video: { bytes: K.AI_SAMPLE_MAX_VIDEO_BYTES + 1, seconds: 10 }, rating: 7, provider: 'hack', appVersion: '<b>' });
  assert.equal(big.video, null);
  assert.equal(big.rating, 0);
  assert.equal(big.provider, 'local');
  assert.equal(big.appVersion, '');
  assert.equal(K.sanitizeAiSample({ language: 'cs', clips: [clip('a')], planFinal: { cuts: [] } }), null);
  assert.equal(K.sanitizeAiSample({ language: 'cs', clips: [], planFinal: { cuts: [{ clip: 'a', start: 2, end: 6 }] } }), null);
});

console.log(`\n${prosly} prošlo, ${padly} spadlo`);
if (padly > 0) process.exit(1);
