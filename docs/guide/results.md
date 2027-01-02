# Results

The Results page shows the newest 1,000 results that the tool saved. The newest
result is first.

| Column | What it is |
|--------|------------|
| **Instrument** | The instrument that sent the result. The test type is below it. |
| **Sample ID** | The ID of the sample, as the instrument sent it. **Control** next to it means that this is a control and not the result of a patient. |
| **Result** | The result and its unit. It is as the instrument sent it, unless a [result rule](settings.md#result-rules) changed it. |
| **Tested On** | The time when the instrument did the test. The operator is below it. |
| **Received On** | The time when the tool received the result. |
| **Result Status** | What the instrument said about the result: `Final`, `Corrected`, `Preliminary`, `Incomplete`, `Cannot be done` or `Failed`. A dash means that the status is not known. This is normal for results from before version 4.8.4. |
| **Synced to LIS** | `Yes`: the LIS has the result. `Not yet`: the result waits for the LIS. `Could not sync`: the LIS did not take the result. Move the pointer over the value to see the time. These values say nothing about the test itself. |

A **Notes** column shows if a result in the list has notes.

## Find a result

- Type a sample ID, a test type or an instrument in the search field.
- If results come from more than one instrument, you can choose the instrument.
- To load the list again, press **Refresh**.

The buttons **All**, **Tests** and **Controls** choose what the list shows. The page
always opens with **Tests**, the results of patient samples. If a search finds a
[control](settings.md#controls) with a matching sample ID, a message above the list
says so. Press **Show Controls** to see it.

To see only the results in one state, open the list that shows **All results**:

| Choice | Results that it shows |
|--------|-----------------------|
| **Synced to LIS** | The LIS has them. |
| **Not Yet Synced** | They wait for the LIS. |
| **Not Yet Synced for One Day** | They have waited for the LIS for more than one day. |
| **Could Not Sync** | The LIS did not take them. |

## A sample that arrived more than one time

**Received 3 times** next to a sample ID means that results of this sample and test
arrived in three transmissions. The instrument sent the result again, or the sample was
tested again. Press the text to see all these results with their times. Compare
**Tested On**: the same time usually means that the instrument sent the same test again.

Controls do not show this, because each run of a control has the same ID.

## Send results to the LIS again

This works only if the tool uses a MySQL database.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../../assets/guides/sync-results-again-poster.jpg">
    <source src="../../assets/guides/sync-results-again.mp4" type="video/mp4">
  </video>
  <figcaption>Two results that the LIS did not take are sent again.</figcaption>
</figure>

1. Choose **Could Not Sync** in the list that shows **All results**.
2. Select the results.
3. Press **Re-sync Selected**.
4. Read the message at the bottom. If it says that a result could not be marked,
   select that result and press **Re-sync Selected** again.
5. Choose **All results**. The results now show `Not yet`.
6. Press **Refresh** again after some time. When the LIS has the results, they show
   `Yes`.

The list shows 1,000 results at most. If you do not see an older result, choose
**Not Yet Synced** or **Synced to LIS**, or search for its sample ID.

## See what the instrument sent

Press the file icon at the end of a row, **Show original data**. The window shows
the data of this result, and the whole transmission that it came with.

!!! info "Why a result can look unusual"

    The tool saves each result as the instrument sent it, unless a result rule
    changes it. Some examples:

    - An instrument set to French sends `NON DÉTECTÉ`. It writes numbers with a
      decimal comma, such as `1420403,41`.
    - An Abbott m2000 sends `< 40`.
    - A Roche 6800 can send a number and a unit with a power of ten. The number is
      then not the final value. Always read the number together with its unit.

    The tool does not correct these values, because a wrong guess can change a
    result. If a number must be calculated or converted, do this in the LIS. Do not
    use a result rule for this. A rule changes only the result, not the unit.
