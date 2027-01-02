import { Injectable } from '@angular/core';
import { DatabaseService } from './database.service';
import { InstrumentConnectionStack } from '../interfaces/instrument-connections.interface';
import { RawMachineData } from '../interfaces/raw-machine-data.interface';
import { UtilitiesService } from './utilities.service';
import { TcpConnectionService } from './tcp-connection.service';
import { HL7HelperService, HL7Specimen } from './hl7-helper.service';
import { ASTMFrameToken, ASTMHelperService, ASTMProcessingResult } from './astm-helper.service';
import { ElectronStoreService } from './electron-store.service';
import { controlTypeOf } from '../../../shared/control-type';
import { applyResultRules, effectiveResultRules, ResultRule } from '../../../shared/result-rules';
import { receivedText } from '../../../shared/received-text';
import { instrumentNamed } from '../../../shared/instrument-name';
import { BehaviorSubject, Observable, Subject, Subscription } from 'rxjs';
import { COMMUNICATION_PROTOCOL, LIMS_SYNC_STATUS } from '../constants/domain.constants';
import { v4 as uuidv4 } from 'uuid';
import { statusAsSent } from '../../../shared/result-status';

/** Counts of what saving the results of a reprocessed transmission did. */
export interface ResultSaveStats {
  /** Stored as a new result */
  saved: number;
  /** Already stored exactly as read, so not stored again */
  unchanged: number;
}

export interface ResultSaveOptions {
  /** The stored transmission the results were read from */
  transmissionId?: string;
  /**
   * Store a result only when it differs from every result already stored
   * for the sample and test. Used when reprocessing: a result read the same
   * way twice is the same result, and storing it again would send it to the
   * LIS again.
   */
  skipIdentical?: boolean;
  /** The instrument name the transmission was stored under. Settings can write it differently now. */
  storedUnder?: string;
  stats?: ResultSaveStats;
  /**
   * Counts the specimens in the data that could not be read. Reprocessing
   * reads it: a transmission with one is not fully reprocessed, whatever
   * else it yielded.
   */
  unreadable?: { count: number };
}


@Injectable({
  providedIn: 'root'
})

export class InstrumentInterfaceService {
  static readonly MAX_INCOMPLETE_HL7_BYTES = 32 * 1024 * 1024;
  static readonly HL7_BUFFER_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
  // How long a block that is complete but for its <CR> waits for it. The rest
  // of a segment arrives in a fraction of this; an analyzer that never sends a
  // <CR> gives up this much before its result is taken as it stands.
  static readonly MLLP_TERMINATOR_GRACE_MS = 50;
  // An instrument set to ASTM keeps offering its session to an HL7 port every
  // few seconds. Reporting each attempt would bury the log, so the mismatch is
  // reported at most this often per instrument.
  static readonly PROTOCOL_MISMATCH_REPORT_INTERVAL_MS = 10 * 60 * 1000;

  // WHY: TCP chunks from different analyzers can arrive concurrently. A shared
  // buffer can merge two patients' messages, so each configured instrument owns
  // its incomplete HL7 transmission until the frame separator arrives.
  private readonly hl7ReceiveBuffers = new Map<string, string>();
  private readonly hl7BufferExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // A block that is complete but for its <CR>, with the timer waiting for it
  // and the work to take the block as it stands
  private readonly lastHL7Answer = new WeakMap<object, Promise<void>>();
  private readonly hl7PendingTerminator = new Map<string, { timer: ReturnType<typeof setTimeout>; flush: () => void }>();
  // Received ASTM data that waits while a message before it is being saved
  private readonly astmWork = new Map<string, (() => void | Promise<void>)[]>();
  /** Raw copies and results being written now. See hasUnsavedData(). */
  private savesInProgress = 0;
  private readonly connectedInstruments = new Map<string, BehaviorSubject<boolean>>();
  private readonly connectionStatusSubscriptions = new Map<string, Subscription>();
  private readonly lastProtocolMismatchReport = new Map<string, number>();
  private readonly resultSavedSubject = new Subject<{ sampleResult: any; instrumentId: string }>();
  public readonly resultSaved$ = this.resultSavedSubject.asObservable();

  constructor(public dbService: DatabaseService,
    public tcpService: TcpConnectionService,
    public utilitiesService: UtilitiesService,
    private readonly hl7Helper: HL7HelperService,
    private readonly astmHelper: ASTMHelperService,
    private readonly electronStoreService?: ElectronStoreService
  ) {
  }

  /**
   * The laboratory's result rules for an instrument, read from its settings
   * when the result is stored, so a change applies to the next result without
   * reconnecting, live or reprocessed.
   */
  private resultRulesFor(instrumentConnectionData: InstrumentConnectionStack): ResultRule[] {
    if (instrumentConnectionData.resultRules !== undefined) {
      return effectiveResultRules({ resultRules: instrumentConnectionData.resultRules }, instrumentConnectionData.connectionProtocol);
    }
    const instruments = this.electronStoreService?.get?.('instrumentsConfig');
    return effectiveResultRules(instrumentNamed(instrumentConnectionData.instrumentId, instruments), instrumentConnectionData.connectionProtocol);
  }


  /** The names of controls from the settings of an instrument. Read when a result is saved, like its result rules. */
  private controlNamesOf(instrumentConnectionData: InstrumentConnectionStack): string | null | undefined {
    return instrumentConnectionData.controlNames
      ?? instrumentNamed(instrumentConnectionData.instrumentId, this.electronStoreService?.get?.('instrumentsConfig'))?.controlNames;
  }

  // Method used to connect to the Testing Machine
  connect(instrument: any) {
    if (instrument?.connectionParams) {
      this.clearInstrumentReceiveState(instrument.connectionParams.instrumentId);
      // Bind 'this' explicitly to handleTCPResponse
      const boundHandleTCPResponse = this.handleTCPResponse.bind(this);
      this.tcpService.connect(instrument.connectionParams, boundHandleTCPResponse);

      // Update instrument status based on TCP connection status
      this.connectionStatusSubscriptions.get(instrument.connectionParams.instrumentId)?.unsubscribe();
      const statusObservable = this.tcpService.getStatusObservable(instrument.connectionParams);
      if (statusObservable) {
        this.connectionStatusSubscriptions.set(instrument.connectionParams.instrumentId, statusObservable.subscribe(status => {
          this.updateInstrumentStatus(instrument.connectionParams.instrumentId, status);
        }));
      }
    }
  }

  reconnect(instrument: any) {
    if (instrument?.connectionParams) {
      this.clearInstrumentReceiveState(instrument.connectionParams.instrumentId);
      // Bind 'this' explicitly to handleTCPResponse
      const boundHandleTCPResponse = this.handleTCPResponse.bind(this);
      this.tcpService.reconnect(instrument.connectionParams, boundHandleTCPResponse);

      // Update instrument status based on TCP connection status
      this.connectionStatusSubscriptions.get(instrument.connectionParams.instrumentId)?.unsubscribe();
      const statusObservable = this.tcpService.getStatusObservable(instrument.connectionParams);
      if (statusObservable) {
        this.connectionStatusSubscriptions.set(instrument.connectionParams.instrumentId, statusObservable.subscribe(status => {
          this.updateInstrumentStatus(instrument.connectionParams.instrumentId, status);
        }));
      }
    }
  }

