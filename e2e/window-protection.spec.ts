import { ElectronApplication, Page, _electron as electron } from 'playwright';
import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

test.describe('Window protection', () => {
  let app: ElectronApplication;
  let page: Page;
  let userDataDir: string;
  const refused: string[] = [];

  test.beforeAll(async () => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'intelis-interfacing-e2e-'));
    app = await electron.launch({
      args: [
        path.join(__dirname, '../app/main.js'),
        path.join(__dirname, '../app/package.json'),
        `--user-data-dir=${userDataDir}`
      ]
    });
    page = await app.firstWindow();
    page.on('console', message => {
      if (/Content Security Policy/.test(message.text())) {
        refused.push(message.text());
      }
    });
    await page.waitForSelector('app-home h1');
  });

  test.afterAll(async () => {
    await app?.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  test('shows every screen without a refused script, style, font or picture', async () => {
    await page.reload();
    await page.getByPlaceholder('Login ID').fill('admin');
    await page.getByPlaceholder('Login Password').fill('admin');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: 'Interface Tool Settings' }).waitFor();
    for (const screen of ['console', 'raw-data', 'dashboard', 'settings']) {
      await page.evaluate(name => { window.location.hash = `#/${name}`; }, screen);
      await expect(page.locator(`app-${screen}`)).toBeVisible();
    }
    // The icon font comes with the tool
    expect(await page.evaluate(async () => (await document.fonts.load('900 16px "Font Awesome 7 Free"')).length)).toBeGreaterThan(0);

    expect(refused).toEqual([]);
  });

  test('comes back to the same screen after a reload, as a settings import does', async () => {
    await page.evaluate(() => { window.location.hash = '#/settings'; });
    await page.getByRole('heading', { name: 'Interface Tool Settings' }).waitFor();
    const loadedAgain = page.waitForEvent('load');
    await page.evaluate(() => window.location.reload());
    await loadedAgain;

    await expect(page.getByRole('heading', { name: 'Interface Tool Settings' })).toBeVisible();
  });

  test('does not open another page or a new window', async () => {
    const address = page.url();
    const otherPage = path.join(userDataDir, 'other.html');
    fs.writeFileSync(otherPage, 'another page');

    for (const target of [`file://${otherPage}`, 'data:text/html,another page', 'https://lis.example.com/']) {
      await page.evaluate(url => { window.location.href = url; }, target);
      await page.waitForTimeout(300);
      expect(page.url()).toBe(address);
      expect(await page.evaluate(url => window.open(url), target)).toBeNull();
    }
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  });

  test('does not run a script that was written into the page', async () => {
    await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.injected = true';
      document.body.append(script);
      const picture = document.createElement('div');
      picture.innerHTML = '<img src="missing.png" onerror="window.injected = true">';
      document.body.append(picture);
    });
    await page.waitForTimeout(300);

    expect(await page.evaluate(() => (window as any).injected)).toBeUndefined();
  });
});
