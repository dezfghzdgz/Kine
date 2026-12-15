/**
 * Test přihlášení přes Google / Discord (lib/oauth.ts): bez proměnné se nic neukáže,
 * berou se jen známí poskytovatelé a návrat vede vždy na /auth/callback téhož webu.
 *
 * Spustit:  node tests/oauth.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/oauth.ts');
const O = await import(join(kam, 'oauth.js'));

let prosly = 0;
let padly = 0;
async function test(nazev, fn) {
  try { await fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}

await test('bez nastavení není zapnutý nikdo', () => {
  assert.deepEqual(O.parseOAuthProviders(undefined), []);
  assert.deepEqual(O.parseOAuthProviders(''), []);
});

await test('jen známí poskytovatelé, bez opakování, v pořadí zápisu', () => {
  assert.deepEqual(O.parseOAuthProviders(' Discord, google ,sms,google,steam'), ['discord', 'google']);
});

await test('návrat vede na /auth/callback a cíl je zakódovaný', () => {
  assert.equal(O.oauthRedirectUrl('https://www.playkine.com/', null), 'https://www.playkine.com/auth/callback');
  assert.equal(O.oauthRedirectUrl('https://www.playkine.com', '/connect?code=abc'), 'https://www.playkine.com/auth/callback?next=%2Fconnect%3Fcode%3Dabc');
});

await test('v appce Kine do PC se Google nenabízí', () => {
  assert.deepEqual(O.oauthProvidersFor('Mozilla/5.0 Chrome/140 Electron/38 KineDesktop/0.28.0', ['google', 'discord']), ['discord']);
  assert.deepEqual(O.oauthProvidersFor('Mozilla/5.0 Chrome/140', ['google', 'discord']), ['google', 'discord']);
});

console.log(`\n${prosly} prošlo, ${padly} padlo`);
process.exit(padly ? 1 : 0);
