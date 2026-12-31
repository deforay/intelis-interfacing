// HL7 Helper Service

import { Injectable } from '@angular/core';
import type { Message } from 'hl7parser';
import { UtilitiesService } from './utilities.service';

const CONTROL_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * A control ID for a message this tool sends: the message's 14-digit
 * timestamp, then six random letters or digits. That is exactly the 20
 * characters HL7 v2.5.1 allows in MSH-10 and MSA-2, and it holds no HL7
 * delimiter. The timestamp makes the ID readable beside the connection log.
 */
export function hl7ControlId(timestamp: string): string {
  const { randomInt } = (window as any).require('crypto');
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CONTROL_ID_ALPHABET[randomInt(CONTROL_ID_ALPHABET.length)];
  }
  return timestamp + suffix;
}

/** One specimen of an HL7 message, with the segments to read it from. */
export interface HL7Specimen {
  spm: any;
  obx: any[];
  message: Message;
  /** The segments are this specimen's own */
  grouped: boolean;
  /** The message lists its specimens apart from their results */
  listed: boolean;
  text: string;
}

@Injectable({
  providedIn: 'root'
})
export class HL7HelperService {
  public hl7parser = require('hl7parser');
  private readonly rocheObx8OutcomeMap: Record<string, string> = {
    BT: 'Target Not Detected',
    ND: 'Target Not Detected'
  };

  constructor(private readonly utilitiesService: UtilitiesService) { }

  /**
   * Builds the HL7 ACK for a received message.
   * @param messageID The received message's control ID (its MSH-10), echoed in MSA-2
   * @param characterSet Character set for MSH-18
   * @param messageProfileIdentifier Message profile identifier for MSH-21
   * @param hl7Version HL7 version for MSH-12 (default: 2.5.1)
   * @param code AA when the message is saved, AR when it could not be saved
   * @param event Event of the received result (its MSH-9.2), R22 for any other message
   * @returns The ACK, framed for MLLP
   */
  generateHL7ACK(messageID: string | number, characterSet: string, messageProfileIdentifier: string, hl7Version = '2.5.1', code: 'AA' | 'AR' = 'AA', event = 'R22'): string {
    // WHY: some analyzers accept only an answer with the event of their
    // result, such as ACK^R01. Other messages, such as the QBP^Q11 queries of
    // the cobas analyzers, keep the R22 that they have always been answered with.
    const answeredEvent = /^R\d\d$/.test(event) ? event : 'R22';
    // Generate timestamp once
    const moment = require('moment');
    const date = moment().format('YYYYMMDDHHmmss');

    // Handle empty/null parameters
    if (!messageID || messageID === '') {
      // The message had no control ID to echo, and MSA-2 is required.
      messageID = hl7ControlId(date);
    }
    if (!characterSet || characterSet === '') {
      characterSet = 'UNICODE UTF-8';
    }
    if (!messageProfileIdentifier || messageProfileIdentifier === '') {
      messageProfileIdentifier = '';
    }

    // Pre-create control characters for better performance
    const VT = '\x0B';  // Start of message
    const CR = '\x0D';  // Carriage return
    const FS = '\x1C';  // End of message

    // Build optimized ACK message with field position comments
    const ack = String.raw`${VT}MSH|^~\&|InteLIS|InteLIS|InteLIS|InteLIS|${date}||ACK^${answeredEvent}^ACK|${hl7ControlId(date)}|P|${hl7Version}|||NE|AL||${characterSet}||${messageProfileIdentifier}${CR}MSA|${code}|${messageID}${CR}${FS}${CR}`;

    /*
    MSH Field Breakdown:
    MSH|          - Message Header (segment ID)
    ^~\&|         - MSH-2: Encoding Characters
    InteLIS|         - MSH-3: Sending Application
    InteLIS|         - MSH-4: Sending Facility
    InteLIS|         - MSH-5: Receiving Application
    InteLIS|         - MSH-6: Receiving Facility
    ${date}|      - MSH-7: Date/Time of Message
    |             - MSH-8: Security (empty)
    ACK^${answeredEvent}^ACK| - MSH-9: Message Type (ACK^Event^Message Structure)
    ${hl7ControlId(date)}| - MSH-10: Message Control ID (new for this ACK)
    P|            - MSH-11: Processing ID (P=Production)
    ${hl7Version}| - MSH-12: Version ID
    |             - MSH-13: Sequence Number (empty)
    |             - MSH-14: Continuation Pointer (empty)
    NE|           - MSH-15: Accept Acknowledgment Type (NE=Never)
    AL|           - MSH-16: Application Acknowledgment Type (AL=Always)
    |             - MSH-17: Country Code (empty)
    ${characterSet}| - MSH-18: Character Set
    |             - MSH-19: Principal Language (empty)
    |             - MSH-20: Alternate Character Set Handling (empty)
    ${messageProfileIdentifier} - MSH-21: Message Profile Identifier

    MSA Field Breakdown:
    MSA|          - Message Acknowledgment (segment ID)
    ${code}|      - MSA-1: Acknowledgment Code (AA=Application Accept, AR=Application Reject: not accepted for a reason other than its content)
    ${messageID}  - MSA-2: Message Control ID (from original message)
    */

    return ack;
  }