  disconnect(instrument: any) {
    if (instrument?.connectionParams?.host && instrument.connectionParams.port) {
      this.clearInstrumentReceiveState(instrument.connectionParams.instrumentId);
      this.connectionStatusSubscriptions.get(instrument.connectionParams.instrumentId)?.unsubscribe();
      this.connectionStatusSubscriptions.delete(instrument.connectionParams.instrumentId);
      this.tcpService.disconnect(instrument.connectionParams);
      this.updateInstrumentStatus(instrument.connectionParams.instrumentId, false);
    }
  }

  private endHL7Stream(instrumentId: string): void {
    // A block waiting only for its <CR> is a result the analyzer finished
    // sending. Connecting, reconnecting or disconnecting must not be what
    // loses it, so it is taken before the state it sits in is cleared.
    this.flushPendingTerminator(instrumentId);
    this.clearHL7Buffer(instrumentId);
  }

  private clearInstrumentReceiveState(instrumentId: string): void {
    this.endHL7Stream(instrumentId);
    if (this.astmWork.has(instrumentId)) {
      // Complete messages that wait behind a save are saved first
      this.astmHelper.dropPartialFrame(instrumentId);
      this.inASTMOrder(instrumentId, () => this.astmHelper.closeSession(instrumentId));
    } else {
      this.astmHelper.clearInstrumentBuffer(instrumentId);
    }
  }

  // Method used to get connection status for an instrument
  getInstrumentStatus(instrumentId: string): Observable<boolean> {
    if (!this.connectedInstruments.has(instrumentId)) {
      this.connectedInstruments.set(instrumentId, new BehaviorSubject<boolean>(false));
    }
    return this.connectedInstruments.get(instrumentId).asObservable();
  }

  // Method used to update connection status for an instrument
  private updateInstrumentStatus(instrumentId: string, isConnected: boolean): void {
    if (!this.connectedInstruments.has(instrumentId)) {
      this.connectedInstruments.set(instrumentId, new BehaviorSubject<boolean>(false));
    }
    this.connectedInstruments.get(instrumentId).next(isConnected);
  }

  // HL7 processing methods

  /**
   * Reads and saves one HL7 message, then answers the instrument. Live and
   * reprocessed messages both come through here, so a stored message is read
   * exactly as it was received.
   *
   * WHY: an instrument that is told a result is received does not send it
   * again, so the answer has to wait until the result is saved.
   * @param rawSaved whether the message itself is saved. It decides the answer
   * when a result could not be read, because the message is then the only copy.
   */
  async processHL7Message(
    instrumentConnectionData: InstrumentConnectionStack,
    rawHl7Text: string,
    options: ResultSaveOptions = {},
    rawSaved: Promise<boolean> = Promise.resolve(true)
  ): Promise<boolean[]> {
    const answer = this.hl7AnswerTo(instrumentConnectionData, rawHl7Text);
    const unreadable = options.unreadable ?? { count: 0 };
    const results = this.readHL7Results(instrumentConnectionData, rawHl7Text, true, unreadable);
    const saving = Promise.all([this.saveHL7Results(results, instrumentConnectionData, options), rawSaved]);

    // Messages are answered in the order they arrived, however long each save takes
    const socket = instrumentConnectionData.connectionSocket;
    const answered = Promise.all([saving, socket && this.lastHL7Answer.get(socket)]).then(([[saved, messageSaved]]) => {
      const allRead = results.length > 0 && unreadable.count === 0;
      answer(saved.every(Boolean) && (messageSaved || allRead));
    });
    if (socket) {
      this.lastHL7Answer.set(socket, answered.catch(() => undefined));
    }
    await answered;
    const [saved] = await saving;
    return saved;
  }

  /**
   * The results in one HL7 message, read and not saved or acknowledged.
   * @param report false to read quietly: nothing logged or counted as a
   * failure, for looking at a stored message rather than receiving one
   * @param unreadable counts the specimens that could not be read
   */
  readHL7Results(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string, report = true, unreadable?: { count: number }): any[] {
    switch (instrumentConnectionData.machineType) {
      case 'abbott-alinity-m':
        return this.readHL7Alinity(instrumentConnectionData, rawHl7Text, report, unreadable);
      case 'roche-cobas-6800':
      case 'roche-cobas-8800':
        return this.readHL7Roche68008800(instrumentConnectionData, rawHl7Text, report, unreadable);
      default:
        // The cobas 5800 is read as any other HL7 analyzer.
        return this.readHL7Generic(instrumentConnectionData, rawHl7Text, report, unreadable);
    }
  }

  /**
   * Saves the results of a message. A message that is not accepted leaves
   * nothing behind, so sending it again stores each result once.
   */
  private async saveHL7Results(results: any[], instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): Promise<boolean[]> {
    // Reprocessing compares each result with the stored ones
    if (options.skipIdentical || results.length === 0) {
      return this.saveResults(results, instrumentConnectionData, options);
    }
    const error = await this.saveTogether(results, instrumentConnectionData, options);
    if (error) {
      results.forEach(result => this.reportNotSaved(error, result, instrumentConnectionData));
    }
    return results.map(() => !error);
  }

  /**
   * Saves results all together or not at all.
   * @returns the error when they are not saved, or null
   */
  private saveTogether(results: any[], instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): Promise<any> {
    const records = results.map(result => this.resultRecord(result, instrumentConnectionData, options));
    return this.trackSave(new Promise<any>(resolve => {
      this.dbService.recordTestResultsTogether(records, () => {
        records.forEach((record, index) => this.reportSaved(record, results[index], instrumentConnectionData, options));
        resolve(null);
      }, (error: any) => resolve(error ?? new Error('Unknown database error')));
    }));
  }

  /** Reads what the answer to a message needs, and returns the function that sends it. */
  private hl7AnswerTo(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string): (saved: boolean) => void {
    const message = this.hl7Helper.createHL7Message(rawHl7Text.trim());
    const msgID = message.get('MSH.10')?.toString() ?? '';
    const characterSet = message.get('MSH.18')?.toString() ?? 'UNICODE UTF-8';
    const messageProfileIdentifier = message.get('MSH.21')?.toString() ?? '';
    const hl7Version = message.get('MSH.12')?.toString() ?? '2.5.1';
    // Only a result is answered with its own event, a query such as QRY^R02 is not
    const isResult = ['ORU', 'OUL'].includes(message.get('MSH.9.1')?.toString());
    const event = isResult ? message.get('MSH.9.2')?.toString() : undefined;
    // The answer goes to the connection that the message came through, also if
    // the instrument has opened another one since.
    const receivedThrough = { instrumentId: instrumentConnectionData.instrumentId, connectionSocket: instrumentConnectionData.connectionSocket };

    return saved => {
      if (!saved) {
        this.utilitiesService.logger('error', 'Could not save the HL7 message. Send it again from the instrument: ' + msgID, instrumentConnectionData.instrumentId);
      }
      this.hl7Helper.sendHL7ACK(receivedThrough, msgID, characterSet, messageProfileIdentifier, hl7Version, saved ? 'AA' : 'AR', event);
    };
  }

