import { _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

const KEY = crypto.randomBytes(32).toString('hex');

/** Encrypts the way versions up to 4.8.5 did. */
function encryptedByOldVersion(value: string): string {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(KEY, 'hex'), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `ENC(${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')})`;
}

// An update must not ask a laboratory to enter its passwords again.
test('keeps and uses the passwords of an older version, and does not show them to the page', async () => {
  const tokens: string[] = [];
  const elsewhere: string[] = [];
  const otherServer = http.createServer((request, response) => {
    elsewhere.push(request.url);
    response.end('{}');
  });
  await new Promise<void>(resolve => { otherServer.listen(0, '127.0.0.1', () => resolve()); });
  const otherAddress = `http://127.0.0.1:${(otherServer.address() as AddressInfo).port}/`;
  const lis = http.createServer((request, response) => {
    tokens.push(request.headers.authorization);
    const target = { '/api/instruments': '/api/instruments/', '/moved': otherAddress }[request.url];
    if (target) {
      response.writeHead(302, { location: target });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ instruments: [{ name: 'ANALYZER-1' }] }));
  });
  await new Promise<void>(resolve => { lis.listen(0, '127.0.0.1', () => resolve()); });

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
  const settingsFile = path.join(profile, 'config.json');
  const saved = {
    encryptionKey: KEY,
    commonConfig: {
      labID: 'LAB001', labName: 'Example Lab', interfaceAutoConnect: 'yes',
      mysqlHost: '127.0.0.1', mysqlPort: '1', mysqlUser: 'lab', mysqlDb: 'interfacing',
      mysqlPassword: encryptedByOldVersion('database-secret')
    },
    instrumentsConfig: [] as unknown[],
    lisApiConfig: {
      url: `http://127.0.0.1:${(lis.address() as AddressInfo).port}`, authType: 'bearer',
      credentials: { token: encryptedByOldVersion('token-secret'), username: '', password: '', apiKey: '' },
      fetchInstruments: { enabled: true, endpoint: '/api/instruments' }
    }
  };
  fs.writeFileSync(settingsFile, JSON.stringify(saved));
  const stored = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'));

  const app = await electron.launch({
    args: [path.join(__dirname, '../app/main.js'), path.join(__dirname, '../app/package.json'), `--user-data-dir=${profile}`]
  });
  try {
    const page = await app.firstWindow();
    await page.locator('app-console').waitFor();

    const received = await page.evaluate(() => JSON.stringify((window as any).require('electron').ipcRenderer.sendSync('settings-read')));
    expect(received).toContain('LAB001');
    for (const hidden of ['database-secret', 'token-secret', 'ENC(', KEY]) {
      expect(received).not.toContain(hidden);
    }

    await page.evaluate(() => { window.location.hash = '#/settings'; });
    await page.getByText('Database', { exact: true }).click();
    const password = page.getByLabel('Database Password');
    await expect(password).toHaveValue('');
    await expect(password).toHaveAttribute('placeholder', 'Saved. Leave blank to keep it.');
    await page.getByLabel('MySQL Host').fill('localhost');
    await expect(password).toHaveAttribute('placeholder', 'The server or user changed. Enter it again.');
    await page.getByLabel('MySQL Host').fill('127.0.0.1');
    await page.getByLabel('Database Name').fill('interfacing2');

    await page.getByText('LIS Connection', { exact: true }).click();
    await expect(page.getByLabel('Bearer Token')).toHaveValue('');
    const before = tokens.length;
    await page.getByRole('button', { name: 'Test / Fetch Instruments' }).click();
    await expect(page.getByText('Fetched 1 instrument(s)')).toBeVisible();
    expect(tokens.length).toBeGreaterThan(before);
    expect(new Set(tokens)).toEqual(new Set(['Bearer token-secret']));

    // The token stays here when the LIS sends the tool to another server
    await page.getByLabel('Endpoint').fill('/moved');
    await page.getByRole('button', { name: 'Test / Fetch Instruments' }).click();
    await expect(page.getByText('The LIS API redirects to another server.')).toBeVisible();
    expect(elsewhere).toEqual([]);

    // Another database: the page loads again, so no work goes on in the old one
    const loadedAgain = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await loadedAgain;
    await page.locator('app-console').waitFor();
    await expect.poll(() => page.evaluate(() => (window as any).require('electron').ipcRenderer.invoke('mysql-is-outdated'))).toBe(false);
    expect(stored().commonConfig.mysqlDb).toBe('interfacing2');
    expect(stored().lisApiConfig.fetchInstruments.endpoint).toBe('/moved');
    expect(stored().commonConfig.mysqlPassword).toBe(saved.commonConfig.mysqlPassword);
    expect(stored().lisApiConfig.credentials.token).toBe(saved.lisApiConfig.credentials.token);
    expect(stored().encryptionKey).toBe(KEY);
  } finally {
    await app.close();
    lis.close();
    otherServer.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
