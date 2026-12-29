import { app } from 'electron';
import * as log from 'electron-log/main';

/**
 * Keeps every window on the page it was opened with.
 *
 * WHY: the page has access to files, settings and the network. Another page in
 * the same window, or in a new one, would get the same access.
 */
export function blockOtherPages(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => {
      if (!isSamePage(event.url, contents.getURL())) {
        event.preventDefault();
        log.warn('Blocked a change to another page in the window');
      }
    });
    contents.setWindowOpenHandler(() => {
      log.warn('Blocked a new window');
      return { action: 'deny' };
    });
    contents.on('will-attach-webview', event => event.preventDefault());
  });
}

/** True for a reload. The part after # is the screen inside the tool. */
function isSamePage(target: string, current: string): boolean {
  const withoutScreen = (url: string) => url.split('#')[0];
  return withoutScreen(target) === withoutScreen(current);
}
