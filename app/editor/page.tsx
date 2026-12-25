'use client';

import dynamic from 'next/dynamic';

/** Editor běží jen v prohlížeči (kodeky, úložiště zařízení) a stahuje se, až když ho někdo otevře. */
const Editor = dynamic(() => import('@/components/editor/Editor'), { ssr: false, loading: () => <div style={{ minHeight: '100dvh', background: '#050506' }} /> });

export default function EditorPage() {
  return <Editor />;
}