  /**
 * Sends HL7 ACK immediately with minimal overhead
 * @param instrumentConnectionData The instrument connection to send ACK to
 * @param msgID Message ID to acknowledge
 * @param characterSet Character set for the ACK
 * @param messageProfileIdentifier Message profile identifier
 * @param hl7Version HL7 version (default: 2.5.1)
 * @param code AA when the message is saved, AR when it could not be saved
 * @param event Event of the received result (its MSH-9.2), R22 for any other message
 */
  sendHL7ACK(instrumentConnectionData: any, msgID: string, characterSet: string = 'UNICODE UTF-8', messageProfileIdentifier: string = '', hl7Version: string = '2.5.1', code: 'AA' | 'AR' = 'AA', event = 'R22'): void {
    try {
      if (instrumentConnectionData?.connectionSocket?.writable) {

        // Generate and send ACK immediately
        const ackMessage = this.generateHL7ACK(msgID, characterSet, messageProfileIdentifier, hl7Version, code, event);
        instrumentConnectionData.connectionSocket.write(ackMessage);
        this.utilitiesService.logger('info', 'Sent HL7 ACK for message: ' + msgID, instrumentConnectionData.instrumentId);
      }
    } catch (error) {
      this.utilitiesService.logger('error', 'Failed to send HL7 ACK: ' + error, instrumentConnectionData.instrumentId);
    }
  }

  /** An OBX giving when a run was executed, never a result. */
  private static isRunTimeRange(obx: any): boolean {
    return (obx.get('OBX.2')?.toString() ?? '') === 'DR' && (obx.get('OBX.3.1')?.toString() ?? '') === 'RunTimeRange';
  }

