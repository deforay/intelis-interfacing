# Console

The console shows if each instrument is connected, and what it sends.

The menu at the top opens the pages **Console**, **Results**, **Raw Data**,
**Dashboard** and **Settings**. On the right side you see:

- **MySQL Connected** or **MySQL Disconnected**. Press it to open the database
  settings. It shows only if MySQL is set up.
- **System Logs**. These are messages about the tool itself. The number counts the
  warnings and errors since you last opened it.
- The version of the tool.

## Instrument connections

If you have two or more instruments, a list on the left shows each instrument and
its state. Press an instrument to see its connection and its log. If you have one
instrument, there is no list.

| State | What it means | What to do |
|-------|---------------|------------|
| **Connected** | The instrument and the tool are connected. | Nothing. |
| **Receiving data** | The instrument sends data now. | Nothing. |
| **Waiting for the instrument** | The tool is ready (TCP Server mode). Only the instrument can start the connection. Some instruments close the connection between tests. Then you also see this state. | On the instrument, enter the address and the port that the console shows. If the address is `0.0.0.0`, enter the IP address of this computer. Then turn on its LIS (host) connection. |
| **Starting** or **Connecting** | The tool opens the port, or connects to the instrument. | Wait a few seconds. |
| **Cannot connect** | The instrument does not answer (TCP Client mode). The tool tries to connect again automatically. | Check that the instrument is on. Check that its LIS (host) connection is on. Press **Change in Settings** to check the address and the port. Then press **Try Again Now**. |
| **Port not open** | This computer cannot open the port (TCP Server mode), so the instrument cannot connect. The tool tries to open the port again automatically. | Read the red message. It tells you if this computer does not have the IP address, or if another program uses the port. Press **Change in Settings** to correct it. If you connected a cable or closed the other program, press **Try Again Now**. |
| **Not connected** | The connection is stopped. | Press **Connect** or **Start Server**. |

If **Skip Sign-in and Connect at Startup** is **Yes**, the tool connects all
instruments when it opens. If it is **No**, sign in first. Then press **Connect**
or **Start Server** for each instrument.

!!! warning "Results arrive only while the instrument is connected"

    If the tool is not connected when a test ends, most instruments do not send the
    result again by themselves. Send the result again from the screen of the
    instrument.

### Connection logs

The connection log shows what the instrument sends and what the tool does. The
newest line is at the bottom.

- To read older lines, scroll up. The log then stops moving, but new lines still
  arrive. Press **Go to Latest** to see the newest lines again.
- To find a line, choose a level or type in **Search logs**. If no line fits, press
  **Show All Logs** to see all lines again.
- To copy the lines that you see, press **Copy**. The newest line is first.
- To empty the view, press **Clear View**. This does not change the log files.

If something does not work, read this log first. These lines are common:

| Line | What it means |
|------|---------------|
| `Server bound and listening on <address>:<port>. Waiting for a client to connect…` | The tool is ready. It waits for the instrument to connect. |
| `Client <address> has connected to the Interfacing Server <address>:<port>` | The instrument connected to the tool. |
| `Connected as client successfully` | The tool connected to the instrument. |
| `Receiving....` with the name of the protocol, or `Receiving HL7 data` | The instrument sends data. |
| `Sending ACK`, or `Sent HL7 ACK for message:` and a message ID | The tool told the instrument that the data arrived. |
| `Successfully saved result :` and the sample ID | The tool saved a result. |
| `Could not save the ASTM message. Asked the instrument to send it again` | The tool could not save this data. Check that the disk is not full. If the result does not appear, send it again from the instrument. |
| `Could not save the HL7 message. Send it again from the instrument:` and a message ID | The tool could not save all of this data. Check that the disk is not full. Then send the result again from the instrument. |
| `Client <address>:<port> disconnected normally` | The instrument closed the connection. This is normal between tests. |

## Last result

The line below the log helps you to find where a problem is:

- **Last result** is the newest result from an instrument, and the time when it
  arrived. If no new result arrives, check the connection between the instrument
  and the tool.
- **Last synced to LIS** is the last time when the LIS took results. If results
  arrive but this time does not change, check the connection between the tool and
  the LIS.

Press **View All Results** to open the [results](results.md).
