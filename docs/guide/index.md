# User guide

This guide is for the person who sets up the tool, and for the people who use it
every day. You do not need to know programming.

## First-time setup

[Install the tool](install.md) first. Then open it.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../assets/guides/first-time-setup-poster.jpg">
    <source src="../assets/guides/first-time-setup.mp4" type="video/mp4">
  </video>
  <figcaption>Sign in, enter the code and the name of the laboratory, and save.</figcaption>
</figure>

1. Sign in. The **Login ID** is `admin`. The **Password** is `admin`.
2. The tool opens **Settings**. Enter the code and the name of your laboratory.
3. Look at **Skip Sign-in and Connect at Startup**. With **Yes**, the tool opens
   without the sign-in page and connects all instruments by itself. This is the best
   choice for a computer that stays next to the instrument.
4. Press **Save Settings**.
5. [Add your first instrument](settings.md#instruments).
6. If your LIS reads results from MySQL, [set up MySQL](settings.md#mysql). If your
   laboratory uses InteLIS, you can
   [connect with a Connection Code](settings.md#connecting-to-intelis).

## Pages of this guide

| Page | What you find there |
|------|---------------------|
| [Install](install.md) | How to install and update the tool |
| [Settings](settings.md) | The laboratory, the database, the instruments and the LIS |
| [Console](console.md) | The connection of each instrument, and its log |
| [Results](results.md) | How to find a result, and how to send it to the LIS again |
| [Dashboard](dashboard.md) | What needs attention, and how many results arrive |
| [Raw data and recovery](raw-data.md) | The data as the instrument sent it, and how to read it again |
| [Backup and restore](backup-restore.md) | How to save the settings and move them to another computer |
| [Troubleshooting](troubleshooting.md) | What to do when something does not work |

## Words in this guide

| Word | Meaning |
|------|---------|
| **Instrument** | The laboratory device that does the test. It is also called an analyzer. |
| **LIS** | The laboratory information system, for example InteLIS. |
| **The tool** | InteLIS Interfacing, the program in this guide. |
| **Transmission** | The data that the instrument sends at one time. It can contain more than one result. |
| **Sync** | To copy a result to the LIS. |
