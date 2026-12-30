# Dashboard

The Dashboard shows what needs attention, and how many results arrive.

## Needs attention

The top of the page lists each problem. The button next to it opens the page
where you can correct it.

| Message | What it means |
| --- | --- |
| **Port not open** or **Cannot connect** | This instrument cannot send results now. The console shows the reason. |
| **MySQL is not connected** | New results are saved on this computer. The tool copies them to MySQL when it is connected again. |
| **Could not sync to the LIS** | The LIS did not take these results. The test results are unchanged. |
| **The LIS does not have results from more than one day ago** | These results are saved on this computer, and the LIS has not taken them. |
| **InteLIS does not accept this connection** | Access was removed in InteLIS. Connect to InteLIS again in Settings. |
| **The connection to InteLIS has a problem** | The last try to reach InteLIS did not work. The tool tries again automatically. |
| **No LIS connection is set up** | Results are saved on this computer only. |

These messages count all results on this computer, not only the chosen period.

## Results received

Choose the last 7 days, 30 days or 12 months. The numbers, the chart, the test
types and the table use this period. Move the pointer over a bar to see its
number.

| Name | What it counts |
| --- | --- |
| **Received** | Results that the tool saved. |
| **Synced to LIS** | Results that the LIS has. |
| **Not Yet Synced** | Results that wait for the LIS. |
| **Could Not Sync** | Results that the LIS did not take. |
| **Failed Runs** | Runs that the instrument reported as failed, invalid or error. They are also in **Received**. A result rule does not change this number. |

**Last Result Received** and **Last Synced to LIS** always show the newest time,
also when it is before the chosen period.
