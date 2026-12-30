// Checks what the page can learn about passwords, and that saved ones survive.
//
// A mistake here either shows a password to the page or loses one, and a lab
// then loses its MySQL connection after an update. So the real modules run
// against settings as older versions wrote them.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-settings-'));

function load() {
  execFileSync(path.join(repoRoot, 'node_modules', '.bin', 'tsc'), [
    path.join(repoRoot, 'app', 'mysql-connection.main.ts'),
    path.join(repoRoot, 'app', 'lis-api.main.ts'),
    '--rootDir', repoRoot,
    '--outDir', outDir,
    '--module', 'node16',
    '--target', 'es2022',
    '--moduleResolution', 'node16',
    '--strict', 'false',
    '--types', 'node',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'),
    '--skipLibCheck'
  ], { stdio: 'pipe', cwd: outDir });
  const require = createRequire(import.meta.url);
  const from = name => require(path.join(outDir, 'app', name));
  return { ...from('page-settings.main.js'), ...from('mysql-connection.main.js'), ...from('lis-api.main.js') };
}

const KEY = 'ab'.repeat(32);

/** Encrypts the way versions up to 4.8.5 did, in the page. */
function encryptedByOldVersion(value) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(KEY, 'hex'), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `ENC(${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${data.toString('hex')})`;
}

class FakeStore {
  constructor(settings) { this.settings = settings; }
  get store() { return structuredClone(this.settings); }
  get(key) { return structuredClone(this.settings[key]); }
  set(key, value) { this.settings[key] = structuredClone(value); }
}

const SECRETS = ['db-secret', 'token-secret', 'basic-secret', 'key-secret'];
const labStore = () => new FakeStore({
  encryptionKey: KEY,
  commonConfig: {
    labID: 'LAB001', mysqlHost: '127.0.0.1', mysqlPort: '3306', mysqlUser: 'lab', mysqlDb: 'interfacing',
    mysqlPassword: encryptedByOldVersion('db-secret'), encryptionKey: 'nested-key'
  },
  lisApiConfig: {
    url: 'https://lis.example.com/base/', authType: 'bearer',
    credentials: {
      token: encryptedByOldVersion('token-secret'), username: encryptedByOldVersion('reader'),
      password: encryptedByOldVersion('basic-secret'), apiKey: encryptedByOldVersion('key-secret')
    },
    fetchInstruments: { enabled: true, endpoint: 'api/instruments' }
  },
  instrumentsConfig: [{ analyzerMachineName: 'ANALYZER-1' }],
  intelisConnection: { encryptedToken: 'sealed-token' },
  resultWebhook: { encryptedSecret: 'sealed-secret' },
  aKeyFromALaterVersion: 'unknown'
});

let passed = 0;
async function check(name, run) {
  await run();
  passed++;
  console.log(`  ok  ${name}`);
}

