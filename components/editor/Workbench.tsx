'use client';

/** Střižna Kine Editoru: náhled, časová osa s pevnou čárou uprostřed a dole nástroje podle toho, co je vybrané. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FITS, FORMATS, HITS, LOOKS, MAX_SECONDS, SOUNDS, SPEEDS, TEXT_STYLES, TRANSITIONS, clamp, clipSeconds, duplicate, frameSize, group, locate, moveUnit, patchClips, removeClips, splitAt, startsOf, totalSeconds, trim, uid, ungroup, unitOf, type Clip, type Project, type SoundKind, type TextItem } from '@/lib/editor/project';
import { Player } from '@/lib/editor/player';
import { probe } from '@/lib/editor/media';
import { saveMedia, saveProject } from '@/lib/editor/store';
import { native, nativeClipFile, nativeClips } from '@/lib/editor/native';
import { Icon, clock, type Files, type IconName, type T } from './Editor';
import AutoPanel from './AutoPanel';
import ExportPanel from './ExportPanel';

type Panel = 'add' | 'speed' | 'volume' | 'look' | 'zoom' | 'effects' | 'start' | 'text' | 'sound' | 'music' | 'format' | 'auto' | null;
const PX = [12, 20, 34, 56, 90, 140];

export default function Workbench({ t, first, files, importFiles, note, onNote, onLeave, onPublish }: { t: T; first: Project; files: Files; importFiles: (p: Project, list: readonly File[]) => Promise<Project>; note: string; onNote: (s: string) => void; onLeave: () => void; onPublish: () => void }) {
  const [project, setProject] = useState(first);
  const now = useRef(project);
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState<string[] | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [scale, setScale] = useState(2);
  const [time, setTime] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<Player | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(false);
  const px = PX[scale];

  /** `record: false` = průběžný krok tažení (Zpět se vrátí před celé tažení). */
  const change = useCallback((next: Project, record = true) => {
    if (next === now.current) return;
    if (record) {
      past.current = [...past.current.slice(-60), now.current];
      future.current = [];
    }
    now.current = next;
    setProject(next);
  }, []);
  const travel = (from: typeof past, to: typeof past) => {
    const next = from.current.pop();
    if (!next) return;
    to.current.push(now.current);
    now.current = next;
    setProject(next);
  };

  // ---- přehrávač -------------------------------------------------------------------------------
  const scrollTo = useCallback((sec: number) => {
    const el = scroller.current;
    if (!el) return;
    following.current = true;
    el.scrollLeft = sec * px;
  }, [px]);
  const follow = useRef(scrollTo);
  follow.current = scrollTo;
  useEffect(() => {
    const p = new Player(canvas.current!, {
      project: () => now.current,
      url: files.url,
      sound: (kind, ctx) => files.sound(kind, ctx),
      onTime: (s) => { setTime(s); if (p.playing) follow.current(s); },
      onState: setPlaying,
    });
    player.current = p;
    p.seek(0);
    const hide = () => { if (document.hidden) p.pause(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      p.destroy();
    };
  }, [files]);
  useEffect(() => { player.current?.refresh(); }, [project]);
  useLayoutEffect(() => { follow.current(player.current?.time ?? 0); }, [scale]);

  // Ukládání samo: chvíli po poslední změně a při odchodu.
  useEffect(() => {
    const id = window.setTimeout(() => void saveProject(project).catch(() => undefined), 700);
    return () => window.clearTimeout(id);
  }, [project]);
  const leave = async () => {
    player.current?.pause();
    await saveProject(now.current).catch(() => undefined);
    onLeave();
  };

  const size = frameSize(project.format, 540);
  const total = totalSeconds(project);
  const starts = startsOf(project);
  const clip = project.clips.find((c) => c.id === selected) ?? null;
  const unit = clip ? unitOf(project, clip.id) : [];
  const at = locate(project, time);
  /** Kam jde efekt u čáry: do vybraného střihu, když v něm čára stojí, jinak do toho pod čárou. */
  const here = at?.clip ?? null;
  const patch = (values: Partial<Clip>, record = true) => { if (clip) change(patchClips(now.current, unit, values), record); };

  const addVideos = async (list: readonly File[]) => {
    if (list.length === 0) return;
    setBusy(true);
    player.current?.pause();
    change(await importFiles(now.current, list));
    setBusy(false);
    setPanel(null);
  };
  const addMusic = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const { kind: _kind, ...m } = await probe(file, file.name);
      if (!m.audio) throw new Error('no-audio');
      const id = uid();
      files.add(id, file);
      await saveMedia(id, file).catch(() => onNote(t('noSpace')));
      const p = now.current;
      change({ ...p, medias: { ...p.medias, [id]: { ...m, width: 0, height: 0 } }, music: { media: id, offset: 0, volume: 0.6 } });
    } catch {
      onNote(t('badFile', { name: file.name }));
    }
    setBusy(false);
  };

  // ---- časová osa ------------------------------------------------------------------------------
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    if (following.current) {
      following.current = false;
      return;
    }
    if (player.current?.playing) player.current.pause();
    player.current?.seek(el.scrollLeft / px);
  };
  const dragEdge = (c: Clip, side: 'in' | 'out') => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    player.current?.pause();
    const from = e.clientX;
    const base = now.current;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const by = ((ev.clientX - from) / px) * c.speed;
      const next = trim(base, c.id, side, c[side] + by);
      change(next, !moved);
      moved = true;
      const i = next.clips.findIndex((x) => x.id === c.id);
      const s = startsOf(next)[i];
      player.current?.seek(side === 'in' ? s : s + clipSeconds(next.clips[i]) - 0.03);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      follow.current(player.current?.time ?? 0);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const tap = (c: Clip) => {
    if (picking) {
      const ids = unitOf(project, c.id);
      setPicking(picking.includes(c.id) ? picking.filter((x) => !ids.includes(x)) : [...picking, ...ids]);
      return;
    }
    setPanel(null);
    setSelected(selected === c.id ? null : c.id);
  };

  const split = () => {
    const next = splitAt(now.current, player.current?.time ?? 0);
    if (next === now.current) return;
    change(next);
    setSelected(locate(next, (player.current?.time ?? 0) + 0.001)?.clip.id ?? null);
  };
  const addAtLine = (make: (c: Clip, src: number) => Partial<Clip>) => {
    const spot = locate(now.current, player.current?.time ?? 0);
    if (!spot) return;
    change(patchClips(now.current, [spot.clip.id], make(spot.clip, Math.round(spot.src * 100) / 100)));
  };
  const text = here?.texts.find((x) => (at!.src - x.at) / here.speed >= 0 && (at!.src - x.at) / here.speed < x.dur) ?? null;
  const patchText = (values: Partial<TextItem>, record = true) => { if (here && text) change(patchClips(now.current, [here.id], { texts: here.texts.map((x) => (x.id === text.id ? { ...x, ...values } : x)) }), record); };

  const show = (p: Panel) => setPanel(panel === p ? null : p);
  /** Posuvník: celé tažení je jeden krok Zpět. */
  const slider = (value: number, min: number, max: number, step: number, label: string, set: (v: number, record: boolean) => void, shown: string) => (
    <Slider key={label} value={value} min={min} max={max} step={step} label={label} shown={shown} onChange={set} />
  );

  return (
    <main className="ked ked-bench" onKeyDown={(e) => { if (e.key === ' ' && !(e.target as HTMLElement).closest('input, textarea, button')) { e.preventDefault(); if (playing) player.current?.pause(); else player.current?.play(); } }} tabIndex={-1}>
      <header className="ked-top">
        <button type="button" className="ked-icon" aria-label={t('close')} onClick={() => void leave()}><Icon name="back" /></button>
        <input className="ked-title" value={project.title} placeholder={t('untitled')} aria-label={t('untitled')} maxLength={80} onChange={(e) => change({ ...now.current, title: e.target.value }, false)} />
        <button type="button" className="ked-export" disabled={total <= 0 || busy} onClick={() => { player.current?.pause(); setExporting(true); }}>{t('export')}</button>
      </header>

      <div className="ked-stage">
        <canvas ref={canvas} width={size.w} height={size.h} onClick={() => (playing ? player.current?.pause() : player.current?.play())} />
        {project.clips.length === 0 && <p>{t('empty')}</p>}
      </div>

      <div className="ked-bar">
        <span className="ked-time">{clock(time)} / {clock(total)}</span>
        <button type="button" className="ked-play" aria-label={t(playing ? 'pause' : 'play')} onClick={() => (playing ? player.current?.pause() : player.current?.play())}><Icon name={playing ? 'pause' : 'play'} /></button>
        <span className="ked-bar-end">
          <button type="button" className="ked-icon" aria-label={t('undo')} disabled={past.current.length === 0} onClick={() => travel(past, future)}><Icon name="undo" /></button>
          <button type="button" className="ked-icon" aria-label={t('redo')} disabled={future.current.length === 0} onClick={() => travel(future, past)}><Icon name="redo" /></button>
        </span>
      </div>
      {(note || total > MAX_SECONDS) && <p className="ked-note" onClick={() => onNote('')}>{note || t('tooLong')}</p>}

      <div className="ked-line">
        <div className="ked-track" ref={scroller} onScroll={onScroll} onPointerDown={() => { following.current = false; if (player.current?.playing) player.current.pause(); }}>
          <span className="ked-half" />
          <div className="ked-inner" style={{ width: total * px }}>
            <div className="ked-ruler">
              {Array.from({ length: Math.floor(total / STEP[scale]) + 1 }, (_, i) => <i key={i} style={{ left: i * STEP[scale] * px }}>{clock(i * STEP[scale])}</i>)}
            </div>
            {project.clips.map((c, i) => {
              const w = clipSeconds(c) * px;
              const strip = files.strips.get(c.media);
              const m = project.medias[c.media];
              const sel = picking ? picking.includes(c.id) : unit.includes(c.id);
              const tiles = strip ? Math.ceil(w / strip.w) : 0;
              return (
                <div key={c.id} className={`ked-clip ${sel ? 'sel' : ''} ${c.group ? 'grouped' : ''}`} style={{ left: starts[i] * px, width: Math.max(4, w - 2) }} role="button" tabIndex={0} aria-label={m?.name} onClick={() => tap(c)} onKeyDown={(e) => { if (e.key === 'Enter') tap(c); }}>
                  <div className="ked-tiles">
                    {strip && m && Array.from({ length: Math.min(80, tiles) }, (_, k) => {
                      const src = c.in + ((k + 0.5) * strip.w * c.speed) / px;
                      const n = clamp(Math.floor((src / m.duration) * strip.count), 0, strip.count - 1);
                      return <b key={k} style={{ width: strip.w, backgroundImage: `url(${strip.url})`, backgroundPosition: `-${n * strip.w}px 0`, backgroundSize: `${strip.w * strip.count}px 100%` }} />;
                    })}
                  </div>
                  {w > 60 && <span className="ked-len">{clipSeconds(c).toFixed(1)} s{c.speed !== 1 ? ` · ${c.speed}×` : ''}</span>}
                  {c.transition !== 'none' && <i className="ked-mark tr" />}
                  {[...c.hits.map((x) => ({ at: x.at, cls: 'fx' })), ...c.sounds.map((x) => ({ at: x.at, cls: 'snd' })), ...c.texts.map((x) => ({ at: x.at, cls: 'txt' }))].filter((x) => x.at >= c.in - 0.01 && x.at <= c.out).map((x, k) => <i key={k} className={`ked-mark ${x.cls}`} style={{ left: ((x.at - c.in) / c.speed) * px }} />)}
                  {selected === c.id && !picking && (
                    <>
                      <em className="ked-grip l" onPointerDown={dragEdge(c, 'in')} onClick={(e) => e.stopPropagation()} />
                      <em className="ked-grip r" onPointerDown={dragEdge(c, 'out')} onClick={(e) => e.stopPropagation()} />
                    </>
                  )}
                </div>
              );
            })}
            {project.music && <div className="ked-music" style={{ left: 0, width: Math.max(4, Math.min(total, (project.medias[project.music.media]?.duration ?? total) - project.music.offset) * px) }}>{project.medias[project.music.media]?.name}</div>}
          </div>
          <span className="ked-half" />
        </div>
        <div className="ked-needle" aria-hidden="true" />
        <div className="ked-scale">
          <button type="button" aria-label={t('zoomOut')} disabled={scale === 0} onClick={() => setScale(scale - 1)}><Icon name="minus" /></button>
          <button type="button" aria-label={t('zoomIn')} disabled={scale === PX.length - 1} onClick={() => setScale(scale + 1)}><Icon name="plus" /></button>
        </div>
      </div>

      {panel && !picking && (
        <section className="ked-panel">
          {panel === 'speed' && clip && <Choices items={SPEEDS.map((v) => ({ key: v, label: `${v}×` }))} value={clip.speed} onPick={(v) => patch({ speed: v })} />}
          {panel === 'volume' && clip && slider(clip.volume, 0, 2, 0.05, t('volume'), (v, r) => patch({ volume: v }, r), `${Math.round(clip.volume * 100)} %`)}
          {panel === 'look' && clip && <Choices items={LOOKS.map((v) => ({ key: v, label: t(`look_${v}`) }))} value={clip.look} onPick={(v) => patch({ look: v })} />}
          {panel === 'zoom' && clip && (
            <>
              {slider(clip.zoom, 1, 3, 0.05, t('zoom'), (v, r) => patch({ zoom: v }, r), `${clip.zoom.toFixed(2)}×`)}
              {slider(clip.x, 0, 1, 0.02, t('cropSide'), (v, r) => patch({ x: v }, r), `${Math.round(clip.x * 100)} %`)}
              <label className="ked-check"><input type="checkbox" checked={clip.push} onChange={(e) => patch({ push: e.target.checked, ...(e.target.checked && clip.zoom < 1.1 ? { zoom: 1.2 } : {}) })} />{t('push')}</label>
            </>
          )}
          {panel === 'effects' && (
            <>
              <Choices items={HITS.map((v) => ({ key: v, label: `+ ${t(`hit_${v}`)}` }))} value={null} onPick={(kind) => addAtLine((c, src) => ({ hits: [...c.hits, { at: src, kind }] }))} />
              <p className="ked-hint">{t('hitHint')}</p>
              {here && here.hits.length > 0 && <Chips title={t('inClip')} items={here.hits.map((h) => t(`hit_${h.kind}`))} remove={t('delete')} onGo={(k) => jump(here, here.hits[k].at)} onRemove={(k) => change(patchClips(now.current, [here.id], { hits: here.hits.filter((_, j) => j !== k) }))} />}
            </>
          )}
          {panel === 'start' && clip && <Choices items={TRANSITIONS.map((v) => ({ key: v, label: t(`tr_${v}`) }))} value={clip.transition} onPick={(v) => { change(patchClips(now.current, [clip.id], { transition: v })); const i = now.current.clips.findIndex((c) => c.id === clip.id); player.current?.seek(startsOf(now.current)[i]); player.current?.play(); }} />}
          {panel === 'text' && (text && here ? (
            <>
              <textarea className="ked-text" rows={2} maxLength={140} value={text.text} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => patchText({ text: e.target.value }, false)} />
              <Choices items={TEXT_STYLES.map((v) => ({ key: v, label: t(`style_${v}`) }))} value={text.style} onPick={(v) => patchText({ style: v })} />
              {slider(text.size, 0.5, 2.5, 0.05, t('size'), (v, r) => patchText({ size: v }, r), `${Math.round(text.size * 100)} %`)}
              {slider(1 - text.y, 0.05, 0.95, 0.01, t('position'), (v, r) => patchText({ y: 1 - v }, r), '')}
              {slider(text.dur, 0.5, 15, 0.1, t('length'), (v, r) => patchText({ dur: v }, r), `${text.dur.toFixed(1)} s`)}
              <button type="button" className="ked-link" onClick={() => change(patchClips(now.current, [here.id], { texts: here.texts.filter((x) => x.id !== text.id) }))}>{t('delete')}</button>
            </>
          ) : <button type="button" className="ked-wide" onClick={addText}>+ {t('text')}</button>)}
          {panel === 'sound' && (
            <>
              <p className="ked-hint">{t('soundHint')}</p>
              {(Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]).map((mood) => (
                <div key={mood} className="ked-mood"><b>{t(`mood_${mood}`)}</b><Choices items={(SOUNDS[mood] as readonly SoundKind[]).map((v) => ({ key: v, label: t(`s_${v}`) }))} value={null} onPick={(kind) => { void player.current?.hit(kind); addAtLine((c, src) => ({ sounds: [...c.sounds, { at: src, kind, volume: 0.8 }] })); }} /></div>
              ))}
              {here && here.sounds.length > 0 && <Chips title={t('inClip')} items={here.sounds.map((s) => t(`s_${s.kind}`))} remove={t('delete')} onGo={(k) => jump(here, here.sounds[k].at)} onRemove={(k) => change(patchClips(now.current, [here.id], { sounds: here.sounds.filter((_, j) => j !== k) }))} />}
            </>
          )}
          {panel === 'music' && (
            <>
              <label className="ked-wide">{busy ? t('loading') : t('pickMusic')}<input type="file" accept="audio/*,video/*" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void addMusic(f); }} /></label>
              {project.music && (
                <>
                  {slider(project.music.offset, 0, Math.max(0, (project.medias[project.music.media]?.duration ?? 0) - 1), 0.5, t('musicFrom'), (v, r) => change({ ...now.current, music: { ...now.current.music!, offset: v } }, r), clock(project.music.offset))}
                  {slider(project.music.volume, 0, 1, 0.05, t('volume'), (v, r) => change({ ...now.current, music: { ...now.current.music!, volume: v } }, r), `${Math.round(project.music.volume * 100)} %`)}
                  <button type="button" className="ked-link" onClick={() => change({ ...now.current, music: null })}>{t('musicRemove')}</button>
                </>
              )}
              <p className="ked-hint">{t('musicRights')}</p>
            </>
          )}
          {panel === 'format' && (
            <>
              <Choices items={FORMATS.map((v) => ({ key: v, label: v }))} value={project.format} onPick={(v) => change({ ...now.current, format: v })} />
              <Choices items={FITS.map((v) => ({ key: v, label: t(v === 'blur' ? 'fitBlur' : v === 'crop' ? 'fitCrop' : 'fitFit') }))} value={project.fit} onPick={(v) => change({ ...now.current, fit: v })} />
            </>
          )}
          {panel === 'add' && (
            <>
              <label className="ked-wide">{busy ? t('loading') : t('add')}<input type="file" accept="video/*" multiple disabled={busy} onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; void addVideos(list); }} /></label>
              {native() && <Choices items={nativeClips().slice(0, 40).map((c) => ({ key: c.id, label: `${c.title} · ${clock(c.durationMs / 1000)}` }))} value={null} onPick={(id) => { const c = nativeClips().find((x) => x.id === id); if (c && !busy) void nativeClipFile(c).then((f) => addVideos([f]), () => onNote(t('badFile', { name: c.title }))); }} />}
            </>
          )}
          {panel === 'auto' && <AutoPanel t={t} project={project} files={files} onDone={(clips, title, fresh) => { change({ ...now.current, clips, ...(title && fresh ? { title } : {}) }); setSelected(null); setPanel(null); player.current?.seek(0); follow.current(0); }} />}
        </section>
      )}

      <nav className="ked-tools">
        {picking ? (
          <div className="ked-pick">
            <button type="button" className="ked-link" onClick={() => setPicking(null)}>{t('cancel')}</button>
            <span>{t('groupHint')}</span>
            <button type="button" className="ked-export" disabled={picking.length < 2} onClick={() => { change(group(now.current, picking)); setSelected(picking[0]); setPicking(null); }}>{t('groupMake', { count: picking.length })}</button>
          </div>
        ) : clip ? (
          <>
            <Tool icon="check" label={t('done')} onClick={() => { setSelected(null); setPanel(null); }} />
            <Tool icon="split" label={t('split')} onClick={split} />
            <Tool icon="speed" label={t('speed')} on={panel === 'speed'} onClick={() => show('speed')} />
            <Tool icon="volume" label={t('volume')} on={panel === 'volume'} onClick={() => show('volume')} />
            <Tool icon="look" label={t('look')} on={panel === 'look'} onClick={() => show('look')} />
            <Tool icon="zoom" label={t('zoom')} on={panel === 'zoom'} onClick={() => show('zoom')} />
            <Tool icon="star" label={t('effects')} on={panel === 'effects'} onClick={() => show('effects')} />
            <Tool icon="start" label={t('start')} on={panel === 'start'} onClick={() => show('start')} />
            <Tool icon="left" label={t('moveLeft')} onClick={() => change(moveUnit(now.current, clip.id, -1))} />
            <Tool icon="right" label={t('moveRight')} onClick={() => change(moveUnit(now.current, clip.id, 1))} />
            <Tool icon="copy" label={t('duplicate')} onClick={() => change(duplicate(now.current, clip.id))} />
            {clip.group ? <Tool icon="group" label={t('ungroup')} onClick={() => change(ungroup(now.current, clip.id))} /> : <Tool icon="group" label={t('group')} disabled={project.clips.length < 2} onClick={() => { setPanel(null); setPicking([clip.id]); }} />}
            <Tool icon="trash" label={t('delete')} onClick={() => { change(removeClips(now.current, unit)); setSelected(null); setPanel(null); }} />
          </>
        ) : (
          <>
            <Tool icon="plus" label={t('add')} on={panel === 'add'} onClick={() => show('add')} />
            <Tool icon="magic" label={t('auto')} on={panel === 'auto'} disabled={project.clips.length === 0} onClick={() => { player.current?.pause(); show('auto'); }} />
            <Tool icon="split" label={t('split')} disabled={project.clips.length === 0} onClick={split} />
            <Tool icon="text" label={t('text')} on={panel === 'text'} disabled={project.clips.length === 0} onClick={() => { if (panel !== 'text' && !text) addText(); else show('text'); }} />
            <Tool icon="sound" label={t('sound')} on={panel === 'sound'} disabled={project.clips.length === 0} onClick={() => { player.current?.pause(); show('sound'); }} />
            <Tool icon="star" label={t('effects')} on={panel === 'effects'} disabled={project.clips.length === 0} onClick={() => show('effects')} />
            <Tool icon="music" label={t('music')} on={panel === 'music'} onClick={() => show('music')} />
            <Tool icon="format" label={t('format')} on={panel === 'format'} onClick={() => show('format')} />
          </>
        )}
      </nav>
      {exporting && <ExportPanel t={t} project={project} files={files} onClose={() => setExporting(false)} onPublish={onPublish} />}
    </main>
  );

  function addText() {
    player.current?.pause();
    addAtLine((c, src) => ({ texts: [...c.texts, { id: uid(), at: src, dur: Math.min(3, Math.max(0.6, (c.out - src) / c.speed)), text: t('textHere'), y: 0.2, size: 1, style: 'plain' }] }));
    setPanel('text');
  }
  function jump(c: Clip, src: number) {
    const i = now.current.clips.findIndex((x) => x.id === c.id);
    const to = startsOf(now.current)[i] + Math.max(0, (src - c.in) / c.speed);
    player.current?.pause();
    player.current?.seek(to + 0.01);
    follow.current(to + 0.01);
  }
}


