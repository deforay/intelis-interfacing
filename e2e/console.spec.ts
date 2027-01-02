import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const PORT = 45301;
const LONG_NAME = 'National Reference Laboratory for Infectious Diseases and Molecular Diagnostics, Central Example Hospital';
const CR = '\r';

const hl7 = (sample: string) => '\x0b' + [
  `MSH|^~\\&|GeneXpert|LAB001|LIS|LAB001|20260714113000||OUL^R22^OUL_R22|M-${sample}|P|2.5.1|||NE|AL||UNICODE UTF-8`,
  `SPM|1|${sample}||PLAS`,
  'OBR|1|||HIVVL^HIV-1 Viral Load',
  'OBX|1|ST|HIVVL^HIV-1 Viral Load|1|820|copies/mL|||||F|||||TECH01|||20260714113000'
].join(CR) + CR + '\x1c' + CR;

const instrument = (name: string, port: number, order: number) => ({
  analyzerMachineName: name, analyzerMachineType: 'other-hl7', interfaceCommunicationProtocol: 'hl7',
  interfaceConnectionMode: 'tcpserver', analyzerMachineHost: '127.0.0.1', analyzerMachinePort: port, displayorder: order
});

test.describe('Console', () => {
  let app: ElectronApplication;
  let page: Page;
  let profile: string;

  const start = async (instruments: object[], labName = 'Example Lab') => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
    fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({
      commonConfig: { labID: 'LAB001', labName, interfaceAutoConnect: 'yes' }, instrumentsConfig: instruments
    }));
    app = await electron.launch({
      args: [path.join(__dirname, '../app/main.js'), path.join(__dirname, '../app/package.json'), `--user-data-dir=${profile}`]
    });
    page = await app.firstWindow();
    await page.locator('app-console').waitFor();
  };

  const open = (name: string) => page.locator('app-top-bar').getByRole('link', { name, exact: true }).click();

  const connect = async (): Promise<net.Socket> => {
    let wire: net.Socket;
    await expect.poll(() => new Promise<boolean>(resolve => {
      const socket = net.connect(PORT, '127.0.0.1', () => { wire = socket; resolve(true); });
      socket.on('error', () => resolve(false));
    }), { timeout: 15000 }).toBe(true);
    return wire;
  };

  const send = async (wire: net.Socket, samples: string[]) => {
    let received = '';
    const collect = (data: Buffer) => { received += data.toString('latin1'); };
    wire.on('data', collect);
    for (const sample of samples) {
      wire.write(hl7(sample), 'latin1');
      await expect.poll(() => received, { intervals: [5] }).toContain(`MSA|AA|M-${sample}`);
    }
    wire.off('data', collect);
  };

  test.afterEach(async () => {
    await app?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  });

  test('shows tests first and keeps controls one click away', async () => {
    await start([{ ...instrument('HL7-1', PORT, 1), controlNames: 'QC-1, QC-2' }]);
    await open('Dashboard');
    await expect(page.locator('app-dashboard .totals')).toBeVisible();
    await expect(page.locator('app-dashboard .controls')).toHaveCount(0);
    await send(await connect(), ['VL-1', 'QC-1', 'VL-2', 'VL-3', 'QC-2']);

    await expect(page.locator('app-dashboard .received')).toHaveText('3', { timeout: 15000 });
    await expect(page.locator('app-dashboard .controls dd')).toHaveText('2', { timeout: 15000 });
    await page.screenshot({ path: path.join(__dirname, 'screenshots/dashboard-controls.png') });

    const ids = page.locator('app-results .sample-id');
    const pill = (name: string) => page.locator('app-results .ui-pills').getByRole('button', { name, exact: true });
    await page.locator('app-dashboard .controls a').click();
    await expect(ids).toHaveText(['QC-2', 'QC-1']);
    await expect(pill('Controls')).toHaveAttribute('aria-pressed', 'true');
    await pill('All').click();
    await expect(ids).toHaveText(['QC-2', 'VL-3', 'VL-2', 'QC-1', 'VL-1']);
    await page.screenshot({ path: path.join(__dirname, 'screenshots/results-all.png') });

    // The choice does not stay for the next visit
    await open('Console');
    await open('Results');
    await expect(ids).toHaveText(['VL-3', 'VL-2', 'VL-1']);
    await page.screenshot({ path: path.join(__dirname, 'screenshots/results-tests.png') });

    await page.getByPlaceholder('Search Sample ID, test type or instrument').fill('QC-1');
    await expect(page.locator('app-results .hidden-controls')).toContainText('1 control has a Sample ID that matches the search.');
    await expect(ids).toHaveCount(0);
    await page.screenshot({ path: path.join(__dirname, 'screenshots/results-search.png') });
    await page.getByRole('button', { name: 'Show Controls' }).click();
    await expect(ids).toHaveText(['QC-1']);
    await expect(pill('Controls')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('app-results .hidden-controls')).toHaveCount(0);
  });

  test('warns about a result that is a date, and shows that a sample arrived two times', async () => {
    test.setTimeout(90000);
    await start([instrument('HL7-1', PORT, 1)]);
    const wire = await connect();
    await send(wire, ['VL-1', 'VL-2']);
    await send(wire, ['VL-1']);
    wire.destroy();
    await app.close();
    // What a version before 4.8.0 could save
    const { DatabaseSync } = await import('node:sqlite');
    const database = new DatabaseSync(path.join(profile, 'interface.db'));
    database.exec("UPDATE orders SET results = '20260612163740' WHERE order_id = 'VL-2'");
    database.close();
    app = await electron.launch({
      args: [path.join(__dirname, '../app/main.js'), path.join(__dirname, '../app/package.json'), `--user-data-dir=${profile}`]
    });
    page = await app.firstWindow();
    await page.locator('app-console').waitFor();

    await open('Results');
    await page.getByRole('button', { name: 'Received 2 times' }).first().click();
    await expect(page.locator('.same-test tbody tr')).toHaveCount(2);
    await expect(page.locator('.same-test .this-result')).toContainText('(this result)');
    await page.screenshot({ path: path.join(__dirname, 'screenshots/received-times.png') });
    await page.locator('app-transmission-dialog').getByRole('button', { name: 'Close' }).click();

    await open('Dashboard');
    const warning = page.locator('app-dashboard .problem', { hasText: '1 result is a date, not a test result' });
    await expect(warning).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: path.join(__dirname, 'screenshots/date-dashboard.png') });
    await warning.getByRole('link', { name: 'Open Results' }).click();
    await expect(page.locator('app-results .sample-id')).toHaveText(['VL-2']);
    await page.screenshot({ path: path.join(__dirname, 'screenshots/date-results.png') });
    await page.getByRole('link', { name: 'Show Their Raw Data' }).click();
    await expect(page.locator('app-raw-data mat-row')).toHaveCount(1);
    await page.screenshot({ path: path.join(__dirname, 'screenshots/date-raw-data.png') });
    await page.locator('app-raw-data mat-row').getByRole('button', { name: 'Reprocess' }).click();
    await expect(page.locator('app-raw-data .run')).toContainText('Reprocessing Complete');
    await page.getByRole('button', { name: 'Show All Raw Data' }).click();
    await expect(page.locator('app-raw-data mat-row')).toHaveCount(3);

    await open('Dashboard');
    await expect(page.locator('app-dashboard .received')).toHaveText('4', { timeout: 15000 });
    await expect(warning).toHaveCount(0);
  });

  test('shows the live log in order, also after another page, and holds still while it is read', async () => {
    test.setTimeout(90000);
    await start([instrument('HL7-1', PORT, 1)]);
    const lines = page.locator('app-console .lines');
    await expect(page.locator('.status strong')).toHaveText('Waiting for the instrument to connect', { timeout: 15000 });
    await expect(page.locator('.status')).toContainText('Only programs on this computer can connect');
    await expect(page.locator('.instruments')).toHaveCount(0);

    const wire = await connect();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    const first = Array.from({ length: 30 }, (_, index) => `FIRST-${index + 1}`);
    await send(wire, first);
    // The page draws the newest line at the bottom, the first in the document
    const acknowledged = async () => (await lines.locator('.text').allTextContents())
      .map(text => /Sent HL7 ACK for message: M-(\S+)/.exec(text)?.[1]).filter(Boolean).reverse();
    await expect.poll(acknowledged).toEqual(first);
    await expect(lines).toContainText('MSH|^~\\&|GeneXpert|LAB001|LIS|LAB001|20260714113000||OUL^R22^OUL_R22|M-FIRST-30');
    await expect(page.locator('.results-line')).toContainText('FIRST-30, 820 copies/mL');

    // Results arrive while another page is open
    await open('Results');
    await send(wire, ['AWAY-1', 'AWAY-2']);
    await expect(page.locator('app-results mat-row').first()).toContainText('AWAY-2');
    await page.getByPlaceholder('Search Sample ID, test type or instrument').fill('FIRST-30');
    await expect(page.locator('app-results mat-row')).toHaveCount(1);
    await page.getByLabel('Show results by LIS sync').selectOption('Could Not Sync');
    await expect(page.locator('app-results mat-row')).toHaveCount(0);
    await expect(page.locator('app-results .none')).toContainText('No result matches the search and the choices above.');
    await page.getByPlaceholder('Search Sample ID, test type or instrument').fill('');
    await expect(page.locator('app-results .none')).toContainText('No result matches the search and the choices above.');
    await page.getByPlaceholder('Search Sample ID, test type or instrument').fill('FIRST-30');
    await page.getByLabel('Show results by LIS sync').selectOption('Not Yet Synced');
    await expect(page.locator('app-results mat-row')).toHaveCount(1);
    await open('Dashboard');
    await expect(page.locator('app-dashboard .received')).toHaveText('32');
    await expect(page.locator('app-dashboard .bars li')).toHaveCount(30);
    await expect(page.locator('app-dashboard .bars li').last()).toHaveAttribute('aria-label', /: 32$/);
    await page.getByRole('button', { name: 'Last 12 months' }).click();
    await expect(page.locator('app-dashboard .bars li')).toHaveCount(12);
    await expect(page.locator('app-dashboard .bars li').last()).toHaveAttribute('aria-label', /: 32$/);
    await open('Console');
    await expect.poll(acknowledged).toEqual([...first, 'AWAY-1', 'AWAY-2']);

    // A line being read stays where it is
    await lines.evaluate(element => { element.scrollTop = -600; });
    await expect(page.getByText('Older lines')).toBeVisible();
    const read = lines.locator('.line', { hasText: 'Sent HL7 ACK for message: M-FIRST-29' });
    const place = async () => Math.round((await read.boundingBox()).y);
    const before = await place();
    await send(wire, ['LATER-1', 'LATER-2']);
    await expect.poll(acknowledged).toContain('LATER-2');
    expect(Math.abs(await place() - before)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Go to Latest' }).click();
    await expect(page.getByText('Live', { exact: true })).toBeVisible();
    await expect(lines.locator('.line', { hasText: 'Sent HL7 ACK for message: M-LATER-2' })).toBeInViewport();

    // A minimized window saves and answers, and draws once it is back. The
    // event is sent by hand, because a test server has no window manager.
    const tell = (event: string) => app.evaluate(({ BrowserWindow }, name) => { BrowserWindow.getAllWindows()[0].emit(name); }, event);
    await tell('minimize');
    await page.waitForTimeout(300);
    await send(wire, ['HIDDEN-1']);
    await page.waitForTimeout(1000);
    await expect(lines).not.toContainText('HIDDEN-1');
    await tell('restore');
    await expect(lines).toContainText('Sent HL7 ACK for message: M-HIDDEN-1');
    await expect(page.locator('.results-line')).toContainText('HIDDEN-1, 820 copies/mL');

    // An empty log says why, and a search without a result can be undone
    await page.locator('app-console').getByPlaceholder('Search logs').fill('NOT-THERE');
    await expect(lines).toContainText('No lines found');
    await page.getByRole('button', { name: 'Show All Logs' }).click();
    await expect(page.locator('app-console').getByPlaceholder('Search logs')).toHaveValue('');
    await expect(lines).toContainText('M-HIDDEN-1');

    // A long live log draws only its latest lines, and every line once it is read
    const more = Array.from({ length: 20 }, (_, index) => `MORE-${index + 1}`);
    await send(wire, more);
    await expect(lines).toContainText('M-MORE-20');
    await expect(lines.locator('.line')).toHaveCount(250);
    await expect(lines).not.toContainText('M-FIRST-1|');
    await lines.evaluate(element => { element.scrollTop = -600; });
    await expect(lines).toContainText('M-FIRST-1|');
    await page.getByRole('button', { name: 'Go to Latest' }).click();
    await expect(lines.locator('.line')).toHaveCount(250);

    await page.getByRole('button', { name: 'Clear View' }).click();
    await expect(lines).toContainText('The screen is cleared');
    await open('Results');
    await open('Console');
    await expect(lines).toContainText('The screen is cleared');
    await send(wire, ['AFTER-CLEAR']);
    await expect(lines).toContainText('AFTER-CLEAR');
    await expect(lines).not.toContainText('The screen is cleared');

    // Analyzers close the connection between runs. The tool still waits.
    wire.destroy();
    await expect(page.locator('.status strong')).toHaveText('Waiting for the instrument to connect');
    await expect(page.locator('.instruments')).toHaveCount(0);

    // Removing the instrument asks to be saved, then closes its port
    await open('Settings');
    await page.getByText('Instruments', { exact: true }).click();
    await page.getByRole('button', { name: 'Remove Instrument' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('app-settings .instrument-row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Remove Instrument' }).click();
    await open('Results');
    await expect(page.getByText('Your changes are not saved.')).toBeVisible();
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.getByRole('heading', { name: 'No Instruments Added' })).toBeVisible({ timeout: 15000 });
    await expect.poll(() => new Promise<boolean>(resolve => {
      const socket = net.connect(PORT, '127.0.0.1', () => { socket.destroy(); resolve(true); });
      socket.on('error', () => resolve(false));
    }), { timeout: 15000 }).toBe(false);
  });

  test('lists several instruments, and a long laboratory name does not move the menu', async () => {
    await start([instrument('HL7-1', PORT, 1), instrument('HL7-2', PORT + 1, 2)], LONG_NAME);
    await expect(page.locator('.instruments button')).toHaveCount(2);
    await page.locator('.instruments button', { hasText: 'HL7-2' }).click();
    await expect(page.locator('app-console h1')).toHaveText('HL7-2');
    await open('Results');
    await open('Console');
    await expect(page.locator('app-console h1')).toHaveText('HL7-2');

    const name = page.locator('.lab-name');
    await expect(name).toHaveAttribute('title', LONG_NAME);
    expect((await name.boundingBox()).width).toBeLessThan(200);
    expect((await page.locator('.top-bar').boundingBox()).height).toBeLessThan(60);
  });

  test('says which address is missing, and keeps it in Settings', async () => {
    await start([instrument('HL7-1', PORT + 1, 1), { ...instrument('HL7-2', PORT, 2), analyzerMachineHost: '192.0.2.10' }]);
    await page.locator('.instruments button', { hasText: 'HL7-2' }).click();
    await expect(page.locator('.status')).toContainText('This computer does not have the IP address 192.0.2.10 now');

    // A try that fails for the same reason still gives an answer
    const pressedAt = new Date().toTimeString().slice(0, 8);
    await page.getByRole('button', { name: 'Try Again Now' }).click();
    await expect(page.getByRole('button', { name: 'Trying…' })).toBeDisabled();
    await expect(page.locator('.last-try')).toHaveText(/^Last try at \d\d:\d\d:\d\d\. It did not work\.$/, { timeout: 15000 });
    const failedAt = /\d\d:\d\d:\d\d/.exec(await page.locator('.last-try').textContent())[0];
    // Seconds between two times of day, also across midnight
    const seconds = (time: string) => time.split(':').reduce((total, part) => total * 60 + Number(part), 0);
    const waited = (seconds(failedAt) - seconds(pressedAt) + 86_400) % 86_400;
    expect(waited).toBeGreaterThan(0);
    expect(waited).toBeLessThan(20);
    await expect(page.getByRole('button', { name: 'Try Again Now' })).toBeEnabled();

    // The clock is set back one hour during a try. The try still ends
    await page.getByRole('button', { name: 'Try Again Now' }).click();
    await page.evaluate(() => {
      const now = Date.now;
      (window as any).setClockRight = () => { Date.now = now; };
      Date.now = () => now() - 3_600_000;
    });
    await expect(page.getByRole('button', { name: 'Trying…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Try Again Now' })).toBeEnabled({ timeout: 15000 });
    await page.evaluate(() => (window as any).setClockRight());

    // The Dashboard names the problem, and opens this instrument in the console
    await page.locator('.instruments button', { hasText: 'HL7-1' }).click();
    await open('Dashboard');
    await expect(page.locator('.attention')).toContainText('HL7-2: Port not open');
    await expect(page.locator('.attention')).toContainText('No LIS connection is set up');
    await expect(page.locator('.attention')).not.toContainText('HL7-1');
    await page.locator('.attention').getByRole('link', { name: 'Open Console' }).click();
    await expect(page.locator('.status')).toContainText('This computer does not have the IP address 192.0.2.10 now');

    // The button opens the fields of this instrument
    await page.getByRole('link', { name: 'Change in Settings' }).click();
    await expect(page.locator('app-settings .instrument-row')).toHaveCount(2);
    await expect(page.getByLabel('IP Address')).toHaveCount(1);
    await expect(page.getByLabel('IP Address')).toHaveValue('192.0.2.10');

    // An instrument with a field to correct opens, and nothing is saved
    await page.getByLabel('Port Number').fill('99999999');
    await page.getByText('System', { exact: true }).click();
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.getByLabel('Port Number')).toBeVisible();
  });

  test('says that another program uses the port', async () => {
    const other = net.createServer().listen(PORT, '127.0.0.1');
    try {
      await start([instrument('HL7-1', PORT, 1)]);
      await expect(page.locator('.status')).toContainText(`Another program already uses port ${PORT}`, { timeout: 15000 });
    } finally {
      other.close();
    }
  });

  test('stores results under the new name after an instrument is renamed', async () => {
    await start([instrument('OLD-NAME', PORT, 1)]);
    await expect(page.locator('.status')).toContainText('Waiting', { timeout: 15000 });
    await open('Settings');
    await page.getByText('Instruments', { exact: true }).click();
    const name = page.locator('input[formcontrolname="analyzerMachineName"]').first();
    // The form of a single instrument is open already
    await name.fill('NEW-NAME');
    await expect(name).toHaveValue('NEW-NAME');
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.locator('app-console')).toBeVisible({ timeout: 15000 });
    expect(JSON.parse(fs.readFileSync(path.join(profile, 'config.json'), 'utf8')).instrumentsConfig[0].analyzerMachineName).toBe('NEW-NAME');

    const wire = await connect();
    await send(wire, ['S-RENAMED']);
    wire.destroy();
    await open('Results');
    const row = page.locator('app-results mat-row').filter({ hasText: 'S-RENAMED' });
    await expect(row).toContainText('NEW-NAME');
  });

  // A second restart followed 1.5 seconds after the first, and closed the new connection
  test('keeps the first connection after the port of an instrument is changed', async () => {
    test.setTimeout(60000);
    await start([instrument('HL7-1', PORT + 1, 1)]);
    await expect(page.locator('.status')).toContainText('Waiting', { timeout: 15000 });
    await open('Settings');
    await page.getByText('Instruments', { exact: true }).click();
    await page.getByLabel('Port Number').fill(String(PORT));
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.locator('app-console')).toBeVisible({ timeout: 15000 });

    const wire = await connect();
    let closed = false;
    wire.on('close', () => { closed = true; });
    await send(wire, ['S-FIRST']);
    await page.waitForTimeout(5000);
    expect(closed).toBe(false);
    await send(wire, ['S-SECOND']);
    wire.destroy();
    await open('Results');
    await expect(page.locator('app-results mat-row')).toHaveCount(2);
  });

  test('connects the instruments again when the settings cannot be saved', async () => {
    await start([instrument('HL7-1', PORT, 1)]);
    const first = await connect();
    await expect(page.locator('.status strong')).toHaveText('Connected');
    await open('Settings');
    fs.chmodSync(profile, 0o555);
    try {
      const closed = new Promise(resolve => first.on('close', resolve));
      await page.getByRole('button', { name: 'Save Settings' }).click();
      await expect(page.getByText('The settings are not saved.')).toBeVisible();
      await closed;
      (await connect()).destroy();
    } finally {
      fs.chmodSync(profile, 0o755);
    }
  });

  test('opens the form of the first instrument from the console, with its help closed', async () => {
    await start([]);
    await expect(page.getByRole('heading', { name: 'No Instruments Added' })).toBeVisible();
    await page.getByRole('link', { name: 'Add Instrument' }).click();
    // The form of the new instrument is open already
    await expect(page.getByLabel('Port Number')).toBeVisible();
    // An explanation shows only when someone asks for it
    const help = page.locator('.help-tip-text', { hasText: 'TCP Server: the instrument connects to this computer.' });
    await expect(help).toHaveCount(0);
    await page.locator('.form-group', { hasText: 'Connection Mode' }).getByRole('button', { name: 'Help' }).click();
    await expect(help).toBeVisible();
  });

  test('does not ask to enter an address on the instrument that no instrument can reach', async () => {
    await start([instrument('HL7-1', PORT, 1)]);
    await open('Settings');
    await page.locator('app-settings').getByText('Instruments', { exact: true }).first().click();
    await expect(page.getByText('Only programs on this computer can connect. For a separate instrument')).toBeVisible();
    await page.locator('.form-group', { hasText: 'IP Address' }).getByRole('button', { name: 'Help' }).click();
    await expect(page.locator('.help-tip-text')).toHaveText('An instrument on the network cannot connect to this address.');
  });

  test('asks before it leaves Settings with changes that are not saved', async () => {
    await start([instrument('HL7-1', PORT, 1)]);
    await open('Settings');
    // Only one field changes. Adding an instrument is a change of its own.
    await page.getByLabel('Lab Name').first().fill('Changed Lab');

    await open('Results');
    await expect(page.getByText('Your changes are not saved.')).toBeVisible();
    await expect(page.locator('app-settings')).toBeVisible();
    await page.getByRole('button', { name: 'Discard Changes' }).click();
    await expect(page.locator('app-results')).toBeVisible();
    await open('Settings');
    await open('Console');
    await expect(page.locator('app-console')).toBeVisible();
  });
});
