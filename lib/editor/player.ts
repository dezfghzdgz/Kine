/**
 * Kine Editor - náhled. Obraz přehrávají dva prvky <video> (jeden hraje, druhý si mezitím připraví další
 * střih), kreslí se na plátno stejnou funkcí jako hotové video. Čas drží právě hrající video - náhled
 * se tak nikdy nerozejde se zvukem.
 */
import { Painter } from './draw';
import { clamp, clipSeconds, locate, startsOf, totalSeconds, type Clip, type Project, type SoundKind } from './project';

type Slot = { el: HTMLVideoElement; media: string; clip: string };

export class Player {
  time = 0;
  playing = false;
  private slots: [Slot, Slot];
  private active = 0;
  private music: HTMLAudioElement;
  private musicMedia = '';
  private painter = new Painter();
  private raf = 0;
  private unlocked = false;
  private audio: AudioContext | null = null;
  private gains = new WeakMap<HTMLMediaElement, GainNode>();
  private lastSrc = { clip: '', src: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private o: { project: () => Project; url: (media: string) => string | null; sound: (kind: SoundKind, ctx: AudioContext) => Promise<AudioBuffer | null>; onTime: (t: number) => void; onState: (playing: boolean) => void }
  ) {
    const make = (): Slot => {
      const el = document.createElement('video');
      el.playsInline = true;
      el.preload = 'auto';
      el.addEventListener('seeked', () => { if (!this.playing) this.paint(); });
      el.addEventListener('loadeddata', () => { if (!this.playing) this.paint(); });
      return { el, media: '', clip: '' };
    };
    this.slots = [make(), make()];
    this.music = new Audio();
    this.music.preload = 'auto';
  }

  /** Projekt se změnil: čas zůstane v mezích a obraz se překreslí. */
  refresh() {
    if (this.playing && this.lastSrc.clip && !this.o.project().clips.some((c) => c.id === this.lastSrc.clip)) this.pause();
    this.seek(Math.min(this.time, totalSeconds(this.o.project())), this.playing);
  }

  private volume(el: HTMLMediaElement, v: number) {
    const node = this.gains.get(el);
    if (node) node.gain.value = v;
    else el.volume = clamp(v, 0, 1);
  }

