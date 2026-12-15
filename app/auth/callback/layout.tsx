import type { Metadata } from 'next';

/** Technická stránka (návrat z přihlášení) - do vyhledávačů nepatří. */
export const metadata: Metadata = { title: 'Kine', robots: { index: false, follow: false } };

export default function AuthCallbackLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
