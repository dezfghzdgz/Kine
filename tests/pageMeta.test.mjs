/**
 * Test titulků a náhledů odkazů stránek (lib/pageMeta.ts): soukromá stránka jen titulek,
 * veřejná i popis, kanonickou adresu a náhled odkazu; a každá stránka, která titulek má
 * mít, ho má (app/<stránka>/layout.tsx) - žádné dva stejné.
 *
 * Spustit:  node tests/pageMeta.test.mjs
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prelozit } from './prelozit.mjs';

const koren = fileURLToPath(new URL('..', import.meta.url));
const kam = prelozit('lib/pageMeta.ts');
const { pageMeta } = await import(join(kam, 'pageMeta.js'));

let prosly = 0;
function test(nazev, fn) {
  try {
    fn();
    console.log('OK    ' + nazev);
    prosly++;
  } catch (e) {
    console.log('CHYBA ' + nazev + '\n      ' + e.message);
    process.exitCode = 1;
  }
}

test('soukromá stránka: jen titulek (popis a náhled zdědí z webu)', () => {
  assert.deepEqual(pageMeta('Settings'), { title: 'Settings' });
});

test('veřejná stránka: popis, kanonická adresa a náhled odkazu s " | Kine"', () => {
  const m = pageMeta('Explore', { path: '/explore', description: 'Popis.' });
  assert.equal(m.title, 'Explore');
  assert.equal(m.description, 'Popis.');
  assert.match(m.alternates.canonical, /\/explore$/);
  assert.equal(m.openGraph.title, 'Explore | Kine');
  assert.equal(m.openGraph.description, 'Popis.');
  assert.match(m.openGraph.url, /\/explore$/);
  assert.equal(m.twitter.title, 'Explore | Kine');
});

test('titulek s Kine se v náhledu odkazu nezdvojí; bez cesty žádná kanonická adresa', () => {
  const m = pageMeta('Kine Plus', { description: 'Popis.' });
  // Titulek stránky bez šablony webu - jinak by byl "Kine Plus | Kine".
  assert.deepEqual(m.title, { absolute: 'Kine Plus' });
  assert.deepEqual(pageMeta('Support Kine'), { title: { absolute: 'Support Kine' } });
  assert.equal(m.openGraph.title, 'Kine Plus');
  assert.equal(m.alternates, undefined);
  assert.equal(m.openGraph.url, undefined);
});

test('stránky mají vlastní titulek a žádné dva nejsou stejné', () => {
  const musi = ['download', 'plus', 'explore', 'sparks', 'search', 'terms', 'privacy', 'rules', 'login', 'signup', 'settings', 'upload'];
  const tituly = new Map();
  for (const dir of readdirSync(join(koren, 'app'))) {
    const soubor = join(koren, 'app', dir, 'layout.tsx');
    if (!existsSync(soubor)) continue;
    const m = readFileSync(soubor, 'utf8').match(/pageMeta\('([^']+)'/);
    if (!m) continue;
    assert.ok(!tituly.has(m[1]), `titulek "${m[1]}" mají ${tituly.get(m[1])} i ${dir}`);
    assert.ok(m[1].length <= 60, `titulek "${m[1]}" je moc dlouhý`);
    tituly.set(m[1], dir);
  }
  const maji = new Set(tituly.values());
  for (const dir of musi) assert.ok(maji.has(dir), `app/${dir}/layout.tsx nemá titulek`);
});

console.log(`\n${prosly} prošlo`);
