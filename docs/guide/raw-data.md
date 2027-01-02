# Raw data and recovery

The tool saves everything that an instrument sends, exactly as it arrives. This is
the raw data. If the tool reads a result in the wrong way, the instrument does not
have to send it again. You can update the tool and read the raw data again.

The **Raw Data** page shows each transmission: the instrument, the time and the data.
Press **Show All** to see the whole transmission. The characters that frame it are
shown as names, for example `<STX>`.

To see where one result comes from, open the [Results](results.md) page. Press the
file icon at the end of the row, **Show original data**. The window shows the data of
this result and the whole transmission. It also tells you if the saved transmission
is still the same as when it arrived.

## When to use the raw data

- An older version of the tool saved results in the wrong way, and a newer version
  corrects this.
- The console log shows that data arrived, but you do not find the result.
- Somebody needs to see exactly what the instrument sent.

## Reprocessing

Reprocessing means that the tool reads saved raw data again.

!!! warning "Read this first"

    Reprocessing does not correct an old result. It works like this:

    - If the new result is the same as the saved result, nothing happens.
    - If the new result is different, the tool saves it as a **new** result and sends
      it to the LIS. The old result stays. The Results page then shows both results
      with the same sample ID.
    - If you reprocessed with a wrong result rule and then corrected the rule, reprocess
      again. The tool saves the correct result as a new result and sends it to the LIS.
    - If a sample has results from several tests, the LIS gets the latest result last. The
      latest result is the one with the newest test time. If necessary, the tool sends the
      latest result again.

    The LIS can already have the old result. Before you reprocess, agree with your
    LIS administrator what to do with the new results.

1. Update the tool first. An old version reads the data in the same wrong way again.
2. Open **Raw Data** in the menu.
3. Choose which data you want to see:
    - **Instrument**: one instrument, or all instruments.
    - **Received from** and **Received to**: the first and the last day. Both days are
      included.
    - **Contains**: text in the data, for example a sample ID.
4. Press **Apply**. The line above the list shows how many transmissions fit, on all
   pages.
5. Start with one transmission. Press **Reprocess** in its row. Compare the new result
   with the printout of the instrument.
6. If the result is correct, reprocess the others:
    - To reprocess some transmissions, select them and press **Reprocess Selected**.
    - To reprocess all transmissions that fit, press **Reprocess All Matching**. The
      tool starts with the oldest.

If you reprocess all transmissions, or more than five, the tool asks you first.

A box shows the progress. It counts new results, results that are already saved,
transmissions without results, and transmissions that the tool could not read
completely. The box stays after the end, until you press **Close**. Instruments can
send results during this time.

- A transmission without results is normal. For example, some instruments ask the LIS
  which tests to do.
- If the tool could not read a transmission completely, the box shows the reason.

To end early, press **Stop**. The tool finishes the current transmission first. It
keeps the results that it already saved.

New transmissions that arrive after you start are not included.

## Recovering from the framing defect in versions before 4.2.0

Some instruments send one result in more than one part. The Cepheid GeneXpert is one
of them. Versions before 4.2.0 did not put these parts together correctly.

You possibly have this problem if saved results are empty, end with strange
characters, or have a unit such as `co` or `cop` in place of `copies/mL`. Often, many
results of the same day are wrong.

The raw data is complete. To get the correct results:

1. Update the tool to the newest version.
2. Reprocess one transmission. Compare the new result with the printout of the
   instrument. It must be exactly the same.
3. Agree with your LIS administrator what to do. The LIS already has the wrong or
   empty results.
4. Reprocess the others in small groups, for example one day or one instrument. Check
   the results before you start the next group.

## Results that are dates

Versions before 4.8.0 could save the time of a run, such as `20260612163740`, as the
result of a sample. This happened with some HL7 instruments, if the message had no result
for the sample. The LIS can have these results too.

If such results are saved, the Dashboard shows a warning.

1. Press **Open Results** in the warning. The list shows only these results.
2. Compare each one with the printout of the instrument. Correct the LIS if necessary.
3. To look for the real results, press **Show Their Raw Data**. Reprocess one
   transmission first.
    - If the instrument sent a result, the tool saves it as a new result and sends it to
      the LIS. The warning for this sample goes away.
    - If the instrument sent no result, no new result is saved. The box shows the
      transmission as not fully read.
4. When you have checked all results, press **Do Not Warn Again** on the Results page.
   The tool asks first, and shows how many results this counts for.

The list of raw data can be shorter than the list of results. Results from before version
4.8.0 need a link to their raw data. To make missing links, use **Compact Storage**.

## Reclaiming database space

Versions before 4.8.0 saved the same data more than one time. This made the database
large. Newer versions do not do this.

The tool removes the extra copies of older versions by itself. It starts about two
minutes after the tool opens, and it does this one time for each database. Results
still arrive during this time. The disk has more free space after the next start of
the tool.

The automatic run leaves out some results: results that are less than one week old,
and results that wait for the LIS or for result forwarding.

To remove all extra copies now:

1. Make a copy of your settings. See [Backup and restore](backup-restore.md).
2. Open **Settings → Troubleshooting**.
3. Under **Storage**, press **Show Storage Use** to see the size of the database.
4. Press **Compact Storage**. Read the message, and press **Compact Storage** again.
5. When the tool asks, press **Restart Now** or **At Next Start**. A restart
   disconnects all instruments for a short time. Wait until no instrument sends data.

What you need to know:

- The tool does not change or delete raw data.
- It does not send results to the LIS again.
- It removes a copy only if the same data is in the raw data.
- If you use MySQL, it also works on the MySQL database.
- The disk needs enough free space for a second, smaller copy of the database.

Programmers find the details in [Storage](../technical/storage.md).