  /**
 * Finds the most appropriate OBX segment for processing HL7 test results
 * Prioritizes test result segments over metadata segments
 * @param obxArray Array of OBX segments
 * @param sampleNumber Sample number to match
 * @returns The most appropriate OBX segment or null if none found
 */
  findAppropriateHL7OBXSegment(obxArray: any[], sampleNumber: number): any {
    // First try to find an OBX segment that matches this sample number in OBX.4.
    // A run-time range is never a result, whatever its OBX.4 says.
    for (const currentObx of obxArray) {
      if (HL7HelperService.isRunTimeRange(currentObx)) {
        continue;
      }
      const obx4Value = currentObx.get('OBX.4')?.toString() ?? '';
      if (obx4Value && (obx4Value === sampleNumber.toString() || obx4Value === `${sampleNumber}/2`)) {
        return currentObx;
      }
    }

    // Look for test result OBX segments (exclude runtime/metadata segments)
    const testResultObxSegments = obxArray.filter(obx => {
      if (HL7HelperService.isRunTimeRange(obx)) {
        return false;
      }
      // Look for actual test result segments (usually ST type with test identifiers)
      const obxType = obx.get('OBX.2')?.toString() ?? '';
      const obxIdentifier = obx.get('OBX.3.1')?.toString() ?? '';
      return obxType === 'ST' || obxIdentifier.includes('HIV') || obxIdentifier.includes('0BHIV1');
    });

    // If we found test result segments, use them
    if (testResultObxSegments.length > 0) {
      // For the specific sample number, try to find the corresponding test result OBX
      let targetIndex = sampleNumber - 1; // Convert to 0-based index

      // If the calculated index is within bounds, use it
      if (targetIndex >= 0 && targetIndex < testResultObxSegments.length) {
        return testResultObxSegments[targetIndex];
      }

      // Otherwise, return the last available test result segment
      return testResultObxSegments.at(-1);
    }

    // FALLBACK: Use the original logic but prefer later OBX segments (which typically contain results)
    let index = (sampleNumber * 2) - 1;
    if (index >= obxArray.length) {
      // Instead of defaulting to index 0, prefer the last OBX segment
      index = obxArray.length - 1;
    }

    const chosen = index >= 0 && index < obxArray.length ? obxArray[index] : null;
    // A run-time range is never a result, here either: a specimen whose pick
    // is one has no result, and its run time must not be stored as one.
    return chosen && !HL7HelperService.isRunTimeRange(chosen) ? chosen : null;
  }

  /**
   * Extracts the technician/tested by information from HL7 segments
   * @param primaryObx Primary OBX segment to check first
   * @param allObx All available OBX segments to check as fallback
   * @param message Full HL7 message to check OBR segment as final fallback
   * @returns Technician/tested by name or empty string if not found
   */
  extractHL7TesterInfo(primaryObx: any, allObx: any[], message: any): string {
    // First try the primary OBX segment
    let testerName = primaryObx.get('OBX.16')?.toString() ?? '';

    // If not found, look through all OBX segments
    if (!testerName && allObx.length > 0) {
      for (const obx of allObx) {
        const name = obx.get('OBX.16')?.toString() ?? '';
        if (name) {
          testerName = name;
          break;
        }
      }
    }

    // Last resort: check OBR segment
    if (!testerName) {
      testerName = message.get('OBR.34')?.toString() ?? ''; // OBR.34 sometimes contains technician ID
    }

    return testerName;
  }

