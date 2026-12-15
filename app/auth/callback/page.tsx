'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { ensureOwnProfile } from '@/lib/ensureProfile';
import { useLanguage } from '@/lib/i18n';
import { safeInternalLink } from '@/lib/safeLink';

/**
 * Návrat z přihlášení přes Google / Discord (components/OAuthButtons.tsx).
 *
 * Supabase vrátí přihlášení v adrese a klient si ho sám převezme. Tady se jen počká
 * na relaci a udělá totéž co po přihlášení heslem: chybějící profil se dotvoří
 * (jméno user_xxxxxxxx - nikdy z e-mailu ani ze jména u Googlu; přezdívku si člověk
 * vybere sám) a nový účet jde do průvodce /welcome (souhlas s pravidly, výběr obsahu).
 */
export default function AuthCallbackPage() {
  const router = useRouter();
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let done = false;
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const next = safeInternalLink(params.get('next'));
    // Poskytovatel přihlášení odmítl / člověk ho zrušil.
    if (params.get('error') || hash.get('error')) {
      setFailed(true);
      return;
    }

    async function finish(user: { id: string }) {
      if (done) return;
      done = true;
      try {
        // Bez user_metadata: jméno z účtu u poskytovatele se na profil nikdy nepřenáší.
        const created = await ensureOwnProfile(supabase, { id: user.id });
        const [{ data: profile }, { data: accountRows }] = await Promise.all([
          supabase.from('profiles').select('id, rating_mode, content_preference').eq('id', user.id).maybeSingle(),
          supabase.rpc('my_account'),
        ]);
        const account: any = Array.isArray(accountRows) ? accountRows[0] : accountRows;
        const welcome = created || !profile || !account?.agreed_to_rules || !profile.rating_mode || !profile.content_preference;
        router.replace(welcome ? '/welcome' : next ?? '/');
        router.refresh();
      } catch {
        router.replace('/');
      }
    }

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void finish(session.user);
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) void finish(data.session.user);
    });
    // Relace nepřišla (stará záložka, zablokované cookies…) - nenechat stránku viset.
    const timer = setTimeout(() => {
      if (!done) setFailed(true);
    }, 12000);
    return () => {
      clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, [router]);

  return (
    <div className="signup auth-login">
      <div className="signup-form" role="status">
        <h1>{failed ? t('oauthFailedTitle') : t('signingIn')}</h1>
        {failed && (
          <>
            <p className="signup-hint auth-lead">{t('oauthFailed')}</p>
            <p className="signup-login">
              <Link href="/login">{t('login')} →</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