  /**
   * Each specimen of each message in the text, with the segments it was read
   * from. A message that cannot be parsed, or that has a result and no
   * specimen, is reported and the others are still read.
   */
  private hl7SpecimensIn(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string, report: boolean, unreadable?: { count: number }): HL7Specimen[] {
    const specimens: HL7Specimen[] = [];
    for (let rawText of rawHl7Text.split('MSH|')) {
      if (rawText.trim() === '') { continue; }

      rawText = 'MSH|' + rawText.trim();
      try {
        const message = this.hl7Helper.createHL7Message(rawText);

        if (!this.hl7Helper.isValidHL7Message(message)) {
          if (this.hl7Helper.hasResult(message)) {
            if (unreadable) {
              unreadable.count++;
            }
            this.reportUnreadableSpecimen(instrumentConnectionData, 'HL7 message ' + (message.get('MSH.10')?.toString() ?? '')
              + ' has a result, but no SPM segment with the sample ID. No result is stored from this message.', report);
          }
          continue;
        }
        specimens.push(...this.hl7Helper.hl7Specimens(rawText, message));
      } catch (error) {
        if (report) {
          this.utilitiesService.logger('error', 'Failed to parse HL7 message: ' + error, instrumentConnectionData.instrumentId);
          this.recordProcessingFailure('hl7_parse_failed', instrumentConnectionData);
        }
      }
    }
    return specimens;
  }

  /**
   * Reads each specimen with `read`. A specimen that cannot be read, or has
   * no result, is reported, counted in `unreadable` and skipped, so it does
   * not take the results of the other specimens in the message with it.
   */
  private readEachSpecimen(
    instrumentConnectionData: InstrumentConnectionStack,
    rawHl7Text: string,
    report: boolean,
    read: (specimen: HL7Specimen) => any,
    unreadable?: { count: number }
  ): any[] {
    const results: any[] = [];
    for (const specimen of this.hl7SpecimensIn(instrumentConnectionData, rawHl7Text, report, unreadable)) {
      try {
        const result = read(specimen);
        if (result) {
          results.push(result);
        } else if (unreadable) {
          // The reader found no result in the specimen, and has said so.
          unreadable.count++;
        }
      } catch (error) {
        if (unreadable) {
          unreadable.count++;
        }
        this.reportUnreadableSpecimen(instrumentConnectionData, 'Failed to read an HL7 specimen: ' + error, report);
      }
    }
    return results;
  }

  private reportUnreadableSpecimen(instrumentConnectionData: InstrumentConnectionStack, message: string, report: boolean): void {
    if (!report) {
      return;
    }
    this.utilitiesService.logger('error', message, instrumentConnectionData.instrumentId);
    this.recordProcessingFailure('result_parsing_failed', instrumentConnectionData);
  }

  /** The fields every HL7 reader fills the same way from the OBX it chose. */
  private hl7SampleResult(
    instrumentConnectionData: InstrumentConnectionStack,
    specimen: { spm: any; obx: any[]; message: any; text: string },
    singleObx: any,
    ids: { order_id: string; test_id: string },
    resultStatusType: string
  ): any {
    const sampleResult: any = {
      raw_text: specimen.text,
      order_id: ids.order_id,
      test_id: ids.test_id,
      test_type: this.hl7Helper.extractHL7TestType(specimen.message, singleObx)
    };

    const resultData = this.hl7Helper.processHL7ResultValue(singleObx, resultStatusType);
    sampleResult.results = resultData.results;
    sampleResult.test_unit = resultData.test_unit;
    sampleResult.notes = resultData.notes;

    sampleResult.tested_by = this.hl7Helper.extractHL7TesterInfo(singleObx, specimen.obx, specimen.message);

    sampleResult.result_status = 1;
    // WHY: result_status says final on every HL7 result. The letter the
    // analyzer sent is what says whether it was final.
    sampleResult.result_status_as_sent = statusAsSent(singleObx.get('OBX.11')?.toString());
    sampleResult.lims_sync_status = LIMS_SYNC_STATUS.PENDING;

    const dateTimeFields = this.hl7Helper.extractHL7DateTimeFields(singleObx);
    sampleResult.analysed_date_time = dateTimeFields.analysed_date_time;
    sampleResult.authorised_date_time = dateTimeFields.authorised_date_time;
    sampleResult.result_accepted_date_time = dateTimeFields.result_accepted_date_time;

    sampleResult.test_location = instrumentConnectionData.labName;
    sampleResult.machine_used = instrumentConnectionData.instrumentId;
    return sampleResult;
  }

  private readHL7Alinity(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string, report = true, unreadable?: { count: number }): any[] {
    return this.readEachSpecimen(instrumentConnectionData, rawHl7Text, report, specimen => {
      if (specimen.listed) {
        this.reportUnreadableSpecimen(instrumentConnectionData, 'The message lists its samples apart from the results. No result is stored for this sample.', report);
        return null;
      }

      // For Alinity, the first OBX of each SPM is its result
      const singleObx = specimen.obx[0];
      if (!singleObx) {
        this.reportUnreadableSpecimen(instrumentConnectionData, 'No valid OBX segment found for sample in Alinity data', report);
        return null;
      }

      // Alinity sends the sample ID in SPM.3
      const ids = this.hl7Helper.extractHL7OrderAndTestIDs(specimen.spm, specimen.message, 3);
      return this.hl7SampleResult(
        instrumentConnectionData, specimen, singleObx, ids, this.hl7Helper.getHL7ResultStatusType(singleObx)
      );
    }, unreadable);
  }

  private readHL7Generic(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string, report = true, unreadable?: { count: number }): any[] {
    return this.readEachSpecimen(instrumentConnectionData, rawHl7Text, report, specimen => {
      let sampleNumber = specimen.spm.get(1).toInteger();
      if (Number.isNaN(sampleNumber)) {
        sampleNumber = 1;
      }

      // In a specimen's own group its first result is its result; the
      // sample number only indexes results across a whole message.
      const singleObx = this.hl7Helper.findAppropriateHL7OBXSegment(specimen.obx, specimen.grouped ? 1 : sampleNumber);
      if (!singleObx) {
        this.reportUnreadableSpecimen(instrumentConnectionData, 'No valid OBX segment found for sample ' + sampleNumber, report);
        return null;
      }

      const ids = this.hl7Helper.extractHL7OrderAndTestIDs(specimen.spm, specimen.message);
      return this.hl7SampleResult(
        instrumentConnectionData, specimen, singleObx, ids, this.hl7Helper.getHL7ResultStatusType(singleObx)
      );
    }, unreadable);
  }

  private readHL7Roche68008800(instrumentConnectionData: InstrumentConnectionStack, rawHl7Text: string, report = true, unreadable?: { count: number }): any[] {
    return this.readEachSpecimen(instrumentConnectionData, rawHl7Text, report, specimen => {
      if (specimen.listed) {
        this.reportUnreadableSpecimen(instrumentConnectionData, 'The message lists its samples apart from the results. No result is stored for this sample.', report);
        return null;
      }

      const obxArray = specimen.obx;
      let singleObx = null;

      // The result is the OBX with OBX.4 = "1/2"
      obxArray.forEach(function (obx: any) {
        if (obx.get('OBX.4')?.toString() === '1/2') {
          singleObx = obx;
          if ((obx.get('OBX.5.1')?.toString() ?? '') === 'Titer') {
            singleObx = obxArray[0];
          }
        }
      });

      // If no OBX segment with "1/2", fall back to first OBX
      if (!singleObx && obxArray.length > 0) {
        singleObx = obxArray[0];
      }

      if (!singleObx) {
        this.reportUnreadableSpecimen(instrumentConnectionData, 'No valid OBX segment found for Roche 6800/8800', report);
        return null;
      }

      const ids = this.hl7Helper.extractHL7OrderAndTestIDs(specimen.spm, specimen.message);
      return this.hl7SampleResult(
        instrumentConnectionData, specimen, singleObx, ids, this.hl7Helper.getHL7ResultStatusType(singleObx)
      );
    }, unreadable);
  }

