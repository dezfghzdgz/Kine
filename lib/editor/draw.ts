/**
 * Kine Editor - jeden snímek výsledku. Náhled i hotové video kreslí tahle jediná funkce, takže se
 * nemůžou lišit. Barvy se dělají mícháním vrstev (globalCompositeOperation), ne `ctx.filter` - ten
 * Safari na iPhonu neumí.
 */
import { clamp, type Clip, type Fit, type Look, type TextItem } from './project';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Frame = { image: CanvasImageSource; w: number; h: number };

/** Jak dlouho trvá efekt na začátku střihu a úder (vteřiny výsledku). */
export const TRANSITION_S = 0.35;
const HIT_S = { punch: 0.42, flash: 0.28, shake: 0.4 } as const;

/** Pohyb obrazu v čase: přiblížení, posun a síla záblesku / zatmění. `src` = vteřina původního videa. */
export function motionAt(clip: Pick<Clip, 'in' | 'out' | 'speed' | 'zoom' | 'push' | 'hits' | 'transition'>, src: number): { zoom: number; dx: number; dy: number; flash: number; black: number } {
  const len = Math.max(0.001, clip.out - clip.in);
  let zoom = clip.push ? 1 + (clip.zoom - 1) * clamp((src - clip.in) / len, 0, 1) : clip.zoom;
  let dx = 0;
  let dy = 0;
  let flash = 0;
  for (const h of clip.hits) {
    const t = (src - h.at) / clip.speed;
    const k = t / HIT_S[h.kind];
    if (t < 0 || k >= 1) continue;
    const fade = (1 - k) * (1 - k);
    if (h.kind === 'punch') zoom *= 1 + 0.16 * fade;
    else if (h.kind === 'flash') flash = Math.max(flash, 0.85 * fade);
    else {
      zoom *= 1 + 0.05 * fade;
      dx += Math.sin(t * 95) * 0.018 * fade;
      dy += Math.cos(t * 78) * 0.014 * fade;
    }
  }
  let black = 0;
  const since = (src - clip.in) / clip.speed / TRANSITION_S;
  if (since < 1 && clip.transition !== 'none') {
    const left = 1 - since;
    if (clip.transition === 'fade') black = left;
    else if (clip.transition === 'flash') flash = Math.max(flash, left * left);
    else zoom *= 1 + 0.55 * left * left * left;
  }
  return { zoom, dx, dy, flash, black };
}

