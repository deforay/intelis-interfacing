# Console

The console is where you connect instruments and watch results arrive.

The menu at the top opens every page: **Console**, **Results**, **Raw Data**,
**Dashboard** and **Settings**. To the right of the menu:

- **MySQL Connected** or **MySQL Disconnected**: whether the tool reaches the
  MySQL database. Press it to open the database settings. It does not appear
  when MySQL is not set up.
- **System Logs**: messages about the tool itself. A number counts the warnings
  and errors since you last opened it.
- The version of the tool.

## Instrument connections

With two or more instruments, a list on the left shows each one and its state.
Press an instrument to see its connection and its log. With one instrument, the
list does not appear.

| State | What it means | What to do |
|-------|---------------|------------|
| **Connected** | The connection is open. | Nothing. |
| **Receiving data** | A transmission is arriving. | Nothing. |
| **Waiting for the instrument** | The tool is ready, in TCP Server mode. Only the instrument can start the connection. An instrument that closes its connection between runs also shows this. | On the instrument, enter the address and port that the console shows. Then turn on its LIS (host) connection. |
| **Starting** or **Connecting** | The tool opens the port, or calls the instrument. | Wait a few seconds. |
| **Cannot connect** | In TCP Client mode, the instrument does not answer. The tool tries to connect to it again automatically. | Check that the instrument is on. Check that its LIS (host) connection is on. Press **Change in Settings** to check the address and the port. Then press **Try Again Now**. |
| **Port not open** | In TCP Server mode, this computer cannot open the port, so the instrument cannot connect. The tool tries to open the port again automatically. | Read the red message. It says if this computer does not have the IP address, or if another program uses the port. Press **Change in Settings** to correct it. After you connect a cable or close the other program, press **Try Again Now**. |
| **Not connected** | The connection is stopped. | Press **Connect** or **Start Server**. |

If **Skip Sign-in and Connect at Startup** is on, the tool connects every
instrument at startup. If it is off, sign in, then press **Connect** or
**Start Server** for each instrument.

!!! warning "Results only arrive while an instrument shows as connected"

    An analyzer that finishes a run while the tool is disconnected does not
    normally queue the result and send it later. Most will report the
    transmission as failed and leave the result to be re-sent by hand from the
    analyzer's own screen.

### Connection logs

The connection log shows each line as it is written, with the newest line at the
bottom. It shows the messages of the instrument as they were received. Each HL7
segment or ASTM record starts on its own line.

- To read earlier lines, scroll up. The log then holds still, and new lines
  still arrive below. Press **Go to Latest** to follow the log again.
- To find a line, choose a level or type in **Search logs**. If no line fits,
  press **Show All Logs** to see every line again.
- **Copy** copies the lines that are shown, the newest first.
- **Clear View** empties the view. The log files do not change.

The log is the first place to look when something is not working, and it is
written to be read by someone who is not a programmer. Lines you will see
regularly:

| Line | What it means |
|------|---------------|
| `Server bound and listening on <address>:<port>. Waiting for a client to connect…` | The tool is ready and waiting for the analyzer to connect. |
| `Client <address> has connected to the Interfacing Server <address>:<port>` | The analyzer opened a connection. |
| The protocol name, `Receiving....` and the record text (ASTM), or `Receiving HL7 data` | A transmission is arriving. |
| `Sending ACK` (ASTM), or `Sent HL7 ACK for message:` and the message ID | The tool acknowledged what it received, as the protocol requires. |
| `Could not save the ASTM message. Asked the instrument to send it again` | The tool could not store this message. Check that the disk is not full. If the result does not appear, send it again from the instrument. |
| `Could not save the HL7 message. Send it again from the instrument:` and the message ID | The tool could not store everything in this message. Check that the disk is not full. Then send the result again from the instrument. |
| `Successfully saved result :` followed by the test and sample IDs | A result was stored. |
| `Client <address>:<port> disconnected normally` | The analyzer closed the connection, which it does between runs. |

## Last result

The line below the log answers two different questions:

- **Last result**: the newest result that an instrument sent, and when. If
  nothing arrives, the problem is between the instrument and the tool.
- **Last synced to LIS**: when the LIS last took results. If results arrive but
  do not sync, the problem is between the tool and the LIS.

Press **View All Results** to open the [results](results.md).
