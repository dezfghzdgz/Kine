'use client';

/** Výroba videa a co s ním dál: uložit, sdílet, zveřejnit na Kine. */
import { useEffect, useRef, useState } from 'react';
import { exportVideo } from '@/lib/editor/media';
import { MAX_SECONDS, totalSeconds, type Project } from '@/lib/editor/project';
import { native, nativeSave } from '@/lib/editor/native';
import { handOver } from '@/lib/editor/handoff';
import type { Files, T } from './Editor';

type Made = { blob: Blob; width: number; height: number; seconds: number };

export default function ExportPanel({ t, project, files, onClose, onPublish }: { t: T; project: Project; files: Files; onClose: () => void; onPublish: () => void }) {
  const [short, setShort] = useState<720 | 1080>(1080);
  const [fps, setFps] = useState<30 | 60>(30);
  const [percent, setPercent] = useState<number | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<'' | 'yes' | 'no' | 'busy'>('');
  const [preview, setPreview] = useState('');
  const stop = useRef(false);
  const app = native();
  useEffect(() => () => { stop.current = true; }, []);
  useEffect(() => {
    if (!made) return;
    const url = URL.createObjectURL(made.blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [made]);

  const name = `${(project.title || 'Kine').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'Kine'}.mp4`;
  const file = made ? new File([made.blob], name, { type: 'video/mp4' }) : null;
  const canShare = !!file && !app && !!navigator.canShare?.({ files: [file] });

  const make = async () => {
    stop.current = false;
    setError('');
    setPercent(0);
    // Zhasnutý displej by výrobu zastavil.
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      setMade(await exportVideo(project, files.blob, (k) => files.sound(k), { short, fps, onProgress: (k) => setPercent(Math.round(k * 100)), stopped: () => stop.current }));
    } catch (e) {
      if ((e as Error).message !== 'stopped') {
        console.error('Kine Editor export', e);
        setError((e as Error).message === 'missing-media' ? t('missing') : t('failed'));
      }
    }
    void lock?.release().catch(() => undefined);
    setPercent(null);
  };
  const save = async () => {
    if (!made) return;
    if (app) {
      setSaved('busy');
      setSaved((await nativeSave(made.blob, project.title || t('untitled'), made.seconds, made.width, made.height).catch(() => false)) ? 'yes' : 'no');
      return;
    }
    const a = document.createElement('a');
    a.href = preview;
    a.download = name;
    a.click();
  };

  const long = totalSeconds(project) > MAX_SECONDS;
  return (
    <div className="ked-over" role="dialog" aria-modal="true" aria-label={t('exportTitle')}>
      <div className="ked-sheet">
        {made ? (
          <>
            <b>{t('ready')}</b>
            {preview && <video src={preview} controls playsInline className="ked-made" />}
            {saved === 'yes' && <p className="ked-hint">{t('saved')}</p>}
            {saved === 'no' && <p className="ked-note">{t('saveFailed')}</p>}
            {canShare && <button type="button" className="ked-wide" onClick={() => void navigator.share({ files: [file!] }).catch(() => undefined)}>{t('share')}</button>}
            {saved !== 'yes' && <button type="button" className={`ked-wide ${canShare ? 'plain' : ''}`} disabled={saved === 'busy'} onClick={() => void save()}>{saved === 'busy' ? t('loading') : t('save')}</button>}
            {app && saved === 'yes' && <button type="button" className="ked-wide" onClick={() => app.share()}>{t('share')}</button>}
            {!app && <button type="button" className="ked-wide plain" onClick={() => { handOver(file!); onPublish(); }}>{t('toKine')}</button>}
            <button type="button" className="ked-link" onClick={onClose}>{t('close')}</button>
          </>
        ) : percent !== null ? (
          <>
            <b>{t('making', { percent })}</b>
            <div className="ked-progress"><i style={{ width: `${percent}%` }} /></div>
            <p className="ked-hint">{t('keepOpen')}</p>
            <button type="button" className="ked-link" onClick={() => { stop.current = true; }}>{t('cancel')}</button>
          </>
        ) : (
          <>
            <b>{t('exportTitle')}</b>
            <span className="ked-hint">{t('quality')}</span>
            <div className="ked-choices">{([720, 1080] as const).map((v) => <button key={v} type="button" className={v === short ? 'on' : ''} aria-pressed={v === short} onClick={() => setShort(v)}>{v}p</button>)}</div>
            <span className="ked-hint">{t('fps')}</span>
            <div className="ked-choices">{([30, 60] as const).map((v) => <button key={v} type="button" className={v === fps ? 'on' : ''} aria-pressed={v === fps} onClick={() => setFps(v)}>{v}</button>)}</div>
            {(error || long) && <p className="ked-note">{long ? t('tooLong') : error}</p>}
            <button type="button" className="ked-wide" disabled={long} onClick={() => void make()}>{t('make')}</button>
            <button type="button" className="ked-link" onClick={onClose}>{t('close')}</button>
          </>
        )}
      </div>
    </div>
  );
}
