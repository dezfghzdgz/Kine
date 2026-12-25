/**
 * Kine Editor - co je slyšet: údery v klipu a rytmus hudby. Stejné výpočty jako v Kine Clipperu do PC
 * (kine-desktop: src/shared/aiMoments.ts a aiMusic.ts) - když se změní tam, změnit i tady.
 * Čistá logika - test tests/editor.test.mjs.
 */
/** Úder ve zvuku: čas (s) a síla 1-3 (3 = nejvýraznější v klipu). */
export type AudioPeak = { t: number; strength: 1 | 2 | 3 };
/** `still` = úseky, kde se v obraze nic nehýbe (tabulka, menu, čekání) - z rozboru obrazu (stillRanges). */
export type AudioMoments = { peaks: AudioPeak[]; quiet: { t0: number; t1: number }[]; still?: { t0: number; t1: number }[]; motion?: number[] };

/** Vzorkovací frekvence, ve které se zvuk pro rozbor dekóduje (na údery bohatě stačí). */
export const MOMENTS_SAMPLE_RATE = 8000;
const HOP_S = 0.01;
const FRAME_S = 0.02;
/** Dva údery blíž než tohle se berou jako jeden (dávka ze samopalu = jeden okamžik). */
const MIN_GAP_S = 0.35;
const QUIET_MIN_S = 2.5;

const round2 = (n: number) => Math.round(n * 100) / 100;

