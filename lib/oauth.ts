/**
 * Přihlášení přes Google / Discord (Supabase Auth -> Providers).
 *
 * Tlačítka se ukážou jen pro poskytovatele vyjmenované v NEXT_PUBLIC_AUTH_PROVIDERS
 * (např. "google,discord"). Bez téhle proměnné web vypadá a chová se jako dřív -
 * dokud není poskytovatel zapnutý i v Supabase, tlačítko by vedlo jen na chybu.
 * SMS tu schválně není (platí se za každou zprávu a dá se zneužít).
 */
export const OAUTH_PROVIDERS = ['google', 'discord'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** "google, Discord ,xyz" -> ['google', 'discord'] (jen známí, bez opakování, v pořadí zápisu). */
export function parseOAuthProviders(raw: string | null | undefined): OAuthProvider[] {
  const out: OAuthProvider[] = [];
  for (const part of String(raw ?? '').split(',')) {
    const id = part.trim().toLowerCase() as OAuthProvider;
    if (OAUTH_PROVIDERS.includes(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Zapnutí poskytovatelé (čte se při sestavení webu - po změně proměnné je potřeba nový deploy). */
export function enabledOAuthProviders(): OAuthProvider[] {
  return parseOAuthProviders(process.env.NEXT_PUBLIC_AUTH_PROVIDERS);
}

/**
 * Kam se po přihlášení u poskytovatele vrátit: vždy /auth/callback na stejném webu,
 * cíl (?next=) jen jako cesta uvnitř Kine (kontrolu dělá lib/safeLink.ts u volajícího).
 */
export function oauthRedirectUrl(origin: string, next: string | null): string {
  const base = `${origin.replace(/\/+$/, '')}/auth/callback`;
  return next ? `${base}?next=${encodeURIComponent(next)}` : base;
}

/**
 * Appka Kine do PC ukazuje web ve vloženém okně a Google v takovém okně přihlášení
 * odmítá ("tento prohlížeč nemusí být bezpečný"). V appce se proto Google nenabízí -
 * zůstává Discord a e-mail s heslem.
 */
export function oauthProvidersFor(userAgent: string | null | undefined, list: readonly OAuthProvider[]): OAuthProvider[] {
  const inApp = /KineDesktop\//.test(String(userAgent ?? ''));
  return list.filter((p) => !(inApp && p === 'google'));
}
