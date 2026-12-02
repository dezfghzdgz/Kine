/**
 * Test pravidel spolupráce na videu (lib/collab.ts) - stejná pro web i appku
 * Kine Clipper (pozvánky z appky: /api/videos/collab-invite).
 *
 * Spustit:  node tests/collab.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/collab.ts');
const { MAX_COLLABORATORS, mutualIds, pickInvites, inviteMessage, isUuid } = await import(join(kam, 'collab.js'));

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

const me = '00000000-0000-4000-8000-000000000000';
const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const c = '33333333-3333-4333-8333-333333333333';
const d = '44444444-4444-4444-8444-444444444444';

await test('vzájemný odběr: jen lidi, které odebírám a kteří odebírají mě (bez sebe, bez dvojic)', () => {
  assert.deepEqual(mutualIds([a, b, b, me], [b, c, me], me), [b]);
  assert.deepEqual(mutualIds([], [a], me), []);
});

await test('pozvánky: jen vzájemný odběr, ne sám sobě, ne znovu, nejvýš 3 spolutvůrci', () => {
  assert.equal(MAX_COLLABORATORS, 3);
  const mutual = new Set([a, b, c, d]);
  const r = pickInvites([a, me, 'nesmysl', a, b, c, d], { me, mutual, existing: new Set() });
  assert.deepEqual(r.invite, [a, b, c]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ['self', 'invalid', 'limit']);
  // Už přizvaní se počítají do limitu; cizí člověk (bez vzájemného odběru) neprojde.
  const r2 = pickInvites([b, c, '55555555-5555-4555-8555-555555555555'], { me, mutual, existing: new Set([a, b]) });
  assert.deepEqual(r2.invite, [c]);
  assert.deepEqual(r2.rejected.map((x) => x.reason), ['already', 'not-mutual']);
  assert.deepEqual(pickInvites('x', { me, mutual, existing: new Set() }), { invite: [], rejected: [] });
});

await test('text pozvánky: bez řídicích znaků, nejvýš 300 znaků, jinak výchozí', () => {
  assert.equal(inviteMessage('Ahoj\n\tpojď', 'Klip'), 'Ahoj pojď');
  assert.equal(inviteMessage('x'.repeat(400), 'Klip').length, 300);
  assert.match(inviteMessage('', 'Klip z CS2'), /Klip z CS2/);
  assert.equal(isUuid(a), true);
  assert.equal(isUuid('a'), false);
});

console.log('\n' + prosly + ' kontrol prošlo');
