# Settings

The sections are on the left side of the Settings page. To keep your changes, press
**Save Settings**. The instruments disconnect for a few seconds when you save.

If you see the sign ⓘ beside a name, press it to read an explanation.

Three things do not need **Save Settings**:

- Result forwarding has its own button.
- The tool saves backup settings when you change them.
- The tool saves the InteLIS connection when you connect.

## System

| Field | What it is |
|-------|------------|
| **Testing Lab Code/ID** | The code of your laboratory, for example `LAB001`. No other laboratory can have the same code. The tool adds it to every result. |
| **Testing Lab Name** | The name of your laboratory. |
| **Skip Sign-in and Connect at Startup** | `Yes`: the tool opens without the sign-in page and connects all instruments. `No`: you sign in and connect the instruments yourself. |
| **Display Date Format** | How the screen shows dates, for example `16-Sep-2026`. This changes only the screen. Saved results, raw data and the data for the LIS do not change. To see the saved value of a date, move the pointer over it in the results. |
| **Time Zone** | The tool uses this time zone for **Received On**, the time when it receives a result. At first it is the time zone of the computer. To search, type a part of the name, or an offset such as `+03:00`. The tool does not change the times that the instrument sends. |
| **SQLite Database Path** | The place on this computer where the tool saves results. You cannot change it. |

!!! note "Results from before version 4.8.0"

    A new time zone does not change results that are already saved. Before version
    4.8.0, the database set the received time. SQLite used UTC, and MySQL used the
    time zone of its server.

## MySQL

MySQL is optional. Use it if your LIS reads results from a MySQL database. Without
MySQL, the tool saves results on this computer only.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../../assets/guides/mysql-setup-poster.jpg">
    <source src="../../assets/guides/mysql-setup.mp4" type="video/mp4">
  </video>
  <figcaption>Enter the details of the database, test the connection, and save. The waiting time is cut from the video.</figcaption>
</figure>

1. Open **Settings → Database**.
2. Fill in the fields. Your LIS administrator knows the values.
3. Press **Test Connection**. A message tells you if the connection works.
4. Press **Save Settings**.
5. Look at the top of the page. After some seconds it shows **MySQL Connected**.

| Field | What it is |
|-------|------------|
| **MySQL Host** | The address of the database server, for example `192.168.1.10`. If MySQL is on this computer, enter `127.0.0.1`. |
| **MySQL Port** | Usually `3306`. |
| **Database Name** | For example `interfacing`. |
| **Database User** | The user name for MySQL. |
| **Database Password** | The password for MySQL. To keep the saved password, leave the field empty. If you change the host, the port or the user, enter the password again. |

## Instruments

Each instrument has one line. Press the line to see its fields. If a field is not
correct, the instrument opens automatically.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../../assets/guides/add-instrument-poster.jpg">
    <source src="../../assets/guides/add-instrument.mp4" type="video/mp4">
  </video>
  <figcaption>A Roche Cobas 6800/8800 is added as a TCP client at 192.168.1.50, port 3120. The tool fills in HL7 as the protocol.</figcaption>
</figure>

To add an instrument:

1. Press **Add Instrument**. Before the first instrument is added, this button is
   also on the console.
2. Choose the **Analyzer Type**. The tool then suggests the protocol.
3. Enter the name of the instrument.
4. Choose the **Connection Mode**.
5. Enter the IP address and the port.
6. Press **Save Settings**.

To remove an instrument, open it and press **Remove Instrument**. If this was a
mistake, press **Undo**. The tool removes the instrument when you press **Save
Settings**. It keeps the results of the instrument.

### The instrument itself

| Field | What it is |
|-------|------------|
| **Analyzer Type** | The model of the instrument. If your model is not in the list, choose one of the "Other" types. |
| **Instrument Name/Code** | The name of this instrument in your LIS. Enter it exactly as in the LIS. Each instrument needs its own name. |
| **Display Order** | The place of the instrument in the list on the console. Number 1 is first. |
| **Control Names** | Optional. The sample IDs that this instrument uses for its controls, with a comma between them, such as `QC 1, QC 2`. |

