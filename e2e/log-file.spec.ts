import { _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// On a slow disk, a main process that waits for every log line stops
// responding. Lines written in the background must still be there after the
// tool closes, because the last ones can say why it stopped.
test('writes the log in the background and keeps the last lines', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
  try {
    const app = await electron.launch({
      args: [
        path.join(__dirname, '../app/main.js'),
        path.join(__dirname, '../app/package.json'),
        `--user-data-dir=${userDataDir}`
      ]
    });
    const window = await app.firstWindow();
    await window.waitForSelector('app-home h1');

    const waitedForDisk = await app.evaluate(({ ipcMain }) => {
      const nodeFs = process.getBuiltinModule('fs');
      const write = nodeFs.writeFileSync;
      let count = 0;
      nodeFs.writeFileSync = ((...args: Parameters<typeof write>) => {
        count++;
        return write(...args);
      }) as typeof write;
      const logInfo = (ipcMain as any)._invokeHandlers.get('log-info');
      for (let i = 0; i < 100; i++) {
        logInfo({}, `log line ${i}.`);
      }
      nodeFs.writeFileSync = write;
      return count;
    });
    expect(waitedForDisk).toBe(0);

    const logs = path.join(userDataDir, 'logs');
    const readLog = () => fs.readdirSync(logs).map(name => fs.readFileSync(path.join(logs, name), 'utf8')).join('');
    await expect.poll(() => new Set(readLog().match(/log line \d+\./g)).size).toBe(100);

    const closed = new Promise(resolve => app.process().once('exit', resolve));
    app.evaluate(({ app: electronApp, ipcMain }) => {
      // A disk so slow that no write in the background ends in time
      process.getBuiltinModule('fs').writeFile = (() => { /* never ends */ }) as any;
      const logInfo = (ipcMain as any)._invokeHandlers.get('log-info');
      for (let i = 0; i < 100; i++) {
        logInfo({}, `last line ${i}.`);
      }
      electronApp.exit();
    }).catch(() => { /* the tool closes before it can answer */ });
    await closed;

    expect(new Set(readLog().match(/last line \d+\./g)).size).toBe(100);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