/** Barevné vrstvy přes nakreslený obraz. */
function paintLook(ctx: Ctx, look: Look, W: number, H: number, self: CanvasImageSource) {
  const layer = (mode: GlobalCompositeOperation, alpha: number, paint: string | CanvasGradient | null) => {
    ctx.save();
    ctx.globalCompositeOperation = mode;
    ctx.globalAlpha = alpha;
    if (paint === null) ctx.drawImage(self, 0, 0, W, H);
    else {
      ctx.fillStyle = paint;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  };
  // Obraz sám přes sebe v "soft-light" = víc kontrastu.
  const contrast = (a: number) => layer('soft-light', a, null);
  if (look === 'bw') {
    layer('saturation', 1, '#808080');
    contrast(0.45);
  } else if (look === 'vivid') {
    contrast(0.55);
    layer('saturation', 0.22, '#ff0000');
  } else if (look === 'warm') layer('soft-light', 0.38, '#ff9a3c');
  else if (look === 'cold') layer('soft-light', 0.4, '#3c8cff');
  else if (look === 'vintage') {
    layer('saturation', 0.4, '#808080');
    layer('soft-light', 0.35, '#e0a060');
    layer('lighten', 1, '#1e1812');
  } else if (look === 'dramatic') {
    layer('saturation', 0.4, '#808080');
    contrast(0.85);
    vignette(ctx, W, H, 0.55);
  } else if (look === 'teal') {
    contrast(0.6);
    layer('soft-light', 0.34, '#00a8a8');
    layer('lighten', 1, '#04141a');
  }
}

function vignette(ctx: Ctx, W: number, H: number, strength: number) {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function drawText(ctx: Ctx, item: TextItem, W: number, H: number, since: number) {
  const text = item.style === 'impact' ? item.text.toLocaleUpperCase() : item.text;
  const px = Math.max(10, Math.round(Math.min(W, H) * 0.075 * item.size));
  ctx.save();
  ctx.font = `800 ${item.style === 'impact' ? 'italic ' : ''}${px}px ${FONT}`.replace('800 italic', 'italic 800');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const max = W * 0.88;
  const lines: string[] = [];
  for (const row of text.split('\n')) {
    let line = '';
    for (const word of row.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > max) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  // Text naskočí (0,16 s), ať není "bum a je tam".
  const k = clamp(since / 0.16, 0, 1);
  const pop = 0.82 + 0.18 * (1 - (1 - k) * (1 - k));
  const lh = px * 1.22;
  const half = (lines.length * lh) / 2;
  ctx.translate(W / 2, clamp(item.y * H, half + px * 0.3, H - half - px * 0.3));
  ctx.scale(pop, pop);
  ctx.globalAlpha = k;
  lines.forEach((line, i) => {
    const y = (i - (lines.length - 1) / 2) * lh;
    if (item.style === 'box') {
      const w = ctx.measureText(line).width + px * 0.6;
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(-w / 2, y - lh / 2, w, lh + 1);
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = px * 0.16;
      ctx.strokeText(line, 0, y);
      ctx.fillStyle = item.style === 'impact' ? '#ff3b30' : '#ffffff';
    }
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
}

export class Painter {
  private tiny: HTMLCanvasElement | null = null;
  private mid: HTMLCanvasElement | null = null;
  private copy: HTMLCanvasElement | null = null;

  private buffer(key: 'tiny' | 'mid' | 'copy', w: number, h: number): CanvasRenderingContext2D {
    let c = this[key];
    if (!c) c = this[key] = document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c.getContext('2d')!;
  }

  /** Nakreslí snímek střihu v čase `src`; `frame` null = obraz ještě není (zůstane černá), `still` = stojící náhled (text je vidět hned celý). */
  draw(ctx: Ctx, W: number, H: number, clip: Clip, src: number, frame: Frame | null, fit: Fit, still = false) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const m = motionAt(clip, src);
    if (frame && frame.w > 0 && frame.h > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const cover = Math.max(W / frame.w, H / frame.h);
      const contain = Math.min(W / frame.w, H / frame.h);
      if (fit === 'blur' && cover / contain > 1.02) {
        // Rozmazané pozadí: zmenšit na pár pixelů a zase roztáhnout - levné a funguje všude.
        const step = (key: 'tiny' | 'mid', w: number) => this.buffer(key, w, Math.max(1, Math.round((w * H) / W)));
        let from: HTMLCanvasElement | null = null;
        const first = step('tiny', 20);
        const th = first.canvas.height;
        const k = Math.max(20 / frame.w, th / frame.h) * 1.1;
        first.drawImage(frame.image, (20 - frame.w * k) / 2, (th - frame.h * k) / 2, frame.w * k, frame.h * k);
        // Roztahuje se po dvojnásobcích - najednou by zůstaly vidět čtverečky.
        for (const [key, w] of [['mid', 40], ['tiny', 80], ['mid', 160]] as const) {
          from = key === 'mid' ? this.tiny : this.mid;
          const next = step(key, w);
          next.drawImage(from!, 0, 0, w, next.canvas.height);
        }
        ctx.drawImage(this.mid!, 0, 0, W, H);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, 0, W, H);
      }
      const base = fit === 'crop' ? cover : contain;
      // Velké přiblížení už pruhy zakryje - pak teprve má smysl výřez do stran.
      const s = base * m.zoom;
      const w = frame.w * s;
      const h = frame.h * s;
      const x = w > W ? (W - w) * clip.x : (W - w) / 2;
      const y = (H - h) / 2;
      ctx.drawImage(frame.image, x + m.dx * W, y + m.dy * W, w, h);
      if (clip.look !== 'none') {
        this.buffer('copy', W, H).drawImage(ctx.canvas as CanvasImageSource, 0, 0);
        paintLook(ctx, clip.look, W, H, this.copy!);
      }
    }
    for (const item of clip.texts) {
      const since = (src - item.at) / clip.speed;
      if (since >= 0 && since < item.dur) drawText(ctx, item, W, H, still ? 1 : since);
    }
    if (m.flash > 0) {
      ctx.globalAlpha = m.flash;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
    }
    if (m.black > 0) {
      ctx.globalAlpha = m.black;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }
}
