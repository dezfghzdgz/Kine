/**
 * Test stropu na čekání na databázi u titulků a náhledů odkazů (lib/fetchDeadline.ts):
 * rychlá odpověď projde beze změny, pomalá skončí chybou po stropu (stránka se pošle
 * s obecným titulkem), a pozdní odpověď ani pozdní chyba už nic nerozbijí.
 *
 * Spustit:  node tests/fetchDeadline.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/fetchDeadline.ts');
const { fetchWithDeadline } = await import(join(kam, 'fetchDeadline.js'));

let prosly = 0;
async function test(nazev, fn) {
  try {
    await fn();
    console.log('OK    ' + nazev);
    prosly++;
  } catch (e) {
    console.log('CHYBA ' + nazev + '\n      ' + e.message);
    process.exitCode = 1;
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let unhandled = 0;
process.on('unhandledRejection', () => {
  unhandled++;
});

await test('rychlá odpověď projde beze změny (i parametry)', async () => {
  const seen = [];
  const f = fetchWithDeadline(async (input, init) => {
    seen.push([input, init?.method]);
    return 'odpověď';
  }, 200);
  assert.equal(await f('https://db/x', { method: 'POST' }), 'odpověď');
  assert.deepEqual(seen, [['https://db/x', 'POST']]);
});

await test('pomalá odpověď: chyba po stropu, ne až po odpovědi', async () => {
  const started = Date.now();
  const f = fetchWithDeadline(() => wait(600).then(() => 'pozdě'), 60);
  // AbortError: klient Supabase takovou chybu neopakuje (jinak by čekal na každý pokus znovu).
  await assert.rejects(() => f('https://db/x'), (e) => e.name === 'AbortError' && /bez odpovědi/.test(e.message));
  assert.ok(Date.now() - started < 400, `trvalo ${Date.now() - started} ms`);
});

await test('chyba sítě se předá dál hned', async () => {
  const f = fetchWithDeadline(async () => {
    throw new TypeError('fetch failed');
  }, 200);
  await assert.rejects(() => f('https://db/x'), /fetch failed/);
});

await test('pozdní chyba po stropu nikde nevybublá', async () => {
  const f = fetchWithDeadline(() => wait(120).then(() => Promise.reject(new Error('pozdní chyba'))), 30);
  await assert.rejects(() => f('https://db/x'), /bez odpovědi/);
  await wait(200);
  assert.equal(unhandled, 0);
});

console.log(`\n${prosly} prošlo`);
