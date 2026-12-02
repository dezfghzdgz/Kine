/**
 * Placená propagace a úvod (lib/videoSegments.ts) a kdo vidí reklamy (lib/ads.ts).
 *
 * Spustit:  node tests/videoSegments.test.mjs
 */

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { prelozit } from './prelozit.mjs';

const kam = prelozit('lib/videoSegments.ts', 'lib/ads.ts', 'lib/plus.ts');
const seg = await import(join(kam, 'videoSegments.js'));
const ads = await import(join(kam, 'ads.js'));

// --- srovnání úseků --------------------------------------------------------------
{
  const raw = [
    { kind: 'sponsor', start: 90, end: 150 },
    { kind: 'intro', start: 0, end: 12 },
    { kind: 'sponsor', start: 140, end: 170 }, // překryv se stejným druhem -> slít
    { kind: 'nuke', start: 10, end: 20 }, // neznámý druh
    { kind: 'sponsor', start: 300, end: 301 }, // moc krátký
    { kind: 'sponsor', start: 'a', end: 20 }, // rozbitý
    { kind: 'intro', start: 200, end: 230 }, // druhý úvod -> pryč
    { kind: 'sponsor', start: 590, end: 700 }, // za koncem videa -> ořez
    null,
  ];
  assert.deepEqual(seg.sanitizeSegments(raw, 620), [
    { kind: 'intro', start: 0, end: 12 },
    { kind: 'sponsor', start: 90, end: 170 },
    { kind: 'sponsor', start: 590, end: 620 },
  ]);
  assert.deepEqual(seg.sanitizeSegments('x'), []);
  assert.deepEqual(seg.sanitizeSegments([{ kind: 'intro', start: 700, end: 720 }]), [], 'úvod nejpozději do 10:00');
  // Jiný druh přes sebe: ořízne se za předchozí.
  assert.deepEqual(seg.sanitizeSegments([{ kind: 'intro', start: 0, end: 20 }, { kind: 'sponsor', start: 15, end: 40 }]), [
    { kind: 'intro', start: 0, end: 20 },
    { kind: 'sponsor', start: 20, end: 40 },
  ]);
  const many = Array.from({ length: 30 }, (_, i) => ({ kind: 'sponsor', start: i * 10, end: i * 10 + 5 }));
  assert.equal(seg.sanitizeSegments(many).length, seg.MAX_SEGMENTS);
}

// --- kde video je, kam skočit, co ukázat -------------------------------------------
{
  const list = seg.sanitizeSegments([
    { kind: 'intro', start: 0, end: 10 },
    { kind: 'sponsor', start: 60, end: 90 },
    { kind: 'sponsor', start: 90.3, end: 120 },
  ]);
  assert.equal(seg.segmentAt(list, 5)?.kind, 'intro');
  assert.equal(seg.segmentAt(list, 9.8), null, 'těsně před koncem už nic (přeskok by jen cukl)');
  assert.equal(seg.segmentAt(list, 75)?.kind, 'sponsor');
  assert.equal(seg.segmentAt(list, 30), null);
  assert.equal(seg.skipTarget(list, seg.segmentAt(list, 75)), 120, 'navazující propagace naráz');

  const sponsor = seg.segmentAt(list, 75);
  const intro = seg.segmentAt(list, 3);
  assert.equal(seg.segmentAction(sponsor, { kinePlus: false, pref: 'auto', dismissed: false }), 'label', 'bez Plus jen štítek');
  assert.equal(seg.segmentAction(sponsor, { kinePlus: true, pref: 'button', dismissed: false }), 'button');
  assert.equal(seg.segmentAction(sponsor, { kinePlus: true, pref: 'auto', dismissed: false }), 'auto');
  assert.equal(seg.segmentAction(sponsor, { kinePlus: true, pref: 'auto', dismissed: true }), 'label', 'po Vrátit už ne');
  assert.equal(seg.segmentAction(intro, { kinePlus: false, pref: 'button', dismissed: false }), 'button', 'úvod přeskočí každý');
  assert.equal(seg.segmentAction(null, { kinePlus: true, pref: 'auto', dismissed: false }), 'none');
  assert.equal(seg.sponsorSeconds(list), 59.7);
}