  /**
   * Processes HL7 result data and formats it according to result type
   * @param singleObx OBX segment containing result data
   * @param resultStatusType Status of the result
   * @returns Object containing result value and unit
   */
  processHL7ResultValue(singleObx: any, resultStatusType: string): { results: string, test_unit: string, notes: string } {
    let raw = (singleObx.get('OBX.5.1')?.toString() ?? '').trim();
    raw = this.utilitiesService.decodeHtmlEntities(raw);
    if (!raw) {
      // Roche can put outcome/error flags in OBX-8 when OBX-5 is empty.
      raw = this.extractObx8Outcome(singleObx);
    }
    const v = raw.toLowerCase();

    if (resultStatusType === 'ERROR' && ['not detected', 'target not detected'].includes(v)) {
      // The run failed, so its text must not reach the LIS as a negative result.
      const flag = this.isRocheErrorFlag((singleObx.get('OBX.8.1')?.toString() ?? '').trim().toUpperCase())
        ? this.extractObx8Outcome(singleObx)
        : '';
      return { results: 'Failed', test_unit: '', notes: flag ? `${flag} (${raw})` : raw };
    }

    // Preserve literal textual outcomes
    if (['invalid', 'failed', 'not detected', 'target not detected'].includes(v)) {
      return { results: raw, test_unit: '', notes: '' };
    }

    const resultOutcome = raw; // Use decoded value


    if (resultStatusType === 'ERROR') {
      // Keep results clean for LIS usage while preserving instrument-specific detail in notes.
      const notes = raw && !['failed', 'invalid'].includes(v) ? raw : '';
      return { results: 'Failed', test_unit: '', notes };
    } else if (resultStatusType === 'INCOMPLETE') {
      const notes = raw && !['incomplete'].includes(v) ? raw : '';
      return { results: 'Incomplete', test_unit: '', notes };
    }

    // Process based on result value
    if (resultOutcome === 'Titer') {
      let testUnit = singleObx.get('OBX.6.1')?.toString() ?? '';
      testUnit = this.utilitiesService.decodeHtmlEntities(testUnit);

      return {
        results: resultOutcome,
        test_unit: testUnit,
        notes: ''
      };
    } else if (resultOutcome === 'Target Not Detected' || resultOutcome === '> Titer max') {
      // Stored as sent. Rewriting either, for instance "> Titer max" to
      // "> 10000000", is a laboratory's result rule, not the parser's.
      return { results: resultOutcome, test_unit: '', notes: '' };
    } else if (
      resultOutcome === 'Target Not Detected' ||
      resultOutcome === 'Failed' ||
      resultOutcome === 'Invalid' ||
      resultOutcome === 'Not Detected') {
      return { results: resultOutcome, test_unit: '', notes: '' };
    } else {
      // Values are stored exactly as the analyzer reports them. Roche X800
      // sends a mantissa with a UCUM power-of-ten unit (763 with
      // 10*-1.{Copies}/mL) and cobas 4800 sends 3.26E+05 cp/mL; reading
      // those is the LIS's responsibility, not this tool's.
      const testUnit = this.utilitiesService.decodeHtmlEntities(this.extractHL7Unit(singleObx));

      return {
        results: resultOutcome,
        test_unit: testUnit,
        notes: ''
      };
    }
  }

  /**
   * Reads the unit from OBX-6, taking the first non-empty component.
   * Abbott Alinity m sends "^Copies/mL" (identifier empty, text filled), and
   * Roche sends "copies/mL^^UCUM"; both must yield the human-readable unit.
   */
  extractHL7Unit(singleObx: any): string {
    const candidates = [
      singleObx.get('OBX.6.1')?.toString(),
      singleObx.get('OBX.6.2')?.toString(),
      singleObx.get('OBX.6')?.toString()
    ];
    for (const candidate of candidates) {
      // Trimmed only to decide whether the component says anything. The unit
      // that is stored is the field as the analyzer wrote it.
      const inspected = (candidate ?? '').trim();
      if (inspected && !inspected.startsWith('^')) {
        return candidate;
      }
    }
    return '';
  }

  private extractObx8Outcome(singleObx: any): string {
    const rawObx8 = (singleObx.get('OBX.8')?.toString() ?? '').trim();
    if (!rawObx8) {
      return '';
    }

    const [firstRepeat = ''] = rawObx8.split('~');
    const [code = '', text = '', codingSystem = ''] = firstRepeat.split('^').map(part => part.trim());

    const normalizedCode = code.toUpperCase();
    const normalizedSystem = codingSystem.toUpperCase();

    if (normalizedSystem === '99ROC' && this.rocheObx8OutcomeMap[normalizedCode]) {
      return this.rocheObx8OutcomeMap[normalizedCode];
    }

    if (text) {
      return this.utilitiesService.decodeHtmlEntities(text);
    }

    return normalizedCode || rawObx8;
  }