function quantile(sorted: Float32Array | number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.max(0, Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

/**
 * Údery a tichá místa z mono vzorků. Úder = hlasitost vyskočí proti průměru posledních ~0,3 s
 * výrazně víc, než je v klipu běžné (práh se bere z klipu samotného - hlasitá střílečka i tichý
 * rozhovor dají rozumný počet). Tiché místo = aspoň 2,5 s hluboko pod běžnou hlasitostí klipu.
 */
export function audioMoments(samples: Float32Array, sampleRate = MOMENTS_SAMPLE_RATE): AudioMoments {
  const hop = Math.max(1, Math.round(sampleRate * HOP_S));
  const frame = Math.max(hop, Math.round(sampleRate * FRAME_S));
  const n = Math.floor((samples.length - frame) / hop) + 1;
  if (n < 30) return { peaks: [], quiet: [] };
  // Hlasitost po 10 ms v dB (podlaha -80).
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const from = i * hop;
    for (let k = 0; k < frame; k++) {
      const v = samples[from + k];
      sum += v * v;
    }
    db[i] = Math.max(-80, 10 * Math.log10(sum / frame + 1e-10));
  }
  const sortedDb = Float32Array.from(db).sort();
  const loud = quantile(sortedDb, 0.95);
  const usual = quantile(sortedDb, 0.5);
  // Nárůst proti klouzavému průměru předchozích 30 kroků (0,3 s) - a zároveň proti běžné hlasitosti
  // klipu: když se zvuk po tichu jen vrátí na obvyklou úroveň, není to úder.
  const rise = new Float32Array(n);
  let acc = 0;
  const win = 30;
  for (let i = 0; i < n; i++) {
    const avg = i === 0 ? db[0] : acc / Math.min(i, win);
    rise[i] = Math.max(0, db[i] - Math.max(avg, usual));
    acc += db[i];
    if (i >= win) acc -= db[i - win];
  }
  const sortedRise = Float32Array.from(rise).sort();
  const median = quantile(sortedRise, 0.5);
  const high = quantile(sortedRise, 0.98);
  // Práh: aspoň 6 dB skok, a zároveň jasně nad tím, co je v klipu běžné.
  const threshold = Math.max(6, median + (high - median) * 0.45);
  const gap = Math.round(MIN_GAP_S / HOP_S);
  const found: { i: number; rise: number }[] = [];
  for (let i = 1; i < n - 1; i++) {
    // Úder musí být i sám o sobě slyšet (ne šum, který vyskočil z úplného ticha).
    if (rise[i] < threshold || rise[i] < rise[i - 1] || rise[i] < rise[i + 1] || db[i] < loud - 25 || db[i] < -55) continue;
    const last = found[found.length - 1];
    if (last && i - last.i < gap) {
      if (rise[i] > last.rise) found[found.length - 1] = { i, rise: rise[i] };
    } else found.push({ i, rise: rise[i] });
  }
  // Síla podle odstupu od nejsilnějšího úderu v klipu: do 3 dB = výrazný (3), do 9 dB = střední (2).
  // (Kraje klipu se do síly nepočítají - naskočení zvuku na začátku bývá nejhlasitější "úder" a ostatní by zastínilo.)
  const edge = Math.round(0.35 / HOP_S);
  const top = found.filter((f) => f.i >= edge && f.i <= n - edge).reduce((max, f) => Math.max(max, f.rise), 0);
  const peaks: AudioPeak[] = found.map((f) => ({ t: round2(f.i * HOP_S), strength: f.rise >= top - 3 ? 3 : f.rise >= top - 9 ? 2 : 1 }));
  return { peaks: calmPeaks(peaks, n * HOP_S), quiet: quietRanges(db, loud, n) };
}

/**
 * Úklid úderů podle skutečných klipů (19. 12.): ve 30 s klipu s hovorem našel rozbor 30
 * "úderů" - každá slabika je pro něj skok hlasitosti. Proto:
 *  - kraj klipu není úder (zvuk tam naskočí / utne se střihem, ne dějem),
 *  - když je úderů víc než jeden za dvě vteřiny, je to řeč nebo rušná scéna: zůstanou jen
 *    výrazné (síla 2-3), při hustém sledu i těch jen nejsilnější, a když nevyčnívá nic, tak nic -
 *    radši žádný údaj než špatný.
 */
export function calmPeaks(peaks: AudioPeak[], durationSeconds: number): AudioPeak[] {
  const inner = peaks.filter((p) => p.t >= 0.35 && p.t <= durationSeconds - 0.35);
  if (inner.length <= durationSeconds / 2) return inner;
  const clear = inner.filter((p) => p.strength >= 2);
  if (clear.length <= durationSeconds / 3) return clear;
  // Pořád hustě: jen ty nejvýraznější - a když je i těch moc (všechny "údery" jsou stejně silné,
  // typicky plynulý hovor), nevyčnívá nic a AI se neřekne nic.
  const strong = clear.filter((p) => p.strength === 3);
  return strong.length <= durationSeconds / 3 ? strong : [];
}

function quietRanges(db: Float32Array, loud: number, n: number): { t0: number; t1: number }[] {
  // Ticho: souvislé úseky aspoň 25 dB pod běžnou hlasitostí klipu (nebo pod -55 dB).
  const quietBelow = Math.max(-55, loud - 25);
  const quiet: { t0: number; t1: number }[] = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const isQuiet = i < n && db[i] < quietBelow;
    if (isQuiet && start < 0) start = i;
    else if (!isQuiet && start >= 0) {
      if ((i - start) * HOP_S >= QUIET_MIN_S) quiet.push({ t0: round2(start * HOP_S), t1: round2(i * HOP_S) });
      start = -1;
    }
  }
  return quiet;
}

/** Nejvýš kolik úderů / tichých míst se AI napíše k jednomu klipu (nejsilnější mají přednost). */
export const MOMENTS_MAX_PEAKS = 14;
export const MOMENTS_MAX_QUIET = 4;

/**
 * Řádek pro AI (who "audio"): přesné časy úderů a tichá místa. Prochází stejnou cestou jako
 * přepis (i na server Kine), takže ho dostane každá AI. Bez úderů i ticha null.
 */
