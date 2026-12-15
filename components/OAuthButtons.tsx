'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useLanguage } from '@/lib/i18n';
import { safeInternalLink } from '@/lib/safeLink';
import { enabledOAuthProviders, oauthProvidersFor, oauthRedirectUrl, type OAuthProvider } from '@/lib/oauth';

const LABEL: Record<OAuthProvider, string> = { google: 'Google', discord: 'Discord' };

/** Jednoduché značky (vlastní kresba písmene / ovladače, ne loga firem). */
function Mark({ provider }: { provider: OAuthProvider }) {
  if (provider === 'google') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M20 12h-8" />
        <path d="M19.2 7.5A8.5 8.5 0 1 0 20.5 12" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 7h10a4 4 0 0 1 4 4v3a3 3 0 0 1-5.6 1.5L14.5 14h-5l-.9 1.5A3 3 0 0 1 3 14v-3a4 4 0 0 1 4-4z" />
      <path d="M8 10v2M7 11h2M16 11h.01" />
    </svg>
  );
}

/**
 * Tlačítka "Pokračovat přes Google / Discord" na přihlášení a registraci.
 * Bez NEXT_PUBLIC_AUTH_PROVIDERS nevykreslí nic (lib/oauth.ts).
 */
export default function OAuthButtons({ mode }: { mode: 'login' | 'signup' }) {
  const { t } = useLanguage();
  // V appce Kine do PC bez Googlu (lib/oauth.ts); zjišťuje se až v prohlížeči, ať sedí první vykreslení.
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  useEffect(() => setProviders(oauthProvidersFor(navigator.userAgent, enabledOAuthProviders())), []);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (providers.length === 0) return null;

  async function go(provider: OAuthProvider) {
    setError(null);
    setBusy(provider);
    try {
      const next = safeInternalLink(new URLSearchParams(window.location.search).get('next'));
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: oauthRedirectUrl(window.location.origin, next) },
      });
      if (oauthError) {
        setError(t('oauthFailed'));
        setBusy(null);
      }
      // Jinak prohlížeč odchází k poskytovateli - tlačítko zůstane "zaneprázdněné".
    } catch {
      setError(t('oauthFailed'));
      setBusy(null);
    }
  }

  return (
    <div className="oauth-box">
      <div className="oauth-or" aria-hidden="true">
        <span>{t('oauthOr')}</span>
      </div>
      {providers.map((p) => (
        <button key={p} type="button" className="oauth-btn" data-provider={p} disabled={busy !== null} onClick={() => void go(p)}>
          <Mark provider={p} />
          <span>{t('oauthContinue').replace('{provider}', LABEL[p])}</span>
        </button>
      ))}
      {mode === 'signup' && (
        <p className="signup-hint oauth-terms">
          {t('oauthTermsNote')} <a href="/terms" target="_blank">{t('termsOfService')}</a> {t('and')} <a href="/privacy" target="_blank">{t('privacyPolicy')}</a>.
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
