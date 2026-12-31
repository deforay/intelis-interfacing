import { Dialog, ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const PORT = 45311;
const CR = '\r';

const hl7 = (sample: string) => '\x0b' + [
  `MSH|^~\\&|GeneXpert|LAB001|LIS|LAB001|20260714113000||OUL^R22^OUL_R22|M-${sample}|P|2.5.1|||NE|AL||UNICODE UTF-8`,
  `SPM|1|${sample}||PLAS`,
  'OBR|1|||HIVVL^HIV-1 Viral Load',
  'OBX|1|ST|HIVVL^HIV-1 Viral Load|1|820|copies/mL|||||F|||||TECH01|||20260714113000'
].join(CR) + CR + '\x1c' + CR;

test.describe('Raw Data', () => {
  let app: ElectronApplication;
  let page: Page;
  let profile: string;
  let wire: net.Socket;
  let received = '';
  let openMessages: Dialog[] = [];

  const send = async (sample: string) => {
    wire.write(hl7(sample), 'latin1');
    await expect.poll(() => received, { timeout: 8000 }).toContain(`MSA|AA|M-${sample}`);
  };

  const open = (name: string) => page.locator('app-top-bar').getByRole('link', { name, exact: true }).click();

  test.beforeEach(async () => {
    received = '';
    openMessages = [];
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
    fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({
      commonConfig: { labID: 'LAB001', labName: 'Example Lab', interfaceAutoConnect: 'yes' },
      instrumentsConfig: [{
        analyzerMachineName: 'Analyzer-01', analyzerMachineType: 'other-hl7', interfaceCommunicationProtocol: 'hl7',
        interfaceConnectionMode: 'tcpserver', analyzerMachineHost: '127.0.0.1', analyzerMachinePort: PORT, displayorder: 1
      }]
    }));
    app = await electron.launch({
      args: [path.join(__dirname, '../app/main.js'), path.join(__dirname, '../app/package.json'), `--user-data-dir=${profile}`]
    });
    page = await app.firstWindow();
    // Left open, as when nobody is at the computer
    page.on('dialog', dialog => openMessages.push(dialog));
    await page.locator('app-console').waitFor();
    await expect.poll(() => new Promise<boolean>(resolve => {
      const socket = net.connect(PORT, '127.0.0.1', () => { wire = socket; resolve(true); });
      socket.on('error', () => resolve(false));
    }), { timeout: 15000 }).toBe(true);
    wire.on('data', data => { received += data.toString('latin1'); });
  });

  test.afterEach(async () => {
    for (const message of openMessages) await message.accept().catch(() => undefined);
    wire?.destroy();
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  });

  // The connections run in the page, so a message box of the page stops them
  test('answers the instrument while the outcome of reprocessing is on the screen', async () => {
    await send('SAMPLE-001');
    await open('Raw Data');
    await page.locator('mat-row button', { hasText: 'Reprocess' }).click({ noWaitAfter: true });
// Not a wait in the page: a message box would stop that too
    await new Promise(resolve => setTimeout(resolve, 2000));

    await send('SAMPLE-002');

    expect(openMessages).toHaveLength(0);
    const outcome = page.getByRole('status', { name: 'Reprocessing' });
    await expect(outcome).toContainText('Reprocessing Complete');
    await expect(outcome).toContainText('Results already saved1');
    // It is still there after another page, until it is closed
    await open('Results');
    await open('Raw Data');
    await outcome.getByRole('button', { name: 'Close' }).click();
    await expect(outcome).toHaveCount(0);
  });

  test('asks before it reprocesses all, and answers the instrument while the question is open', async () => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('show-confirm-dialog');
      ipcMain.handle('show-confirm-dialog', (_event, options) => new Promise(resolve => {
        Object.assign(globalThis, { question: options.message, answer: (response: number) => resolve({ response }) });
      }));
    });
    const reply = (response: number) => app.evaluate((_electron, value) => (globalThis as any).answer(value), response);
    const question = () => app.evaluate(() => { const text = (globalThis as any).question; (globalThis as any).question = ''; return text; });
    await send('SAMPLE-001');
    await open('Raw Data');
    const all = page.getByRole('button', { name: /Reprocess All/ });

    await all.click();
    await expect.poll(question).toContain('Reprocess 1 transmission?');
    await send('SAMPLE-002');
    await reply(0);
    await expect(page.getByRole('status', { name: 'Reprocessing' })).toHaveCount(0);

    await all.click();
    await expect.poll(question).toContain('Reprocess 1 transmission?');
    await reply(1);
    await expect(page.getByRole('status', { name: 'Reprocessing' })).toContainText('Reprocessing Complete');
  });

  test('shows the start page, then the data, and finds a transmission by its text', async () => {
    await open('Raw Data');
    await expect(page.getByRole('heading', { name: 'No Raw Data Yet' })).toBeVisible();
    await send('SAMPLE-001');
    await send('SAMPLE-002');
    await open('Console');
    await open('Raw Data');
    await expect(page.locator('mat-row')).toHaveCount(2);

    await page.getByLabel('Contains').fill('SAMPLE-002');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.locator('mat-row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Show All' }).click();
    await expect(page.locator('mat-row pre')).toContainText('SPM|1|SAMPLE-002||PLAS\nOBR|1');

    await page.getByLabel('Contains').fill('SAMPLE-003');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('No transmission matches the choices above.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.locator('mat-row')).toHaveCount(2);
  });
});
