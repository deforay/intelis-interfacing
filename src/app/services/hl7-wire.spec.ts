import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstrumentInterfaceService } from './instrument-interface.service';
import { ACK, CR, FS, LF, VT, createWireHarness, mllp, parseHL7Response } from '../testing/wire-harness';
import {
  ALINITY_M_QUANTIFIED, GENERIC_BATCH, GENERIC_ENCODED_VALUE, GENERIC_ERROR, GENERIC_HIV_VL,
  GENERIC_INCOMPLETE, GENERIC_TESTER_ON_OBR, MISSING_OBX, MISSING_SPM, ROCHE_5800_NOT_DETECTED_FLAG,
  ROCHE_5800_QUANTIFIED, ROCHE_6800_ABOVE_RANGE, ROCHE_6800_BELOW_RANGE, ROCHE_6800_INSTRUMENT_ERROR,
  ROCHE_6800_QUANTIFIED, ROCHE_6800_TARGET_NOT_DETECTED_FLAG, ROCHE_6800_TITER, RUN_DATE_FORMATTED, msh, obx as obxSegment,
  roche6800
} from '../testing/fixtures/hl7.fixtures';

describe('HL7 over the wire', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const harness = (machineType = 'generic') => createWireHarness({ protocol: 'hl7', machineType });

  describe('accepts conforming messages', () => {
    it('stores a generic viral load result with every field mapped', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_HIV_VL));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-GX-001',
        test_id: 'SAMPLE-GX-001',
        test_type: 'HIV-1 Viral Load',
        results: '1250',
        test_unit: 'copies/mL',
        notes: '',
        tested_by: 'TECH-1',
        analysed_date_time: RUN_DATE_FORMATTED,
        authorised_date_time: RUN_DATE_FORMATTED,
        result_accepted_date_time: RUN_DATE_FORMATTED,
        result_status: 1,
        result_status_as_sent: 'F',
        lims_sync_status: 0,
        test_location: 'LAB001',
        machine_used: 'ANALYZER-1',
        instrument_id: 'ANALYZER-1'
      });
      expect(wire.saved()[0].raw_text).toContain('MSG-GX-001');
    });

    it('answers with an application-accept ACK that echoes the message ID, version and character set', async () => {
      const wire = harness();

      await wire.receive(mllp(msh('GeneXpert', 'MSG-ACK-1', { version: '2.3.1', characterSet: '8859/1' }) + CR + 'SPM|1|S' + CR + 'OBX|1|ST|T|1|5|u|||||F'));

      expect(wire.sent()).toHaveLength(1);
      const response = wire.sent()[0];
      expect(response.startsWith(VT)).toBe(true);
      expect(response.endsWith(FS + CR)).toBe(true);
      const segments = parseHL7Response(response);
      // Field n of MSH sits at index n-1 because MSH-1 is the separator itself
      expect(segments.MSH[8]).toBe('ACK^R22^ACK');
      expect(segments.MSH[9]).toMatch(/^\d{14}[0-9A-Z]{6}$/);
      expect(segments.MSH[11]).toBe('2.3.1');
      expect(segments.MSH[17]).toBe('8859/1');
      expect(segments.MSA).toEqual(['MSA', 'AA', 'MSG-ACK-1']);
    });

    // Only results are answered with their own event: the queries of the cobas
    // analyzers have always been answered with R22.
    for (const [type, answer] of [
      ['ORU^R01', 'ACK^R01^ACK'], ['ORU^R32^ORU_R30', 'ACK^R32^ACK'], ['OUL^R22^OUL_R22', 'ACK^R22^ACK'], ['OUL^R21', 'ACK^R21^ACK'],
      ['QBP^Q11^QBP_Q11', 'ACK^R22^ACK'], ['QRY^R02', 'ACK^R22^ACK'], ['ORU', 'ACK^R22^ACK'], ['', 'ACK^R22^ACK']
    ]) {
      it(`answers a message of type "${type}" with ${answer}`, async () => {
        const wire = harness();

        await wire.receive(mllp(msh('Other', 'MSG-EVENT', { type, version: '2.3.1' }) + CR + 'SPM|1|S' + CR + 'OBX|1|ST|T|1|5|u|||||F'));

        expect(wire.sent().map(sent => parseHL7Response(sent).MSH[8])).toEqual([answer]);
      });
    }

    it('stores the block verbatim as raw data', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_HIV_VL));

      expect(wire.raw()).toEqual([mllp(GENERIC_HIV_VL)]);
    });

    it('stores one result per specimen in a batch message', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_BATCH));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([
        ['SAMPLE-B-001', '820'],
        ['SAMPLE-B-002', 'Target Not Detected'],
        ['SAMPLE-B-003', '15400']
      ]);
      expect(wire.sent()).toHaveLength(1);
    });

    it('processes two blocks that arrive in one chunk and ACKs each', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_HIV_VL) + mllp(GENERIC_BATCH));

      expect(wire.saved()).toHaveLength(4);
      expect(wire.sent()).toHaveLength(2);
      expect(parseHL7Response(wire.sent()[0]).MSA[2]).toBe('MSG-GX-001');
      expect(parseHL7Response(wire.sent()[1]).MSA[2]).toBe('MSG-GX-BATCH');
    });

    it('handles a block delivered one byte at a time', async () => {
      const wire = harness();

      await wire.receiveInChunks(mllp(GENERIC_HIV_VL), 1);

      expect(wire.saved()).toHaveLength(1);
      expect(wire.sent()).toHaveLength(1);
    });

    it('handles a trailing CR that arrives after the block separator', async () => {
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL + FS);
      await wire.receive(CR);
      await wire.receive(mllp(GENERIC_BATCH));

      expect(wire.saved()).toHaveLength(4);
      expect((wire.service as any).hl7ReceiveBuffers.has('ANALYZER-1')).toBe(false);
      // The block waited for its terminator, so what is stored is the block
      // the analyzer sent and not one byte less.
      expect(wire.raw()[0]).toBe(mllp(GENERIC_HIV_VL));
    });

    it('stores a block whose analyzer never sends the trailing CR', async () => {
      vi.useFakeTimers();
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL + FS);
      expect(wire.saved()).toHaveLength(0);

      // Waiting for a byte the analyzer does not send must not cost a result.
      vi.advanceTimersByTime(InstrumentInterfaceService.MLLP_TERMINATOR_GRACE_MS);

      expect(wire.saved()).toHaveLength(1);
      expect(wire.raw()[0]).toBe(mllp(GENERIC_HIV_VL, { cr: false }));
    });

    it('stores a block waiting for its CR when the connection goes away first', async () => {
      vi.useFakeTimers();
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL + FS);
      wire.disconnect();

      // The analyzer finished sending this result. Disconnecting inside the
      // grace period must not be what loses it.
      expect(wire.saved()).toHaveLength(1);
      expect(wire.raw()).toEqual([mllp(GENERIC_HIV_VL, { cr: false })]);
    });

    it('leaves the next block alone when the CR arrives after the grace has passed', async () => {
      vi.useFakeTimers();
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL + FS);
      vi.advanceTimersByTime(InstrumentInterfaceService.MLLP_TERMINATOR_GRACE_MS);
      // Past the grace the block has been taken, so this <CR> belongs to a
      // block already stored: it is noise on the wire now, and must not become
      // part of the next one.
      await wire.receive(CR);
      await wire.receive(mllp(GENERIC_BATCH));

      expect(wire.saved()).toHaveLength(4);
      expect(wire.raw()).toEqual([mllp(GENERIC_HIV_VL, { cr: false }), mllp(GENERIC_BATCH)]);
    });

    it('stores the unit as the analyzer wrote it, padding included', async () => {
      const wire = harness();
      const padded = GENERIC_HIV_VL.replace('|copies/mL|', '| copies/mL |');

      await wire.receive(mllp(padded));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].test_unit).toBe(' copies/mL ');
    });

    it('accepts a block without a start byte and CR LF segment endings', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_HIV_VL.split(CR).join(CR + LF), { vt: false }));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].results).toBe('1250');
    });

    it('stores an Abbott Alinity m result using the specimen ID from SPM.3', async () => {
      const wire = harness('abbott-alinity-m');

      await wire.receive(mllp(ALINITY_M_QUANTIFIED));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-ALM-001',
        test_id: 'SAMPLE-ALM-001',
        test_type: 'HIV-1 Viral Load',
        results: '5600',
        test_unit: 'copies/mL',
        tested_by: 'TECH-4',
        analysed_date_time: RUN_DATE_FORMATTED
      });
    });

    it('stores a Roche cobas 6800/8800 result from the 1/2 observation with the &ROCHE suffix removed', async () => {
      const wire = harness('roche-cobas-6800');

      await wire.receive(mllp(ROCHE_6800_QUANTIFIED));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-6800-001',
        test_id: 'SAMPLE-6800-001',
        test_type: 'HIV-1 RNA',
        results: '1250',
        test_unit: 'copies/mL',
        tested_by: 'TECH-1',
        analysed_date_time: RUN_DATE_FORMATTED
      });
    });

    it('maps Roche cobas 6800/8800 range and flag outcomes', async () => {
      const cases: Array<[string, string, string]> = [
        [ROCHE_6800_BELOW_RANGE, '< 20', 'copies/mL'],
        [ROCHE_6800_ABOVE_RANGE, '> 10000000', ''],
        [ROCHE_6800_TARGET_NOT_DETECTED_FLAG, 'Target Not Detected', '']
      ];
      for (const [fixture, results, unit] of cases) {
        const wire = harness('roche-cobas-6800');
        await wire.receive(mllp(fixture));
        expect(wire.saved(), fixture).toHaveLength(1);
        expect(wire.saved()[0], fixture).toMatchObject({ results, test_unit: unit });
      }
    });

    it('stores a Roche cobas 6800/8800 Titer outcome from the first observation', async () => {
      const wire = harness('roche-cobas-6800');

      await wire.receive(mllp(ROCHE_6800_TITER));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({ order_id: 'SAMPLE-6800-006', results: 'Titer', test_unit: 'copies/mL' });
    });

    it('stores a Roche cobas 5800 result and its not-detected flag', async () => {
      const quantified = harness('roche-cobas-5800');
      await quantified.receive(mllp(ROCHE_5800_QUANTIFIED));
      expect(quantified.saved()[0]).toMatchObject({ order_id: 'SAMPLE-5800-001', results: '3400', test_unit: 'copies/mL', tested_by: 'TECH-3' });

      const flagged = harness('roche-cobas-5800');
      await flagged.receive(mllp(ROCHE_5800_NOT_DETECTED_FLAG));
      expect(flagged.saved()[0]).toMatchObject({ order_id: 'SAMPLE-5800-002', results: 'Target Not Detected', test_unit: '' });
    });

    it('decodes HTML entities in result values', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_ENCODED_VALUE));

      expect(wire.saved()[0].results).toBe('<40');
    });

    it('falls back to the operator on OBR.34 when OBX.16 is empty', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_TESTER_ON_OBR));

      expect(wire.saved()[0].tested_by).toBe('TECH-OBR');
    });

    it('keeps sessions from the same instrument separate', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_HIV_VL));
      await wire.receive(mllp(GENERIC_ENCODED_VALUE));

      expect(wire.raw()).toHaveLength(2);
      expect(wire.raw()[1]).not.toContain('MSG-GX-001');
      expect(wire.saved().map(result => result.order_id)).toEqual(['SAMPLE-GX-001', 'SAMPLE-GX-ENC']);
    });
  });

  describe('classifies non-final outcomes', () => {
    it('stores an instrument error as Failed and keeps the detail in notes', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_ERROR));

      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-GX-ERR',
        results: 'Failed',
        test_unit: '',
        notes: 'Error 2008: Probe check failed'
      });
    });

    it('stores a Roche instrument flag as Failed with the flag text in notes', async () => {
      const wire = harness('roche-cobas-6800');

      await wire.receive(mllp(ROCHE_6800_INSTRUMENT_ERROR));

      expect(wire.saved()[0]).toMatchObject({ results: 'Failed', notes: 'Clot detected' });
    });

    it('stores an in-progress observation as Incomplete', async () => {
      const wire = harness();

      await wire.receive(mllp(GENERIC_INCOMPLETE));

      expect(wire.saved()[0]).toMatchObject({ results: 'Incomplete', notes: 'In progress' });
    });
  });

  describe('rejects or contains non-conforming messages', () => {
    // Each analyzer has its own parser, and each has its own guard for these.
    for (const machineType of ['generic', 'abbott-alinity-m', 'roche-cobas-5800', 'roche-cobas-6800']) {
      it(`ACKs but does not store a message without a specimen (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp(MISSING_SPM));

        expect(wire.sent()).toHaveLength(1);
        expect(wire.saved()).toHaveLength(0);
        expect(wire.raw()).toHaveLength(1);
      });

      it(`says in the log that a result without a specimen is not stored (${machineType})`, async () => {
        const wire = harness(machineType);
        const log = vi.spyOn(wire.utilities, 'logger');

        await wire.receive(mllp(MISSING_SPM));

        const errors = log.mock.calls.filter(([level]) => level === 'error').map(([, text]) => text);
        expect(errors).toEqual(['HL7 message MSG-GX-NOSPM has a result, but no SPM segment with the sample ID. No result is stored from this message.']);
        expect(wire.failures()).toEqual(['result_parsing_failed']);
      });

      it(`ACKs but does not store a message without an observation (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp(MISSING_OBX));

        expect(wire.sent()).toHaveLength(1);
        expect(wire.saved()).toHaveLength(0);
        expect(wire.raw()).toHaveLength(1);
      });
    }

    it('counts a result without a specimen as not read, so that reprocessing does not report success', () => {
      const wire = harness();
      const unreadable = { count: 0 };

      const results = wire.service.readHL7Results(wire.connection, MISSING_SPM + CR + GENERIC_HIV_VL, false, unreadable);

      expect(results).toHaveLength(1);
      expect(unreadable.count).toBe(1);
      expect(wire.failures()).toEqual([]);
    });

    it('reports nothing for a message that has no result', async () => {
      const wire = harness();

      await wire.receive(mllp(msh('Other', 'MSG-QUERY', { type: 'QBP^Q11^QBP_Q11' }) + CR + 'QPD|WOS^Work Order Step^IHE_LABTF||S-001'));
      await wire.receive(mllp(msh('Other', 'MSG-RUN') + CR + 'OBX|1|DR|RunTimeRange||20260714113000^20260714123000'));

      expect(wire.sent()).toHaveLength(2);
      expect(wire.failures()).toEqual([]);
    });

    it('survives a block that is not HL7 and still processes the next one', async () => {
      const wire = harness();

      expect(() => wire.receive(mllp('NOT-HL7 AT ALL'))).not.toThrow();
      expect(() => wire.receive(mllp(''))).not.toThrow();
      await wire.receive(mllp(GENERIC_HIV_VL));

      expect(wire.failures().filter(code => code === 'hl7_parse_failed')).toHaveLength(2);
      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].order_id).toBe('SAMPLE-GX-001');
      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
    });

    it('reports a persistence failure per result and keeps processing', async () => {
      const wire = harness();
      wire.failPersistence();

      await wire.receive(mllp(GENERIC_BATCH));

      expect(wire.saved()).toHaveLength(0);
      expect(wire.failures().filter(code => code === 'result_persistence_failed')).toHaveLength(3);
      expect(wire.sent()).toHaveLength(1);
      expect(parseHL7Response(wire.sent()[0]).MSA[1]).toBe('AR');
    });

    it('answers only when the result is saved', async () => {
      const wire = harness();
      let finishSave: () => void;
      wire.dbService.recordTestResultsTogether.mockImplementation((_records: any, success: (row: any) => void) => {
        finishSave = () => success({ lastID: 1 });
      });

      await wire.receive(mllp(GENERIC_HIV_VL));
      expect(wire.sent()).toHaveLength(0);

      finishSave();
      await wire.receive('');
      expect(parseHL7Response(wire.sent()[0]).MSA[1]).toBe('AA');
    });

    it('needs the raw text to be saved only when a result could not be read', async () => {
      const wire = harness();
      wire.dbService.recordRawData.mockImplementation((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));

      await wire.receive(mllp(GENERIC_HIV_VL));
      await wire.receive(mllp(MISSING_OBX));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.sent().map(answer => parseHL7Response(answer).MSA[1])).toEqual(['AA', 'AR']);
    });

    it('answers through the connection that the message came through', async () => {
      const wire = harness();
      const received = wire.receive(mllp(GENERIC_HIV_VL));
      const laterSocket = { writable: true, write: vi.fn() };
      const firstSocket = wire.connection.connectionSocket;
      wire.connection.connectionSocket = laterSocket;
      await received;

      expect(wire.saved()).toHaveLength(1);
      expect(laterSocket.write).not.toHaveBeenCalled();
      expect(firstSocket.write).toHaveBeenCalledTimes(1);
    });

    it('answers messages in the order they arrived', async () => {
      const wire = harness();
      const save = wire.dbService.recordTestResultsTogether.getMockImplementation();
      let finishFirst: () => void;
      wire.dbService.recordTestResultsTogether.mockImplementationOnce((data: any, success: any, failure: any) => {
        finishFirst = () => save(data, success, failure);
      });

      await wire.receive(mllp(GENERIC_HIV_VL) + mllp(GENERIC_BATCH));
      expect(wire.saved()).toHaveLength(3);
      expect(wire.sent()).toHaveLength(0);

      finishFirst();
      await wire.receive('');
      expect(wire.sent().map(answer => parseHL7Response(answer).MSA[2])).toEqual(['MSG-GX-001', 'MSG-GX-BATCH']);
    });

    it('stores each result once when a message that could not be saved is sent again', async () => {
      const wire = harness();
      wire.dbService.recordTestResultsTogether.mockImplementationOnce((_records: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));

      await wire.receive(mllp(GENERIC_BATCH));
      expect(wire.saved()).toHaveLength(0);
      await wire.receive(mllp(GENERIC_BATCH));

      expect(wire.sent().map(answer => parseHL7Response(answer).MSA[1])).toEqual(['AR', 'AA']);
      expect(wire.saved().map(result => result.order_id)).toHaveLength(3);
      expect(wire.dbService.recordTestResultsTogether).toHaveBeenCalledTimes(2);
    });

    it('drops an unfinished block when the instrument goes quiet', async () => {
      vi.useFakeTimers();
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL.slice(0, 40));
      vi.advanceTimersByTime(InstrumentInterfaceService.HL7_BUFFER_INACTIVITY_TIMEOUT_MS);
      await wire.receive(GENERIC_HIV_VL.slice(40) + FS + CR);

      expect(wire.saved()).toHaveLength(0);
      expect(wire.failures()).toContain('incomplete_transmission_timeout');
      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
    });

    it('drops an unfinished block that grows beyond the buffer limit', async () => {
      const wire = harness();

      await wire.receive(VT + 'MSH|' + 'X'.repeat(InstrumentInterfaceService.MAX_INCOMPLETE_HL7_BYTES));

      expect(wire.failures()).toContain('incomplete_transmission_too_large');
      expect((wire.service as any).hl7ReceiveBuffers.has('ANALYZER-1')).toBe(false);
      // Several megabytes pass through the byte-by-byte decoding, which takes
      // longer than the default timeout on a busy machine.
    }, 30_000);

    it('clears partial state on disconnect so a reconnect starts clean', async () => {
      const wire = harness();

      await wire.receive(VT + GENERIC_HIV_VL.slice(0, 60));
      wire.disconnect();
      await wire.receive(mllp(GENERIC_ENCODED_VALUE));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].order_id).toBe('SAMPLE-GX-ENC');
      expect(wire.raw()[0]).not.toContain('MSG-GX-001');
    });
  });

  describe('keeps each specimen of a batch message to its own segments', () => {
    const specimen = (index: number, id: string, sacId: string, testCode: string, value: string) => [
      `SPM|${index}|${id}&ROCHE`,
      `SAC|||${sacId}`,
      `OBR|${index}|||${testCode}^${testCode}^99ROC`,
      obxSegment(index, { 2: 'ST', 3: `${testCode}^${testCode}^99ROC`, 4: '1.1', 5: value, 11: 'F', 16: 'TECH-1', 19: '20260714113000' })
    ];
    const batch = (groups: string[][]) => [msh('cobas 4800', 'MSG-BATCH'), ...groups.flat()].join(CR);
    const parsers = ['generic', 'roche-cobas-4800', 'roche-cobas-5800', 'roche-cobas-6800', 'abbott-alinity-m'];

    for (const machineType of parsers) {
      it(`never gives a specimen without an ID another specimen's ID (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp(batch([
          specimen(1, 'S-001', 'S-001', '0BHIV1', 'Target Not Detected'),
          specimen(2, '', '', '0BHIV1', 'Failed')
        ])));

        expect(wire.saved().filter(result => result.results === 'Failed').map(result => result.order_id)).toEqual(['']);
      });

      it(`never gives a specimen another specimen's result (${machineType})`, async () => {
        const wire = harness(machineType);
        const withoutResult = specimen(2, 'S-002', 'S-002', '0BHIV1', '').slice(0, 3);

        await wire.receive(mllp(batch([
          specimen(1, 'S-001', 'S-001', '0BHIV1', '4.12E+03 cp/mL'),
          withoutResult,
          specimen(3, 'S-003', 'S-003', '0BHIV1', 'Target Not Detected')
        ])));

        const stored = wire.saved().map(result => [result.order_id, result.results]);
        expect(stored).not.toContainEqual(['S-002', '4.12E+03 cp/mL']);
        expect(stored).not.toContainEqual(['S-002', 'Target Not Detected']);
        expect(stored).toContainEqual(['S-003', 'Target Not Detected']);
        expect(wire.failures()).toContain('result_parsing_failed');
      });

      it(`reads each specimen's test type from its own order (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp(batch([
          specimen(1, 'S-001', 'S-001', '0BHIV1', 'Target Not Detected'),
          specimen(2, 'S-002', 'S-002', '0BHIV1QUAL', 'Detected')
        ])));

        expect(wire.saved().map(result => [result.order_id, result.test_type])).toEqual([
          ['S-001', '0BHIV1'],
          ['S-002', '0BHIV1QUAL']
        ]);
      });
    }

    for (const machineType of parsers) {
      it(`never gives a first specimen without a result the result of the next one (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp(batch([
          specimen(1, 'S-001', 'S-001', '0BHIV1', '').slice(0, 3),
          specimen(2, 'S-002', 'S-002', '0BHIV1', '4.12E+03 cp/mL')
        ])));

        expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-002', '4.12E+03 cp/mL']]);
        expect(wire.failures()).toEqual(['result_parsing_failed']);
      });
    }

    for (const machineType of parsers) {
      it(`stores no result of a list with fewer results than specimens (${machineType})`, async () => {
        const wire = harness(machineType);
        const result = (number: string, value: string) =>
          obxSegment(1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: number, 5: value, 11: 'F', 19: '20260714113000' });

        await wire.receive(mllp([
          msh('Other', 'MSG-SHORT-LIST'), 'SPM|1|S-001|S-001', 'SPM|2|S-002|S-002', 'SPM|3|S-003|S-003',
          'OBR|1|||HIVVL^HIV-1 Viral Load', result('1', '111'), result('3', '333')
        ].join(CR)));

        expect(wire.saved()).toEqual([]);
        expect(wire.raw()).toHaveLength(1);
        expect(wire.failures()).toEqual(Array(3).fill('result_parsing_failed'));
      });
    }

    const listResult = (number: string, value: string) =>
      obxSegment(1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: number, 5: value, 11: 'F', 19: '20260714113000' });
    for (const [name, segments] of [
      ['one result comes before the samples', [listResult('1', '111'), 'SPM|1|S-001', 'SPM|2|S-002']],
      ['there are more results than samples, without numbers', ['SPM|1|S-001', 'SPM|2|S-002', ...['1', '2', '3'].map(value => listResult('', value))]],
      ['a result has the number of a sample that is not there', ['SPM|1|S-001', 'SPM|2|S-002', listResult('3', '111'), listResult('4', '222')]],
      ['the numbers count the results of one sample', ['SPM|1|S-001', 'SPM|2|S-002', listResult('1/2', '111'), listResult('2/2', '222')]],
      ['a sample has no number and a result has the number 0', ['SPM||S-001', 'SPM|1|S-002', listResult('0', '111'), listResult('1', '222')]],
      ['two samples have the same number', ['SPM|1|S-001', 'SPM|1|S-002', listResult('1', '111'), listResult('1', '222')]]
    ] as const) {
      it(`stores no result of a list when ${name}`, async () => {
        const wire = harness();

        await wire.receive(mllp([msh('Other', 'MSG-UNCLEAR'), ...segments].join(CR)));

        expect(wire.saved()).toEqual([]);
        expect(wire.raw()).toHaveLength(1);
        expect(wire.failures()).toEqual(Array(2).fill('result_parsing_failed'));
      });
    }

    const listNumber = (number: string, value: string) => listResult(number, value).replace('|ST|', '|NM|').replaceAll('HIVVL', 'GLU').replace('HIV-1 Viral Load', 'Glucose');
    const runTime = obxSegment(9, { 2: 'DR', 3: 'RunTimeRange^Run Execution Time Range^99ROC', 5: '20260714100000^20260714113000', 11: 'F' });
    const threeSamples = ['SPM|1|S-001', 'SPM|2|S-002', 'SPM|3|S-003'];

    it('stores no result of a list of numbers with fewer results than samples', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-NUMBERS'), ...threeSamples, listNumber('3', '5.1'), runTime, listNumber('', '30')
      ].join(CR)));

      expect(wire.saved()).toEqual([]);
      expect(wire.failures()).toEqual(Array(3).fill('result_parsing_failed'));
    });

    for (const [name, samples, results] of [
      ['numbers that do not start at 1', ['SPM|3|S-001', 'SPM|4|S-002', 'SPM|5|S-003'], ['', '', '']],
      ['a sample number 0', ['SPM|0|S-001', 'SPM|1|S-002', 'SPM|2|S-003'], ['', '', '']],
      ['results in another order', threeSamples, ['1', '3', '2']],
      ['numbers with a zero in front', ['SPM|1|S-001', 'SPM|02|S-002', 'SPM|3|S-003'], ['01', '03', '2']],
      ['two results for each sample', threeSamples, ['1', '1', '3', '3', '2', '2']]
    ] as const) {
      for (const machineType of ['generic', 'roche-cobas-4800', 'roche-cobas-5800']) {
        it(`gives each sample of a list its own result: ${name} (${machineType})`, async () => {
          const wire = harness(machineType);
          const values = results.map((number, index) => listNumber(number, String(100 + index)));

          await wire.receive(mllp([msh('Other', 'MSG-CLEAR'), ...samples, runTime, ...values].join(CR)));

          const own = samples.map((_, index) => results[0] === '' ? index : results.findIndex(number => Number(number) === index + 1));
          expect(wire.saved().map(result => [result.order_id, result.results]))
            .toEqual(own.map((result, index) => [`S-00${index + 1}`, String(100 + result)]));
          expect(wire.failures()).toEqual([]);
        });
      }
    }

    it('gives a sample without a number no result that has no number either', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-NO-NUMBER'), 'SPM||S-001', 'SPM|1|S-002', 'SPM|2|S-003',
        listNumber('1', '5.1'), listNumber('', '30'), listNumber('', '31')
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-002', '5.1']]);
    });

    for (const machineType of parsers) {
      it(`reads each sample with its own result when the time of the run comes first (${machineType})`, async () => {
        const wire = harness(machineType);

        await wire.receive(mllp([
          msh('cobas 4800', 'MSG-RUN-FIRST'), runTime,
          ...specimen(1, 'S-001', 'S-001', '0BHIV1', 'Target Not Detected'), ...specimen(2, 'S-002', 'S-002', '0BHIV1', '4.12E+03 cp/mL')
        ].join(CR)));

        expect(wire.saved().map(result => [result.order_id, result.results]))
          .toEqual([['S-001', 'Target Not Detected'], ['S-002', '4.12E+03 cp/mL']]);
      });
    }

    it('takes the test name and the ID of each sample of a list from its own segments', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-OWN'), 'SPM|1|', 'SAC|||C-001', 'SPM|2|', 'SAC|||C-002',
        'OBR|1|||A^ASSAY-A', listResult('1', '111'), 'OBR|2|||B^ASSAY-B', listResult('2', '222')
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results, result.test_type]))
        .toEqual([['C-001', '111', 'ASSAY-A'], ['C-002', '222', 'ASSAY-B']]);
    });

    it('never guesses which container belongs to a sample of a list', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-CONTAINERS'), 'SPM|1|', 'SPM|2|S-002', 'SAC|||C-001', 'SAC|||C-002', listResult('1', '111'), listResult('2', '222')
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['', '111'], ['S-002', '222']]);
    });

    it('stores no result of a list when a result has the number of another sample', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-ALL-OF-ONE'), ...threeSamples,
        ...['5.1', '30', '31', '32'].map(value => listNumber('2', value)), runTime
      ].join(CR)));

      expect(wire.saved()).toEqual([]);
      expect(wire.failures()).toEqual(Array(3).fill('result_parsing_failed'));
    });

    it('stores a result that is clear, although the other samples of the list have none', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-ONE-CLEAR'), ...threeSamples,
        listNumber('1', '5.1'), listNumber('', '30'), listNumber('', '31'), runTime
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-001', '5.1']]);
      expect(wire.failures()).toEqual(Array(2).fill('result_parsing_failed'));
    });

    it('reads a list with a result for each sample also when the results come before the samples', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-RESULTS-FIRST'), listResult('1', '111'), listResult('2', '222'), 'SPM|1|S-001', 'SPM|2|S-002'
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-001', '111'], ['S-002', '222']]);
    });

    for (const machineType of ['abbott-alinity-m', 'roche-cobas-6800']) {
      const samples = ['SPM|1|S-001|S-001', 'SPM|2|S-002|S-002'];
      const results = [
        'OBR|1|||HIVVL^HIV-1 Viral Load',
        ...['111', '222'].map((value, index) =>
          obxSegment(index + 1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: String(index + 1), 5: value, 11: 'F', 19: '20260714113000' }))
      ];
      for (const [layout, segments] of [['after', [...samples, ...results]], ['before', [...results, ...samples]]] as const) {
        it(`never gives all samples the same result when the results come ${layout} the samples (${machineType})`, async () => {
          const wire = harness(machineType);

          await wire.receive(mllp([msh('Other', 'MSG-LIST'), ...segments].join(CR)));

          expect(wire.saved()).toEqual([]);
          expect(wire.raw()).toHaveLength(1);
          expect(wire.failures()).toEqual(Array(2).fill('result_parsing_failed'));
        });
      }
    }

    it('takes the test name from the same OBX as the result when there is no order', async () => {
      const wire = harness();
      await wire.receive(mllp([
        msh('Other', 'MSG-NO-ORDER'), 'SPM|1|S-001', 'SPM|2|S-002',
        obxSegment(1, { 2: 'ST', 3: 'A^ASSAY-A', 4: '1', 5: '111', 11: 'F', 19: '20260714113000' }),
        obxSegment(2, { 2: 'ST', 3: 'B^ASSAY-B', 4: '2', 5: '222', 11: 'F', 19: '20260714113000' })
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results, result.test_type]))
        .toEqual([['S-001', '111', 'ASSAY-A'], ['S-002', '222', 'ASSAY-B']]);
    });

    it('does not count the time of a run as a result', async () => {
      const wire = harness();
      await wire.receive(mllp([
        msh('Other', 'MSG-RANGE'), 'SPM|1|S-001', 'SPM|2|S-002',
        obxSegment(1, { 2: 'DR', 3: 'RunTimeRange^Run Execution Time Range^99ROC', 4: '1', 5: '20260714100000^20260714113000', 11: 'F' }),
        obxSegment(2, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '1', 5: '222', 11: 'F', 19: '20260714113000' })
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results, result.test_type])).toEqual([['S-002', '222', 'HIV-1 Viral Load']]);
    });

    it('gives the only result of a message to the specimen before it, also when no specimen has an order', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-ONE-RESULT'),
        'SPM|1|S-001',
        'SPM|2|S-002',
        obxSegment(1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '1', 5: '222', 11: 'F', 19: '20260714113000' })
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-002', '222']]);
      expect(wire.failures()).toEqual(['result_parsing_failed']);
    });

    it('reads specimens listed before all of their results as a whole, as before', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-SPM-FIRST'),
        'SPM|1|S-001',
        'SPM|2|S-002',
        'OBR|1|||HIVVL^HIV-1 Viral Load',
        obxSegment(1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '1', 5: '111', 11: 'F', 19: '20260714113000' }),
        obxSegment(2, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '2', 5: '222', 11: 'F', 19: '20260714113000' })
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([['S-001', '111'], ['S-002', '222']]);
      expect(wire.failures()).toEqual([]);
    });

    for (const machineType of ['generic', 'roche-cobas-4800', 'roche-cobas-5800']) {
      it(`stores each specimen's own result when its group also carries a Ct value (${machineType})`, async () => {
        const wire = harness(machineType);
        const withCt = (index: number, id: string, value: string, ct: string) => [
          `SPM|${index}|${id}`,
          `OBR|${index}|||0BHIV1^0BHIV1^99ROC`,
          obxSegment(1, { 2: 'DR', 3: 'RunTimeRange^Run Execution Time Range^99ROC', 4: '1', 5: '20260714100000^20260714113000', 11: 'F' }),
          obxSegment(2, { 2: 'ST', 3: '0BHIV1^0BHIV1^99ROC', 4: '1.1', 5: value, 11: 'F', 19: '20260714113000' }),
          obxSegment(3, { 2: 'ST', 3: '0BHIV1^0BHIV1^99ROC', 4: '1.2', 5: ct, 11: 'F', 19: '20260714113000' })
        ];

        await wire.receive(mllp([
          msh('cobas', 'MSG-CT'),
          ...withCt(1, 'S-001', '111 cp/mL', '31.20'),
          ...withCt(2, 'S-002', '222 cp/mL', '29.80'),
          ...withCt(3, 'S-003', 'Target Not Detected', '0.00')
        ].join(CR)));

        expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([
          ['S-001', '111 cp/mL'],
          ['S-002', '222 cp/mL'],
          ['S-003', 'Target Not Detected']
        ]);
      });
    }

    it('reads a specimen\'s test type from its own order rather than one before the specimens', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-HEADER-OBR'),
        'OBR|1|||HDR^HEADER',
        'SPM|1|S-001',
        'OBR|2|||A^ASSAY-A',
        obxSegment(1, { 2: 'ST', 3: 'A^ASSAY-A', 4: '1', 5: '111', 11: 'F', 19: '20260714113000' }),
        'SPM|2|S-002',
        'OBR|3|||B^ASSAY-B',
        obxSegment(2, { 2: 'ST', 3: 'B^ASSAY-B', 4: '2', 5: '222', 11: 'F', 19: '20260714113000' })
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.test_type])).toEqual([['S-001', 'ASSAY-A'], ['S-002', 'ASSAY-B']]);
    });

    it('reads a message whose results come before its specimens as a whole, as before', async () => {
      const wire = harness();

      await wire.receive(mllp([
        msh('Other', 'MSG-ORU'),
        'OBR|1|||HIVVL^HIV-1 Viral Load',
        obxSegment(1, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '1', 5: '1250', 6: 'copies/mL', 11: 'F', 19: '20260714113000' }),
        obxSegment(2, { 2: 'ST', 3: 'HIVVL^HIV-1 Viral Load', 4: '2', 5: '820', 6: 'copies/mL', 11: 'F', 19: '20260714113000' }),
        'SPM|1|SAMPLE-ORU-001',
        'SPM|2|SAMPLE-ORU-002'
      ].join(CR)));

      expect(wire.saved().map(result => [result.order_id, result.results])).toEqual([
        ['SAMPLE-ORU-001', '1250'],
        ['SAMPLE-ORU-002', '820']
      ]);
    });
  });

  describe('never stores a failed run as a negative result', () => {
    const outcome = async (fields: Record<number, string>) => {
      const wire = harness('roche-cobas-6800');
      await wire.receive(mllp(roche6800('SAMPLE-ERR', 'MSG-ERR', fields)));
      const [{ results, notes }] = wire.saved();
      return [results, notes];
    };

    it('stores Failed and keeps the reason of the instrument in the notes', async () => {
      expect(await outcome({ 5: 'Target Not Detected', 8: 'U06T^Clot detected^99ROC', 11: 'X' }))
        .toEqual(['Failed', 'Clot detected (Target Not Detected)']);
      expect(await outcome({ 5: 'Not Detected', 8: 'U06T^Clot detected^99ROC', 11: 'F' }))
        .toEqual(['Failed', 'Clot detected (Not Detected)']);
      expect(await outcome({ 5: 'Target Not Detected', 11: 'X' })).toEqual(['Failed', 'Target Not Detected']);
    });

    it('still stores a negative result of a good run as sent', async () => {
      expect(await outcome({ 5: 'Target Not Detected', 11: 'F' })).toEqual(['Target Not Detected', '']);
      expect(await outcome({ 5: 'Target Not Detected', 11: 'P' })).toEqual(['Target Not Detected', '']);
      expect(await outcome({ 5: '', 8: 'BT^^99ROC', 11: 'F' })).toEqual(['Target Not Detected', '']);
    });
  });

  describe('reads accented text', () => {
    const accented = mllp(GENERIC_HIV_VL.replace('|1250|', '|NON D\u00c9TECT\u00c9 \u2265 20|'));
    const latin1 = mllp(GENERIC_HIV_VL.replace('|1250|', '|NON D\u00c9TECT\u00c9|'));

    it('reads UTF-8, also when a letter arrives in two parts', async () => {
      const bytes = Buffer.from(accented, 'utf8').toString('binary');
      const whole = harness();
      await whole.receive(bytes);
      const split = harness();
      await split.receiveInChunks(bytes, 1);

      for (const wire of [whole, split]) {
        expect(wire.saved().map(result => result.results)).toEqual(['NON D\u00c9TECT\u00c9 \u2265 20']);
        expect(wire.raw()).toEqual([accented]);
      }
    });

    it('still reads ISO 8859-1, whatever character set the message names', async () => {
      const wire = harness();
      await wire.receive(latin1);

      expect(wire.saved().map(result => result.results)).toEqual(['NON D\u00c9TECT\u00c9']);
      expect(wire.raw()).toEqual([latin1]);
    });
  });

  it('keeps the name that a message arrived under when the instrument is renamed during its save', async () => {
    const wire = harness();
    const save = wire.dbService.recordRawData.getMockImplementation();
    wire.dbService.recordRawData.mockImplementationOnce((data: any, success: any, failure: any) => {
      wire.connection.instrumentId = 'NEW-NAME';
      save(data, success, failure);
    });
    await wire.receive(mllp(GENERIC_HIV_VL));

    expect(wire.saved().map(result => result.instrument_id)).toEqual(['ANALYZER-1']);
  });

  describe('isolates instruments', () => {
    it('keeps interleaved blocks from two analyzers apart', async () => {
      const first = createWireHarness({ protocol: 'hl7', instrumentId: 'ANALYZER-A', port: 5001 });
      const second = createWireHarness({ protocol: 'hl7', instrumentId: 'ANALYZER-B', port: 5002, machineType: 'roche-cobas-6800' });

      await first.receive(VT + GENERIC_HIV_VL.slice(0, 80));
      await second.receive(VT + ROCHE_6800_QUANTIFIED.slice(0, 80));
      await first.receive(GENERIC_HIV_VL.slice(80) + FS + CR);
      await second.receive(ROCHE_6800_QUANTIFIED.slice(80) + FS + CR);

      expect(first.saved()[0].order_id).toBe('SAMPLE-GX-001');
      expect(second.saved()[0].order_id).toBe('SAMPLE-6800-001');
      expect(first.raw()[0]).not.toContain('6800');
      expect(second.raw()[0]).not.toContain('MSG-GX-001');
      expect(first.sent()).toHaveLength(1);
      expect(second.sent()).toHaveLength(1);
      expect(first.sent()[0]).not.toBe(ACK);
    });
  });
});
