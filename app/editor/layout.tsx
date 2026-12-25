import type { Viewport } from 'next';
import { pageMeta } from '@/lib/pageMeta';

export const metadata = pageMeta('Kine Editor - cut your clips on your phone', { path: '/editor', description: 'Free video editor in the browser: cut, speed up, add text, sounds and music, get an automatic edit. No watermark, your videos stay on your device.' });
/** Přes celý displej i s výřezem; přiblížení stránky by se pletlo s časovou osou. */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#050506' };

export default function EditorLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
