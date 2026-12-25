/**
 * Kine Editor - čtení videí a výroba výsledku přímo v prohlížeči (WebCodecs přes knihovnu mediabunny,
 * licence MPL-2.0). Dekóduje i kóduje čip telefonu; video ani zvuk nikam neodchází.
 */
import { ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Mp4OutputFormat, Output, Quality, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from 'mediabunny';
import { levels, stretch } from './audio';
import { Painter } from './draw';
import { MUSIC_SAMPLE_RATE, MOMENTS_SAMPLE_RATE, analyzeMusic, audioMoments, type MusicInfo } from './listen';
import type { Heard } from './auto';
import { clipSeconds, frameSize, startsOf, totalSeconds, type Media, type Project, type SoundKind } from './project';

export const supported = () => typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoDecoder' in window && 'AudioEncoder' in window && 'indexedDB' in window;

const open = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

/** Základní údaje o souboru; `error` = prohlížeč ho neumí přečíst. */
export async function probe(file: File | Blob, name: string): Promise<Media & { kind: 'video' | 'audio' }> {
  const input = open(file);
  try {
    const [video, audio, duration] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration()]);
    if (!video && !audio) throw new Error('no-tracks');
    if (video && !(await video.canDecode())) throw new Error('codec');
    return {
      kind: video ? 'video' : 'audio',
      name,
      duration,
      width: video ? await video.getDisplayWidth() : 0,
      height: video ? await video.getDisplayHeight() : 0,
      audio: !!audio && (await audio.canDecode()),
    };
  } finally {
    input.dispose();
  }
}

/** Pás malých náhledů pro časovou osu: jeden obrázek, `count` snímků vedle sebe. */
export async function filmstrip(file: Blob, m: Media): Promise<{ url: string; count: number; w: number; h: number }> {
  const h = 60;
  const w = Math.max(20, Math.min(110, Math.round((h * m.width) / Math.max(1, m.height))));
  const count = Math.max(1, Math.min(60, Math.ceil(m.duration)));
  const sheet = document.createElement('canvas');
  sheet.width = w * count;
  sheet.height = h;
  const ctx = sheet.getContext('2d')!;
  const input = open(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('no-video');
    const first = await track.getFirstTimestamp();
    const sink = new CanvasSink(track, { width: w, height: h, fit: 'cover', poolSize: 2 });
    let i = 0;
    for await (const f of sink.canvasesAtTimestamps(Array.from({ length: count }, (_, k) => first + ((k + 0.5) * m.duration) / count))) {
      if (f) ctx.drawImage(f.canvas, i * w, 0);
      i++;
    }
  } finally {
    input.dispose();
  }
  const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, 'image/jpeg', 0.7));
  if (!blob) throw new Error('canvas');
  return { url: URL.createObjectURL(blob), count, w, h };
}

/** Zvuk souboru v rozmezí (vteřiny) jako kanály; null = soubor zvuk nemá. */
async function readAudio(file: Blob, from: number, to: number, mono = false): Promise<{ channels: Float32Array[]; rate: number } | null> {
  const input = open(file);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const rate = await track.getSampleRate();
    const count = mono ? 1 : Math.min(2, await track.getNumberOfChannels());
    const size = Math.max(1, Math.ceil((to - from) * rate));
    const channels = Array.from({ length: count }, () => new Float32Array(size));
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) {
      const at = Math.round((timestamp - from) * rate);
      for (let c = 0; c < count; c++) {
        const src = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
        const other = mono && buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
        const skip = Math.max(0, -at);
        const n = Math.min(src.length, size - at);
        for (let i = skip; i < n; i++) channels[c][at + i] = other ? (src[i] + other[i]) / 2 : src[i];
      }
    }
    return { channels, rate };
  } finally {
    input.dispose();
  }
}

/** Převzorkování dolů průměrem (na rozbor bohatě stačí). */
function down(src: Float32Array, from: number, to: number): Float32Array {
  const k = from / to;
  const out = new Float32Array(Math.floor(src.length / k));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * k);
    const b = Math.max(a + 1, Math.floor((i + 1) * k));
    let s = 0;
    for (let j = a; j < b; j++) s += src[j];
    out[i] = s / (b - a);
  }
  return out;
}