const STEP = [10, 5, 2, 1, 1, 1];

function Tool({ icon, label, onClick, on, disabled }: { icon: IconName; label: string; onClick: () => void; on?: boolean; disabled?: boolean }) {
  return <button type="button" className={`ked-tool ${on ? 'on' : ''}`} onClick={onClick} disabled={disabled}><Icon name={icon} /><span>{label}</span></button>;
}
function Choices<K extends string | number>({ items, value, onPick }: { items: { key: K; label: string }[]; value: K | null; onPick: (key: K) => void }) {
  return <div className="ked-choices">{items.map((x) => <button key={x.key} type="button" className={x.key === value ? 'on' : ''} aria-pressed={x.key === value} onClick={() => onPick(x.key)}>{x.label}</button>)}</div>;
}
function Chips({ title, items, remove, onGo, onRemove }: { title: string; items: string[]; remove: string; onGo: (i: number) => void; onRemove: (i: number) => void }) {
  return <div className="ked-mood"><b>{title}</b><div className="ked-chips">{items.map((x, i) => <span key={i}><button type="button" onClick={() => onGo(i)}>{x}</button><button type="button" aria-label={`${remove}: ${x}`} onClick={() => onRemove(i)}>×</button></span>)}</div></div>;
}
function Slider({ value, min, max, step, label, shown, onChange }: { value: number; min: number; max: number; step: number; label: string; shown: string; onChange: (v: number, record: boolean) => void }) {
  const fresh = useRef(true);
  return (
    <label className="ked-slider">
      <span>{label}<i>{shown}</i></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => { onChange(Number(e.target.value), fresh.current); fresh.current = false; }} onPointerUp={() => { fresh.current = true; }} onKeyUp={() => { fresh.current = true; }} />
    </label>
  );
}
