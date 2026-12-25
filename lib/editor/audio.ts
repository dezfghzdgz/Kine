/**
 * Kine Editor - zvuk výsledku. Zrychlení a zpomalení drží výšku hlasu (jako přehrávač v prohlížeči),
 * hudba pod videem se na konci ztiší. Čistá logika - test tests/editor.test.mjs.
 */

/**
 * Změna rychlosti beze změny výšky: krátké kusy zvuku se skládají přes sebe a každý další se posune
 * tak, aby navázal na předchozí (WSOLA). Všechny kanály se posouvají stejně, stereo zůstane na místě.
 */
export function stretch(channels: Float32Array[], speed: number, rate: number): Float32Array[] {
  const n = channels[0]?.length ?? 0;
  if (n === 0 || Math.abs(speed - 1) < 0.001) return channels;
  const win = Math.round(rate * 0.05);
  const hop = win >> 1;
  const seek = Math.round(rate * 0.012);
  const size = Math.max(1, Math.round(n / speed));
  const out = channels.map(() => new Float32Array(size + win));
  const shape = new Float32Array(win);
  for (let i = 0; i < win; i++) shape[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win);
  const lead = channels[0];
  let last = 0;
  for (let at = 0; at < size; at += hop) {
    const want = Math.round(at * speed);
    let from = want;
    if (at > 0) {
      // Kam by předchozí kus přirozeně pokračoval; hledá se místo, které mu je nejpodobnější.
      const natural = last + hop;
      let best = -Infinity;
      for (let d = -seek; d <= seek; d += 4) {
        const p = want + d;
        if (p < 0 || p + hop >= n || natural + hop >= n) continue;
        let score = 0;
        for (let i = 0; i < hop; i += 8) score += lead[p + i] * lead[natural + i];
        if (score > best) {
          best = score;
          from = p;
        }
      }
    }
    channels.forEach((src, c) => {
      const dst = out[c];
      for (let i = 0; i < win; i++) {
        const v = src[from + i];
        // První kus nemá předchůdce - jeho první půlka jde v plné síle.
        if (v !== undefined) dst[at + i] += v * (at === 0 && i < hop ? 1 : shape[i]);
      }
    });
    last = from;
  }
  return out.map((x) => x.subarray(0, size));
}

/** Kde má střih skončit nebo začít, aby se nesekalo do hlasu nebo rány: nejtišší místo v okolí. */
export function calmEdge(level: ArrayLike<number>, perSecond: number, t: number, reach = 0.7, lo = 0, hi = Infinity): number {
  let best = t;
  let bestCost = Infinity;
  const loud = Math.max(1e-6, ...Array.from({ length: Math.ceil(4 * perSecond) }, (_, i) => level[Math.round((t - 2) * perSecond) + i] ?? 0));
  for (let i = Math.floor((t - reach) * perSecond); i <= Math.ceil((t + reach) * perSecond); i++) {
    const at = i / perSecond;
    if (i < 0 || i >= level.length || at < lo || at > hi) continue;
    const cost = (level[i] ?? 0) / loud + (Math.abs(at - t) / reach) * 0.35;
    if (cost < bestCost) {
      bestCost = cost;
      best = at;
    }
  }
  return Math.round(best * 100) / 100;
}

/** Hlasitost po desetinách vteřiny (na hledání tichých míst). */
export function levels(samples: Float32Array, rate: number, perSecond = 10): Float32Array {
  const step = Math.round(rate / perSecond);
  const out = new Float32Array(Math.ceil(samples.length / step));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    const end = Math.min(samples.length, (i + 1) * step);
    for (let k = i * step; k < end; k++) s += samples[k] * samples[k];
    out[i] = Math.sqrt(s / Math.max(1, end - i * step));
  }
  return out;
}
