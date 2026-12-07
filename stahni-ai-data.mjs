#!/usr/bin/env node
/**
 * Stáhne vzorky pro zlepšování AI sestřihu ze serveru Kine do složky v TOMHLE počítači.
 *
 * Vzorky posílají jen hráči, kteří si v Kine Clipperu zapnuli sdílení dat. Tenhle skript je
 * přenese k tobě domů (kde se na nich dá trénovat) a zároveň dělá to, co slibují zásady
 * ochrany údajů: co si hráč na serveru smazal, smaže i z tvé kopie.
 *
 * POUŽITÍ (Windows: PowerShell ve složce, kde skript leží)
 *
 *     node stahni-ai-data.mjs                       stáhne nové vzorky do  <domovská složka>/kine-ai-data
 *     node stahni-ai-data.mjs D:\kine-ai-data       jiná cílová složka
 *     node stahni-ai-data.mjs --smazat-ze-serveru   po stažení smaže videa a snímky ze serveru (šetří úložiště)
 *
 * Pouštěj ho aspoň jednou za měsíc - zásady slibují, že smazaný vzorek zmizí z kopie do 30 dnů.
 *
 * KLÍČE
 *
 * Skript potřebuje adresu projektu Supabase a tajný klíč "service_role". Vezme je z prostředí,
 * nebo ze souboru .env.ai, který si vytvoříš vedle skriptu (dva řádky):
 *
 *     SUPABASE_URL=https://xxxxxxxx.supabase.co
 *     SUPABASE_SERVICE_ROLE_KEY=tajný klíč ze Supabase (Project Settings -> API)
 *
 * Soubor .env.ai NIKDY nenahrávej na GitHub ani nikomu neposílej - ten klíč umí s databází všechno.
 * (.gitignore soubory .env.* hlídá, při přetahování do GitHubu v prohlížeči si to ale pohlídej sám.)
 *
 * CO VZNIKNE
 *
 *     <složka>/vzorky/<id vzorku>/vzorek.json    plán od AI, plán po úpravách, hodnocení, přepis
 *     <složka>/vzorky/<id vzorku>/video.mp4      zmenšené video výsledku (když ho hráč poslal)
 *     <složka>/vzorky/<id vzorku>/frames.json    zmenšené snímky zdrojových klipů (když je poslal)
 *     <složka>/prehled.jsonl                     všechny vzorky po řádcích - vstup pro trénování
 *
 * Ve vzorcích není e-mail ani id účtu. Jsou v nich ale hlasy a obraz skutečných lidí: složku měj
 * jen pro sebe, nikam ji nenahrávej a disk měj zašifrovaný (BitLocker).
 *
 * Nepotřebuje nic instalovat - stačí Node.js 18 nebo novější.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUCKET = 'ai-data';
const args = process.argv.slice(2);
const deleteFromServer = args.includes('--smazat-ze-serveru');
const target = resolve(args.find((a) => !a.startsWith('--')) ?? join(homedir(), 'kine-ai-data'));

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), '.env.ai'));
loadEnvFile(join(process.cwd(), '.env.ai'));

const base = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
// Jen skutečný projekt Supabase (nebo tenhle počítač při zkoušce skriptu) - tajný klíč nikam jinam nepůjde.
if (!(/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) || /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(base)) || key.length < 20) {
  console.error('Chybí SUPABASE_URL nebo SUPABASE_SERVICE_ROLE_KEY (prostředí nebo soubor .env.ai vedle skriptu).');
  console.error('Adresa má vypadat jako https://xxxxxxxx.supabase.co - návod je nahoře v tomhle souboru.');
  process.exit(2);
}
// Starší klíče Supabase jsou JWT (posílají se i jako Bearer), novější "sb_secret_..." jen v hlavičce apikey.
const auth = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };

async function rest(path, init = {}) {
  const res = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...auth, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`databáze odpověděla ${res.status} na ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

async function all(table, select, order) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const page = await rest(`${table}?select=${select}&order=${order}&limit=500&offset=${offset}`);
    rows.push(...(page ?? []));
    if (!page || page.length < 500) return rows;
  }
}

/** Soubor z úložiště; null = na serveru není (appka ho nedonahrála nebo už je smazaný). */
async function download(path) {
  const res = await fetch(`${base}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: auth });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`úložiště odpovědělo ${res.status} na ${path}`);
  return Buffer.from(await res.arrayBuffer());
}

async function removeFromStorage(paths) {
  for (let i = 0; i < paths.length; i += 100) {
    const res = await fetch(`${base}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths.slice(i, i + 100) }) });
    if (!res.ok) throw new Error(`mazání z úložiště selhalo (${res.status})`);
  }
}