  private saveResults(sampleResults: any[], instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): Promise<boolean[]> {
    if (options.skipIdentical) {
      return this.saveCheckedResults(sampleResults, instrumentConnectionData, options);
    }
    return Promise.all(sampleResults.map(sampleResult => this.saveResult(sampleResult, instrumentConnectionData, options)));
  }

  /**
   * @param instrumentConnectionData a copy, so that data is answered through
   * the connection it came from, also after the instrument connects again
   */
  private receiveASTM(astmProtocolType: string, instrumentConnectionData: InstrumentConnectionStack, data: Buffer) {
    instrumentConnectionData.transmissionStatusSubject.next(true);
    const astmText = this.utilitiesService.hex2ascii(data.toString('hex'));

    if (astmProtocolType !== COMMUNICATION_PROTOCOL.ASTM_CHECKSUM) {
      // Without checksums there is nothing to verify, but a read can still
      // carry several frames and the ENQ, EOT or NAK around them (a whole
      // session in one read is common on a fast link). Each frame and each
      // control byte is handled as if it had arrived on its own, so a
      // session is completed at its EOT and every message keeps its own
      // stored raw text, however the bytes were split.
      for (const piece of astmText.split(/([\x04\x05\x15])|(?=\x02)/)) {
        if (!piece) {
          continue;
        }
        if (piece === '\x05') {
          // ENQ opens a session: acknowledge it, as in checksum mode, but it
          // is not part of the transmission. Buffering it made an empty
          // session look like one that carried data.
          this.inASTMOrder(instrumentConnectionData.instrumentId, () => this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK'));
          continue;
        }
        this.inASTMOrder(instrumentConnectionData.instrumentId, () => this.handleASTMChunk(astmProtocolType, instrumentConnectionData, piece));
      }
      return;
    }

    // With checksums, act on whole frames. A frame whose checksum does not
    // match is NAKed so the instrument retransmits it (E1381 section 6.3).
    const tokens = this.astmHelper.assembleASTMFrames(instrumentConnectionData, astmText);
    for (const token of tokens) {
      this.inASTMOrder(instrumentConnectionData.instrumentId, () => this.handleASTMToken(astmProtocolType, instrumentConnectionData, token));
    }
  }

  /**
   * Does the work for received data in the order it arrived. While a message
   * is being saved, what follows it waits, and so do the answers.
   */
  private inASTMOrder(instrumentId: string, work: () => void | Promise<void>): void {
    const waiting = this.astmWork.get(instrumentId);
    if (waiting) {
      waiting.push(work);
      return;
    }
    const queue = [work];
    this.astmWork.set(instrumentId, queue);
    const next = (): void => {
      while (queue.length > 0) {
        try {
          const saving = queue.shift()();
          if (saving) {
            void saving.catch(error => this.reportASTMError(error, instrumentId)).then(next);
            return;
          }
        } catch (error) {
          this.reportASTMError(error, instrumentId);
        }
      }
      this.astmWork.delete(instrumentId);
    };
    next();
  }

  private reportASTMError(error: unknown, instrumentId: string): void {
    this.utilitiesService.logger('error', 'Failed to process ASTM data: ' + ((error as Error)?.message ?? 'unknown error'), instrumentId);
  }

  private handleASTMToken(astmProtocolType: string, instrumentConnectionData: InstrumentConnectionStack, token: ASTMFrameToken): void | Promise<void> {
    if (token.kind === 'control' && (token.text === '\x05' || token.text === '\x06')) {
      // ENQ opens a session and ACK answers our own frames: acknowledge,
      // but neither belongs in the stored transmission.
      if (token.text === '\x05') {
        this.astmHelper.resetInboundFrameSequence(instrumentConnectionData.instrumentId);
      }
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
      return;
    }
    if (token.kind === 'trailer') {
      // Framing bytes that arrived after their frame: kept with the stored
      // transmission, not acknowledged and not parsed.
      this.astmHelper.appendFrameTrailer(instrumentConnectionData.instrumentId, token.text);
      return;
    }
    if (token.kind === 'frame' && !token.valid) {
      this.astmHelper.sendNAK(
        instrumentConnectionData,
        `ASTM checksum mismatch (expected ${token.expected}, received ${token.received}). Sending NAK`
      );
      this.recordProcessingFailure('checksum_mismatch', instrumentConnectionData);
      return;
    }
    // A frame the instrument sends again because our ACK did not reach it
    // is answered, but must not be added to the transmission twice.
    if (token.kind === 'frame' && this.astmHelper.isRepeatedFrame(instrumentConnectionData.instrumentId, token.text)) {
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
      this.utilitiesService.logger('warn', 'Ignored a repeated ASTM frame', instrumentConnectionData.instrumentId);
      return;
    }
    return this.handleASTMChunk(astmProtocolType, instrumentConnectionData, token.text);
  }

  private handleASTMChunk(astmProtocolType: string, instrumentConnectionData: InstrumentConnectionStack, astmText: string): void | Promise<void> {

    // Inspect the chunk so we know how to handle it
    const processedInfo = this.astmHelper.processASTMText(astmText);

    if (processedInfo.isNAK) {
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
      this.utilitiesService.logger('error', 'NAK Received', instrumentConnectionData.instrumentId);
      this.recordProcessingFailure('instrument_nak', instrumentConnectionData);
      return;
    }

    if (processedInfo.isEOT) {
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
    }

    // Append payload or finalise the transmission via the helper
    const parsingResult = this.astmHelper.appendASTMChunk(instrumentConnectionData, astmText, astmProtocolType, processedInfo);

    if (parsingResult.discarded) {
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
      return;
    }

    if (!parsingResult.completed) {
      this.utilitiesService.logger('info', astmProtocolType.toUpperCase() + ' | Receiving....' + astmText, instrumentConnectionData.instrumentId);
      const message = this.astmHelper.completeMessage(instrumentConnectionData, astmProtocolType);
      if (!message) {
        this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
        return;
      }
      return this.saveThenAnswerASTM(astmProtocolType, instrumentConnectionData, message);
    }

    if (!parsingResult.rawData) {
      // Its message is saved already, or it had none: Abbott m2000 opens and
      // closes empty sessions between runs
      instrumentConnectionData.transmissionStatusSubject.next(false);
      this.utilitiesService.logger('info', 'ASTM session closed', instrumentConnectionData.instrumentId);
      if (parsingResult.sessionWithoutResults) {
        this.reportNoASTMResults(instrumentConnectionData);
      }
      return;
    }
    instrumentConnectionData.transmissionStatusSubject.next(false);
    this.utilitiesService.logger('info', 'Received EOT. ASTM payload length: ' + parsingResult.rawData.length, instrumentConnectionData.instrumentId);
    if (!parsingResult.sampleResults?.length && !parsingResult.hl7Messages) {
      this.reportNoASTMResults(instrumentConnectionData);
    }
    return this.saveASTMTransmission(astmProtocolType, instrumentConnectionData, parsingResult, false).then(() => undefined);
  }

  /** Reported for a session, not for each message: Abbott m2000 sends messages without an order between results. */
  private reportNoASTMResults(instrumentConnectionData: InstrumentConnectionStack): void {
    this.utilitiesService.logger('warn', 'No ASTM results extracted from transmission', instrumentConnectionData.instrumentId);
    this.recordProcessingFailure('no_results_extracted', instrumentConnectionData);
  }

  /**
   * Saves a complete message and then acknowledges its last frame. If it could
   * not be saved, the instrument is asked to send that frame again.
   */
  private async saveThenAnswerASTM(
    astmProtocolType: string,
    instrumentConnectionData: InstrumentConnectionStack,
    message: ASTMProcessingResult
  ): Promise<void> {
    const instrumentId = instrumentConnectionData.instrumentId;
    if (await this.saveASTMTransmission(astmProtocolType, instrumentConnectionData, message, true)) {
      this.astmHelper.messageSaved(instrumentId, message);
      // More of the session can be waiting, and a restart must wait for it
      if (!this.astmWork.get(instrumentId)?.length) {
        instrumentConnectionData.transmissionStatusSubject.next(false);
      }
      this.astmHelper.sendACK(instrumentConnectionData, 'Sending ACK');
    } else {
      this.astmHelper.messageRefused(instrumentId);
      this.astmHelper.sendNAK(instrumentConnectionData, 'Could not save the ASTM message. Asked the instrument to send it again');
    }
  }

  /**
   * Stores a transmission and its results.
   * @param canAskAgain whether the instrument can still be asked to send it again
   * @returns false when nothing is saved, so that sending it again stores
   * nothing twice
   */
  private async saveASTMTransmission(
    astmProtocolType: string,
    instrumentConnectionData: InstrumentConnectionStack,
    parsingResult: ASTMProcessingResult,
    canAskAgain: boolean
  ): Promise<boolean> {
    this.utilitiesService.logger('info', 'Processing ' + astmProtocolType, instrumentConnectionData.instrumentId);

    const transmissionId = uuidv4();
    const rawData: RawMachineData = {
      data: parsingResult.rawData,
      machine: instrumentConnectionData.instrumentId,
      instrument_id: instrumentConnectionData.instrumentId,
      transmission_id: transmissionId
    };
    const rawSaved = new Promise<boolean>(resolve => {
      this.recordRawDataTracked(rawData, () => {
        this.utilitiesService.logger('success', 'Successfully saved raw ASTM data', instrumentConnectionData.instrumentId);
        resolve(true);
      }, (err: any) => {
        this.utilitiesService.logger('error', 'Failed to save raw data : ' + JSON.stringify(err), instrumentConnectionData.instrumentId);
        resolve(false);
      });
    });

    if (parsingResult.hl7Messages) {
      // Acknowledged frame by frame, so the instrument will not send these
      // again: the raw data saved above is the only copy.
      this.utilitiesService.logger(
        'error',
        `Received ${parsingResult.hl7Messages} HL7 message(s) but this instrument is set to ASTM here. ` +
        'No results were stored from them; the raw data is kept. Set the instrument and this interface to the same protocol.',
        instrumentConnectionData.instrumentId
      );
      this.recordProcessingFailure('protocol_mismatch_hl7_on_astm', instrumentConnectionData);
    }

    const sampleResults = parsingResult.sampleResults ?? [];
    for (let unreadable = 0; unreadable < (parsingResult.unreadableOrders ?? 0); unreadable++) {
      this.recordProcessingFailure('result_parsing_failed', instrumentConnectionData);
    }
    if (parsingResult.unreadableOrders) {
      this.utilitiesService.logger(
        'error',
        `${parsingResult.unreadableOrders} order(s) in the ASTM transmission could not be read; the raw data is kept`,
        instrumentConnectionData.instrumentId
      );
    }
    if (sampleResults.length === 0) {
      return rawSaved;
    }

    if (canAskAgain && parsingResult.unreadableOrders && !(await rawSaved)) {
      // The transmission is the only copy of the order that could not be read
      return false;
    }
    // A save that takes too long is reported as failed and can still succeed.
    // With the same IDs, saving again cannot store a result twice.
    sampleResults.forEach(sampleResult => { sampleResult.ingestion_id = uuidv4(); });
    const error = await this.saveTogether(this.ofInstrument(sampleResults, instrumentConnectionData), instrumentConnectionData, { transmissionId });
    const messageSaved = await rawSaved;
    if (!error) {
      return true;
    }
    if (messageSaved || !canAskAgain) {
      // The database refuses one of the results, and would each time it is
      // sent. The others are saved, and that one can be reprocessed.
      await this.saveASTMResults(sampleResults, instrumentConnectionData, { transmissionId });
      return messageSaved;
    }
    sampleResults.forEach(sampleResult => this.reportNotSaved(error, sampleResult, instrumentConnectionData));
    return false;
  }

  private receiveHL7(instrumentConnectionData: InstrumentConnectionStack, data: Buffer) {
    instrumentConnectionData.transmissionStatusSubject.next(true);
    this.utilitiesService.logger('info', 'Receiving HL7 data', instrumentConnectionData.instrumentId);
    const receivedBytes = this.utilitiesService.hex2ascii(data.toString('hex'));
    const bufferKey = instrumentConnectionData.instrumentId;

    // ENQ, EOT and STX-framed frames are an instrument speaking ASTM; none of
    // those bytes can occur in HL7. They are taken out and not answered:
    // without our ACK the instrument keeps its results and sends them again
    // once the protocols agree. Only they are taken out, because TCP can
    // deliver them in the same read as a complete HL7 message, which is
    // still read as usual.
    const hl7Text = this.withoutASTMTraffic(receivedBytes);
    if (hl7Text !== receivedBytes) {
      this.reportProtocolMismatch(
        instrumentConnectionData,
        'protocol_mismatch_astm_on_hl7',
        'Received ASTM but this instrument is set to HL7 here. Nothing was acknowledged, so the instrument keeps its results. ' +
        'Set the instrument and this interface to the same protocol.'
      );
      if (!hl7Text) {
        instrumentConnectionData.transmissionStatusSubject.next(false);
        return;
      }
    }
    const bufferedData = (this.hl7ReceiveBuffers.get(bufferKey) ?? '') + hl7Text;

    const bufferedBytes = Buffer.byteLength(bufferedData, 'utf8');
    if (bufferedBytes > InstrumentInterfaceService.MAX_INCOMPLETE_HL7_BYTES) {
      this.clearHL7Buffer(bufferKey);
      instrumentConnectionData.transmissionStatusSubject.next(false);
      this.utilitiesService.logger(
        'warn',
        `Discarded incomplete HL7 transmission after ${bufferedBytes} bytes`,
        instrumentConnectionData.instrumentId
      );
      this.recordProcessingFailure('incomplete_transmission_too_large', instrumentConnectionData);
      return;
    }

    this.utilitiesService.logger('info', receivedText(hl7Text), instrumentConnectionData.instrumentId);

    // MLLP wraps each message as <VT>...<FS><CR>. One chunk may hold several
    // messages, or the tail of one, so take every complete block and keep
    // whatever follows the last <FS> for the next chunk. A block whose <CR>
    // has not arrived waits briefly for it rather than being stored short.
    const { messages, remainder } = this.hl7Helper.extractMLLPMessages(bufferedData, true);
    this.clearHL7TerminatorTimer(bufferKey);

    if (remainder) {
      this.hl7ReceiveBuffers.set(bufferKey, remainder);
      if (this.hl7Helper.endsAtFrameSeparator(remainder)) {
        this.scheduleMLLPTerminatorFlush(instrumentConnectionData);
      } else {
        this.scheduleHL7BufferExpiry(instrumentConnectionData);
      }
    } else {
      // Every received byte belongs to a complete block. Clear before parsing
      // so a parser exception cannot contaminate the next transmission.
      this.clearHL7Buffer(bufferKey);
    }

    this.deliverHL7Messages(instrumentConnectionData, messages);
  }

  /**
   * Stores and parses complete MLLP blocks, in the order they arrived.
   */
  private deliverHL7Messages(instrumentConnectionData: InstrumentConnectionStack, messages: string[]) {

    if (messages.length === 0) {
      return;
    }

    instrumentConnectionData.transmissionStatusSubject.next(false);
    this.utilitiesService.logger('info', 'Received File Separator Character. Ready to process HL7 data', instrumentConnectionData.instrumentId);

    // Valid UTF-8 is written to the database as the same bytes that arrived
    for (const message of messages.map(receivedText)) {
      const transmissionId = uuidv4();
      const rawData: RawMachineData = {
        data: message,
        machine: instrumentConnectionData.instrumentId,
        instrument_id: instrumentConnectionData.instrumentId,
        transmission_id: transmissionId
      };
      const rawSaved = new Promise<boolean>(resolve => {
        this.recordRawDataTracked(rawData, () => {
          this.utilitiesService.logger('success', 'Successfully saved raw HL7 data', instrumentConnectionData.instrumentId);
          resolve(true);
        }, (err: any) => {
          this.utilitiesService.logger('error', 'Failed to save raw data ' + JSON.stringify(err), instrumentConnectionData.instrumentId);
          resolve(false);
        });
      });

      const completeMessage = this.hl7Helper.unwrapMLLPBlock(message);

      // A block that is not HL7 must not take the socket handler down with it.
      // It is not answered.
      this.processHL7Message(instrumentConnectionData, completeMessage, { transmissionId }, rawSaved).catch(error => {
        this.utilitiesService.logger('error', 'Failed to parse HL7 message: ' + error, instrumentConnectionData.instrumentId);
        this.recordProcessingFailure('hl7_parse_failed', instrumentConnectionData);
      });
    }

    instrumentConnectionData.transmissionStatusSubject.next(false);
  }

  /**
   * Bytes that reached an HL7 port with any ASTM traffic taken out: whole
   * frames (STX, frame number, text, ETX or ETB, checksum, CR LF) and the
   * ENQ and EOT around them.
   */
  private withoutASTMTraffic(text: string): string {
    if (!/[\x02\x04\x05]/.test(text)) {
      return text;
    }
    return text
      .replace(/\x02[\s\S]*?(?:[\x03\x17][0-9A-Fa-f]{0,2}\r?\n?|$)/g, '')
      .replace(/[\x04\x05]/g, '');
  }

  /**
   * Reports that the instrument speaks a different protocol from the one set
   * here, at most once per PROTOCOL_MISMATCH_REPORT_INTERVAL_MS.
   */
  private reportProtocolMismatch(instrumentConnectionData: InstrumentConnectionStack, failureCode: string, message: string): void {
    const instrumentId = instrumentConnectionData.instrumentId;
    const now = Date.now();
    const lastReport = this.lastProtocolMismatchReport.get(instrumentId);
    if (lastReport !== undefined && now - lastReport < InstrumentInterfaceService.PROTOCOL_MISMATCH_REPORT_INTERVAL_MS) {
      return;
    }
    this.lastProtocolMismatchReport.set(instrumentId, now);
    this.utilitiesService.logger('error', message, instrumentId);
    this.recordProcessingFailure(failureCode, instrumentConnectionData);
  }

  private clearHL7Buffer(instrumentId: string): void {
    this.hl7ReceiveBuffers.delete(instrumentId);
    const expiryTimer = this.hl7BufferExpiryTimers.get(instrumentId);
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      this.hl7BufferExpiryTimers.delete(instrumentId);
    }
    this.clearHL7TerminatorTimer(instrumentId);
  }

