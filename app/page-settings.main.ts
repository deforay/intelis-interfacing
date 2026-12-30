// The settings as the page sees them, and the passwords it does not see.
//
// Imports no Electron, so scripts/test-page-settings.mjs can test it alone.

import * as crypto from 'node:crypto';

import {
  MysqlCheckRequest,
  PAGE_READABLE_KEYS,
  PAGE_WRITABLE_KEYS,
  SavedSecrets,
  sameMysqlLogin,
  sameServer
} from '../shared/page-settings';

interface StoreLike {
  readonly store: Record<string, any>;
  get(key: string): any;
  set(key: string, value: unknown): void;
}

export interface MysqlLogin {
  host: string;
  port: string | number | undefined;
  user: string;
  password: string;
}

const ENCRYPTION_KEY = 'encryptionKey';
const LIS_SECRETS = ['token', 'password', 'apiKey'] as const;
/** What each way to sign in to the LIS API needs. */
const LIS_LOGIN_NEEDS: Record<string, string[]> = { bearer: ['token'], basic: ['username', 'password'], apikey: ['apiKey'] };

function isEncrypted(value: string): boolean {
  return value.startsWith('ENC(') && value.endsWith(')');
}

/** The stored format is unchanged, so an older version can still read it. */
export function encryptSecret(store: StoreLike, value: string): string {
  let key = store.get(ENCRYPTION_KEY);
  if (!key) {
    key = crypto.randomBytes(32).toString('hex');
    store.set(ENCRYPTION_KEY, key);
  }
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `ENC(${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')})`;
}