  /**
   * Extracts order and test IDs from HL7 message
   * @param spm SPM segment
   * @param message Full HL7 message
   * @param fieldPosition Field position in SPM segment (2 or 3 depending on instrument)
   * @returns Object with order_id and test_id
   */
  extractHL7OrderAndTestIDs(spm: any, message: any, fieldPosition: number = 2): { order_id: string, test_id: string } {
    // A specimen segment can end before the field; that is an empty ID, not a
    // reason to lose every specimen in the message.
    const idValue = (spm.get(`SPM.${fieldPosition}`)?.toString() ?? '').replace('&ROCHE', '');

    if (idValue) {
      return { order_id: idValue, test_id: idValue };
    } else {
      // Fallback to SAC.3
      const sacValue = message.get('SAC.3')?.toString() ?? '';
      return { order_id: sacValue, test_id: sacValue };
    }
  }

  /**
   * Extracts the test type from the HL7 message
   * @param message HL7 message
   * @returns Test type string
   */
  extractHL7TestType(message: any, resultObx: any): string {
    return message.get('OBR.4.2')?.toString() ?? resultObx.get('OBX.3.2')?.toString() ?? 'HIVVL';
  }

  /**
   * Extracts and formats datetime fields from HL7 message
   * @param obxSegment OBX segment containing datetime
   * @returns Object with formatted datetime fields
   */
  extractHL7DateTimeFields(obxSegment: any): {
    analysed_date_time: string,
    authorised_date_time: string,
    result_accepted_date_time: string
  } {
    const dateTimeValue = obxSegment.get('OBX.19')?.toString() ?? '';
    const formattedDateTime = this.utilitiesService.formatRawDate(dateTimeValue);

    return {
      analysed_date_time: formattedDateTime,
      authorised_date_time: formattedDateTime,
      result_accepted_date_time: formattedDateTime
    };
  }

  /**
   * Determines the result status type from an OBX segment
   * @param singleObx OBX segment to analyze
   * @returns Status type as string (ERROR, INCOMPLETE, or FINAL)
   */
  getHL7ResultStatusType(singleObx: any): string {
    const resultStatus = singleObx.get('OBX.11')?.toString().toUpperCase() ?? '';
    const resultValue = singleObx.get('OBX.5.1')?.toString().toLowerCase() ?? '';
    const obx8Code = (singleObx.get('OBX.8.1')?.toString() ?? '').trim().toUpperCase();
    const badValues = ['failed', 'invalid'];
    if (resultStatus === 'X' || badValues.includes(resultValue) || this.isRocheErrorFlag(obx8Code)) {
      return 'ERROR';
    }
    if (['I', 'R'].includes(resultStatus)) {
      return 'INCOMPLETE';
    }
    return 'FINAL';
  }

  private isRocheErrorFlag(code: string): boolean {
    if (!code) {
      return false;
    }

    // Roche analyzer issue flags are commonly Uxx/UxxT-style codes (e.g. U06T).
    return /^U\d{2}[A-Z]?$/.test(code);
  }

  /**
   * Generates an HL7 message for an order to be sent to an instrument
   * @param sampleResult Order/sample data
   * @returns Formatted HL7 message string
   */
  generateHL7MessageForOrder(sampleResult: any): string {
    const moment = require('moment');
    const date = moment(new Date()).format('YYYYMMDDHHmmss');

    let message = String.raw`MSH|^~\&|LIS|LISFacility|Roche|x800|` + date + '||ORM^O01|' + hl7ControlId(date) + '|P|2.3\r';
    message += 'PID|||123456^^^LIS||Doe^John\r';
    message += 'ORC|NW|' + sampleResult.order_id + '|||' + date + '\r';
    message += 'OBR|1||' + sampleResult.order_id + '^LIS|' + sampleResult.test_id + '^' + sampleResult.test_type + '^L\r';

    return message;
  }

  /**
   * Frames an HL7 message with control characters
   * @param message The HL7 message to frame
   * @returns Framed HL7 message ready for transmission
   */
  frameHL7Message(message: string): string {
    return '\x0B' + message + '\x1C' + '\x0D'; // \x0B is the start block, \x1C is the end block, and \x0D is carriage return
  }