  /**
   * Cancels the wait for a <CR> without taking the block. Used when more bytes
   * arrive: they are read again from the buffer, terminator and all.
   */
  private clearHL7TerminatorTimer(instrumentId: string): void {
    const pending = this.hl7PendingTerminator.get(instrumentId);
    if (pending) {
      clearTimeout(pending.timer);
      this.hl7PendingTerminator.delete(instrumentId);
    }
  }

  /**
   * Takes a block that was waiting for its <CR> now, rather than losing it.
   * Used when the connection goes away inside the grace period: the block is
   * complete and the analyzer has already been told nothing is wrong with it.
   */
  private flushPendingTerminator(instrumentId: string): void {
    const pending = this.hl7PendingTerminator.get(instrumentId);
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    this.hl7PendingTerminator.delete(instrumentId);
    pending.flush();
  }

  /**
   * Takes a block that is complete but for its <CR> when the <CR> does not
   * come. The block is never discarded: an analyzer that omits the terminator
   * still sent a result, and waiting for a byte it will not send would lose it.
   */
  private scheduleMLLPTerminatorFlush(instrumentConnectionData: InstrumentConnectionStack): void {
    const instrumentId = instrumentConnectionData.instrumentId;
    this.clearHL7TerminatorTimer(instrumentId);

    const flush = () => {
      const buffered = this.hl7ReceiveBuffers.get(instrumentId);
      if (!buffered) {
        return;
      }

      const { messages, remainder } = this.hl7Helper.extractMLLPMessages(buffered, false);
      if (remainder) {
        this.hl7ReceiveBuffers.set(instrumentId, remainder);
        this.scheduleHL7BufferExpiry(instrumentConnectionData);
      } else {
        this.clearHL7Buffer(instrumentId);
      }

      this.deliverHL7Messages(instrumentConnectionData, messages);
    };

    const timer = setTimeout(() => {
      this.hl7PendingTerminator.delete(instrumentId);
      flush();
    }, InstrumentInterfaceService.MLLP_TERMINATOR_GRACE_MS);

    this.hl7PendingTerminator.set(instrumentId, { timer, flush });
  }