/** Very old settings can hold a password that was never encrypted. */
export function decryptSecret(store: StoreLike, value: unknown): string {
  if (typeof value !== 'string' || !isEncrypted(value)) {
    return typeof value === 'string' ? value : '';
  }
  try {
    const [iv, authTag, encrypted] = value.slice(4, -1).split(':').map(part => Buffer.from(part, 'hex'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(store.get(ENCRYPTION_KEY), 'hex'), iv, { authTagLength: 16 });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('A saved password cannot be read on this computer. Enter it again in Settings.');
  }
}

function readableOrEmpty(store: StoreLike, value: unknown): string {
  try {
    return decryptSecret(store, value);
  } catch {
    return '';
  }
}

/** Everything the page may read, in one object. */
export function settingsForPage(store: StoreLike): Record<string, any> {
  const stored = store.store;
  const settings: Record<string, any> = {};
  for (const key of PAGE_READABLE_KEYS) {
    if (stored[key] !== undefined) settings[key] = stored[key];
  }
  if (stored.commonConfig) {
    const { mysqlPassword: _password, encryptionKey: _key, ...commonConfig } = stored.commonConfig;
    settings.commonConfig = commonConfig;
  }
  const credentials = stored.lisApiConfig?.credentials;
  if (stored.lisApiConfig) {
    settings.lisApiConfig = {
      ...stored.lisApiConfig,
      credentials: { username: readableOrEmpty(store, credentials?.username) }
    };
  }
  settings.resultWebhookConfigured = !!stored.resultWebhook;
  settings.savedSecrets = {
    mysqlPassword: !!stored.commonConfig?.mysqlPassword,
    lisToken: !!credentials?.token,
    lisPassword: !!credentials?.password,
    lisApiKey: !!credentials?.apiKey
  } satisfies SavedSecrets;
  return settings;
}

function hasExpectedShape(key: string, value: any): boolean {
  switch (Object.hasOwn(PAGE_WRITABLE_KEYS, key) && PAGE_WRITABLE_KEYS[key as keyof typeof PAGE_WRITABLE_KEYS]) {
    case 'object': return !!value && typeof value === 'object' && !Array.isArray(value);
    case 'list': return Array.isArray(value) && value.every(item => !!item && typeof item === 'object');
    case 'boolean': return typeof value === 'boolean';
    case 'text': return typeof value === 'string' && value.length <= 256;
    default: return false;
  }
}

const typed = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Very old settings can hold a password without encryption. Saving encrypts it. */
function keptSecret(store: StoreLike, saved: unknown): string {
  if (!typed(saved)) return '';
  return isEncrypted(saved) ? saved : encryptSecret(store, saved);
}

/** The credentials that also fit another LIS login. A password belongs to one user. */
function reusableLisCredentials(store: StoreLike, saved: any, url: unknown, username: unknown): Record<string, any> {
  if (!sameServer(saved?.url, url)) return {};
  const { password, ...others } = saved.credentials ?? {};
  return readableOrEmpty(store, others.username) === String(username ?? '') ? { ...others, password } : others;
}

/** A password left blank keeps the saved one, for the same server and account. */
function commonConfigToStore(store: StoreLike, value: Record<string, any>): Record<string, any> {
  const current = store.get('commonConfig');
  let mysqlPassword = '';
  if (typed(value.mysqlPassword)) {
    mysqlPassword = encryptSecret(store, value.mysqlPassword);
  } else if (sameMysqlLogin(current, value)) {
    mysqlPassword = keptSecret(store, current?.mysqlPassword);
  }
  return { ...value, mysqlPassword };
}

function lisApiConfigToStore(store: StoreLike, value: Record<string, any>): Record<string, any> {
  const username = value.credentials?.username;
  const kept = reusableLisCredentials(store, store.get('lisApiConfig'), value.url, username);
  const credentials: Record<string, string> = { username: typed(username) ? encryptSecret(store, username) : '' };
  for (const field of LIS_SECRETS) {
    const entered = value.credentials?.[field];
    credentials[field] = typed(entered) ? encryptSecret(store, entered) : keptSecret(store, kept[field]);
  }
  return { ...value, credentials };
}

const isInstallationId = (value: unknown): boolean => typeof value === 'string' && value.length >= 8;

/** Saves one setting from the page. Throws when the page may not set it. */
export function saveSettingFromPage(store: StoreLike, key: string, value: any): void {
  if (!hasExpectedShape(key, value)) {
    throw new Error(`The setting ${String(key)} was not saved because its value is not valid.`);
  }
  if (key === 'commonConfig') {
    store.set(key, commonConfigToStore(store, value));
  } else if (key === 'lisApiConfig') {
    store.set(key, lisApiConfigToStore(store, value));
  } else if (key !== 'sourceInstallationId' || !isInstallationId(store.get(key))) {
    // A valid installation ID stays. InteLIS knows this computer by it.
    store.set(key, value);
  }
}

/** The login for the saved MySQL server, or for one that is being tested. */
export function mysqlLogin(store: StoreLike, request?: MysqlCheckRequest | null): MysqlLogin {
  const saved = store.get('commonConfig') ?? {};
  const wanted = request
    ? { mysqlHost: request.host, mysqlPort: request.port, mysqlUser: request.user }
    : saved;
  let password = '';
  if (typed(request?.password)) {
    password = request.password;
  } else if (sameMysqlLogin(saved, wanted)) {
    password = decryptSecret(store, saved.mysqlPassword);
  }
  return { host: wanted.mysqlHost, port: wanted.mysqlPort || undefined, user: wanted.mysqlUser, password };
}

/** The LIS API settings with readable credentials, saved or being tested. */
export function lisApiLogin(store: StoreLike, request?: Record<string, any> | null): Record<string, any> {
  const saved = store.get('lisApiConfig') ?? {};
  const wanted = request ?? saved;
  // A damaged password that this login does not use must not stop it
  const reveal = (field: string, value: unknown) =>
    LIS_LOGIN_NEEDS[wanted.authType]?.includes(field) ? decryptSecret(store, value) : readableOrEmpty(store, value);
  const username = request ? String(request.credentials?.username ?? '') : reveal('username', saved.credentials?.username);
  const kept = request ? reusableLisCredentials(store, saved, wanted.url, username) : saved.credentials;
  const credentials: Record<string, string> = { username };
  for (const field of LIS_SECRETS) {
    const entered = request?.credentials?.[field];
    credentials[field] = typed(entered) ? entered : reveal(field, kept?.[field]);
  }
  return { ...wanted, credentials };
}
