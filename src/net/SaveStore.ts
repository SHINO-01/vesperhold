/**
 * Accounts and saves, kept in this browser. IndexedDB first, localStorage when it is blocked.
 *
 * Passwords are stretched with PBKDF2 and only the salted hash is stored. This guards one
 * profile from another person at the same machine. It is not server authentication.
 */
import { type Character, cleanText, readCharacter } from '../game/character.ts';
import { canonicalJson, deflate, fromBase64, inflate, sha256, toBase64 } from './canonical.ts';
import { type WorldState, parseWorld } from './WorldStateSnapshot.ts';

export const PBKDF2_ITERATIONS = 310_000;
const CODE_PREFIX = 'VH1';

export interface Account {
  id: string;
  name: string;
  nameKey: string;
  guest: boolean;
  salt: string;
  hash: string;
  iterations: number;
  hero: Character;
}

interface Kv {
  get(store: StoreName, key: string): Promise<unknown>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  del(store: StoreName, key: string): Promise<void>;
  all(store: StoreName): Promise<unknown[]>;
}
type StoreName = 'accounts' | 'world';

class IdbKv implements Kv {
  private readonly db: IDBDatabase;
  constructor(db: IDBDatabase) {
    this.db = db;
  }
  static open(name: string): Promise<IdbKv> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('accounts');
        req.result.createObjectStore('world');
      };
      req.onsuccess = () => resolve(new IdbKv(req.result));
      req.onerror = () => reject(req.error ?? new Error('IndexedDB refused to open'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    });
  }
  private run<R>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    });
  }
  get(store: StoreName, key: string): Promise<unknown> {
    return this.run<unknown>(store, 'readonly', (s) => s.get(key));
  }
  async put(store: StoreName, key: string, value: unknown): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.put(value, key));
  }
  async del(store: StoreName, key: string): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.delete(key));
  }
  all(store: StoreName): Promise<unknown[]> {
    return this.run<unknown[]>(store, 'readonly', (s) => s.getAll());
  }
}

class WebStorageKv implements Kv {
  private readonly prefix = 'vesperhold:';
  get(store: StoreName, key: string): Promise<unknown> {
    const raw = localStorage.getItem(`${this.prefix}${store}:${key}`);
    return Promise.resolve(raw === null ? undefined : (JSON.parse(raw) as unknown));
  }
  put(store: StoreName, key: string, value: unknown): Promise<void> {
    localStorage.setItem(`${this.prefix}${store}:${key}`, JSON.stringify(value));
    return Promise.resolve();
  }
  del(store: StoreName, key: string): Promise<void> {
    localStorage.removeItem(`${this.prefix}${store}:${key}`);
    return Promise.resolve();
  }
  all(store: StoreName): Promise<unknown[]> {
    const out: unknown[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(`${this.prefix}${store}:`)) out.push(JSON.parse(localStorage.getItem(k) ?? 'null') as unknown);
    }
    return Promise.resolve(out);
  }
}

export async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return toBase64(new Uint8Array(bits));
}
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** Reads a stored account of any age. The first version kept the character under `ledger`. Null when it is beyond reading. */
function readAccount(v: unknown): Account | null {
  if (typeof v !== 'object' || v === null) return null;
  const { ledger, ...acc } = v as Account & { ledger?: unknown };
  try {
    return { ...acc, hero: readCharacter(acc.hero ?? ledger) };
  } catch (err) {
    console.warn('Skipped a character that could not be read.', err);
    return null;
  }
}
const keyOf = (name: string): string => cleanText(name).toLocaleLowerCase('en');

export class SaveStore {
  private readonly kv: Kv;
  readonly backend: 'indexeddb' | 'localstorage';
  private constructor(kv: Kv, backend: 'indexeddb' | 'localstorage') {
    this.kv = kv;
    this.backend = backend;
  }

  static async open(name = 'vesperhold'): Promise<SaveStore> {
    try {
      return new SaveStore(await IdbKv.open(name), 'indexeddb');
    } catch {
      return new SaveStore(new WebStorageKv(), 'localstorage');
    }
  }