  /**
   * Creates a new HL7 message from raw text
   * @param rawHl7Text Raw HL7 text to parse
   * @returns Parsed HL7 message object
   */
  createHL7Message(rawHl7Text: string): Message {
    return this.hl7parser.create(rawHl7Text.trim());
  }

  /**
   * Every specimen in one HL7 message, each with the segments that belong to
   * it: its SPM, and the OBX segments and message to read its ID, test type
   * and result from.
   *
   * A message with one specimen is returned as it is, so the analyzers that
   * send a message per sample are read exactly as before. A message with
   * several is split into one group per SPM (the SPM and every segment after
   * it up to the next SPM, behind the message header), so no specimen can be
   * given another's sample ID, test type or result: the first SAC, the first
   * OBR and the last result OBX of the message belong to one specimen only.
   *
   * The split relies on the OUL^R22 order, specimen before its results, which
   * is what every analyzer captured so far sends. A message that lists its
   * specimens apart from their results cannot be split that way: see
   * `listedSpecimens`.
   *
   * Each specimen also carries `text`, the segments it was read from, which
   * is what its result keeps as raw text: its own group behind the header,
   * or the whole message when it has one specimen or is a list.
   */
  hl7Specimens(rawHl7Text: string, message: Message): HL7Specimen[] {
    const specimens = message.get('SPM').toArray();
    if (specimens.length <= 1) {
      return specimens.map(spm => ({ spm, obx: message.get('OBX').toArray(), message, grouped: false, listed: false, text: rawHl7Text }));
    }

    const segments = rawHl7Text.split('\r').filter(segment => segment !== '');
    const firstSpecimen = segments.findIndex(segment => segment.startsWith('SPM|'));
    const firstResult = segments.findIndex(segment => HL7HelperService.isResult(segment));
    if (firstSpecimen === -1 || (firstResult !== -1 && firstResult < firstSpecimen)) {
      return this.listedSpecimens(segments, rawHl7Text);
    }

    // Before the first specimen an OBX can only be the time of the run
    const header = segments.slice(0, firstSpecimen).filter(segment => !segment.startsWith('OBX|'));
    const groups: string[][] = [];
    for (const segment of segments.slice(firstSpecimen)) {
      if (segment.startsWith('SPM|')) {
        groups.push([]);
      }
      groups.at(-1).push(segment);
    }

    // Specimens listed one after another with every result behind the last
    // of them do not own the segments that follow them.
    // A specimen with its own order is not in such a list. It has no result,
    // and must not get another's.
    const count = (group: string[], type: string) => group.filter(segment => segment.startsWith(type)).length;
    const listed = groups.slice(0, -1).every(group => count(group, 'OBX|') === 0 && count(group, 'OBR|') === 0);
    if (listed) {
      // A single result belongs to the specimen before it
      if (groups.at(-1).filter(segment => HL7HelperService.isResult(segment)).length > 1) {
        return this.listedSpecimens(segments, rawHl7Text);
      }
    }

    return groups.map(group => {
      // A header OBR describes no specimen in particular; a specimen's own
      // OBR, when it has one, is the one its test type is read from.
      const ownOrder = group.some(segment => segment.startsWith('OBR|'));
      const specimenHeader = ownOrder ? header.filter(segment => !segment.startsWith('OBR|')) : header;
      const text = [...specimenHeader, ...group].join('\r');
      const specimenMessage = this.createHL7Message(text);
      return {
        spm: specimenMessage.get('SPM').toArray()[0],
        obx: specimenMessage.get('OBX').toArray(),
        message: specimenMessage,
        grouped: true,
        listed: false,
        text
      };
    });
  }

  private static isResult(segment: string): boolean {
    return segment.startsWith('OBX|') && !/^OBX\|[^|]*\|DR\|RunTimeRange(?:[\^|]|$)/.test(segment);
  }

