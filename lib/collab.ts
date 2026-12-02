/**
 * Spolupráce na videu (jako na YouTube) - společná pravidla pro web i appku
 * Kine Clipper. Na jednom videu jsou nejvýš 4 lidi (tvůrce + 3 spolutvůrci)
 * a přizvat jde jen toho, koho se vzájemně odebíráte - ať se tudy nedá
 * spamovat cizí lidi.
 */
export const MAX_VIDEO_CREATORS = 4;
export const MAX_COLLABORATORS = MAX_VIDEO_CREATORS - 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

/** Vzájemné odběry: id lidí, které odebírám a kteří odebírají mě. */
export function mutualIds(iSubscribeTo: string[], subscribeToMe: string[], me: string): string[] {
  const theirs = new Set(subscribeToMe);
  return [...new Set(iSubscribeTo)].filter((id) => id !== me && theirs.has(id));
}

/**
 * Koho z požadovaných opravdu pozvat: platné id, ne já, ne už přizvaný,
 * jen vzájemný odběr a jen do limitu (už přizvaní se počítají).
 */
export function pickInvites(
  requested: unknown,
  opts: { me: string; mutual: Set<string>; existing: Set<string> }
): { invite: string[]; rejected: { id: string; reason: 'self' | 'not-mutual' | 'already' | 'limit' | 'invalid' }[] } {
  const invite: string[] = [];
  const rejected: { id: string; reason: 'self' | 'not-mutual' | 'already' | 'limit' | 'invalid' }[] = [];
  const list = Array.isArray(requested) ? requested.slice(0, 10) : [];
  for (const raw of list) {
    if (!isUuid(raw)) {
      rejected.push({ id: String(raw).slice(0, 40), reason: 'invalid' });
      continue;
    }
    const id = raw.toLowerCase();
    if (invite.includes(id)) continue;
    if (id === opts.me) rejected.push({ id, reason: 'self' });
    else if (opts.existing.has(id)) rejected.push({ id, reason: 'already' });
    else if (!opts.mutual.has(id)) rejected.push({ id, reason: 'not-mutual' });
    else if (opts.existing.size + invite.length >= MAX_COLLABORATORS) rejected.push({ id, reason: 'limit' });
    else invite.push(id);
  }
  return { invite, rejected };
}

/** Text pozvánky od klienta: bez řídicích znaků, nejvýš 300 znaků (jinak výchozí). */
export function inviteMessage(raw: unknown, title: string): string {
  const text = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300) : '';
  return text || `Zve tě ke spolupráci na videu „${title.slice(0, 150)}“`;
}
