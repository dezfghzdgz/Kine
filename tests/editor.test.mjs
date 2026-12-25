/**
 * Test Kine Editoru (lib/editor): projekt (dělení, zkracování, skupiny), zvuk a automatický střih.
 *
 * Spustit:  node tests/editor.test.mjs
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/editor/project.ts', 'lib/editor/auto.ts', 'lib/editor/draw.ts', 'lib/editor/text.ts');
const P = await import(join(kam, 'project.js'));
const A = await import(join(kam, 'auto.js'));
const S = await import(join(kam, 'audio.js'));
const D = await import(join(kam, 'draw.js'));

let prosly = 0;
let padly = 0;
function test(nazev, fn) {
  try { fn(); console.log('OK    ' + nazev); prosly++; }
  catch (e) { console.log('CHYBA ' + nazev + '\n      ' + e.message); padly++; }
}
const media = (duration = 20) => ({ name: 'v', duration, width: 1920, height: 1080, audio: true });
const make = (...parts) => ({ ...P.newProject('t'), medias: { a: media(), b: media() }, clips: parts.map(([m, i, o, extra]) => ({ ...P.newClip(m, i, o), ...extra })) });

test('čas výsledku <-> vteřina videa i se zrychlením', () => {
  const p = make(['a', 2, 6, { speed: 2 }], ['b', 0, 3]);
  assert.equal(P.totalSeconds(p), 5);
  assert.deepEqual(P.startsOf(p), [0, 2]);
  assert.equal(P.locate(p, 1).src, 4);
  assert.equal(P.locate(p, 2).index, 1);
  assert.equal(P.locate(p, 99).src, 3);
});
test('rozdělení: efekty zůstanou tam, kam patří; moc blízko kraje se nedělí', () => {
  const p = make(['a', 0, 10, { hits: [{ at: 2, kind: 'punch' }, { at: 7, kind: 'flash' }], transition: 'fade' }]);
  const s = P.splitAt(p, 5);
  assert.deepEqual(s.clips.map((c) => [c.in, c.out, c.hits.length, c.transition]), [[0, 5, 1, 'fade'], [5, 10, 1, 'none']]);
  assert.notEqual(s.clips[0].id, s.clips[1].id);
  assert.equal(P.splitAt(p, 0.05), p);
  assert.equal(P.totalSeconds(s), 10);
});
test('zkrácení drží meze videa', () => {
  const p = make(['a', 5, 10]);
  const id = p.clips[0].id;
  assert.equal(P.trim(p, id, 'out', 99).clips[0].out, 20);
  assert.equal(P.trim(p, id, 'in', -3).clips[0].in, 0);
  assert.ok(P.trim(p, id, 'in', 10).clips[0].in <= 10 - P.MIN_CLIP);
});
test('skupina se srovná k sobě a posouvá i kopíruje jako jeden kus', () => {
  let p = make(['a', 0, 1], ['b', 0, 1], ['a', 1, 2], ['b', 1, 2]);
  const [w, x, y, z] = p.clips.map((c) => c.id);
  p = P.group(p, [w, y]);
  assert.deepEqual(p.clips.map((c) => c.id), [w, y, x, z]);
  assert.deepEqual(P.unitOf(p, y), [w, y]);
  assert.deepEqual(P.moveUnit(p, w, 1).clips.map((c) => c.id), [x, w, y, z]);
  assert.equal(P.moveUnit(p, w, -1), p);
  const d = P.duplicate(p, y);
  assert.equal(d.clips.length, 6);
  assert.notEqual(d.clips[2].group, d.clips[0].group);
  assert.equal(d.clips[2].group, d.clips[3].group);
  assert.equal(P.group(p, [x]), p);
  assert.ok(P.ungroup(p, w).clips.every((c) => !c.group));
});
test('přesun na jiné místo a skok mezi střihy', () => {
  let p = make(['a', 0, 2], ['b', 0, 3], ['a', 2, 4], ['b', 3, 4]);
  const [w, x, y, z] = p.clips.map((c) => c.id);
  assert.deepEqual(P.placeUnit(p, w, 2).clips.map((c) => c.id), [x, y, w, z]);
  assert.deepEqual(P.placeUnit(p, z, 0).clips.map((c) => c.id), [z, w, x, y]);
  assert.equal(P.placeUnit(p, x, 1), p);
  const g = P.group(p, [w, x]);
  assert.deepEqual(P.placeUnit(g, x, 9).clips.map((c) => c.id), [y, z, w, x]);
  assert.deepEqual(P.unitSpans(g).map((u) => [u.ids.length, u.start, u.end]), [[2, 0, 5], [1, 5, 7], [1, 7, 8]]);
  assert.deepEqual([P.nextCut(p, 0, 1), P.nextCut(p, 2, 1), P.nextCut(p, 7.5, 1), P.nextCut(p, 5.1, -1), P.nextCut(p, 6, -1), P.nextCut(p, 0, -1)], [2, 5, 8, 2, 5, 0]);
});
test('smazání uklidí nepoužité video; poškozený projekt neprojde nebo se opraví', () => {
  const p = make(['a', 0, 1], ['b', 0, 1]);
  assert.deepEqual(Object.keys(P.removeClips(p, [p.clips[0].id]).medias), ['b']);
  assert.equal(P.sanitizeProject({ id: 1 }), null);
  const s = P.sanitizeProject({ ...p, format: '4:3', clips: [{ ...p.clips[0], look: 'x', speed: 900, sounds: [{ at: 1, kind: 'cizi', volume: 1 }] }, { media: 'neni', in: 0, out: 1 }] });
  assert.deepEqual([s.format, s.clips.length, s.clips[0].look, s.clips[0].speed, s.clips[0].sounds.length], ['9:16', 1, 'none', 4, 0]);
});
test('rychlost zvuku: délka se změní, výška tónu ne', () => {
  const rate = 16000;
  const tone = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
  const crossings = (d) => { let n = 0; for (let i = 1; i < d.length; i++) if (d[i - 1] < 0 && d[i] >= 0) n++; return n / (d.length / rate); };
  for (const speed of [0.5, 1.5, 2]) {
    const [out] = S.stretch([tone], speed, rate);
    assert.ok(Math.abs(out.length - tone.length / speed) < 3);
    assert.ok(Math.abs(crossings(out.subarray(800, out.length - 800)) - 440) < 8, `${speed}: ${crossings(out)}`);
  }
});
test('kraj střihu si najde ticho', () => {
  const level = Float32Array.from({ length: 100 }, (_, i) => (i === 47 ? 0.001 : 0.5));
  assert.equal(S.calmEdge(level, 10, 5, 0.7), 4.7);
});
const heard = (id, peaks, duration = 20) => ({ media: id, duration, moments: { peaks, quiet: [] }, level: new Float32Array(duration * 10).fill(0.2) });
test('automatický střih: vezme výrazná místa ze všech videí a drží délku', () => {
  const list = [heard('a', [{ t: 5, strength: 3 }, { t: 15, strength: 1 }]), heard('b', [{ t: 8, strength: 2 }]), heard('c', [])];
  const clips = A.autoCut(list, { style: 'auto', target: 15 });
  assert.deepEqual([...new Set(clips.map((c) => c.media))], ['a', 'b', 'c']);
  assert.ok(clips.some((c) => c.media === 'a' && c.in < 5 && c.out > 5));
  assert.ok(P.totalSeconds({ clips }) <= 15 * 1.15 + 0.01);
  assert.ok(clips.every((c) => c.look === 'none' && c.hits.every((h) => h.kind === 'punch')));
});
test('s hudbou končí střihy na dobách', () => {
  const music = { durationSeconds: 12, bpm: 120, beats: Array.from({ length: 24 }, (_, i) => i * 0.5), drops: [], sections: [] };
  const clips = A.autoCut([heard('a', [{ t: 5, strength: 3 }]), heard('b', [{ t: 9, strength: 3 }])], { style: 'montage', target: 30, music });
  let t = 0;
  for (const c of clips) { t += P.clipSeconds(c); assert.ok(Math.abs(t * 2 - Math.round(t * 2)) < 0.01, String(t)); }
});
test('plán od Kine AI: časy efektů na vteřiny videa, neznámé hodnoty neprojdou', () => {
  const { title, clips } = A.clipsFromPlan({ title: 'x', cuts: [{ clip: 'a', start: 3, end: 8, speed: 0.5, filter: 'teal', transition: 'glitch', hits: [{ at: 2, kind: 'slam' }], sfx: 'boom', sfxAt: 2, text: 'ahoj' }, { clip: 'cizi', start: 0, end: 5 }, { clip: 'a', start: 5, end: 5.1 }] }, [{ id: 'a', duration: 20 }]);
  assert.equal(title, 'x');
  assert.equal(clips.length, 1);
  assert.deepEqual(clips[0].hits, [{ at: 5, kind: 'punch' }, { at: 5, kind: 'flash' }]);
  assert.deepEqual([clips[0].look, clips[0].transition, clips[0].sounds[0].at, clips[0].texts[0].at], ['teal', 'flash', 5, 3]);
  assert.deepEqual(A.clipsFromPlan('nesmysl', []).clips, []);
});
test('pohyb: úder dozní, přechod je jen na začátku', () => {
  const c = { ...P.newClip('a', 0, 5), hits: [{ at: 2, kind: 'punch' }], transition: 'fade' };
  assert.equal(D.motionAt(c, 0).black, 1);
  assert.equal(D.motionAt(c, 1).black, 0);
  assert.ok(D.motionAt(c, 2.01).zoom > 1.1);
  assert.equal(D.motionAt(c, 3).zoom, 1);
});
console.log(`\n${prosly} prošlo, ${padly} spadlo`);
if (padly) process.exit(1);
