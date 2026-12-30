#!/usr/bin/env node
// Guards the assumptions that make this app's Electron configuration safe.
//
// WHY: the renderer runs with nodeIntegration: true and contextIsolation: false
// (app/main.ts), so anything that executes as script in the renderer executes with
// full Node -- the filesystem, the network, the operator's machine. That is not a
// live vulnerability today, and deliberately so: every value reaching the DOM goes
// through Angular interpolation, which escapes it, and the window only ever loads
// the bundled file:// build. No instrument or LIS data can become script.
//
// Those two facts are load-bearing, and nothing in the code says so. A single
// [innerHTML] added to render a formatted result, or one remote URL opened in the
// window, silently converts a rendering convenience into remote code execution --
// and whoever writes that line has no reason to connect it to a webPreferences
// setting written years earlier and never looked at since.
//
// This check exists to make that connection for them, at the moment it matters.
// It is not a general security scanner and does not try to be: it asserts exactly
// the assumptions above, so it stays quiet and stays trusted.
//
// A finding that is genuinely fine can be waived with a reason, on the offending
// line or the line above:
//
//   someElement.innerHTML = TRUSTED_CONSTANT; // electron-safety-ok: literal, no input
//
// A waiver requires a reason -- a bare marker is rejected -- so waiving stays a
// decision someone made rather than a way to silence the check.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const WAIVER = /electron-safety-ok:\s*\S+/;