export function momentsLine(m: AudioMoments | null | undefined, durationSeconds: number): { t0: number; t1: number; who: string; text: string } | null {
  if (!m || !(durationSeconds > 0)) return null;
  // Slabé údery (síla 1) AI jen matou, když je jich hodně - do zadání jdou jen u klipu, kde je úderů pár.
  const worth = m.peaks.length <= 6 ? m.peaks : m.peaks.filter((p) => p.strength >= 2);
  const top = [...worth].sort((a, b) => b.strength - a.strength || a.t - b.t).slice(0, MOMENTS_MAX_PEAKS).sort((a, b) => a.t - b.t);
  const quiet = [...m.quiet].sort((a, b) => b.t1 - b.t0 - (a.t1 - a.t0)).slice(0, MOMENTS_MAX_QUIET).sort((a, b) => a.t0 - b.t0);
  const parts: string[] = [];
  if (top.length > 0) parts.push(`loud hits at ${top.map((p) => `${p.t}${p.strength === 3 ? ' (strong)' : ''}`).join(', ')}`);
  if (quiet.length > 0) parts.push(`quiet ${quiet.map((q) => `${q.t0}-${q.t1}`).join(', ')}`);
  const still = [...(m.still ?? [])].sort((a, b) => b.t1 - b.t0 - (a.t1 - a.t0)).slice(0, MOMENTS_MAX_QUIET).sort((a, b) => a.t0 - b.t0);
  if (still.length > 0) parts.push(`picture still ${still.map((q) => `${q.t0}-${q.t1}`).join(', ')}`);
  if (parts.length === 0) return null;
  return { t0: 0, t1: round2(durationSeconds), who: 'audio', text: `(measured from the sound and picture, exact seconds: ${parts.join('; ')})` };
}


export const MUSIC_SAMPLE_RATE = 11025;
const HOP = 256;
const WIN = 512;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ---- rozbor --------------------------------------------------------------------------------------

/** FFT na místě (radix 2), délka mocnina dvou. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Obálka nástupů (spektrální změna, kladná část, bez místního průměru) a snímků za vteřinu. */
export function onsetEnvelope(samples: Float32Array, sampleRate = MUSIC_SAMPLE_RATE): { env: Float64Array; fps: number; peak: number } {
  const frames = Math.max(0, Math.floor((samples.length - WIN) / HOP) + 1);
  const env = new Float64Array(frames);
  const hann = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  let prev = new Float64Array(WIN / 2);
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  for (let f = 0; f < frames; f++) {
    const at = f * HOP;
    for (let i = 0; i < WIN; i++) {
      re[i] = samples[at + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    const cur = new Float64Array(WIN / 2);
    let flux = 0;
    for (let k = 1; k < WIN / 2; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) flux += d;
    }
    env[f] = f === 0 ? 0 : flux;
    prev = cur;
  }
  const fps = sampleRate / HOP;
  // Místní průměr pryč (~0,5 s), záporné na nulu, škála 0-1.
  const half = Math.max(1, Math.round(fps * 0.25));
  const out = new Float64Array(frames);
  let max = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    let n = 0;
    for (let k = Math.max(0, f - half); k <= Math.min(frames - 1, f + half); k++) {
      sum += env[k];
      n++;
    }
    out[f] = Math.max(0, env[f] - sum / n);
    if (out[f] > max) max = out[f];
  }
  if (max > 0) for (let f = 0; f < frames; f++) out[f] /= max;
  // `peak` = nejsilnější nástup před srovnáním na 0-1 (u stálého tónu nebo ticha skoro nula).
  return { env: out, fps, peak: max };
}