!!! tip "Choose the correct analyzer type"

    Two instruments can use the same protocol and still send the sample ID in
    different places. The analyzer type tells the tool where to look. If you choose
    "Other" for a model that is in the list, some fields of a result can be empty.

### Controls

A control is a sample with a known value. It shows if the instrument works correctly.
The tool marks controls, and does not count them as patient tests.

| Instrument | How the tool knows a control |
|------------|------------------------------|
| Roche cobas 4800 | The message of the instrument says that it is a control. |
| Abbott m2000 | The sample ID is `HIV_NEG`, `HIV_LOPOS` or `HIV_HIPOS`. |
| All instruments | The sample ID is in **Control Names**. |

!!! warning "Enter only IDs that no patient sample can have"

    The tool compares the full ID. Capital letters and extra spaces make no difference.
    A patient result with one of these IDs is marked as a control, and does not reach
    the patient in the LIS.

If you change **Control Names**, the new names apply to new results only.

### Connection

| Field | What it is |
|-------|------------|
| **Connection Mode** | `TCP Server`: the instrument connects to this computer. `TCP Client`: this computer connects to the instrument. Look at the settings of the instrument to see which one you need. |
| **Communication Protocol** | `ASTM (without checksum)`, `ASTM (with checksum)` or `HL7`. It must be the same as on the instrument. |
| **IP Address** | With `TCP Client`, enter the address of the instrument. With `TCP Server`, choose an address of this computer, and enter the same address on the instrument. See also the notes below. |
| **Port Number** | A number from 1 to 65535. It must be the same as on the instrument. Two instruments cannot have the same address and the same port. |

Notes for the IP address with `TCP Server`:

- `0.0.0.0` means all addresses of this computer. On the instrument, enter one of
  these addresses, not `0.0.0.0`.
- `127.0.0.1` works only for programs on this computer. Do not use it for a separate
  instrument.
- A red text tells you if this computer does not have the address now.