// Each rule names what it protects, so a failure explains itself without needing
// this file open. `where` narrows a rule to the process it applies to.
const RULES = [
  {
    id: 'renderer-html-sink',
    where: /^src\//,
    pattern: /\[innerHTML\]|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|bypassSecurityTrust\w*/,
    why: 'Writes unescaped HTML into the renderer. Angular escaping is what stops instrument '
       + 'and LIS data becoming script, and script in this renderer has full Node.',
    instead: 'Render through interpolation ({{ value }}) or a property binding. If the markup '
           + 'is genuinely a trusted constant, waive it with a reason.',
  },
  {
    id: 'remote-window-content',
    where: /^app\//,
    // Any http(s) literal handed to loadURL/loadFile. Loopback is the dev server.
    pattern: /load(URL|File)\s*\(\s*[`'"]https?:\/\/(?!localhost|127\.0\.0\.1)/,
    why: 'Loads remote content into a window whose renderer has full Node. Anyone who can '
       + 'influence that response, or sit between you and it, reaches the operator\'s machine.',
    instead: 'Keep the window on the bundled file:// build. Show remote content in the '
           + 'default browser via shell.openExternal instead.',
  },
  {
    id: 'window-escape-hatch',
    where: /^(app|src)\//,
    pattern: /<webview|webviewTag\s*:\s*true|window\.open\s*\(/,
    why: 'Opens a second web context that does not inherit this app\'s safety assumptions, '
       + 'and can be pointed at content the app did not ship.',
    instead: 'Use shell.openExternal for outside links, or an in-app route for app content.',
  },
  {
    id: 'weakened-web-preferences',
    where: /^app\//,
    pattern: /webSecurity\s*:\s*false|allowRunningInsecureContent\s*:\s*true|experimentalFeatures\s*:\s*true/,
    why: 'Removes a browser-level protection this app relies on precisely because its '
       + 'renderer is privileged.',
    instead: 'Leave the default. If a resource will not load, fix the resource.',
  },
  {
    id: 'dynamic-code-execution',
    where: /^(app|src)\//,
    // Bare `eval(` only -- .eval( is Playwright/CDP page evaluation, a different thing.
    pattern: /(?<![.\w])eval\s*\(|new\s+Function\s*\(/,
    why: 'Turns data into code. In this renderer that means turning data into Node.',
    instead: 'Parse it (JSON.parse) or dispatch on a lookup table.',
  },
  {
    id: 'secrets-in-the-page',
    where: /^src\//,
    pattern: /['"`]electron-store['"`]|encryptionKey|createDecipheriv|['"`]mysql2['"`]|config\.json/,
    why: 'Reads the settings file or its passwords in the page. A script in the page could then take '
       + 'the MySQL password and the LIS credentials.',
    instead: 'Ask the main process for a result, not for a password (app/page-settings.main.ts).',
  },
  {
    id: 'node-in-shared-code',
    where: /^shared\//,
    pattern: /\brequire\s*\(|from\s+['"`](node:|electron|mysql2|fs['"`])/,
    why: 'The page loads the modules in shared/, so a file or a password read there is read in the page.',
    instead: 'Keep shared/ to types and calculations. Put file and network work in app/.',
  },
];

// Protection that must stay in place. The rules above find something unsafe that
// was added. These find something safe that was taken away.
const withoutComments = source => source.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '');

export const REQUIRED = [
  {
    id: 'other-pages-blocked',
    file: 'app/main.ts',
    present: source => /^blockOtherPages\(\);/m.test(withoutComments(source)),
    why: 'Without it, a link or a script can open another page in the window, and that page has full Node.',
    instead: 'Call blockOtherPages() (app/window-guard.main.ts) before the first window opens.',
  },
  {
    id: 'content-security-policy',
    file: 'src/index.html',
    present: source => /http-equiv="Content-Security-Policy"[^>]*\sscript-src 'self';/.test(withoutComments(source))
      && !/unsafe-eval|script-src[^;"]*unsafe-inline|script-src-(elem|attr)/i.test(source),
    why: 'The policy stops a script that was written into the page from running.',
    instead: "Keep script-src 'self' in the policy, without 'unsafe-inline' or 'unsafe-eval'.",
  },
];

const SCANNABLE = /\.(ts|js|mjs|cjs|html)$/;
// Tests drive the app deliberately, including the unsafe shapes above.
const EXCLUDED = /(^|\/)(node_modules|dist|release)\/|\.spec\.ts$|^e2e\//;

// Matched against the whole file rather than line by line. The patterns already
// allow whitespace between their parts, and in a file that whitespace includes
// newlines: a call the formatter wrapped --
//
//   window.loadURL(
//     'https://example.com/app');
//
// -- is on no single line, so a line-at-a-time scan reports nothing and the
// check passes on the one change it exists to catch.
export function scan(file, source, rules = RULES) {
  const applicable = rules.filter(rule => rule.where.test(file));
  if (applicable.length === 0) return { findings: [], waived: [] };

  const lines = source.split('\n');
  const lineStarts = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  const lineOf = index => {
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= index) line++;
    return line;
  };

  const findings = [];
  const waived = [];

  for (const rule of applicable) {
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g')
      ? rule.pattern.flags
      : rule.pattern.flags + 'g');
    for (const match of source.matchAll(pattern)) {
      const first = lineOf(match.index);
      const last = lineOf(match.index + match[0].length - 1);
      // A waiver on any line the statement occupies, or on the line above it.
      const scope = lines.slice(Math.max(first - 1, 0), last + 1);
      const waiver = scope.some(line => WAIVER.test(line));
      const text = first === last
        ? lines[first].trim()
        : match[0].replace(/\s+/g, ' ').trim();
      (waiver ? waived : findings).push({ rule, file, line: first + 1, text });
    }
  }

  return { findings, waived };
}

// Imported by scripts/test-electron-safety.mjs, which drives scan() over sources
// it writes itself; only a direct run scans the repository.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  checkRepository();
}

function checkRepository() {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(f => f && SCANNABLE.test(f) && !EXCLUDED.test(f));

  const findings = [];
  const waived = [];

  for (const file of files) {
    const result = scan(file, readFileSync(file, 'utf8'));
    findings.push(...result.findings);
    waived.push(...result.waived);
  }

  for (const w of waived) {
    console.log(`  waived  ${w.file}:${w.line}  ${w.rule.id}`);
  }

  const missing = REQUIRED.filter(rule => !rule.present(readFileSync(rule.file, 'utf8')));

  if (findings.length === 0 && missing.length === 0) {
    const waivedNote = waived.length ? ` (${waived.length} waived)` : '';
    console.log(`electron safety: ${files.length} files scanned, nothing to report${waivedNote}.`);
    process.exit(0);
  }

  console.error('\nelectron safety: this change would weaken what keeps the privileged'
    + ' renderer safe.\n');

  for (const rule of missing) {
    console.error(`${rule.id}\n  ${rule.file}\n  why:     ${rule.why}\n  instead: ${rule.instead}\n`);
  }

  for (const rule of RULES) {
    const hits = findings.filter(f => f.rule.id === rule.id);
    if (hits.length === 0) continue;
    console.error(`${rule.id}`);
    for (const hit of hits) console.error(`  ${hit.file}:${hit.line}  ${hit.text}`);
    console.error(`  why:     ${rule.why}`);
    console.error(`  instead: ${rule.instead}\n`);
  }

  if (findings.length === 0) process.exit(1);

  console.error('If one of these is genuinely safe, say why on the line (or the one above):');
  console.error('  // electron-safety-ok: <reason>\n');
  process.exit(1);
}