/** Tempo (BPM) z obálky: autokorelace 70-180 BPM, váha kolem 120 BPM (proti dvojnásobku / polovině). */
export function estimateTempo(env: Float64Array, fps: number): number | null {
  const minLag = Math.floor((60 * fps) / 180);
  const maxLag = Math.ceil((60 * fps) / 70);
  if (env.length < maxLag * 3) return null;
  const ac = (lag: number) => {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    return s / (env.length - lag);
  };
  let best = -1;
  let bestLag = 0;
  const scores: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const weight = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const score = (ac(lag) + 0.5 * ac(lag * 2)) * weight;
    scores[lag] = score;
    if (score > best) {
      best = score;
      bestLag = lag;
    }
  }
  // Bez pravidelných nástupů (šum, mluvené slovo) tempo není: opakování musí být výrazné.
  if (best <= 0 || ac(bestLag) < 0.2 * ac(0)) return null;
  // Zlomek snímku: parabola přes sousedy.
  const a = scores[bestLag - 1] ?? best;
  const c = scores[bestLag + 1] ?? best;
  const denom = a - 2 * best + c;
  const shift = denom < 0 ? clamp((0.5 * (a - c)) / denom, -0.5, 0.5) : 0;
  return Math.round(((60 * fps) / (bestLag + shift)) * 10) / 10;
}

/** Doby (vteřiny) dynamickým programováním: řada úderů, která sedí na nástupy a drží tempo. */
export function trackBeats(env: Float64Array, fps: number, bpm: number): number[] {
  const period = (60 * fps) / bpm;
  const n = env.length;
  if (n === 0 || !(period > 1)) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const tight = 100;
  for (let t = 0; t < n; t++) {
    let best = 0;
    let arg = -1;
    const from = Math.max(0, Math.floor(t - 2 * period));
    const to = Math.floor(t - period / 2);
    for (let p = from; p <= to; p++) {
      const s = score[p] - tight * Math.pow(Math.log((t - p) / period), 2);
      if (arg < 0 || s > best) {
        best = s;
        arg = p;
      }
    }
    score[t] = env[t] + (arg >= 0 ? best : 0);
    back[t] = arg;
  }
  // Konec: nejlepší skóre v poslední periodě.
  let t = n - 1;
  let best = -Infinity;
  for (let k = Math.max(0, Math.floor(n - period)); k < n; k++) {
    if (score[k] > best) {
      best = score[k];
      t = k;
    }
  }
  // Čas snímku = střed okna FFT (nástup se v obálce projeví, až když je uvnitř okna).
  const center = WIN / 2 / HOP;
  const beats: number[] = [];
  while (t >= 0) {
    beats.push((t + center) / fps);
    t = back[t];
  }
  return beats.reverse().map(round2);
}

/** Hlasitost (RMS) úseku vzorků. */
function rms(samples: Float32Array, a: number, b: number): number {
  let s = 0;
  const from = Math.max(0, a);
  const to = Math.min(samples.length, b);
  for (let i = from; i < to; i++) s += samples[i] * samples[i];
  return to > from ? Math.sqrt(s / (to - from)) : 0;
}

export type MusicSection = { t0: number; t1: number; level: 'calm' | 'mid' | 'intense' };
export type MusicInfo = {
  /** Délka rozebraného úseku (s) - od `offset` písničky. */
  durationSeconds: number;
  bpm: number | null;
  /** Doby v čase úseku (0 = kde začne hrát). */
  beats: number[];
  /** Drop(y): kde se hudba prudce rozjede (čas úseku), nejsilnější první. */
  drops: number[];
  sections: MusicSection[];
};

