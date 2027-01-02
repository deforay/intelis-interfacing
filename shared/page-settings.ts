// What the page may know about the settings. Passwords, tokens and the key they
// are encrypted with stay in the main process. The page learns only whether one
// is saved. It can replace a saved one, and it can never read one back.

/** Which passwords and tokens are saved. */
export interface SavedSecrets {
  mysqlPassword: boolean;
  lisToken: boolean;
  lisPassword: boolean;
  lisApiKey: boolean;
}

/** Settings the page reads as they are stored. Any other key stays in main. */
export const PAGE_READABLE_KEYS = [
  'instrumentsConfig',
  'appPath',
  'appVersion',
  'loggedin',
  'sourceInstallationId',
  'dismissedUpdateVersion',
  'dateResultsChecked',
  'resultStatusFilled',
  'storageReclaimPending',
  'storageCompacted',
  'databaseRepairStartedAt'
] as const;

/** What a setting written by the page must look like. */
export const PAGE_WRITABLE_KEYS = {
  commonConfig: 'object',
  lisApiConfig: 'object',
  instrumentsConfig: 'list',
  loggedin: 'boolean',
  sourceInstallationId: 'text',
  dismissedUpdateVersion: 'text',
  dateResultsChecked: 'text',
  resultStatusFilled: 'text',
  storageReclaimPending: 'object',
  storageCompacted: 'object'
} as const;

export interface MysqlLoginSettings {
  mysqlHost?: unknown;
  mysqlPort?: unknown;
  mysqlUser?: unknown;
}

/** What the settings screen sends to test a MySQL server before saving it. */
export interface MysqlCheckRequest {
  host?: string;
  port?: string | number;
  user?: string;
  password?: string;
}

const exact = (value: unknown): string => String(value ?? '');

/**
 * A saved password belongs to one account on one server. Otherwise anyone at
 * the computer could have it sent to a server of their own.
 */
export function sameMysqlLogin(a: MysqlLoginSettings | null | undefined, b: MysqlLoginSettings | null | undefined): boolean {
  return exact(a?.mysqlHost) === exact(b?.mysqlHost)
    && (exact(a?.mysqlPort) || '3306') === (exact(b?.mysqlPort) || '3306')
    && exact(a?.mysqlUser) === exact(b?.mysqlUser);
}

/** A saved LIS credential belongs to one server. */
export function sameServer(a: unknown, b: unknown): boolean {
  try {
    return new URL(exact(a)).origin === new URL(exact(b)).origin;
  } catch {
    return false;
  }
}
