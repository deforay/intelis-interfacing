# Install

## Windows

1. Open the [releases page](https://github.com/deforay/intelis-interfacing/releases).
2. Download the setup file of the newest version.
3. Open the file and follow the steps.

There is also a portable version. You can use it without an installation.

After the installation, continue with the [first-time setup](index.md#first-time-setup).

## Debian and Ubuntu

Run this command in a terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/deforay/intelis-interfacing/master/scripts/install.sh | bash
```

The script downloads the newest version for your computer and installs it. If an older
version is on the computer, the script replaces it.

If `sudo` asks for a password, download the script first, and then run it:

```bash
curl -fsSL https://raw.githubusercontent.com/deforay/intelis-interfacing/master/scripts/install.sh -o install.sh
bash install.sh
```

To install one specific version, add its number:

```bash
curl -fsSL https://raw.githubusercontent.com/deforay/intelis-interfacing/master/scripts/install.sh | bash -s -- --tag v5.0.1
```

## Upgrading

Install the new version in the same way as the first time. You do not have to remove
the old version. The tool keeps your settings, results, raw data and backups.

The new version updates its database when it opens for the first time. If you update a
computer over SSH, somebody must open the tool to finish the update.

### If the tool is open while you upgrade

The tool uses the old version until it restarts. After about one minute, it shows a
message like this:

> Version 5.0.1 is installed. Restart to finish the update.

- To restart, press **Restart Now**. If an instrument sends data, the tool waits for
  it. It waits two minutes at most.
- To restart at another time, press **Later**.

The tool never restarts by itself after an update. Version 4.8.4 and older versions do
not show this message. Close the tool and open it again.

## Being told about a new version

If the computer has internet, the tool looks for a new version on GitHub every few
hours. If there is one, the tool shows a message with a link to the changes.

The tool does not download or install anything. Your laboratory decides when to
update. To hide the message for this version, press **Not Now**.

Without internet, the tool works normally. You do not see this message.

## Upgrading from vlsm-interfacing

Until version 4.2.1, the name of the tool was **vlsm-interfacing**. You can update from
it in the normal way.

- **Your data stays in the same place.** The folder with your data still has the old
  name, so the tool finds your settings, results, raw data and backups.
- **Windows** replaces the old version. You do not have the tool two times.
- **Debian and Ubuntu**: the script replaces the old package. If the new package
  cannot be installed, the old one stays.
