'use client';

import { useLanguage } from '@/lib/i18n';
import UiIcon from './UiIcon';
import { MAX_SEGMENTS, type SegmentKind, type SegmentProblem, type SegmentRow } from '@/lib/videoSegments';

/**
 * Úseky videa v Upravit a Nahrát: placená propagace (od-do) a úvod.
 * Časy se píšou jako „1:20“ (nebo „75“); co z nich vznikne, kontroluje
 * lib/videoSegments.ts rowsToSegments - tady jen řádky a hláška u chybného.
 */
export default function SegmentEditor({
  rows,
  onChange,
  problem,
  problemRow,
  disabled = false,
}: {
  rows: SegmentRow[];
  onChange: (rows: SegmentRow[]) => void;
  problem?: SegmentProblem | null;
  problemRow?: number | null;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  const kinds: { value: SegmentKind; label: string }[] = [
    { value: 'sponsor', label: t('promoSegmentShort') },
    { value: 'intro', label: t('introSegmentShort') },
  ];
  const problemText = (p: SegmentProblem) =>
    p === 'time' ? t('segmentErrTime') : p === 'order' ? t('segmentErrOrder') : p === 'short' ? t('segmentErrShort') : p === 'intro-late' ? t('segmentErrIntroLate') : t('segmentErrTooMany').replace('{max}', String(MAX_SEGMENTS));

  function update(i: number, patch: Partial<SegmentRow>) {
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  return (
    <div className="segment-editor">
      {rows.length > 0 && (
        <div className="segment-head" aria-hidden="true">
          <span>{t('segmentKindLabel')}</span>
          <span>{t('segmentFromLabel')}</span>
          <span>{t('segmentToLabel')}</span>
          <span />
        </div>
      )}
      {rows.map((r, i) => (
        <div key={i} className="segment-row">
          <select value={r.kind} disabled={disabled} onChange={(e) => update(i, { kind: e.target.value as SegmentKind })} aria-label={t('segmentKindLabel')}>
            {kinds.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          <input type="text" inputMode="numeric" placeholder="1:20" value={r.start} disabled={disabled} onChange={(e) => update(i, { start: e.target.value })} aria-label={t('segmentFromLabel')} aria-invalid={problemRow === i} />
          <input type="text" inputMode="numeric" placeholder="2:05" value={r.end} disabled={disabled} onChange={(e) => update(i, { end: e.target.value })} aria-label={t('segmentToLabel')} aria-invalid={problemRow === i} />
          <button type="button" className="segment-remove" disabled={disabled} onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={t('segmentRemove')} title={t('segmentRemove')}>
            <UiIcon name="trash" size={15} />
          </button>
        </div>
      ))}
      {problem && (
        <p className="segment-problem" role="alert">
          {problemRow !== null && problemRow !== undefined ? `${t('segmentRowLabel').replace('{n}', String(problemRow + 1))}: ` : ''}
          {problemText(problem)}
        </p>
      )}
      {rows.length < MAX_SEGMENTS && (
        <button type="button" className="studio-add-btn" disabled={disabled} onClick={() => onChange([...rows, { kind: 'sponsor', start: '', end: '' }])}>
          <UiIcon name="plus" size={14} />
          {t('segmentAdd')}
        </button>
      )}
    </div>
  );
}
