# Dashboard

The Dashboard shows what needs attention, and how many results arrive.

## Needs attention

The top of the page lists each problem. Press the button next to a problem to
open the page where you can correct it.

| Message | What it means |
| --- | --- |
| **Port not open** or **Cannot connect** | This instrument cannot send results now. The console shows the reason. |
| **MySQL is not connected** | The tool saves new results on this computer. It copies them to MySQL when MySQL is connected again. |
| **Could not sync to the LIS** | The LIS did not take these results. The test results did not change. |
| **The LIS does not have results from more than one day ago** | These results are saved on this computer. The LIS did not take them yet. |
| **Results are dates, not test results** | A version before 4.8.0 saved the time of the run in place of the result. See [Results that are dates](raw-data.md#results-that-are-dates). |
| **InteLIS does not accept this connection** | InteLIS removed the access of this computer. Connect to InteLIS again in Settings. |
| **The connection to InteLIS has a problem** | The tool could not reach InteLIS the last time. It tries again automatically. |
| **No LIS connection is set up** | The tool saves results on this computer only. |

These messages count all results on this computer, not only the results of the
period that you choose below.

## Results received

Choose the last 7 days, 30 days or 12 months. The numbers, the chart, the test
types and the table show this period. To see the number of a bar, move the pointer
over it.

| Name | What it counts |
| --- | --- |
| **Received** | Results that the tool saved. |
| **Synced to LIS** | Results that the LIS has. |
| **Not Yet Synced** | Results that wait for the LIS. |
| **Could Not Sync** | Results that the LIS did not take. |
| **Failed Runs** | Tests that the instrument reported as failed, invalid or error. **Received** also counts them. A result rule does not change this number. |
| **Controls** | [Controls](settings.md#controls) of the instruments. The other numbers do not count them. You see this number only if the period has controls. Press it to open the list of controls. The list also has controls from before the period. |

**Last Result Received** and **Last Synced to LIS** always show the newest time.
This time can be before the period that you chose.
