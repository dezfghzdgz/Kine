/**
 * Test hudby v cloudu (lib/sounds.ts): jen zvukové soubory do 20 MB, limity počtu a místa,
 * název od hráče se nedostane do cesty v úložišti.
 *
 * Spustit:  node tests/sounds.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/sounds.ts');
const Z = await import(join(kam, 'sounds.js'));

let prosly = 0;
let padly = 0;
async function test(nazev, fn) {
  try { await fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}

await test('přípona: jen podporovaný zvuk', () => {
  assert.equal(Z.soundExt('Pisnicka.MP3'), 'mp3');
  assert.equal(Z.soundExt('a.flac'), 'flac');
  assert.equal(Z.soundExt('video.mp4'), null);
  assert.equal(Z.soundExt('program.exe'), null);
  assert.equal(Z.soundExt('bezpripony'), null);
});

await test('název: bez cesty a řídicích znaků, nejvýš 120 znaků', () => {
  assert.equal(Z.soundName('C:\\Hudba\\..\\tajne\\song.mp3'), 'song.mp3');
  assert.equal(Z.soundName('/home/x/../../etc/song.ogg'), 'song.ogg');
  assert.equal(Z.soundName('a\u0000b\n.mp3'), 'ab.mp3');
  assert.equal(Z.soundName('x'.repeat(300) + '.mp3').length, 120);
});

await test('požadavek: velikost do limitu, délka jen rozumná', () => {
  assert.deepEqual(Z.sanitizeSoundRequest({ name: 'song.mp3', sizeBytes: 1000, durationSeconds: 61.239 }), { name: 'song.mp3', ext: 'mp3', sizeBytes: 1000, durationSeconds: 61.24 });
  assert.equal(Z.sanitizeSoundRequest({ name: 'song.mp3', sizeBytes: Z.SOUND_MAX_BYTES + 1 }), null);
  assert.equal(Z.sanitizeSoundRequest({ name: 'song.mp3', sizeBytes: 0 }), null);
  assert.equal(Z.sanitizeSoundRequest({ name: 'song.txt', sizeBytes: 10 }), null);
  assert.equal(Z.sanitizeSoundRequest(null), null);
  assert.equal(Z.sanitizeSoundRequest({ name: 'song.wav', sizeBytes: 10, durationSeconds: -5 }).durationSeconds, null);
});

await test('limity: počet i celkové místo', () => {
  assert.equal(Z.soundFits([], 1000), 'ok');
  assert.equal(Z.soundFits(Array.from({ length: Z.SOUND_MAX_COUNT }, () => ({ sizeBytes: 1 })), 1), 'count');
  assert.equal(Z.soundFits([{ sizeBytes: Z.SOUND_MAX_TOTAL_BYTES - 10 }], 11), 'total');
  assert.equal(Z.soundFits([{ sizeBytes: Z.SOUND_MAX_TOTAL_BYTES - 10 }], 10), 'ok');
});

await test('cesta v úložišti: jen id účtu, id písničky a přípona', () => {
  assert.equal(Z.soundPath('u-1', 's-2', 'mp3'), 'u-1/s-2.mp3');
});

console.log(`\n${prosly} prošlo, ${padly} padlo`);
process.exit(padly ? 1 : 0);