// --- časy a řádky editoru -----------------------------------------------------------
{
  assert.equal(seg.parseClock('1:20'), 80);
  assert.equal(seg.parseClock('1:02:03'), 3723);
  assert.equal(seg.parseClock('75'), 75);
  assert.equal(seg.parseClock('0:05.5'), 5.5);
  assert.equal(seg.parseClock('1:75'), null);
  assert.equal(seg.parseClock('abc'), null);
  assert.equal(seg.parseClock(''), null);
  assert.equal(seg.formatClock(65), '1:05');
  assert.equal(seg.formatClock(3723), '1:02:03');

  const ok = seg.rowsToSegments(
    [
      { kind: 'sponsor', start: '1:20', end: '2:05' },
      { kind: 'intro', start: '', end: '' }, // prázdný řádek se vynechá
      { kind: 'intro', start: '0', end: '0:12' },
    ],
    600
  );
  assert.equal(ok.problem, null);
  assert.deepEqual(ok.segments, [
    { kind: 'intro', start: 0, end: 12 },
    { kind: 'sponsor', start: 80, end: 125 },
  ]);
  assert.deepEqual(seg.segmentsToRows(ok.segments), [
    { kind: 'intro', start: '0:00', end: '0:12' },
    { kind: 'sponsor', start: '1:20', end: '2:05' },
  ]);
  assert.deepEqual(seg.rowsToSegments([{ kind: 'sponsor', start: '2:00', end: '1:00' }]), { segments: [], problem: 'order', row: 0 });
  assert.deepEqual(seg.rowsToSegments([{ kind: 'sponsor', start: '', end: '' }, { kind: 'sponsor', start: 'x', end: '1:00' }]), { segments: [], problem: 'time', row: 1 });
  assert.equal(seg.rowsToSegments([{ kind: 'sponsor', start: '1:00', end: '1:01' }]).problem, 'short');
  assert.equal(seg.rowsToSegments([{ kind: 'intro', start: '11:00', end: '11:30' }]).problem, 'intro-late');
}

// --- reklamy: kdo je nevidí -----------------------------------------------------------
{
  const now = Date.parse('2026-12-01T12:00:00Z');
  const video = { ownerId: 'creator', collaboratorIds: ['collab'], madeForKids: false };
  const on = { enabled: true, now };
  assert.equal(ads.adFreeReason({ id: 'v' }, video, { enabled: false, now }), 'ads-off', 'reklamy vypnuté = nikdo');
  assert.equal(ads.adFreeReason({ id: null }, video, on), null, 'nepřihlášený je uvidí');
  assert.equal(ads.adFreeReason({ id: 'v', plan: 'kine', planUntil: null }, video, on), 'kine-plus');
  assert.equal(ads.adFreeReason({ id: 'v', plan: 'clips', planUntil: null }, video, on), null, 'Klipy Plus (jen appka) reklamy neruší');
  assert.equal(ads.adFreeReason({ id: 'v', plan: 'kine', planUntil: '2026-11-01T00:00:00Z' }, video, on), null, 'prošlé Plus');
  assert.equal(ads.adFreeReason({ id: 'v', memberOf: ['creator'] }, video, on), 'member', 'člen kanálu tvůrce');
  assert.equal(ads.adFreeReason({ id: 'v', memberOf: ['collab'] }, video, on), 'member', 'člen kanálu spolutvůrce');
  assert.equal(ads.adFreeReason({ id: 'v', memberOf: ['someone-else'] }, video, on), null, 'členství u jiného tvůrce neplatí');
  assert.equal(ads.adFreeReason({ id: 'creator' }, video, on), 'own-video');
  assert.equal(ads.adFreeReason({ id: 'v' }, { ...video, madeForKids: true }, on), 'kids');
  assert.equal(ads.showAds({ id: 'v' }, video, on), true);

  assert.equal(ads.membershipActive({ status: 'active', current_period_end: '2026-12-20T00:00:00Z' }, now), true);
  assert.equal(ads.membershipActive({ status: 'active', current_period_end: '2026-11-30T20:00:00Z' }, now), true, 'den rezervy na webhook');
  assert.equal(ads.membershipActive({ status: 'active', current_period_end: '2026-11-25T00:00:00Z' }, now), false);
  assert.equal(ads.membershipActive({ status: 'canceled', current_period_end: '2026-12-20T00:00:00Z' }, now), false);
  assert.equal(ads.membershipActive({ status: 'active', current_period_end: null }, now), true);
  assert.equal(ads.membershipActive(null, now), false);
}

console.log('videoSegments: OK');
