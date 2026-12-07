/**
 * Test skriptu stahni-ai-data.mjs proti napodobenině Supabase na tomhle počítači:
 * stáhne vzorky i soubory, nestahuje id účtu, smazané vzorky smaže i z místní kopie,
 * s --smazat-ze-serveru uvolní úložiště a cizí cestu v úložišti nechá být.
 *
 * Spustit:  node tests/stahniAiData.test.mjs
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../stahni-ai-data.mjs', import.meta.url));
const KEY = 'zkusebni-klic-' + 'x'.repeat(20);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

let prosly = 0;
let padly = 0;
async function test(nazev, fn) {
  try { await fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}

const state = {
  samples: [
    { id: A, user_id: 'tajne-id-uctu', created_at: '2026-12-01T10:00:00Z', app_version: '0.21.0', language: 'cs', provider: 'kine', rating: 1, reasons: [], plan_ai: { cuts: [] }, plan_final: { cuts: [{ clip: 'a', start: 1, end: 5 }] }, clips: [], video_path: `${A}/video.mp4`, video_seconds: 12, frames_path: `${A}/frames.json`, exported_at: null },
    // Cesta, která vzorku nepatří - skript ji nesmí stáhnout ani smazat.
    { id: B, user_id: 'jine-id', created_at: '2026-12-02T10:00:00Z', app_version: '0.21.0', language: 'en', provider: 'local', rating: -1, reasons: ['long'], plan_ai: null, plan_final: { cuts: [] }, clips: [], video_path: `${A}/video.mp4`, video_seconds: null, frames_path: null, exported_at: null },
  ],
  deleted: [],
  files: { [`${A}/video.mp4`]: Buffer.from('VIDEO-A'), [`${A}/frames.json`]: Buffer.from('{"frames":[]}') },
  log: [],
  badAuth: 0,
};

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.headers.apikey !== KEY) state.badAuth += 1;
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const json = (v, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
    state.log.push(`${req.method} ${url.pathname}${url.search}`);
    if (req.method === 'GET' && url.pathname === '/rest/v1/ai_deleted') return json(Number(url.searchParams.get('offset')) > 0 ? [] : state.deleted.map((sample_id) => ({ sample_id })));
    if (req.method === 'GET' && url.pathname === '/rest/v1/ai_samples') {
      const cols = url.searchParams.get('select').split(',');
      return json(Number(url.searchParams.get('offset')) > 0 ? [] : state.samples.map((s) => Object.fromEntries(cols.map((c) => [c, s[c]]))));
    }
    if (req.method === 'PATCH' && url.pathname === '/rest/v1/ai_samples') {
      const id = url.searchParams.get('id').replace('eq.', '');
      Object.assign(state.samples.find((s) => s.id === id), JSON.parse(body));
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'GET' && url.pathname.startsWith('/storage/v1/object/ai-data/')) {
      const file = state.files[decodeURIComponent(url.pathname.slice('/storage/v1/object/ai-data/'.length))];
      if (!file) return json({ error: 'not found' }, 404);
      res.writeHead(200);
      return res.end(file);
    }
    if (req.method === 'DELETE' && url.pathname === '/storage/v1/object/ai-data') {
      for (const p of JSON.parse(body).prefixes) delete state.files[p];
      return json([]);
    }
    json({ error: 'neznámé' }, 500);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const dir = mkdtempSync(join(tmpdir(), 'kine-ai-data-'));
// Skript běží jako samostatný proces a ptá se serveru v tomhle procesu - proto asynchronně (synchronní čekání by server zablokovalo).
const exec = promisify(execFile);
const run = async (...extra) => (await exec(process.execPath, [script, dir, ...extra], { env: { ...process.env, SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: KEY }, encoding: 'utf8', timeout: 30000 })).stdout;

await test('první běh: vzorky i soubory jsou v počítači, bez id účtu', async () => {
  const out = await run();
  assert.match(out, /Nových vzorků: 2, stažených souborů: 2/);
  const a = JSON.parse(readFileSync(join(dir, 'vzorky', A, 'vzorek.json'), 'utf8'));
  assert.equal(a.rating, 1);
  assert.equal(a.has_video, true);
  assert.equal('user_id' in a, false);
  assert.equal(readFileSync(join(dir, 'vzorky', A, 'video.mp4'), 'utf8'), 'VIDEO-A');
  assert.ok(existsSync(join(dir, 'vzorky', A, 'frames.json')));
  // Vzorek B ukazoval na cizí soubor - nestáhl se.
  assert.equal(existsSync(join(dir, 'vzorky', B, 'video.mp4')), false);
  const lines = readFileSync(join(dir, 'prehled.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.id), [A, B]);
  assert.ok(!readFileSync(join(dir, 'prehled.jsonl'), 'utf8').includes('tajne-id-uctu'));
  assert.ok(state.log.every((l) => !l.includes('user_id')), 'sloupec user_id se vůbec nežádá');
  assert.equal(state.badAuth, 0);
  assert.ok(state.samples.every((s) => s.exported_at), 'na serveru je poznamenáno, že je vzorek stažený');
});

await test('druhý běh nic nestahuje znovu', async () => {
  const before = state.log.length;
  const out = await run();
  assert.match(out, /Nových vzorků: 0, stažených souborů: 0/);
  assert.ok(!state.log.slice(before).some((l) => l.startsWith('GET /storage')));
});

await test('smazaný vzorek zmizí z počítače i ze serveru', async () => {
  state.deleted.push(A);
  state.samples = state.samples.filter((s) => s.id !== A);
  const out = await run();
  assert.match(out, /smazáno podle přání hráčů: 1/);
  assert.equal(existsSync(join(dir, 'vzorky', A)), false);
  assert.deepEqual(Object.keys(state.files), []);
  assert.ok(!readFileSync(join(dir, 'prehled.jsonl'), 'utf8').includes(A));
});

await test('--smazat-ze-serveru uvolní úložiště jen u souborů, které jsou v počítači', async () => {
  state.samples.push({ id: C, user_id: 'x', created_at: '2026-12-03T10:00:00Z', app_version: '0.21.0', language: 'cs', provider: 'kine', rating: 0, reasons: [], plan_ai: null, plan_final: { cuts: [] }, clips: [], video_path: `${C}/video.mp4`, video_seconds: 5, frames_path: `${C}/frames.json`, exported_at: null });
  state.files[`${C}/video.mp4`] = Buffer.from('VIDEO-C');
  // frames.json appka nedonahrála - na serveru není, takže není co mazat ani stahovat.
  const out = await run('--smazat-ze-serveru');
  assert.match(out, /Ze serveru uvolněno souborů: 1/);
  assert.equal(readFileSync(join(dir, 'vzorky', C, 'video.mp4'), 'utf8'), 'VIDEO-C');
  assert.deepEqual(Object.keys(state.files), []);
  const c = state.samples.find((s) => s.id === C);
  assert.equal(c.video_path, null);
  assert.ok(c.exported_at);
});

await test('bez klíče nebo s cizí adresou se nic nepošle', async () => {
  const before = state.log.length;
  for (const env of [{ SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: '' }, { SUPABASE_URL: 'https://evil.example.com', SUPABASE_SERVICE_ROLE_KEY: KEY }]) {
    await assert.rejects(exec(process.execPath, [script, dir], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', cwd: dir, timeout: 30000 }));
  }
  assert.equal(state.log.length, before);
});

server.close();
console.log(`\n${prosly} prošlo, ${padly} spadlo`);
if (padly > 0) process.exit(1);
