# InteLIS Interfacing

InteLIS Interfacing receives test results from laboratory instruments and gives
them to the laboratory information system (LIS). Nobody has to type the results.

The tool works with any LIS. It saves each result in a database on the computer.
If you set up a MySQL database, the LIS can read the results from there.

<div class="grid cards" markdown>

- :material-book-open-variant: **[User guide](guide/index.md)**

    For laboratory staff. Install the tool, add an instrument, see the results,
    and correct problems. With short videos.

- :material-tools: **[Technical guide](technical/index.md)**

    For programmers. What the instruments send, how the tool saves a result, and
    the rules for changes to the code.

</div>

## Common tasks

| To do this | Go to |
|------------|-------|
| Install or update the tool | [Install](guide/install.md) |
| Set up the tool for the first time | [First-time setup](guide/index.md#first-time-setup) |
| Add an instrument | [Settings: Instruments](guide/settings.md#instruments) |
| Set up MySQL | [Settings: MySQL](guide/settings.md#mysql) |
| Change how a result is saved for the LIS | [Settings: Result rules](guide/settings.md#result-rules) |
| Correct an instrument that does not connect | [Troubleshooting](guide/troubleshooting.md#the-analyzer-will-not-connect) |
| Find out why results do not reach the LIS | [Troubleshooting](guide/troubleshooting.md#results-are-not-reaching-the-lis) |
| Read results again from the raw data | [Raw data: Reprocessing](guide/raw-data.md#reprocessing) |
| Move the settings to another computer | [Backup and restore](guide/backup-restore.md#exporting-settings) |
| Find the log files | [Troubleshooting](guide/troubleshooting.md#where-the-log-files-are) |
| Receive results over HTTP | [Result webhook](technical/result-webhook.md) |

## What the tool does

1. It connects to the instrument, or the instrument connects to it. The tool
   knows the Abbott m2000 and Alinity m, the Cepheid GeneXpert, and the Roche
   cobas 4800, 5800, 6800/8800 and Taqman. Other instruments also work if they use
   the same protocols.
2. It reads the data of the instrument. The protocols are ASTM (with or without
   checksum) and HL7.
3. It saves each result as the instrument sent it, together with the raw data. You
   can add [result rules](guide/settings.md#result-rules) to change the value for
   your LIS. The tool also keeps the value that the instrument sent.
4. The LIS reads the results from MySQL, or the tool sends them to InteLIS. The
   Results page shows if the LIS has each result.
5. If you want, the tool also sends each result to one more system. See
   [result forwarding](guide/settings.md#result-forwarding).

## What the tool does not do

The tool does not change a result, unless you add a result rule. If the
instrument writes a number with a decimal comma, the tool saves the decimal comma.
If the instrument sends `Target Not Detected`, the tool saves
`Target Not Detected`. The laboratory and the LIS decide what a value means.

!!! info "The old name is vlsm-interfacing"

    The tool has a new name. An update keeps your settings, results, raw data and
    backups. See
    [Upgrading from vlsm-interfacing](guide/install.md#upgrading-from-vlsm-interfacing).
