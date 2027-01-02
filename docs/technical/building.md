# Building and releasing

## From source

**Prerequisites:** Node.js 26 or later (the `engines` field in `package.json`). If you use fnm,
run `fnm use`. It reads the version from `.nvmrc`. The installed application does not need
Node.js, because Electron brings its own.

```bash
git clone https://github.com/deforay/intelis-interfacing.git
cd intelis-interfacing
npm install

npm start              # development, Angular dev server plus Electron
npm run electron:build # production build into release/
```

## The gate

```bash
npm run verify
```

which is `check:safety` → `lint` → `test` → `build:prod`. The same gate runs for
pull requests and pushes to `master`, after `npm run security:audit`, and a
release is only built from a commit that passed it.

`npm test` is more than the unit tests:

| Step | What it protects |
|------|------------------|
| `test:unit` | Wire-level parsing and persistence, including replays of real analyzer captures |
| `test:migrations` | The migration chain applies cleanly to an empty database and to a legacy schema |
| `test:result-webhook-main` | The first save of result forwarding marks only the results already stored as not queued |
| `test:settings-crypto` | Encrypted exports are actually encrypted, and tampering is detected |
| `test:page-settings` | The renderer never receives a saved password, a blank field keeps it, and settings from older versions still work |
| `test:mysql-login` | The tool can log in to a MySQL 8 server without TLS |
| `test:packaged-paths` | Modules the main process imports from outside `app/` are packaged, and libraries have the same version in both package files |
| `test:safety-guard` | The renderer safety check still fires on the shapes it exists to catch |
| `test:upgrade-identity` | An installed machine keeps its data and is upgraded, not duplicated |
| `test:tracked-files` | No file that `.gitignore` excludes is tracked |
| `test:audit-gate` | The dependency audit gate fails on the advisories it exists to catch, and covers the packages in `app/` |
| `test:install-script` | `scripts/install.sh` neither removes the application it replaces nor reports an upgrade complete while the old version keeps running |

The pre-commit hook runs `check:safety` at commit time. Install it once per clone:

```bash
npm run install-hooks
```

CI is the enforcement. The hook only reports sooner.

## Releasing

```bash
npm run bump 4.3.0     # version in both package.json files and both lockfiles
git commit -am "Release 4.3.0"
git push origin master
git tag v4.3.0 && git push origin v4.3.0
```

Pushing a `v*` tag is what cuts the release. The workflow refuses to continue if the tag,
`package.json` and `app/package.json` disagree, re-runs the full gate, then
builds and publishes a Debian package and the Windows installer and portable build.

Those two are the platforms this tool ships for: a machine beside an analyzer in
a laboratory is a Windows box or a Debian one. macOS is not a target and is not
configured. It is useful for development, and nothing more.

`npm run bump` exists because the version lives in four files, and a partial
bump ships installers labelled differently from the release they land on.

## The identifiers that must not move

Three things look like part of the product name and are not. Each is invisible
until an upgrade reaches a laboratory that has been running the tool for a year.

| Identifier | Why it is pinned |
|------------|------------------|
| `DATA_DIRECTORY_NAME` in `app/main.ts` | Electron derives `userData` from the application name. Rename it and every existing installation opens with no instruments, no results and no history. |
| `nsis.guid` | Windows finds the installed copy to upgrade through a UUIDv5 of `appId`. The `appId` changed at the rename, so the GUID is pinned to what Windows already recorded. Without it, a laboratory gets two copies, and only one of them listening to the analyzer. |
| The `deb` `Replaces`/`Conflicts`/`Provides` | dpkg identifies a package by name, so the renamed package is a different package. Without these the machine ends up with two applications and two menu entries. |

`scripts/test-upgrade-identity.mjs` fails the build if any of them moves.
