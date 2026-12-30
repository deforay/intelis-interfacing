# Troubleshooting

Check these things in this order:

1. Is the instrument connected?
2. Does the instrument send data?
3. Does the tool save the results?
4. Does the LIS take the results?

## The instrument does not connect { #the-analyzer-will-not-connect }

Open the console. The box below the name of the instrument shows what is wrong. Then
look at the **Connection Mode**, which is next to the name.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../../assets/guides/instrument-does-not-connect-poster.jpg">
    <source src="../../assets/guides/instrument-does-not-connect.mp4" type="video/mp4">
  </video>
  <figcaption>The port in the tool is not the port of the instrument. After the correction, the instrument connects and a result arrives. The waiting time is cut from the video.</figcaption>
</figure>

### TCP Client: the tool connects to the instrument

1. Check that the instrument is on.
2. Check that its LIS (host) connection is on.
3. Press **Change in Settings**. Compare the IP address and the port with the
   settings on the instrument.
4. Press **Save Settings**.

### TCP Server: the instrument connects to this computer

The tool cannot start this connection. Only the instrument can start it.

1. If the console shows **Port not open**, read the red message.
    - The IP address must be an address of this computer.
    - Another program can already use the port. Check that two instruments do not
      have the same port. Check that the tool is not open two times.
2. If the console shows **Waiting for the instrument to connect**, look at the
   instrument. Enter the address and the port that the console shows. Then turn on
   its LIS (host) connection. If the console shows the address `0.0.0.0`, enter the IP
   address of this computer on the instrument.
3. If the instrument is a separate device, do not use the address `127.0.0.1`. It
   works only for programs on this computer.
4. If the instrument still does not connect, ask your IT support if a firewall
   blocks the port.

## It connects, but no results arrive

- Look at the box on the console. Results arrive only while the instrument is
  connected.
- Look at the settings of the instrument. Many instruments have a separate setting
  to send results to the LIS. It must be on.
- Send a result again from the instrument, and look at the connection log:
    - If you see `Receiving....` or `Receiving HL7 data`, the data reached the tool.
      Read the next lines of the log.
    - If you see nothing new, the instrument did not send data to the tool.

## Results arrive but look wrong

- **A part of the result is missing, or it has strange characters.** Versions before
  4.2.0 had this fault with some instruments, for example the Cepheid GeneXpert.
  Update the tool. The raw data is complete, so you can read the results again. See
  [Raw data and recovery](raw-data.md). Read the warning there about results that the
  LIS already has.
- **The number is written in another way.** An instrument set to French sends
  `1420403,41` for 1420403.41. The tool saves it as the instrument sent it. See
  [Results](results.md).
- **The result is empty and has a note.** The test on the instrument failed. The note
  tells you why.

## Results are not reaching the LIS

Open the **Results** page and look at **Synced to LIS**.

- **Some results show `Could not sync`.** The LIS did not take these results. This does
  not mean that the test failed. If the tool uses a MySQL database, you can
  [send the results again](results.md#send-results-to-the-lis-again).
- **All results show `Not yet`.** The LIS takes no results.
    - If you use MySQL, open **Settings → Database** and press **Test Connection**.
    - If you use InteLIS or another LIS, open **Settings → LIS Connection** and check
      the connection.
- **It worked before.** The console shows **Last synced to LIS**. Think about what
  changed after this time, for example a password or a network cable.

## Results are not reaching the forwarding receiver

Open **Settings → Result Forwarding**. You see the state, the number of results that
wait, and the last error of the other system.

- To check the address and the login, press **Send test**. This does not send results.
- If the other system does not accept a result, the tool keeps it and tries again
  automatically. The other system must answer with a `2xx` status.
- If **Waiting to send** does not go to zero, the other system possibly refuses one
  result. The other results still arrive. The log shows the answer, for example
  `http_422`.
- The tool does not send results that were saved before you first set up this section.

## The tool says a restart is required

The tool repairs its database by itself. Sometimes it needs a restart for this. It
then shows **Restart required** and counts down from 30 seconds. Your results and
settings are safe.

- To restart at once, press **Restart Now**. You cannot stop the restart.
- If an instrument sends data at the end of the 30 seconds, the tool waits for it.
  It waits two minutes at most.
- After the restart, a small window shows **Finishing the update**. Then the tool
  opens.

If the problem comes back within ten minutes, the tool shows **Database Needs
Attention**. It does not restart again. Contact support and send the
[log files](#where-the-log-files-are).

If the tool does not save results and you see no message, open **Settings →
Troubleshooting** and press **Repair and Restart**.

## Where the log files are

Open **Settings → Troubleshooting** and press **Open Logs Folder**. The name of each
file is the date when the tool started.

If the tool does not open, look for the folder here:

| Computer | Folder |
|----------|--------|
| Windows | `%APPDATA%\vlsm-interfacing\logs` |
| Linux | `~/.config/vlsm-interfacing/logs` |
| macOS | `~/Library/Application Support/vlsm-interfacing/logs` |

The folder still has the old name of the tool. This is correct. See
[Upgrading from vlsm-interfacing](install.md#upgrading-from-vlsm-interfacing).

## Reporting a problem

Contact your support team, or open an issue at
[github.com/deforay/intelis-interfacing/issues](https://github.com/deforay/intelis-interfacing/issues).
Everybody can read the issues there. Do not write patient details or sample IDs.

Send this information:

- what you did, and what happened
- the version of the tool, from the top right of the window
- the model of the instrument and its protocol
- the lines of the connection log from that time
- if a result is wrong, its data from **Raw Data**, without sample IDs and patient
  details