const isId = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const samplesDir = join(target, 'vzorky');
mkdirSync(samplesDir, { recursive: true });
console.log(`Cílová složka: ${target}`);

// 1) Co si hráči smazali (nebo zmizelo se smazaným účtem), smazat i tady - a zbylé soubory na serveru.
const deleted = (await all('ai_deleted', 'sample_id', 'deleted_at.asc')).map((r) => r.sample_id).filter(isId);
let removedLocal = 0;
for (const id of deleted) {
  const dir = join(samplesDir, id);
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
    removedLocal += 1;
  }
}
if (deleted.length > 0) await removeFromStorage(deleted.flatMap((id) => [`${id}/video.mp4`, `${id}/frames.json`]));
const gone = new Set(deleted);

// 2) Nové vzorky. Sloupec user_id se schválně nestahuje - v kopii k trénování nemá co dělat.
const samples = await all('ai_samples', 'id,created_at,app_version,language,provider,rating,reasons,plan_ai,plan_final,clips,video_path,video_seconds,frames_path,exported_at', 'created_at.asc');
let added = 0;
let files = 0;
let freed = 0;
for (const s of samples) {
  if (!isId(s.id) || gone.has(s.id)) continue;
  const dir = join(samplesDir, s.id);
  const fresh = !existsSync(join(dir, 'vzorek.json'));
  mkdirSync(dir, { recursive: true });
  const have = { video: existsSync(join(dir, 'video.mp4')), frames: existsSync(join(dir, 'frames.json')) };
  const wanted = [
    ['video', s.video_path, 'video.mp4'],
    ['frames', s.frames_path, 'frames.json'],
  ];
  const onServer = [];
  for (const [kind, path, name] of wanted) {
    // Cesta musí patřit tomuhle vzorku - nic jiného se z úložiště nestahuje ani nemaže.
    if (typeof path !== 'string' || path !== `${s.id}/${name}`) continue;
    if (!have[kind]) {
      const data = await download(path);
      if (data) {
        writeFileSync(join(dir, name), data);
        have[kind] = true;
        files += 1;
      }
    }
    if (have[kind]) onServer.push(path);
  }
  const { video_path: _v, frames_path: _f, exported_at: _e, ...keep } = s;
  writeFileSync(join(dir, 'vzorek.json'), JSON.stringify({ ...keep, has_video: have.video, has_frames: have.frames }, null, 2));
  if (fresh) added += 1;
  if (deleteFromServer && onServer.length > 0) {
    await removeFromStorage(onServer);
    await rest(`ai_samples?id=eq.${s.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ video_path: null, frames_path: null, exported_at: new Date().toISOString() }) });
    freed += onServer.length;
  } else if (!s.exported_at) {
    await rest(`ai_samples?id=eq.${s.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ exported_at: new Date().toISOString() }) });
  }
}

// 3) Přehled všech vzorků, které tu teď jsou (jeden na řádek).
const lines = [];
let bytes = 0;
for (const id of readdirSync(samplesDir).sort()) {
  const dir = join(samplesDir, id);
  const file = join(dir, 'vzorek.json');
  if (!isId(id) || !existsSync(file)) continue;
  lines.push(JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), dir: `vzorky/${id}` }));
  for (const name of readdirSync(dir)) bytes += statSync(join(dir, name)).size;
}
writeFileSync(join(target, 'prehled.jsonl'), lines.join('\n') + (lines.length ? '\n' : ''));

console.log(`Nových vzorků: ${added}, stažených souborů: ${files}, smazáno podle přání hráčů: ${removedLocal}.`);
if (deleteFromServer) console.log(`Ze serveru uvolněno souborů: ${freed}.`);
console.log(`Celkem tu je ${lines.length} vzorků (${(bytes / 1024 / 1024).toFixed(1)} MB). Přehled: ${join(target, 'prehled.jsonl')}`);
