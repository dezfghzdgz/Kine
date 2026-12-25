/**
 * Kine Editor - rozpracované střihy a jejich videa jen v tomhle zařízení (IndexedDB). Na server nejde
 * nic. Video se uloží jednou, i když ho používá víc střihů; s posledním z nich se smaže.
 */
import { sanitizeProject, type Project } from './project';

const NAME = 'kine-editor';
let opened: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id' });
      req.result.createObjectStore('media');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opened = null;
      reject(req.error);
    };
  });
  return opened;
}
async function run<T>(store: 'projects' | 'media', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
  });
}

export const saveMedia = (id: string, file: Blob) => run('media', 'readwrite', (s) => s.put(file, id)).then(() => undefined);
export const loadMedia = (id: string) => run<Blob | undefined>('media', 'readonly', (s) => s.get(id)).then((b) => b ?? null);
export const saveProject = (p: Project) => run('projects', 'readwrite', (s) => s.put({ ...p, at: Date.now() })).then(() => undefined);

/** Od naposledy upraveného. */
export async function listProjects(): Promise<Project[]> {
  const raw = await run<unknown[]>('projects', 'readonly', (s) => s.getAll());
  return raw.map(sanitizeProject).filter((p): p is Project => !!p).sort((a, b) => b.at - a.at);
}

export async function removeProject(id: string): Promise<void> {
  await run('projects', 'readwrite', (s) => s.delete(id));
  await sweep();
}

/** Videa, která už žádný střih nepoužívá, pryč. */
export async function sweep(keep: readonly string[] = []): Promise<void> {
  const used = new Set([...(await listProjects()).flatMap((p) => Object.keys(p.medias)), ...keep]);
  const keys = await run<IDBValidKey[]>('media', 'readonly', (s) => s.getAllKeys());
  for (const k of keys) if (!used.has(String(k))) await run('media', 'readwrite', (s) => s.delete(k));
}