/** Nejdelší kus videa, který se poslouchá kvůli automatickému střihu (paměť telefonu). */
const LISTEN_MAX = 900;
export async function listen(id: string, file: Blob, m: Media): Promise<Heard> {
  const a = m.audio ? await readAudio(file, 0, Math.min(LISTEN_MAX, m.duration), true).catch(() => null) : null;
  if (!a) return { media: id, duration: m.duration, moments: { peaks: [], quiet: [] }, level: new Float32Array(0) };
  const small = down(a.channels[0], a.rate, MOMENTS_SAMPLE_RATE);
  return { media: id, duration: m.duration, moments: audioMoments(small), level: levels(small, MOMENTS_SAMPLE_RATE) };
}
export async function listenMusic(file: Blob, offset: number, seconds: number): Promise<MusicInfo | null> {
  const a = await readAudio(file, offset, offset + seconds, true).catch(() => null);
  return a ? analyzeMusic(down(a.channels[0], a.rate, MUSIC_SAMPLE_RATE)) : null;
}

/** Zmenšené snímky pro Kine AI (JPEG v base64 bez hlavičky) rovnoměrně po videu. */
export async function framesFor(file: Blob, m: Media, count: number): Promise<{ t: number; jpeg: string }[]> {
  const out: { t: number; jpeg: string }[] = [];
  const input = open(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return out;
    const first = await track.getFirstTimestamp();
    const k = Math.min(1, 512 / Math.max(m.width, m.height));
    const sink = new CanvasSink(track, { width: Math.round((m.width * k) / 2) * 2, height: Math.round((m.height * k) / 2) * 2, fit: 'fill', poolSize: 2 });
    const times = Array.from({ length: count }, (_, i) => ((i + 0.5) * m.duration) / count);
    const sheet = document.createElement('canvas');
    let i = 0;
    for await (const f of sink.canvasesAtTimestamps(times.map((t) => first + t))) {
      const t = times[i++];
      if (!f) continue;
      sheet.width = f.canvas.width;
      sheet.height = f.canvas.height;
      sheet.getContext('2d')!.drawImage(f.canvas, 0, 0);
      const jpeg = sheet.toDataURL('image/jpeg', 0.6).split(',')[1] ?? '';
      if (jpeg.length < 150_000) out.push({ t: Math.round(t * 100) / 100, jpeg });
    }
  } finally {
    input.dispose();
  }
  return out;
}

// ---- hotové video ----------------------------------------------------------------------------------

const RATE = 48000;

async function mixAudio(p: Project, fileOf: (id: string) => Promise<Blob | null>, soundOf: (kind: SoundKind) => Promise<AudioBuffer | null>, onStep: (k: number) => void, stopped: () => boolean): Promise<AudioBuffer> {
  const total = totalSeconds(p);
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * RATE)), RATE);
  const starts = startsOf(p);
  const add = (channels: Float32Array[], rate: number, at: number, volume: number, fade: { in: number; out: number }) => {
    if (channels[0].length === 0) return;
    const buffer = ctx.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    const end = at + buffer.duration;
    gain.gain.setValueAtTime(fade.in > 0 ? 0 : volume, at);
    if (fade.in > 0) gain.gain.linearRampToValueAtTime(volume, at + fade.in);
    if (fade.out > 0 && buffer.duration > fade.in + fade.out) {
      gain.gain.setValueAtTime(volume, end - fade.out);
      gain.gain.linearRampToValueAtTime(0, end);
    }
    node.connect(gain).connect(ctx.destination);
    node.start(at);
  };
  for (let i = 0; i < p.clips.length; i++) {
    if (stopped()) throw new Error('stopped');
    const c = p.clips[i];
    if (c.volume > 0 && p.medias[c.media]?.audio) {
      const file = await fileOf(c.media);
      const a = file ? await readAudio(file, c.in, c.out) : null;
      // Pár milisekund náběhu a doběhu, ať to ve střihu nelupne.
      if (a) add(stretch(a.channels, c.speed, a.rate), a.rate, starts[i], c.volume, { in: 0.008, out: 0.012 });
    }
    for (const s of c.sounds) {
      if (s.at < c.in - 0.01 || s.at > c.out) continue;
      const b = await soundOf(s.kind);
      const at = starts[i] + (s.at - c.in) / c.speed;
      if (b && at < total) add(Array.from({ length: b.numberOfChannels }, (_, k) => b.getChannelData(k)), b.sampleRate, at, s.volume, { in: 0, out: 0 });
    }
    onStep((i + 1) / (p.clips.length + 1));
  }
  if (p.music && p.music.volume > 0) {
    const file = await fileOf(p.music.media);
    const m = p.medias[p.music.media];
    const a = file && m ? await readAudio(file, p.music.offset, Math.min(m.duration, p.music.offset + total)) : null;
    if (a) add(a.channels, a.rate, 0, p.music.volume, { in: 0.01, out: Math.min(1.2, total / 4) });
  }
  // Hlasitá místa (hra + hudba + zvuk naráz) se přitlačí, ať zvuk nepraská.
  const mixed = await ctx.startRendering();
  let peak = 0;
  for (let c = 0; c < mixed.numberOfChannels; c++) for (const v of mixed.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.98)
    for (let c = 0; c < mixed.numberOfChannels; c++) {
      const d = mixed.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 0.9) / Math.tanh(0.9 * Math.min(peak, 1.6)) * 0.97;
    }
  return mixed;
}

