# Backup and restore

Open **Settings → Backup & Restore**. A backup contains the settings. It does not
contain test results or raw data.

## Automatic backup

The tool saves a copy of your settings after they change. If you make a mistake,
or if you install the tool again, you do not have to enter everything again.

- Automatic backup is on from the start. The tool checks for changes once a day.
  You can choose another time under **Check for changes**.
- The tool saves a new copy only if the settings changed.
- The tool keeps the last 10 copies. You can change this number under **Recent
  backups to keep**.
- The tool also keeps one copy for each week of the last three months, and one copy
  for each month of the last two years.

To save a copy now, press **Back Up Now**. The tool tells you if nothing changed.
To see the files, press **Open Backup Folder**. The name of each file is the date
and time when it was saved.

!!! note "Automatic backups do not contain passwords"

    After you restore an automatic backup, enter the database password and the
    login for your LIS again.

## Exporting settings

Export the settings to move them to another computer, or to keep a copy in another
place. Press **Export Settings**. Then choose what the file contains:

| Choice | What it contains | When to use it |
|--------|------------------|----------------|
| **Settings Only** | The instruments, the address of the database and the LIS settings. No passwords. | To send the settings to another person, or to save them on a shared drive |
| **Settings and Credentials** | The same settings, and also the database password and the LIS login. You choose a passphrase that protects the file. | To move everything to another computer without entering passwords again |

!!! danger "Do not lose the passphrase"

    Nobody can open the protected file without its passphrase. We cannot open it
    either. Write the passphrase down, and keep it in a safe place away from the
    file.

## Importing settings

1. Press **Import Settings**.
2. Choose the file. Files from older versions also work.
3. If the file is protected, enter its passphrase.

The tool then loads the new settings.

!!! info "Each computer has its own connection to InteLIS"

    The file does not contain the InteLIS connection. Connect the other computer
    with its own Connection Code. For this reason, InteLIS never counts results two
    times.