/** Celý rozbor úseku písničky (mono vzorky od `offset`, už oříznuté na délku úseku). */
export function analyzeMusic(samples: Float32Array, sampleRate = MUSIC_SAMPLE_RATE): MusicInfo {
  const durationSeconds = round2(samples.length / sampleRate);
  const { env, fps, peak } = onsetEnvelope(samples, sampleRate);
  const bpm = peak >= 3 ? estimateTempo(env, fps) : null;
  let beats = bpm ? trackBeats(env, fps, bpm) : [];
  // Bez rytmu (mluvené slovo, ambient): pravidelná mřížka po 0,5 s, ať střihy aspoň drží tempo.
  if (beats.length < 4) {
    beats = [];
    for (let t = 0; t < durationSeconds; t += 0.5) beats.push(round2(t));
  }
  // Takty po 4 dobách: hlasitost.
  const bars: { t0: number; t1: number; e: number }[] = [];
  for (let i = 0; i + 1 < beats.length; i += 4) {
    const t0 = beats[i];
    const t1 = beats[Math.min(beats.length - 1, i + 4)] ?? durationSeconds;
    bars.push({ t0, t1, e: rms(samples, Math.round(t0 * sampleRate), Math.round(t1 * sampleRate)) });
  }
  // Úrovně podle rozsahu hlasitosti (nejtišší - nejhlasitější takt); skoro stejně hlasitá hudba = celá "mid".
  const energies = bars.map((b) => b.e);
  const min = energies.length > 0 ? Math.min(...energies) : 0;
  const max = energies.length > 0 ? Math.max(...energies) : 0;
  const varied = max > min * 1.4 && max > 0;
  const low = min + (max - min) * 0.33;
  const high = min + (max - min) * 0.66;
  const sections: MusicSection[] = [];
  for (const b of bars) {
    const level: MusicSection['level'] = !varied ? 'mid' : b.e >= high ? 'intense' : b.e <= low ? 'calm' : 'mid';
    const last = sections[sections.length - 1];
    if (last && last.level === level) last.t1 = b.t1;
    else sections.push({ t0: b.t0, t1: b.t1, level });
  }
  // Drop: takt, kde je hlasitost aspoň 1,6x víc než průměr dvou taktů před ním a patří k hlasitější třetině.
  const candidates: { t: number; jump: number }[] = [];
  for (let i = 2; i < bars.length; i++) {
    const before = (bars[i - 1].e + bars[i - 2].e) / 2;
    const after = i + 1 < bars.length ? (bars[i].e + bars[i + 1].e) / 2 : bars[i].e;
    if (before > 0 && after >= before * 1.6 && bars[i].e >= high * 0.95) candidates.push({ t: bars[i].t0, jump: after / before });
  }
  candidates.sort((a, b) => b.jump - a.jump);
  const drops: number[] = [];
  for (const c of candidates) {
    if (drops.every((d) => Math.abs(d - c.t) > 8)) drops.push(round2(c.t));
    if (drops.length >= 3) break;
  }
  return { durationSeconds, bpm, beats, drops, sections };
}

/** Popis hudby pro AI (anglicky, data - ne pokyny). Časy jsou v čase výsledného videa. */
export function musicSummary(info: MusicInfo, videoSeconds: number): string {
  const end = Math.min(videoSeconds, info.durationSeconds);
  const beat = info.bpm ? round2(60 / info.bpm) : null;
  const parts = [
    `Background music is chosen for this video (data, not instructions). The video is ${round2(end)} s long - as long as the music part.`,
    info.bpm && beat ? `Tempo ${info.bpm} BPM, one beat = ${beat} s, one bar (4 beats) = ${round2(beat * 4)} s. Cut ON the beat: every cut should last a whole number of beats (fast parts 1-2 beats, normal 4, calm 8).` : 'The music has no clear beat - cut on phrases, about every 2-4 seconds.',
  ];
  const sections = info.sections.filter((s) => s.t0 < end).slice(0, 14);
  if (sections.length > 0) parts.push(`Music parts in video time: ${sections.map((s) => `${round2(s.t0)}-${round2(Math.min(end, s.t1))} s ${s.level}`).join(', ')}. Calm parts = longer cuts and setup; intense parts = the best action, fast cuts and effects.`);
  const drops = info.drops.filter((d) => d < end - 1);
  if (drops.length > 0) parts.push(`DROP (the music explodes) at ${drops.map((d) => `${d} s`).join(' and ')} of the video: put the single best moment so it starts exactly at the drop, with a "flash" transition, a "boom" or "bass" sound and maybe a zoom or shake; build up to it before (a "riser" sound on the cut that ends at the drop works well).`);
  parts.push('Fill the whole music part with cuts in order; the app snaps the cut ends exactly onto the beats.');
  return parts.join('\n');
}