  private scheduleHL7BufferExpiry(instrumentConnectionData: InstrumentConnectionStack): void {
    const instrumentId = instrumentConnectionData.instrumentId;
    const existingTimer = this.hl7BufferExpiryTimers.get(instrumentId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const expiryTimer = setTimeout(() => {
      const bufferedData = this.hl7ReceiveBuffers.get(instrumentId);
      this.hl7BufferExpiryTimers.delete(instrumentId);
      if (!bufferedData) {
        return;
      }

      this.hl7ReceiveBuffers.delete(instrumentId);
      instrumentConnectionData.transmissionStatusSubject.next(false);
      this.utilitiesService.logger(
        'warn',
        `Discarded inactive HL7 transmission after ${Buffer.byteLength(bufferedData, 'utf8')} bytes`,
        instrumentId
      );
      this.recordProcessingFailure('incomplete_transmission_timeout', instrumentConnectionData);
    }, InstrumentInterfaceService.HL7_BUFFER_INACTIVITY_TIMEOUT_MS);

    this.hl7BufferExpiryTimers.set(instrumentId, expiryTimer);
  }


  handleTCPResponse(connectionIdentifierKey: string, data: Buffer) {
    const instrumentConnectionData = this.tcpService.connectionStack.get(connectionIdentifierKey);
    if (!instrumentConnectionData) {
      this.utilitiesService.logger('error', `Received data for unknown connection ${connectionIdentifierKey}`, null);
      return;
    }
    const instrumentId = instrumentConnectionData.instrumentId;
    instrumentConnectionData.onReceiveEnd ??= () => {
      // Acknowledged ASTM records and queued saves survive a TCP break.
      // Only the unfinished frame belongs to this socket.
      this.endHL7Stream(instrumentId);
      this.astmHelper.dropPartialFrame(instrumentId);
    };
    // First ensure the instrument is marked as connected
    instrumentConnectionData.statusSubject.next(true);

    // Then process the data based on protocol
    if (instrumentConnectionData.connectionProtocol === COMMUNICATION_PROTOCOL.HL7) {
      this.receiveHL7({ ...instrumentConnectionData }, data);
    } else if (instrumentConnectionData.connectionProtocol === COMMUNICATION_PROTOCOL.ASTM_NON_CHECKSUM) {
      this.receiveASTM(COMMUNICATION_PROTOCOL.ASTM_NON_CHECKSUM, { ...instrumentConnectionData }, data);
    } else if (instrumentConnectionData.connectionProtocol === COMMUNICATION_PROTOCOL.ASTM_CHECKSUM) {
      this.receiveASTM(COMMUNICATION_PROTOCOL.ASTM_CHECKSUM, { ...instrumentConnectionData }, data);
    }
  }

  /**
   * True while anything received is not yet stored: a raw copy or a result
   * being written, or records waiting for the rest of a message. An
   * instrument stops counting as sending before its results are written, so a
   * restart must wait for this as well as for instruments that are sending.
   */
  hasUnsavedData(): boolean {
    return this.savesInProgress > 0 || this.hl7PendingTerminator.size > 0 || this.hl7ReceiveBuffers.size > 0
      || this.astmWork.size > 0 || this.astmHelper.hasUnsavedRecords();
  }

  private trackSave<T>(save: Promise<T>): Promise<T> {
    this.savesInProgress++;
    return save.finally(() => {
      this.savesInProgress--;
    });
  }

  /** recordRawData, counted until it answers either way. */
  private recordRawDataTracked(rawData: RawMachineData, success: (result: any) => void, failure: (err: any) => void): void {
    this.savesInProgress++;
    let settled = false;
    const settle = () => {
      if (!settled) {
        settled = true;
        this.savesInProgress--;
      }
    };
    this.dbService.recordRawData(rawData, (result: any) => {
      settle();
      success(result);
    }, (err: any) => {
      settle();
      failure(err);
    });
  }

  private saveResult(sampleResult: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions = {}): Promise<boolean> {
    return this.trackSave(this.writeResult(sampleResult, instrumentConnectionData, options));
  }

  private writeResult(sampleResult: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions = {}): Promise<boolean> {
    if (!sampleResult) {
      return Promise.resolve(this.reportMissingResult(sampleResult, instrumentConnectionData));
    }
    // A result received live is written at once, as it always was; only a
    // reprocessed one first looks at what is already stored.
    if (options.skipIdentical) {
      return this.saveCheckedResults([sampleResult], instrumentConnectionData, options).then(([saved]) => saved);
    }
    return this.recordResult(this.resultRecord(sampleResult, instrumentConnectionData, options), sampleResult, instrumentConnectionData, options);
  }

  private reportMissingResult(sampleResult: any, instrumentConnectionData: InstrumentConnectionStack): boolean {
    this.utilitiesService.logger('error', 'Failed to save result into the database : ' + JSON.stringify(sampleResult), instrumentConnectionData.instrumentId);
    this.recordProcessingFailure('result_missing', instrumentConnectionData);
    return false;
  }

  /** The row to store for a result: the instrument's rules applied, the value as sent kept beside. */
  private resultRecord(sampleResult: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): any {
    const interpreted = applyResultRules(sampleResult.results, this.resultRulesFor(instrumentConnectionData));
    return {
      ...sampleResult,
      results: interpreted.value,
      results_as_sent: sampleResult.results ?? null,
      control_type: controlTypeOf(sampleResult, instrumentConnectionData.machineType, this.controlNamesOf(instrumentConnectionData)),
      instrument_id: instrumentConnectionData.instrumentId,
      transmission_id: options.transmissionId ?? sampleResult.transmission_id ?? null,
      // These fields are filtered out of the result tables and used only to
      // describe the corresponding PII-free usage event.
      telemetry_machine_type: instrumentConnectionData.machineType,
      telemetry_protocol: instrumentConnectionData.connectionProtocol,
      telemetry_connection_mode: instrumentConnectionData.connectionMode
    };
  }

  /**
   * Saves reprocessed results, skipping each one already stored exactly as
   * read. Every result is compared with what was stored before any of them
   * is saved, and they are then saved one after another, so results of the
   * same transmission never decide each other's fate: a transmission gives
   * the same rows however its saves are timed, and as many as it gave live.
   */
  private async saveCheckedResults(sampleResults: any[], instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): Promise<boolean[]> {
    const records = sampleResults.map(sampleResult =>
      sampleResult ? this.resultRecord(sampleResult, instrumentConnectionData, options) : null
    );
    const stored = await Promise.all(records.map(record => record ? this.storedState(record, records, options.storedUnder) : null));

    const outcomes: boolean[] = [];
    for (let index = 0; index < records.length; index++) {
      const record = records[index];
      if (!record) {
        outcomes.push(this.reportMissingResult(sampleResults[index], instrumentConnectionData));
        continue;
      }
      if (stored[index].identical) {
        if (options.stats) {
          options.stats.unchanged++;
        }
        outcomes.push(true);
        continue;
      }
      if (stored[index].earlier) {
        record.repeated = 1;
      }
      outcomes.push(await this.recordResult(record, sampleResults[index], instrumentConnectionData, options));
    }

    for (let index = 0; index < records.length; index++) {
      const record = records[index];
      const isFirst = record && !record.control_type && records.findIndex(other => other && this.sameSampleAndTest(other, record)) === index;
      if (isFirst && !await this.keepLatestLast(record, instrumentConnectionData, options, records)) {
        outcomes[index] = false;
      }
    }
    return outcomes;
  }

  /**
   * Whether a result exactly like this one is stored, and whether any result
   * is stored for the same sample and test. Not knowing is no reason to lose
   * a result: when the check fails, the result is stored.
   * @param readNow every result that the transmission gives now
   */
  private async storedState(record: any, readNow: any[], storedUnder?: string): Promise<{ identical: boolean; earlier: boolean }> {
    try {
      if (await this.dbService.findIdenticalResult(record, storedUnder)) {
        // Each run of a control counts, so a later run does not replace it
        return { identical: !!record.control_type || !await this.isReplaced(record, readNow), earlier: true };
      }
      return { identical: false, earlier: await this.dbService.hasEarlierResult(record, storedUnder) };
    } catch (error) {
      console.error('Could not check for an identical stored result:', error);
      return { identical: false, earlier: false };
    }
  }

  /**
   * Whether this result is the latest one of the sample, and another value was
   * stored after it. WHY: after a wrong result rule and its correction, the LIS
   * has the wrong value as the newest one.
   */
  private async isReplaced(record: any, readNow: any[]): Promise<boolean> {
    const known = await this.dbService.latestResult(record);
    if (!known || !record.transmission_id || known.latest[0].transmission_id !== record.transmission_id) return false;
    // Correct a changed interpretation here. If another transmission was
    // stored later, keepLatestLast restores all unchanged units atomically.
    const unit = record.test_unit ?? '';
    const previous = known.latest.find(row => (row.test_unit ?? '') === unit);
    return !!previous && !readNow.some(other => other && this.sameSampleAndTest(other, record)
      && (other.test_unit ?? '') === unit && String(other.results ?? '') === String(previous.results ?? ''));
  }

  private sameSampleAndTest(one: any, other: any): boolean {
    return one.order_id === other.order_id && (one.test_type ?? '') === (other.test_type ?? '');
  }

  /**
   * Stores the latest result of the sample again if a result from another
   * transmission with another value was stored after it. The LIS then gets the
   * latest result last, also when only an older transmission is reprocessed.
   */
  private async keepLatestLast(record: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions, readNow: any[] = []): Promise<boolean> {
    try {
      const known = await this.dbService.latestResult(record);
      if (!known) return true;
      // An earlier parser may have stored an extra unit. When re-reading
      // this transmission we know exactly which units still belong to it.
      const latest = record.transmission_id && known.latest[0].transmission_id === record.transmission_id
        ? known.latest.filter(row => readNow.some(other => other && this.sameSampleAndTest(other, record)
          && (other.test_unit ?? '') === (row.test_unit ?? '')))
        : known.latest;
      if (!latest.length) return true;
      // A quantified result can have a unit while a later negative has none.
      // Check the final row as well as every unit still reported by the latest run.
      const lastUnit = known.storedLast.test_unit ?? '';
      const latestIncludesLastUnit = latest.some(row => (row.test_unit ?? '') === lastUnit);
      const allUnitsMatch = latest.every(row => {
        const last = known.lastByUnit.get(row.test_unit ?? '');
        return String(row.results ?? '') === String(last.results ?? '');
      });
      if (latestIncludesLastUnit && allUnitsMatch) return true;
      const copies = await this.dbService.copiesOf(latest);
      await new Promise((resolve, reject) => this.dbService.recordTestResultsTogether(copies, resolve, reject));
      if (options.stats) {
        options.stats.saved += copies.length;
      }
      this.utilitiesService.logger('success', 'The latest result of a sample is saved again, because an older one was saved after it.', instrumentConnectionData.instrumentId);
      this.resultSavedSubject.next({ sampleResult: copies[0], instrumentId: instrumentConnectionData.instrumentId });
      return true;
    } catch (error) {
      this.utilitiesService.logger('error', 'Failed to save the latest result of a sample again : ' + (error?.message ?? error), instrumentConnectionData.instrumentId);
      this.recordProcessingFailure('result_persistence_failed', instrumentConnectionData, record.test_type);
      return false;
    }
  }

  private recordResult(data: any, sampleResult: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        this.dbService.recordTestResults(
          data,
          () => {
            this.reportSaved(data, sampleResult, instrumentConnectionData, options);
            resolve(true);
          },
          (err) => {
            this.reportNotSaved(err, sampleResult, instrumentConnectionData);
            resolve(false);
          }
        );
      } catch (error) {
        this.utilitiesService.logger('error', 'Failed to start result persistence : ' + JSON.stringify(error), instrumentConnectionData.instrumentId);
        this.recordProcessingFailure('result_persistence_failed', instrumentConnectionData, sampleResult.test_type);
        resolve(false);
      }
    });
  }

  private reportSaved(record: any, sampleResult: any, instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions): void {
    if (options.stats) {
      options.stats.saved++;
    }
    this.utilitiesService.logger('success', 'Successfully saved result : ' + sampleResult.test_id + '|' + sampleResult.order_id, instrumentConnectionData.instrumentId);
    this.resultSavedSubject.next({ sampleResult: record, instrumentId: instrumentConnectionData.instrumentId });
  }

  private reportNotSaved(error: any, sampleResult: any, instrumentConnectionData: InstrumentConnectionStack): void {
    this.utilitiesService.logger('error', 'Failed to save result : ' + sampleResult.test_id + '|' + sampleResult.order_id + ' | ' + JSON.stringify(error), instrumentConnectionData.instrumentId);
    this.recordProcessingFailure('result_persistence_failed', instrumentConnectionData, sampleResult.test_type);
  }

  /** Saves the results of one ASTM transmission, with the lab and instrument it came through. */
  saveASTMResults(sampleResults: any[], instrumentConnectionData: InstrumentConnectionStack, options: ResultSaveOptions = {}): Promise<boolean[]> {
    return this.saveResults(this.ofInstrument(sampleResults, instrumentConnectionData), instrumentConnectionData, options);
  }

  /** Marks ASTM results with the lab and instrument they came through. */
  private ofInstrument(sampleResults: any[], instrumentConnectionData: InstrumentConnectionStack): any[] {
    for (const sampleResult of sampleResults) {
      sampleResult.test_location = instrumentConnectionData.labName;
      sampleResult.machine_used = instrumentConnectionData.instrumentId;
    }
    return sampleResults;
  }

  private recordProcessingFailure(
    failureCode: string,
    instrument: InstrumentConnectionStack,
    testType?: string
  ): void {
    // Do not include raw payloads, sample identifiers, result values, or error
    // messages. Usage statistics are aggregate operational data, not diagnostic storage.
    void this.dbService.recordTelemetryEvent?.({
      eventType: 'test.processing_failed',
      category: 'failure',
      instrumentId: instrument.instrumentId,
      machineType: instrument.machineType,
      protocol: instrument.connectionProtocol,
      connectionMode: instrument.connectionMode,
      testType,
      outcome: 'failed',
      failureCode
    });
  }


  // TEST ORDERS SECTION

  // Method to fetch orders and send as ASTM messages
  fetchAndSendASTMOrders(instrument: any) {
    // Fetching orders from the database
    this.dbService.getOrdersToSend(
      (orders: any[]) => { // Assuming getOrdersToSend now returns an array of orders
        if (!orders || orders.length === 0) {
          this.utilitiesService.logger('error', "No orders to send for " + instrument.connectionParams.instrumentId, instrument.connectionParams.instrumentId);
          return;
        }

        orders.forEach(order => {
          // Generate the ASTM message for each order
          const astmMessage = this.astmHelper.generateASTMMessageForOrder(order);

          // Frame the ASTM message with control characters
          const framedMessage = this.astmHelper.frameASTMMessage(astmMessage, instrument.connectionParams.instrumentId);

          // Send the framed message over TCP
          // Assuming tcpService has a method like sendData that takes host, port, and the message
          this.tcpService.sendData(instrument.connectionParams, framedMessage);
        });
      },
      (err: any) => {
        //console.error("Error fetching orders to send:", err);
      }
    );
  }

  fetchAndSendHL7Orders(instrument: any) {
    this.dbService.getOrdersToSend(
      (orders: any[]) => {
        if (!orders || orders.length === 0) {
          this.utilitiesService.logger('error', 'No orders to send for ' + instrument.connectionParams.instrumentId, instrument.connectionParams.instrumentId);
          return;
        }

        orders.forEach(order => {
          // Generate HL7 message for each order
          const hl7Message = this.hl7Helper.generateHL7MessageForOrder(order);

          // Frame the HL7 message with necessary control characters
          const framedMessage = this.hl7Helper.frameHL7Message(hl7Message);

          // Send the framed message over TCP
          this.tcpService.sendData(instrument.connectionParams, framedMessage);
        });
      },
      (err: any) => {
        console.error('Error fetching orders to send:', err);
      }
    );
  }

}
