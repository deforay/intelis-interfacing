# Results

The Results page lists the 1,000 most recent results the tool has stored, newest
first:

| Column | What it is |
|--------|------------|
| **Instrument** | Which analyzer sent it. The test type is below it. |
| **Sample ID** | The sample identifier, as the analyzer sent it |
| **Result** | The result as stored, followed by its unit. The result is as the analyzer sent it, unless a [result rule](settings.md#result-rules) replaced it. |
| **Tested On** | When the analyzer ran the test. The operator the analyzer recorded is below it. |
| **Received On** | When this tool received it |
| **Result Status** | What the analyzer said about the result: `Final`, `Corrected`, `Preliminary`, `Incomplete`, `Cannot be done` or `Failed`. A dash means the analyzer status is not known for a result captured before 4.8.4. |
| **Synced to LIS** | `Yes` when the LIS has the result. `Not yet` while the result waits. `Could not sync` when the LIS did not take it. Hover over the value to see when the LIS answered. None of these values describes the test. |

To find a result, search by instrument, sample ID or test type. When results came
from more than one instrument, you can also choose the instrument. To reload the
list, press **Refresh**. A **Notes** column appears when a listed result has notes.

To see only the results in one state, choose it in the list that shows
**All results**:

| Choice | Results that it shows |
|--------|-----------------------|
| **Synced to LIS** | The LIS has them. |
| **Not Yet Synced** | They wait for the LIS. |
| **Not Yet Synced for One Day** | They have waited for the LIS for more than one day. |
| **Could Not Sync** | The LIS did not take them. |

To send results to the LIS again, select them and press **Re-sync Selected**.
This works only when the tool uses a MySQL database.

The file icon at the end of a row, **Show original data**, shows the result's own
records and the whole transmission they arrived in.

!!! info "Why a result can look odd"

    Results are stored exactly as the analyzer reported them, unless a result
    rule replaces them. An analyzer set to French sends `NON DÉTECTÉ` and writes
    numbers with a decimal comma (`1420403,41`). An Abbott m2000 sends `< 40`. A
    Roche 6800 sends a mantissa with a power-of-ten unit. None of that is corrected on the way in, because
    correcting it would mean guessing, and a guess about a viral load is not
    something a laboratory can check afterwards. If the LIS needs another form,
    that conversion belongs in the LIS.