!!! warning "ASTM with or without checksum"

    A checksum lets the tool see if data was damaged on the way. If the instrument
    sends a checksum and you choose "without checksum", results still arrive, but
    the tool does not see damaged data. Use the same setting as the instrument. If
    you are not sure, look at the [connection log](console.md#connection-logs).

### Result rules

A result rule changes a result before the tool saves it. Use a rule if your LIS
needs a result in another form. For example, the instrument sends `> Titer max`, and
your LIS needs `> 10000000`. Each instrument has its own rules.

Ask your LIS administrator before you add a rule. The LIS receives the changed
value.

<figure markdown>
  <video controls muted playsinline preload="metadata" width="100%" poster="../../assets/guides/result-rule-poster.jpg">
    <source src="../../assets/guides/result-rule.mp4" type="video/mp4">
  </video>
  <figcaption>The instrument sends "&gt; Titer max". The tool saves "&gt; 10000000".</figcaption>
</figure>

1. Open the instrument and press **Add Rule**.
2. Under **If the result**, enter the text that the instrument sends.
3. Under **Save it as**, enter the text that the tool saves.
4. Press **Save Settings**.

| Field | What it is |
|-------|------------|
| **Is exactly** or **Contains** | **Is exactly**: the whole result must be the same as your text. **Contains**: your text can be a part of the result. Spaces before and after the result do not matter. |
| **If the result** | The text that the instrument sends, for example `> Titer max`. |
| **Save it as** | The new value. It replaces the whole result. |
| **ABC = abc** | Capital and small letters are the same. A rule for `Not Detected` then also changes `NOT DETECTED`. |

What you need to know about rules:

- If more than one rule fits, the tool uses the first one.
- If no rule fits, the tool saves the result as the instrument sent it.
- If one of the two texts is empty, the tool does not use the rule.
- Be careful with **Contains** and numbers. A rule for `20` also changes `1200`.
- A rule never changes `Failed` or `Incomplete`. A failed test cannot look like a
  result.
- If you change the protocol of the instrument, check its rules.
- The tool always keeps the value that the instrument sent. The raw data does not
  change.

To copy a rule, press **Copy rule**, and then change the copy. To use the rules of
another instrument, press **Copy from Another Instrument**. This button shows only
if another instrument has rules. The tool does not copy a rule that this instrument
already has.

A rule applies to new results. To use it for older results, reprocess their raw
data. If the rule changes a result, the tool saves a new result next to the old one.
See [Reprocessing](raw-data.md#reprocessing).

!!! note "You can already have two rules"

    Older versions always saved `> Titer max` as `> 10000000`, and `<20` as `< 20`,
    for HL7 instruments. These are now normal rules. You can change or remove them.
    A new instrument has no rules.

## Connecting to InteLIS

Use this if your laboratory works directly in the central InteLIS server (STS). If your
laboratory has its own InteLIS server, use [MySQL](#mysql) and not a Connection Code.
Do not use both. If one of them takes a result, the other one may not get it.

A **Connection Code** sets up the laboratory, the
instruments and the login in one step.

1. In InteLIS, open the page of your facility and get a **Connection Code**.
2. In the tool, open **Settings → LIS Connection**.
3. Choose **My laboratory uses InteLIS**.
4. Enter the **InteLIS URL**, a **Computer Name** and the **Connection Code**.
5. Press **Connect to InteLIS**.

You can use a code only one time. A code stops working after some time.

The address must start with `https://`.

The tool does not send a result that an ASTM instrument marks as preliminary or
incomplete. It sends all other results, also corrected results and failed runs.

If the sample is not in InteLIS yet, the result shows **Could not sync**. The tool sends
it again every hour for two weeks. Register the sample in InteLIS, and the result
arrives without more work.

## LIS API

This section is optional. If your LIS has an API, the tool can get the names of the
instruments from the LIS. Then the names are the same in the LIS and in the tool.

1. Open **Settings → LIS Connection**.
2. Choose **My laboratory uses another LIS**.
3. Fill in the fields. Your LIS administrator knows the values.
4. Press **Test / Fetch Instruments**.

| Field | What it is |
|-------|------------|
| **LIS API Base URL** | The address of the LIS, for example `https://lis.example.org`. |
| **Auth Type** | How the tool signs in: `None`, `Bearer Token`, `Basic Auth` or `API Key`. |
| **Fetch Instruments** | Select **Enable**. Then enter the **Endpoint**, for example `/api/v1.1/instruments?labId=XYZ`. |

To keep a saved token, password or API key, leave its field empty. If you change the
address or the user name, enter it again.

You can also type the names of the instruments yourself.

## Result forwarding

This section is optional. The tool can send every new result to one more system over
HTTP, for example Open Integration Engine or Mirth Connect. MySQL and InteLIS still
receive the results.

This section has its own button, **Save forwarding**.

| Field | What it is |
|-------|------------|
| **Forward results to this receiver** | Turns forwarding on or off. |
| **Receiver URL** | The address of the other system, for example `http://localhost:8081/results`. |
| **Authentication** | `None`, `Bearer token`, `Basic (username and password)` or `API key (X-API-Key header)`. |
| **Username** | Only for Basic. |
| **Bearer token**, **Password** or **API key** | The secret for the other system. To keep the saved secret, leave the field empty. |

To test the address and the login, press **Send test**. This does not send results.

Which results the tool sends:

- It does not send results that were saved before you first press **Save
  forwarding**.
- It sends all results that arrive after that.
- If forwarding is off, the tool keeps new results. It sends them when you turn
  forwarding on.
- It tries again until the other system accepts the result. **Waiting to send** shows
  how many results wait.

If you change the address to another server, enter the secret again. The tool never
sends a saved secret to a new server.

!!! warning "Use https for another computer"

    If the address starts with `http://` and is on another computer, other people on
    the network can read the results and the password. The tool shows a warning.

Backups and exported settings do not contain result forwarding. On another computer,
set it up again. Programmers find the format of the data in the
[result webhook reference](../technical/result-webhook.md).