  /**
   * The specimens of a message that lists them apart from their results. Each
   * gets a message of its own, with only the segments that are surely its own.
   */
  private listedSpecimens(segments: string[], rawHl7Text: string): HL7Specimen[] {
    const specimens: { text: string; containers: string[] }[] = [];
    const results: { text: string; order: string }[] = [];
    let order = '';
    let current: { text: string; containers: string[] } = null;
    for (const segment of segments) {
      if (segment.startsWith('SPM|')) {
        current = { text: segment, containers: [] };
        specimens.push(current);
      } else if (segment.startsWith('SAC|')) {
        current?.containers.push(segment);
      } else if (segment.startsWith('OBR|')) {
        order = segment;
        current = null;
      } else if (segment.startsWith('OBX|')) {
        current = null;
        if (HL7HelperService.isResult(segment)) {
          results.push({ text: segment, order });
        }
      }
    }

    const field = (segment: string, position: number) => (segment.split('|')[position] ?? '').trim().replace(/^0+(?=\d)/, '');
    const owned = this.resultsOfList(
      results.map(result => field(result.text, 4)),
      specimens.map(specimen => field(specimen.text, 1))
    ).map(index => results[index]);
    // The ID can come from the container. A list where only some specimens
    // have one can have it before or after its specimen, so none is used: an
    // empty ID is better than another patient's.
    const ownContainers = specimens.every(specimen => specimen.containers.length === 1);

    return specimens.map((specimen, index) => {
      const message = this.createHL7Message([
        segments[0], specimen.text, ...(ownContainers ? specimen.containers : []), owned[index]?.order, owned[index]?.text
      ].filter(segment => segment).join('\r'));
      return {
        spm: message.get('SPM').toArray()[0],
        obx: message.get('OBX').toArray(),
        message,
        grouped: true,
        listed: true,
        text: rawHl7Text
      };
    });
  }

  /**
   * For each specimen of a list, the index of its result, or undefined when
   * the message does not say for sure whose a result is. No result is better
   * than another patient's.
   *
   * @param names OBX.4 of each result: the number of its specimen, or empty
   * @param numbers the number of each specimen, or empty
   */
  private resultsOfList(names: string[], numbers: string[]): number[] {
    const none: number[] = numbers.map(() => undefined);
    if (names.length < numbers.length) {
      return none;
    }
    if (names.every(name => name === '')) {
      // Only the order is left: one result for each specimen
      return names.length === numbers.length ? numbers.map((_, index) => index) : none;
    }

    const repeats = (values: unknown[]) => new Set(values).size < values.length;
    const named = names.filter(name => name !== '');
    const missing = numbers.some(number => !named.includes(number));
    if (
      repeats(numbers)
      // Another count, such as "1/2", or the number of a specimen that is not here
      || named.some(name => !numbers.includes(name))
      // Several results of one specimen are clear only if each specimen has its own
      || (repeats(named) && missing)
    ) {
      return none;
    }
    return numbers.map(number => number !== '' && names.includes(number) ? names.indexOf(number) : undefined);
  }

  /**
   * Extracts message ID and other key parameters from an HL7 message
   * @param message HL7 message object
   * @returns Object containing extracted parameters
   */
  extractHL7MessageParams(message: any): { msgID: string, characterSet: string, messageProfileIdentifier: string, hl7Version: string } {
    return {
      msgID: message.get('MSH.10')?.toString() ?? '',
      characterSet: message.get('MSH.18')?.toString() ?? 'UNICODE UTF-8',
      messageProfileIdentifier: message.get('MSH.21')?.toString() ?? '',
      hl7Version: message.get('MSH.12')?.toString() ?? '2.5.1'
    };
  }