  /** Telefon pustí zvuk až po klepnutí - první Přehrát proto "odemkne" všechny prvky. */
  private unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      this.audio = new AudioContext();
      void this.audio.resume();
      for (const el of [this.slots[0].el, this.slots[1].el, this.music]) {
        const gain = this.audio.createGain();
        this.audio.createMediaElementSource(el).connect(gain).connect(this.audio.destination);
        this.gains.set(el, gain);
      }
    } catch {
      this.audio = null;
    }
    for (const el of [this.slots[1 - this.active].el, this.music]) {
      if (!el.src) continue;
      void el.play().then(() => { if (el !== this.slots[this.active].el) el.pause(); }, () => undefined);
    }
  }

  private load(slot: Slot, clip: Clip, src: number) {
    if (slot.media !== clip.media) {
      const url = this.o.url(clip.media);
      if (!url) return;
      slot.media = clip.media;
      slot.el.src = url;
    }
    slot.clip = clip.id;
    slot.el.playbackRate = clip.speed;
    this.volume(slot.el, clip.volume);
    if (Math.abs(slot.el.currentTime - src) > 0.04) slot.el.currentTime = src;
  }

  seek(t: number, keep = false) {
    const p = this.o.project();
    this.time = clamp(t, 0, totalSeconds(p));
    const at = locate(p, this.time);
    if (!at) {
      this.paint();
      return;
    }
    if (!keep || this.slots[this.active].clip !== at.clip.id) {
      const ready = this.slots.findIndex((s) => s.media === at.clip.media);
      if (ready >= 0) this.active = ready;
      this.slots[1 - this.active].el.pause();
      this.load(this.slots[this.active], at.clip, at.src);
      this.lastSrc = { clip: at.clip.id, src: at.src };
      if (this.playing) {
        void this.slots[this.active].el.play().catch(() => undefined);
        this.syncMusic(true);
      }
    } else {
      const el = this.slots[this.active].el;
      el.playbackRate = at.clip.speed;
      this.volume(el, at.clip.volume);
      this.syncMusic(false);
    }
    if (!this.playing) this.paint();
    this.o.onTime(this.time);
  }

  play() {
    const p = this.o.project();
    if (p.clips.length === 0) return;
    if (this.time >= totalSeconds(p) - 0.05) this.time = 0;
    this.playing = true;
    this.seek(this.time);
    const el = this.slots[this.active].el;
    void el.play().catch(() => this.pause());
    this.unlock();
    void this.audio?.resume();
    this.syncMusic(true);
    this.o.onState(true);
    this.prepare();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const s of this.slots) s.el.pause();
    this.music.pause();
    this.o.onState(false);
  }

  /** Další střih do druhého prvku, ať naskočí bez čekání. */
  private prepare() {
    const p = this.o.project();
    const at = locate(p, this.time);
    const next = at ? p.clips[at.index + 1] : null;
    if (!at || !next || this.follows(at.clip, next)) return;
    const slot = this.slots[1 - this.active];
    slot.el.pause();
    this.load(slot, next, next.in);
  }
  /** Další střih je přímé pokračování toho samého videa - nepřeskakuje se, jen hraje dál. */
  private follows(a: Clip, b: Clip) {
    return a.media === b.media && Math.abs(b.in - a.out) < 0.05;
  }

  private tick = () => {
    if (!this.playing) return;
    this.raf = requestAnimationFrame(this.tick);
    const p = this.o.project();
    const starts = startsOf(p);
    const slot = this.slots[this.active];
    const index = p.clips.findIndex((c) => c.id === slot.clip);
    const clip = p.clips[index];
    if (!clip) {
      this.pause();
      return;
    }
    const src = slot.el.currentTime;
    this.time = starts[index] + clamp((src - clip.in) / clip.speed, 0, clipSeconds(clip));
    this.sounds(clip, src);
    if (src >= clip.out - 0.012 || slot.el.ended) {
      const next = p.clips[index + 1];
      if (!next) {
        this.time = totalSeconds(p);
        this.pause();
        this.paint();
        this.o.onTime(this.time);
        return;
      }
      if (this.follows(clip, next)) {
        slot.clip = next.id;
        slot.el.playbackRate = next.speed;
        this.volume(slot.el, next.volume);
      } else {
        const other = this.slots[1 - this.active];
        if (other.clip !== next.id) this.load(other, next, next.in);
        slot.el.pause();
        void other.el.play().catch(() => undefined);
        this.active = 1 - this.active;
      }
      this.time = starts[index + 1];
      this.lastSrc = { clip: next.id, src: next.in - 0.001 };
      this.syncMusic(false);
      this.prepare();
    }
    this.syncMusic(false);
    this.paint();
    this.o.onTime(this.time);
  };

  /** Zvuky, přes které čas od minulého snímku přejel. */
  private sounds(clip: Clip, src: number) {
    const from = this.lastSrc.clip === clip.id ? this.lastSrc.src : clip.in - 0.001;
    this.lastSrc = { clip: clip.id, src };
    const ctx = this.audio;
    if (!ctx || src < from) return;
    for (const s of clip.sounds) if (s.at > from && s.at <= src) void this.hit(s.kind, s.volume);
  }
  /** Přehraje jeden zvuk hned (i ukázka v knihovně). */
  async hit(kind: SoundKind, volume = 0.8) {
    this.audio ??= new AudioContext();
    void this.audio.resume();
    const b = await this.o.sound(kind, this.audio);
    if (!b) return;
    const node = this.audio.createBufferSource();
    node.buffer = b;
    const gain = this.audio.createGain();
    gain.gain.value = volume;
    node.connect(gain).connect(this.audio.destination);
    node.start();
  }

  private syncMusic(force: boolean) {
    const m = this.o.project().music;
    if (!m || !this.playing) {
      if (!this.music.paused) this.music.pause();
      return;
    }
    if (this.musicMedia !== m.media) {
      const url = this.o.url(m.media);
      if (!url) return;
      this.musicMedia = m.media;
      this.music.src = url;
    }
    this.volume(this.music, m.volume);
    const want = m.offset + this.time;
    if (force || Math.abs(this.music.currentTime - want) > 0.25) this.music.currentTime = want;
    if (this.music.paused && !this.music.ended) void this.music.play().catch(() => undefined);
  }

  paint() {
    const p = this.o.project();
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const { width: W, height: H } = this.canvas;
    const at = locate(p, this.time);
    if (!at) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const slot = this.slots[this.active];
    const el = slot.el;
    // Další střih se ještě načítá: radši podržet poslední obraz než bliknout černou.
    if (this.playing && el.readyState < 2) return;
    this.painter.draw(ctx, W, H, at.clip, at.src, el.readyState >= 2 ? { image: el, w: el.videoWidth, h: el.videoHeight } : null, p.fit, !this.playing);
  }

  destroy() {
    this.pause();
    for (const s of this.slots) {
      s.el.removeAttribute('src');
      s.el.load();
    }
    this.music.removeAttribute('src');
    void this.audio?.close().catch(() => undefined);
  }
}