  async accounts(): Promise<Account[]> {
    const rows = (await this.kv.all('accounts')).map(readAccount).filter((a) => a !== null);
    return rows.sort((a, b) => b.hero.updatedAt - a.hero.updatedAt);
  }
  private async byId(id: string): Promise<Account | null> {
    return readAccount(await this.kv.get('accounts', id));
  }
  private async byName(name: string): Promise<Account | undefined> {
    const k = keyOf(name);
    return (await this.accounts()).find((a) => a.nameKey === k);
  }
  async nameTaken(name: string): Promise<boolean> {
    return (await this.byName(name)) !== undefined;
  }

  /** Writes the account and its Character in one transaction. A null password leaves it open to anyone at this machine. */
  async create(hero: Character, password: string | null): Promise<Account> {
    if (await this.nameTaken(hero.name)) throw new Error('You already have a character with that name here.');
    const cred = password === null ? { salt: '', hash: '', iterations: 0 } : await this.credential(password);
    const acc: Account = { id: hero.id, name: hero.name, nameKey: keyOf(hero.name), guest: password === null, ...cred, hero };
    await this.kv.put('accounts', acc.id, acc);
    return acc;
  }
  private async credential(password: string): Promise<{ salt: string; hash: string; iterations: number }> {
    if (password.length < 6) throw new Error('Use at least 6 characters.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { salt: toBase64(salt), hash: await derive(password, salt, PBKDF2_ITERATIONS), iterations: PBKDF2_ITERATIONS };
  }

  async login(name: string, password: string): Promise<Account> {
    const acc = await this.byName(name);
    if (!acc) throw new Error('There is no character with that name on this device.');
    if (acc.guest) return acc;
    const hash = await derive(password, fromBase64(acc.salt), acc.iterations);
    if (!sameText(hash, acc.hash)) throw new Error('That password does not match.');
    return acc;
  }

  /** Puts a password on a character without touching anything else. */
  async upgrade(id: string, password: string): Promise<Account> {
    const acc = await this.byId(id);
    if (!acc) throw new Error('That character is no longer on this device.');
    Object.assign(acc, await this.credential(password), { guest: false });
    await this.kv.put('accounts', id, acc);
    return acc;
  }
  async save(hero: Character): Promise<void> {
    const acc = await this.byId(hero.id);
    if (!acc) return;
    acc.hero = { ...hero, updatedAt: Date.now() };
    await this.kv.put('accounts', acc.id, acc);
  }
  async remove(id: string): Promise<void> {
    await this.kv.del('accounts', id);
  }

  async saveWorld(w: WorldState): Promise<void> {
    await this.kv.put('world', 'cache', w);
  }
  async loadWorld(): Promise<WorldState | null> {
    try {
      const raw = await this.kv.get('world', 'cache');
      return raw === undefined ? null : await parseWorld(raw);
    } catch {
      return null;
    }
  }

  /** Restores a backup code as a new character under a fresh id, so it cannot overwrite an existing save. */
  async importCode(code: string): Promise<Account> {
    const hero = await decodeSave(code);
    hero.id = crypto.randomUUID();
    const base = hero.name;
    for (let n = 2; await this.nameTaken(hero.name); n++) hero.name = `${base.slice(0, 16)} ${n}`;
    return this.create(hero, null);
  }
}

/** `VH1.<deflated character>.<checksum>`. Holds the save, never the password hash. */
export async function encodeSave(hero: Character): Promise<string> {
  const json = canonicalJson(hero);
  const body = toBase64(await deflate(new TextEncoder().encode(json)));
  return `${CODE_PREFIX}.${body}.${(await sha256(json)).slice(0, 20)}`;
}
export async function decodeSave(code: string): Promise<Character> {
  const [prefix, body, sum, extra] = code.replace(/\s+/g, '').split('.');
  if (prefix !== CODE_PREFIX || !body || !sum || extra !== undefined) throw new Error('That does not look like a backup code. They start with VH1.');
  let json: string;
  try {
    json = new TextDecoder().decode(await inflate(fromBase64(body)));
  } catch {
    throw new Error('Part of that code is missing or changed. Copy the whole thing and try again.');
  }
  if ((await sha256(json)).slice(0, 20) !== sum) throw new Error('Part of that code is missing or changed. Copy the whole thing and try again.');
  return readCharacter(JSON.parse(json) as unknown);
}