  /**
   * Validates if an HL7 message contains required segments
   * @param message HL7 message to validate
   * @returns Boolean indicating if message is valid
   */
  isValidHL7Message(message: Message | null | undefined): boolean {
    // Missing paths return an EmptyNode rather than null in this parser.
    return !!message && message.exists('SPM') && message.exists('OBX');
  }

  /** True when the message holds a result, whether or not it names the specimen. */
  hasResult(message: Message): boolean {
    return message.exists('OBX') && message.get('OBX').toArray().some((obx: any) => !HL7HelperService.isRunTimeRange(obx));
  }

  /**
   * The message inside one MLLP block, as every parser expects it: without
   * the VT and FS framing bytes, trimmed, and with every line break written
   * as the CR that separates HL7 segments.
   *
   * Used for a block received live and for the same block read back from
   * raw data, so reprocessing parses exactly what live processing parsed.
   */
  unwrapMLLPBlock(block: string): string {
    return (block ?? '')
      .replace(/[\x0b\x1c]/g, '')
      .trim()
      .replace(/[\r\n\x0B\x0C\u0085\u2028\u2029]+/gm, '\r');
  }

  /**
   * True when these bytes hold a block that is complete but for its <CR>, the
   * one case extractMLLPMessages holds back.
   * @param buffered Bytes received so far that have not been consumed
   */
  endsAtFrameSeparator(buffered: string): boolean {
    return buffered.endsWith('\x1C');
  }

  /**
   * Splits buffered MLLP bytes into complete messages.
   *
   * A block is <VT> ... <FS> <CR>. The <FS> is what marks a message complete;
   * the <VT> and trailing <CR> are tolerated when missing because some
   * analyzers omit them, and the <CR> may arrive in a later TCP chunk.
   * Bytes before a <VT> that follow an earlier block are dropped as noise.
   *
   * When the bytes end at the <FS>, the block is held back rather than
   * returned: its <CR> may be in the chunk still to come, and a block emitted
   * without it is stored as something other than what the analyzer sent. The
   * caller decides how long to wait — `awaitTerminator: false` takes the block
   * as it stands, which is what an analyzer that omits the <CR> needs.
   * @param buffered Bytes received so far that have not been consumed
   * @param awaitTerminator Hold a block whose <CR> could still arrive
   * @returns Each complete block (with its own framing bytes) and the unconsumed tail
   */
  extractMLLPMessages(buffered: string, awaitTerminator = false): { messages: string[]; remainder: string } {
    const VT = '\x0B';
    const FS = '\x1C';
    const messages: string[] = [];
    let buffer = buffered.replace(/^[\r\n]+/, '');

    for (;;) {
      const fsIndex = buffer.indexOf(FS);
      if (fsIndex === -1) {
        break;
      }

      // Nothing after the <FS> yet: the <CR> may be in the next chunk.
      if (awaitTerminator && fsIndex === buffer.length - 1) {
        break;
      }

      let block = buffer.slice(0, fsIndex + 1);
      const vtIndex = block.indexOf(VT);
      if (vtIndex > 0) {
        block = block.slice(vtIndex);
      }

      let end = fsIndex + 1;
      if (buffer.charAt(end) === '\r') {
        end++;
        block += '\r';
      }

      messages.push(block);
      buffer = buffer.slice(end).replace(/^[\r\n]+/, '');
    }

    return { messages, remainder: buffer };
  }

  /**
   * Processes HL7 raw text by cleaning control characters
   * @param rawText Raw HL7 text to process
   * @returns Cleaned HL7 text
   */
  cleanHL7RawText(rawText: string): string {
    // Remove specific control characters
    let cleaned = rawText.replace(/[\x0b\x1c]/g, '');
    cleaned = cleaned.replace(/<SB>|<EB>/g, '');

    // Trim white space
    cleaned = cleaned.trim();
    // Normalize all line breaks to CR
    cleaned = cleaned.replace(/[\r\n\x0B\x0C\u0085\u2028\u2029]+/gm, '\r');

    return cleaned;
  }
}
