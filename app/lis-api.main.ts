// Asks the LIS API for its instrument names. The credentials stay in the main
// process. Imports no Electron, so it can be tested alone.

import { lisApiLogin } from './page-settings.main';

const REQUEST_TIMEOUT_MS = 30_000;

export type LisInstrumentsResult = { ok: true; names: string[] } | { ok: false; message: string };

interface LisAnswer {
  status: number;
  statusText: string;
  body: string;
}

/** The same server, or the same host after a change from http to https on the usual ports. */
export function mayFollow(from: string, to: string): boolean {
  try {
    const [a, b] = [new URL(from), new URL(to)];
    return a.origin === b.origin
      || (a.hostname === b.hostname && a.protocol === 'http:' && b.protocol === 'https:' && !a.port && !b.port);
  } catch {
    return false;
  }
}

/**
 * Asks through Electron's net module, with the proxy and certificates of the
 * computer. The credentials do not follow a redirect to another server.
 */
export function askLis(net: any, url: string, headers: Record<string, string>): Promise<LisAnswer> {
  return new Promise((resolve, reject) => {
    let current = url;
    const request = net.request({ url, redirect: 'manual', credentials: 'omit' });
    const timeout = setTimeout(() => {
      reject(new Error('The LIS API did not answer in time.'));
      request.abort();
    }, REQUEST_TIMEOUT_MS);
    const settle = (finish: () => void) => {
      clearTimeout(timeout);
      finish();
    };
    Object.entries(headers).forEach(([name, value]) => request.setHeader(name, value));
    request.on('redirect', (_status: number, _method: string, target: string) => {
      if (mayFollow(current, target)) {
        current = target;
        request.followRedirect();
      } else {
        settle(() => reject(new Error('The LIS API redirects to another server. Enter the address of that server.')));
        request.abort();
      }
    });
    request.on('response', (response: any) => {
      const parts: Buffer[] = [];
      response.on('data', (part: Buffer) => parts.push(part));
      response.on('error', (error: Error) => settle(() => reject(error)));
      response.on('end', () => settle(() => resolve({
        status: response.statusCode, statusText: response.statusMessage, body: Buffer.concat(parts).toString('utf8')
      })));
    });
    request.on('error', (error: Error) => settle(() => reject(error)));
    request.end();
  });
}

/** Refused here, because the error of the network library repeats the value. */
function headerValue(value: string): string {
  const trimmed = value.trim();
  const canBeSent = Array.from(trimmed).every(letter => {
    const code = letter.codePointAt(0);
    return code >= 0x20 && code !== 0x7f && code <= 0xff;
  });
  if (!canBeSent) {
    throw new Error('The token or key contains characters that cannot be sent. Enter it again.');
  }
  return trimmed;
}

function authorizationHeaders(authType: string, credentials: Record<string, string>): Record<string, string> {
  if (authType === 'bearer' && credentials.token) {
    return { Authorization: `Bearer ${headerValue(credentials.token)}` };
  }
  if (authType === 'basic' && credentials.username) {
    const login = `${credentials.username}:${credentials.password}`;
    // One byte for a letter such as é, as earlier versions sent it
    const oneByteEach = Array.from(login).every(letter => letter.codePointAt(0) <= 0xff);
    const encoded = Buffer.from(login, oneByteEach ? 'latin1' : 'utf8').toString('base64');
    return { Authorization: `Basic ${encoded}` };
  }
  if (authType === 'apikey' && credentials.apiKey) {
    return { 'X-API-Key': headerValue(credentials.apiKey) };
  }
  return {};
}

function instrumentsUrl(baseUrl: string, endpoint: unknown): string {
  let base = baseUrl.trim();
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('The LIS API address must start with http:// or https://.');
  }
  while (base.endsWith('/')) base = base.slice(0, -1);
  const path = typeof endpoint === 'string' && endpoint ? endpoint : '/api/instruments';
  return base + (path.startsWith('/') ? path : `/${path}`);
}

function readJson(body: string): any {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('The LIS API did not answer with JSON.');
  }
}

/** Uses the saved settings, or the ones entered in Settings. */
export async function fetchLisInstruments(
  store: any,
  request: Record<string, any> | null | undefined,
  ask: (url: string, headers: Record<string, string>) => Promise<LisAnswer>
): Promise<LisInstrumentsResult> {
  try {
    const config = lisApiLogin(store, request);
    if (!config.url || !config.fetchInstruments?.enabled) {
      return { ok: true, names: [] };
    }
    const answer = await ask(instrumentsUrl(String(config.url), config.fetchInstruments.endpoint), {
      Accept: 'application/json', ...authorizationHeaders(config.authType, config.credentials)
    });
    if (answer.status < 200 || answer.status > 299) {
      return { ok: false, message: `HTTP ${answer.status}: ${answer.statusText || 'Request failed'}` };
    }
    const body = readJson(answer.body);
    const names = (Array.isArray(body?.instruments) ? body.instruments : [])
      .map((instrument: any) => instrument?.name)
      .filter((name: unknown) => typeof name === 'string' && name);
    return { ok: true, names };
  } catch (error) {
    return { ok: false, message: (error as Error)?.message || 'Unable to connect to LIS API' };
  }
}
