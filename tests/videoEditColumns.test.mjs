/**
 * Test: prohlížeč smí u videa měnit jen sloupce, které mu databáze povoluje.
 *
 * Databáze (supabase-migration-zabezpeceni-a-limity.sql) pouští přihlášenému z prohlížeče
 * úpravu jen několika sloupců tabulky videos. Jeden sloupec navíc v .update({...}) shodí CELÉ
 * uložení hláškou "permission denied for table videos" - takhle od dodávky s placenou propagací
 * nešlo uložit žádnou úpravu videa (ani přepnout soukromé na veřejné). Tenhle test projde všechny
 * stránky a komponenty, které tabulku videos upravují klientem pro prohlížeč, a ohlásí sloupec,
 * který mezi povolenými není. Co potřebuje víc, má jít přes server (app/api/videos/...).
 *
 * Spustit:  node tests/videoEditColumns.test.mjs
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const koren = join(dirname(fileURLToPath(import.meta.url)), '..');
let prosly = 0;
let padly = 0;
function test(nazev, fn) {
  try { fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}

/** Sloupce, které migrace povoluje upravit z prohlížeče. */
function povolene() {
  const sql = readFileSync(join(koren, 'supabase-migration-zabezpeceni-a-limity.sql'), 'utf8');
  const kus = /table_name = 'videos'\s+and column_name in \(([^)]+)\)/.exec(sql);
  assert.ok(kus, 'v migraci chybí seznam povolených sloupců tabulky videos');
  return new Set([...kus[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
}

function soubory(slozka, out = []) {
  for (const jmeno of readdirSync(slozka)) {
    const cesta = join(slozka, jmeno);
    if (statSync(cesta).isDirectory()) {
      // Server (app/api) píše servisním klíčem - na ten se omezení sloupců nevztahuje.
      if (jmeno === 'api' || jmeno === 'node_modules' || jmeno.startsWith('.')) continue;
      soubory(cesta, out);
    } else if (/\.tsx?$/.test(jmeno)) out.push(cesta);
  }
  return out;
}

/** Tělo objektu rozdělí na položky podle čárek na nejvyšší úrovni (závorky a vnořené objekty drží pohromadě). */
function polozky(telo) {
  const out = [];
  let hloubka = 0;
  let od = 0;
  for (let i = 0; i < telo.length; i++) {
    const c = telo[i];
    if (c === '{' || c === '(' || c === '[') hloubka++;
    else if (c === '}' || c === ')' || c === ']') hloubka--;
    else if (c === ',' && hloubka === 0) {
      out.push(telo.slice(od, i));
      od = i + 1;
    }
  }
  out.push(telo.slice(od));
  return out.map((x) => x.replace(/\/\/[^\n]*/g, '').trim()).filter(Boolean);
}

/** Klíče objektu: "klíč: hodnota", zkrácené "klíč" i rozbalené "...(podmínka ? { klíč: hodnota } : {})". */
function klice(telo) {
  const out = [];
  for (const polozka of polozky(telo)) {
    if (polozka.startsWith('...')) {
      for (const vnitrek of polozka.matchAll(/\{([^{}]*)\}/g)) out.push(...klice(vnitrek[1]));
      continue;
    }
    const pojmenovany = /^([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(polozka);
    if (pojmenovany) out.push(pojmenovany[1]);
    else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(polozka)) out.push(polozka);
    else out.push(`?${polozka.slice(0, 30)}`);
  }
  return out;
}

/** Všechny supabase.from('videos').update({...}) v textu: řádek a klíče objektu. */
function upravy(text) {
  const out = [];
  const re = /supabase\s*\.from\('videos'\)\s*\.update\(\{/g;
  let m;
  while ((m = re.exec(text))) {
    let hloubka = 1;
    let i = re.lastIndex;
    while (i < text.length && hloubka > 0) {
      if (text[i] === '{') hloubka++;
      else if (text[i] === '}') hloubka--;
      i++;
    }
    out.push({ radek: text.slice(0, m.index).split('\n').length, klice: klice(text.slice(re.lastIndex, i - 1)) });
  }
  return out;
}

test('migrace povoluje známé sloupce (a jen ty)', () => {
  const p = povolene();
  for (const s of ['title', 'description', 'thumbnail_url', 'visibility', 'chapters', 'captions']) assert.ok(p.has(s), s);
  assert.ok(!p.has('has_paid_promotion') && !p.has('video_segments') && !p.has('hashtags') && !p.has('owner_id'));
});

test('rozbor úprav pozná všechny tvary zápisu', () => {
  const nalez = upravy("await supabase\n  .from('videos')\n  .update({\n    title,\n    thumbnail_url: x,\n    custom_thumbnail: f ? true : undefined,\n    ...(ok ? { video_segments: s } : {}),\n  })\n  .eq('id', id);");
  assert.equal(nalez.length, 1);
  assert.deepEqual(nalez[0].klice.sort(), ['custom_thumbnail', 'thumbnail_url', 'title', 'video_segments']);
  assert.deepEqual(upravy("supabase.from('videos').update({ visibility }).in('id', ids)")[0].klice, ['visibility']);
});

test('žádná stránka ani komponenta neupravuje z prohlížeče sloupec, který databáze nepovoluje', () => {
  const p = povolene();
  const spatne = [];
  let celkem = 0;
  for (const slozka of ['app', 'components']) {
    for (const soubor of soubory(join(koren, slozka))) {
      for (const u of upravy(readFileSync(soubor, 'utf8'))) {
        celkem++;
        for (const k of u.klice) if (!p.has(k)) spatne.push(`${relative(koren, soubor)}:${u.radek} -> ${k}`);
      }
    }
  }
  assert.ok(celkem >= 4, `našlo se jen ${celkem} úprav - rozbor asi přestal fungovat`);
  assert.deepEqual(spatne, [], 'tyhle sloupce musí ukládat server, ne prohlížeč');
});

test('placenou propagaci a úseky ukládá server', () => {
  const stranka = readFileSync(join(koren, 'app/your-videos/[id]/edit/page.tsx'), 'utf8');
  assert.match(stranka, /fetch\('\/api\/videos\/promotion'/);
  const routa = readFileSync(join(koren, 'app/api/videos/promotion/route.ts'), 'utf8');
  assert.match(routa, /video\.owner_id !== user\.id/, 'jen vlastník videa');
  assert.match(routa, /sanitizeSegments\(/, 'úseky se čistí na serveru');
  assert.match(routa, /allowRequest\(/, 'pojistka proti zahlcení');
});

console.log(`\n${prosly} prošlo, ${padly} spadlo`);
if (padly > 0) process.exit(1);