export type ExportOptions = { short: 720 | 1080; fps: 30 | 60; onProgress: (k: number) => void; stopped: () => boolean };

export async function exportVideo(p: Project, fileOf: (id: string) => Promise<Blob | null>, soundOf: (kind: SoundKind) => Promise<AudioBuffer | null>, o: ExportOptions): Promise<{ blob: Blob; width: number; height: number; seconds: number }> {
  const { w, h } = frameSize(p.format, o.short);
  const total = totalSeconds(p);
  if (!(total > 0)) throw new Error('empty');
  const bitrate = Math.round((o.short === 1080 ? 10_000_000 : 5_500_000) * (o.fps === 60 ? 1.5 : 1));
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9'], { width: w, height: h, quality: new Quality({ bitrate: bitrate }) });
  if (!codec) throw new Error('no-encoder');
  const audioCodec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE, quality: new Quality({ bitrate: 160_000 }) });

  const audio = await mixAudio(p, fileOf, soundOf, (k) => o.onProgress(k * 0.12), o.stopped);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const video = new CanvasSource(canvas, { codec, quality: new Quality({ bitrate: bitrate }), keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: o.fps });
  const sound = audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: new Quality({ bitrate: 160_000 }) }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();
  const inputs = new Map<string, Input>();
  try {
    const painter = new Painter();
    const starts = startsOf(p);
    const frames = Math.max(1, Math.round(total * o.fps));
    let n = 0;
    let spoken = 0;
    // Zvuk se přidává po vteřinách spolu s obrazem - v souboru pak leží u sebe a nedrží se celý v paměti dvakrát.
    const audioUpTo = async (t: number) => {
      while (sound && spoken < audio.length && spoken / RATE < t) {
        const size = Math.min(RATE, audio.length - spoken);
        const part = new AudioBuffer({ length: size, numberOfChannels: 2, sampleRate: RATE });
        for (let c = 0; c < 2; c++) part.copyToChannel(audio.getChannelData(c).subarray(spoken, spoken + size), c);
        spoken += size;
        await sound.add(part);
      }
    };
    for (let i = 0; i < p.clips.length; i++) {
      const c = p.clips[i];
      const file = await fileOf(c.media);
      if (!file) throw new Error('missing-media');
      if (!inputs.has(c.media)) inputs.set(c.media, open(file));
      const track = await inputs.get(c.media)!.getPrimaryVideoTrack();
      if (!track) throw new Error('missing-media');
      const first = await track.getFirstTimestamp();
      const end = i === p.clips.length - 1 ? frames : Math.round((starts[i] + clipSeconds(c)) * o.fps);
      const times: number[] = [];
      for (let k = n; k < end; k++) times.push(Math.min(c.out - 0.001, c.in + Math.max(0, k / o.fps - starts[i]) * c.speed));
      // Snímky se čtou zmenšené na to, co je potřeba - 4K záznam jinak telefon zahltí.
      const vw = await track.getDisplayWidth();
      const vh = await track.getDisplayHeight();
      const need = Math.min(1, (Math.max(w / vw, h / vh) * Math.max(1, Math.min(1.6, c.zoom))) || 1);
      const sink = new CanvasSink(track, { width: Math.max(2, Math.round((vw * need) / 2) * 2), height: Math.max(2, Math.round((vh * need) / 2) * 2), fit: 'fill', poolSize: 3 });
      let k = 0;
      for await (const f of sink.canvasesAtTimestamps(times.map((t) => Math.max(first, t)))) {
        if (o.stopped()) throw new Error('stopped');
        painter.draw(ctx, w, h, c, times[k++], f ? { image: f.canvas, w: f.canvas.width, h: f.canvas.height } : null, p.fit);
        await audioUpTo(n / o.fps + 0.5);
        await video.add(n / o.fps, 1 / o.fps);
        n++;
        if (n % 5 === 0) o.onProgress(0.12 + (0.86 * n) / frames);
      }
    }
    await audioUpTo(Infinity);
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  } finally {
    for (const x of inputs.values()) x.dispose();
  }
  o.onProgress(1);
  return { blob: new Blob([target.buffer!], { type: 'video/mp4' }), width: w, height: h, seconds: total };
}