try {
  const {
    settingsForPage, saveSettingFromPage, mysqlLogin, lisApiLogin, decryptSecret, MysqlConnection, fetchLisInstruments, mayFollow
  } = load();

  await check('the page gets the settings without a password, a token or a key', () => {
    const store = labStore();
    const page = settingsForPage(store);
    const sent = JSON.stringify(page);
    for (const hidden of [...SECRETS, KEY, 'nested-key', 'ENC(', 'sealed-', 'unknown']) {
      assert.ok(!sent.includes(hidden), `the page received ${hidden}`);
    }
    assert.equal(page.commonConfig.mysqlHost, '127.0.0.1');
    assert.equal(page.lisApiConfig.credentials.username, 'reader');
    assert.deepEqual(page.instrumentsConfig, [{ analyzerMachineName: 'ANALYZER-1' }]);
    assert.equal(page.resultWebhookConfigured, true);
    assert.deepEqual(page.savedSecrets, { mysqlPassword: true, lisToken: true, lisPassword: true, lisApiKey: true });
  });

  await check('settings that were never saved do not fail', () => {
    const page = settingsForPage(new FakeStore({}));
    assert.equal(page.commonConfig, undefined);
    assert.equal(page.savedSecrets.mysqlPassword, false);
  });

  await check('saving what the page received keeps every password of an older version', () => {
    const store = labStore();
    const page = settingsForPage(store);
    saveSettingFromPage(store, 'commonConfig', { ...page.commonConfig, labName: 'Example Lab', mysqlPassword: '' });
    saveSettingFromPage(store, 'lisApiConfig', page.lisApiConfig);
    assert.equal(mysqlLogin(store).password, 'db-secret');
    assert.deepEqual(lisApiLogin(store).credentials,
      { username: 'reader', token: 'token-secret', password: 'basic-secret', apiKey: 'key-secret' });
    assert.equal(store.get('commonConfig').labName, 'Example Lab');
  });

  await check('a new password replaces the saved one and is stored encrypted', () => {
    const store = labStore();
    saveSettingFromPage(store, 'commonConfig', { ...store.get('commonConfig'), mysqlPassword: 'ENC(typed by a person)' });
    assert.ok(!JSON.stringify(store.settings).includes('typed by a person'));
    assert.equal(mysqlLogin(store).password, 'ENC(typed by a person)');

    const typedIn = { token: 'new-token', username: 'new-reader', password: 'new-password', apiKey: 'new-key' };
    saveSettingFromPage(store, 'lisApiConfig', { ...settingsForPage(store).lisApiConfig, credentials: typedIn });
    for (const [field, value] of Object.entries(store.get('lisApiConfig').credentials)) {
      assert.match(value, /^ENC\(/, `${field} must be stored encrypted`);
    }
    assert.deepEqual(lisApiLogin(store).credentials, typedIn);
  });

  await check('a password that an old version stored without encryption still works', () => {
    const store = labStore();
    store.settings.commonConfig.mysqlPassword = 'plain';
    assert.equal(mysqlLogin(store).password, 'plain');
    assert.equal(settingsForPage(store).commonConfig.mysqlPassword, undefined);
    store.settings.lisApiConfig.credentials.token = 'plain-token';
    const page = settingsForPage(store);
    saveSettingFromPage(store, 'commonConfig', page.commonConfig);
    saveSettingFromPage(store, 'lisApiConfig', page.lisApiConfig);
    assert.ok(!JSON.stringify(store.settings).includes('plain'), 'saving encrypts it');
    assert.equal(mysqlLogin(store).password, 'plain');
    assert.equal(lisApiLogin(store).credentials.token, 'plain-token');
  });

  await check('the first password creates the encryption key', () => {
    const store = new FakeStore({});
    saveSettingFromPage(store, 'commonConfig', { mysqlHost: 'db', mysqlUser: 'lab', mysqlPassword: 'first' });
    assert.match(store.get('encryptionKey'), /^[0-9a-f]{64}$/);
    assert.equal(mysqlLogin(store).password, 'first');
  });

  await check('a saved password does not go to another server or account', () => {
    const store = labStore();
    const saved = { host: '127.0.0.1', port: 3306, user: 'lab' };
    assert.equal(mysqlLogin(store, saved).password, 'db-secret');
    assert.equal(mysqlLogin(store, { ...saved, port: '' }).password, 'db-secret', 'an empty port is 3306');
    for (const change of [{ host: 'other.example.com' }, { port: 3307 }, { user: 'root' }, { user: ' lab' }]) {
      assert.equal(mysqlLogin(store, { ...saved, ...change }).password, '');
    }
    assert.equal(lisApiLogin(store, { url: 'https://other.example.com' }).credentials.token, '');
    for (const url of ['https://lis.example.com:8443', 'http://lis.example.com']) {
      const elsewhere = { ...settingsForPage(store).lisApiConfig, url };
      const changed = labStore();
      saveSettingFromPage(changed, 'lisApiConfig', elsewhere);
      for (const login of [lisApiLogin(store, elsewhere), lisApiLogin(changed)]) {
        assert.deepEqual(login.credentials, { username: 'reader', token: '', password: '', apiKey: '' }, url);
      }
    }
    const otherUser = { ...settingsForPage(store).lisApiConfig, credentials: { username: 'other-reader' } };
    assert.equal(lisApiLogin(store, otherUser).credentials.password, '');
    const changedUser = labStore();
    saveSettingFromPage(changedUser, 'lisApiConfig', otherUser);
    assert.equal(lisApiLogin(changedUser).credentials.password, '');
    assert.equal(lisApiLogin(changedUser).credentials.token, 'token-secret', 'a token has no user');

    const page = settingsForPage(store);
    saveSettingFromPage(store, 'commonConfig', { ...page.commonConfig, mysqlHost: 'other.example.com' });
    saveSettingFromPage(store, 'lisApiConfig', { ...page.lisApiConfig, url: 'https://other.example.com' });
    assert.equal(mysqlLogin(store).password, '');
    assert.equal(lisApiLogin(store).credentials.token, '');
  });

  await check('the page cannot set anything else, or a value of the wrong kind', () => {
    const store = labStore();
    const before = JSON.stringify(store.settings);
    for (const [key, value] of [
      ['encryptionKey', 'x'], ['intelisConnection', {}], ['resultWebhook', {}], ['appPath', '/x'], ['constructor', {}],
      ['commonConfig', null], ['commonConfig', []], ['instrumentsConfig', {}], ['instrumentsConfig', [null]], ['loggedin', 'yes']
    ]) {
      assert.throws(() => saveSettingFromPage(store, key, value), /was not saved/, key);
    }
    assert.equal(JSON.stringify(store.settings), before);
    store.settings.sourceInstallationId = 'abc';
    saveSettingFromPage(store, 'sourceInstallationId', 'interface-1');
    saveSettingFromPage(store, 'sourceInstallationId', 'interface-2');
    assert.equal(store.get('sourceInstallationId'), 'interface-1');
  });

  await check('a password that cannot be decrypted is reported, not sent', () => {
    const store = labStore();
    store.settings.encryptionKey = 'cd'.repeat(32);
    assert.throws(() => mysqlLogin(store), /Enter it again/);
    assert.throws(() => decryptSecret(store, 'ENC(damaged)'), /Enter it again/);
    assert.doesNotThrow(() => settingsForPage(store));

    const other = labStore();
    other.settings.lisApiConfig.credentials.password = 'ENC(damaged)';
    assert.equal(lisApiLogin(other).credentials.token, 'token-secret', 'a bearer login does not need the password');
    assert.throws(() => lisApiLogin(other, { ...settingsForPage(other).lisApiConfig, authType: 'basic' }), /Enter it again/);
  });

  await check('MySQL uses the saved login, and new settings once the page opens it again', async () => {
    const store = labStore();
    const pools = [];
    const mysql = {
      createPool: config => {
        const pool = { config, sql: [], query: (sql, _values, done) => { pool.sql.push(sql); done(null, []); }, end: () => { pool.ended = true; } };
        pools.push(pool);
        return pool;
      }
    };
    const connection = new MysqlConnection(store, mysql);
    await assert.rejects(connection.query('SELECT 1'), /not set up/);

    assert.deepEqual(connection.open(), { configured: true });
    assert.deepEqual(connection.open(), { configured: true });
    assert.equal(pools.length, 2, 'one for the database, one for the server');
    assert.equal(connection.isOutdated(), false);
    assert.equal(pools[0].config.password, 'db-secret');
    assert.equal(pools[0].config.database, 'interfacing');

    await connection.check();
    await connection.createDatabase();
    assert.equal(pools.length, 2);
    assert.equal(pools[1].config.database, undefined);
    assert.match(pools[1].sql[1], /^CREATE DATABASE IF NOT EXISTS `interfacing`/);

    await connection.check({ host: 'other.example.com', user: 'lab' });
    assert.equal(pools[2].config.password, '');
    assert.equal(pools[2].ended, true);

    store.settings.commonConfig.mysqlDb = 'second';
    assert.equal(connection.isOutdated(), true);
    await connection.query('SELECT old');
    await connection.createDatabase();
    assert.match(pools[1].sql.at(-1), /`interfacing`/, 'the new database is not created on the old server');
    assert.deepEqual(pools[0].sql, ['SELECT old'], 'a page at work stays on its database');
    connection.open();
    assert.equal(connection.isOutdated(), false);
    await connection.query('SELECT 2');
    assert.deepEqual(pools[3].sql, ['SELECT 2']);

    store.settings.commonConfig.mysqlHost = '';
    assert.equal(connection.isOutdated(), true);
    assert.equal(connection.open().configured, false);
    assert.equal(connection.isOutdated(), false);
    await assert.rejects(connection.check(), /not set up/);
  });

  await check('the LIS API gets the saved credentials, and the page only the names', async () => {
    const store = labStore();
    const calls = [];
    const answer = body => async (url, headers) => { calls.push({ url, headers }); return { status: 200, body: JSON.stringify(body) }; };
    assert.deepEqual(
      await fetchLisInstruments(store, undefined, answer({ instruments: [{ name: 'A' }, {}, { name: 'B', token: 'x' }] })),
      { ok: true, names: ['A', 'B'] });
    assert.equal(calls[0].url, 'https://lis.example.com/base/api/instruments');
    assert.equal(calls[0].headers.Authorization, 'Bearer token-secret');

    const form = { ...settingsForPage(store).lisApiConfig, authType: 'basic' };
    await fetchLisInstruments(store, form, answer({}));
    assert.equal(calls[1].headers.Authorization, `Basic ${Buffer.from('reader:basic-secret').toString('base64')}`);
    await fetchLisInstruments(store, { ...form, credentials: { username: 'reader', password: 'café' } }, answer({}));
    assert.equal(calls.pop().headers.Authorization, `Basic ${btoa('reader:café')}`, 'the same bytes as earlier versions');
    await fetchLisInstruments(store, { ...form, authType: 'apikey' }, answer({}));
    assert.equal(calls[2].headers['X-API-Key'], 'key-secret');

    assert.deepEqual(
      await fetchLisInstruments(store, undefined, async () => ({ status: 401, statusText: 'Unauthorized', body: '' })),
      { ok: false, message: 'HTTP 401: Unauthorized' });
    assert.equal((await fetchLisInstruments(store, { ...form, url: 'file:///etc' }, answer({}))).ok, false);

    const damaged = { ...form, authType: 'bearer', credentials: { token: 'first-line\nsecond-line' } };
    const refused = await fetchLisInstruments(store, damaged, answer({}));
    assert.equal(refused.ok, false);
    assert.ok(!/first-line|second-line/.test(refused.message), 'an error must not repeat the token');
    await fetchLisInstruments(store, { ...damaged, credentials: { token: ' pasted-token\n' } }, answer({}));
    assert.equal(calls.pop().headers.Authorization, 'Bearer pasted-token', 'space around it is not sent, as before');

    assert.equal(mayFollow('http://lis.example.com/a', 'http://lis.example.com/a/'), true);
    assert.equal(mayFollow('http://lis.example.com/a', 'https://lis.example.com/a'), true);
    for (const target of ['https://other.example.com/a', 'http://lis.example.com:8080/a', 'https://lis.example.com:8443/a', 'not an address']) {
      assert.equal(mayFollow('http://lis.example.com/a', target), false);
    }
    assert.equal(mayFollow('https://lis.example.com/a', 'http://lis.example.com/a'), false);
  });
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
console.log(`page settings: ${passed} checks passed.`);
