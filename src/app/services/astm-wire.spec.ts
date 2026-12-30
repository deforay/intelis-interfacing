import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASTMHelperService } from './astm-helper.service';
import { UtilitiesService } from './utilities.service';
import {
  ACK, CR, ENQ, EOT, LF, NAK,
  astmContinuationFrames, astmFrame, astmFrames, astmSession, createWireHarness, e1381Checksum
} from '../testing/wire-harness';
import {
  ABBOTT_M2000_BATCH, ABBOTT_M2000_ENCODED_VALUE, ABBOTT_M2000_HEADER, ABBOTT_M2000_HIV_VL,
  ABBOTT_M2000_LONG_COMMENT, ABBOTT_M2000_NO_RESULT, GENEXPERT_HIV_VL_NOT_DETECTED,
  RUN_DATE_FORMATTED, TERMINATOR, orderRecord, resultRecord
} from '../testing/fixtures/astm.fixtures';

describe('ASTM over the wire (with checksum)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const harness = () => createWireHarness({ protocol: 'astm-checksum', machineType: 'abbott-m2000' });

  describe('accepts conforming transmissions', () => {
    it('stores an Abbott m2000 viral load result with every field mapped', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-M2000-001',
        test_id: 'SAMPLE-M2000-001',
        test_type: 'HIV1RNA',
        results: '1250',
        test_unit: 'copies/mL',
        tested_by: 'TECH-1',
        analysed_date_time: RUN_DATE_FORMATTED,
        authorised_date_time: RUN_DATE_FORMATTED,
        result_accepted_date_time: RUN_DATE_FORMATTED,
        result_status: 1,
        lims_sync_status: 0,
        test_location: 'LAB001',
        machine_used: 'ANALYZER-1',
        instrument_id: 'ANALYZER-1'
      });
      expect(wire.saved()[0].raw_text).toContain('SAMPLE-M2000-001');
    });

    it('acknowledges ENQ, every frame and EOT exactly once each', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)));

      expect(wire.sent()).toEqual(Array(ABBOTT_M2000_HIV_VL.length + 2).fill(ACK));
      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
    });

    it('stores every frame of the transmission as raw data, marking where the message starts', async () => {
      const wire = harness();
      const frames = astmFrames(ABBOTT_M2000_HIV_VL);

      await wire.receive(astmSession(frames));

      expect(wire.raw()).toHaveLength(1);
      expect(wire.raw()[0]).toBe(wire.astmHelper.getStartMarker() + frames.join(''));
    });

    it('keeps a GeneXpert undetectable result as text and prefers the instrument specimen ID', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED)));

      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-GX-001',
        test_id: 'GX-RUN-77',
        test_type: 'HIV-1 VL',
        results: 'Target Not Detected',
        tested_by: 'TECH-2'
      });
    });

    it('stores one result per patient in a batch upload', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_BATCH)));

      expect(wire.saved().map(result => [result.order_id, result.results, result.result_status])).toEqual([
        ['SAMPLE-BATCH-001', '820', 1],
        ['SAMPLE-BATCH-002', 'Target Not Detected', 1],
        ['SAMPLE-BATCH-003', '15400', 0]
      ]);
    });

    it('reassembles a record sent across ETB continuation frames', async () => {
      const wire = harness();
      const [header, patient, order, result, comment, terminator] = ABBOTT_M2000_LONG_COMMENT;
      const frames = [
        ...astmFrames([header, patient, order, result]),
        ...astmContinuationFrames(comment, 120, 5),
        ...astmFrames([terminator], 0)
      ];

      await wire.receive(astmSession(frames));

      expect(wire.sent()).toEqual(Array(frames.length + 2).fill(ACK));
      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({ order_id: 'SAMPLE-M2000-LONG', results: '98765' });
      expect(wire.saved()[0].raw_text).toContain('Reagent lot 12345678 within expiry; calibration verified; '.repeat(6));
    });

    it('handles the same session delivered one byte at a time', async () => {
      const wire = harness();
      const frames = astmFrames(ABBOTT_M2000_HIV_VL);

      await wire.receiveInChunks(astmSession(frames), 1);

      expect(wire.sent()).toEqual(Array(ABBOTT_M2000_HIV_VL.length + 2).fill(ACK));
      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].results).toBe('1250');
      // Byte by byte or all at once, the transmission stored is the same one,
      // but for the line end that follows the last checksum: the message is
      // complete, and saved, before it.
      expect(wire.raw()[0]).toBe(wire.astmHelper.getStartMarker() + frames.join('').trimEnd());
    });

    it('handles the whole session arriving in a single chunk and in odd-sized chunks', async () => {
      for (const chunkSize of [7, 64, 4096]) {
        const wire = harness();
        await wire.receiveInChunks(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)), chunkSize);
        expect(wire.saved(), `chunk size ${chunkSize}`).toHaveLength(1);
        expect(wire.sent().filter(byte => byte === NAK), `chunk size ${chunkSize}`).toHaveLength(0);
      }
    });

    it('accepts frame numbers cycling through 7 to 0 within a long session', async () => {
      const wire = harness();
      const records = [ABBOTT_M2000_HEADER];
      for (let sample = 1; sample <= 12; sample++) {
        records.push(`P|${sample}`, orderRecord(1, `SAMPLE-SEQ-${sample}`, '^^^HIV1RNA'), resultRecord(1, '^^^HIV1RNA', String(sample * 100), 'copies/mL'));
      }
      records.push(TERMINATOR);
      const frames = astmFrames(records);

      await wire.receive(astmSession(frames));

      expect(frames.map(frame => frame.charAt(1)).slice(0, 9)).toEqual(['1', '2', '3', '4', '5', '6', '7', '0', '1']);
      expect(wire.sent().filter(byte => byte === NAK)).toHaveLength(0);
      expect(wire.saved()).toHaveLength(12);
    });

    it('accepts lowercase checksum digits and a frame ending in CR only', async () => {
      const wire = harness();
      const body = ABBOTT_M2000_HEADER + CR;
      const lowercase = astmFrame(1, body, { checksum: e1381Checksum('1', body, '\x03').toLowerCase() });
      const rest = astmFrames(ABBOTT_M2000_HIV_VL.slice(1), 2).map(frame => frame.replace(/\r\n$/, CR));

      await wire.receive(astmSession([lowercase, ...rest]));

      expect(wire.sent().filter(byte => byte === NAK)).toHaveLength(0);
      expect(wire.saved()).toHaveLength(1);
    });

    it('decodes HTML entities in result values', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_ENCODED_VALUE)));

      expect(wire.saved()[0].results).toBe('<40');
    });

    it('records a preliminary report as not final', async () => {
      const wire = harness();
      const records = [ABBOTT_M2000_HEADER, 'P|1', orderRecord(1, 'SAMPLE-PRELIM', '^^^HIV1RNA', { status: 'P' }), resultRecord(1, '^^^HIV1RNA', '300', 'copies/mL'), TERMINATOR];

      await wire.receive(astmSession(astmFrames(records)));

      expect(wire.saved()[0]).toMatchObject({ order_id: 'SAMPLE-PRELIM', result_status: 0, result_status_as_sent: 'P' });
    });

    it('stores back-to-back sessions from the same instrument separately', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)));
      await wire.receive(astmSession(astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED)));

      expect(wire.saved().map(result => result.order_id)).toEqual(['SAMPLE-M2000-001', 'SAMPLE-GX-001']);
      expect(wire.raw()).toHaveLength(2);
      expect(wire.raw()[1]).not.toContain('SAMPLE-M2000-001');
    });
  });

  it('reads accented UTF-8 text, also when a letter arrives in two parts, and still reads ISO 8859-1', async () => {
    const records = ABBOTT_M2000_HIV_VL.map(record => record.replace(/^(R\|1\|[^|]*\|)[^|]*/, '$1NON D\u00c9TECT\u00c9'));
    const latin1 = harness();
    await latin1.receive(astmSession(astmFrames(records)));
    const utf8 = harness();
    // One character for each byte, so that the checksums are those of the bytes
    await utf8.receiveInChunks(astmSession(astmFrames(records.map(record => Buffer.from(record, 'utf8').toString('binary')))), 1);

    for (const wire of [latin1, utf8]) {
      expect(wire.saved().map(result => result.results)).toEqual(['NON D\u00c9TECT\u00c9']);
      expect(wire.raw()[0]).toContain('NON D\u00c9TECT\u00c9');
      expect(wire.sent()).not.toContain(NAK);
    }
  });

  describe('rejects or contains non-conforming transmissions', () => {
    it('NAKs a frame whose checksum does not match and never stores it', async () => {
      const wire = harness();
      const [header, patient, order, result, terminator] = ABBOTT_M2000_HIV_VL;
      const corruptOrder = astmFrame(3, order + CR, { checksum: '00' });

      await wire.receive(astmSession([...astmFrames([header, patient]), corruptOrder, ...astmFrames([result, terminator], 4)]));

      expect(wire.sent()).toEqual([ACK, ACK, ACK, NAK, ACK, ACK, ACK]);
      expect(wire.saved()).toHaveLength(0);
      expect(wire.raw()[0]).not.toContain('SAMPLE-M2000-001');
      expect(wire.failures()).toContain('checksum_mismatch');
    });

    it('NAKs a frame whose body was altered after the checksum was computed', async () => {
      const wire = harness();
      const [header, patient, order, result, terminator] = ABBOTT_M2000_HIV_VL;
      const original = orderRecord(1, 'SAMPLE-M2000-001', '^^^HIV1RNA') + CR;
      const tampered = astmFrame(3, original.replace('001', '002'), { checksum: e1381Checksum('3', original, '\x03') });

      await wire.receive(astmSession([...astmFrames([header, patient]), tampered, ...astmFrames([result, terminator], 4)]));

      expect(wire.sent()[3]).toBe(NAK);
      expect(wire.saved()).toHaveLength(0);
    });

    it('stores the result once the instrument retransmits a NAKed frame', async () => {
      const wire = harness();
      const [header, patient, order, result, terminator] = ABBOTT_M2000_HIV_VL;

      await wire.receive(ENQ);
      await wire.receive(astmFrames([header, patient]).join(''));
      await wire.receive(astmFrame(3, order + CR, { checksum: 'ZZ' }));
      await wire.receive(astmFrame(3, order + CR));
      await wire.receive(astmFrames([result, terminator], 4).join(''));
      await wire.receive(EOT);

      expect(wire.sent()).toEqual([ACK, ACK, ACK, NAK, ACK, ACK, ACK, ACK]);
      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].order_id).toBe('SAMPLE-M2000-001');
      expect(wire.raw()[0].match(/SAMPLE-M2000-001/g)).toHaveLength(1);
    });

    it('acknowledges a frame the instrument sends again without storing it twice', async () => {
      const wire = harness();
      const [header, patient, order, result, terminator] = ABBOTT_M2000_HIV_VL;
      const orderFrame = astmFrame(3, order + CR);

      await wire.receive(ENQ);
      await wire.receive(astmFrames([header, patient]).join(''));
      // The frame arrives, our ACK does not reach the instrument, and it sends
      // the same frame again (E1381 section 6.3).
      await wire.receive(orderFrame);
      await wire.receive(orderFrame);
      await wire.receive(astmFrames([result, terminator], 4).join(''));
      await wire.receive(EOT);

      // Eight acknowledgements for eight things received, the repeat included:
      // ENQ, four frames, the frame again, the terminator frame, EOT.
      expect(wire.sent()).toEqual(Array(8).fill(ACK));
      expect(wire.sent()).not.toContain(NAK);
      // One order record means one order: a second copy of it would be an
      // order with no result records behind it, saved as a failure against a
      // sample that has a result.
      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({ order_id: 'SAMPLE-M2000-001', results: '1250' });

      // The repeat is left out of the stored transmission on purpose. Framing
      // is gone by the time raw_data is read back, so a second copy of the
      // record in there is indistinguishable from a second order, and
      // reprocessing would save the failure row this fix exists to prevent.
      expect(wire.raw()[0].match(/SAMPLE-M2000-001/g)).toHaveLength(1);

      const utilities = new UtilitiesService(null, null, { log: vi.fn() } as any);
      const reprocessed = utilities.removeControlCharacters(wire.raw()[0], true)
        .split(wire.astmHelper.getStartMarker())
        .filter(Boolean)
        .flatMap(part => wire.astmHelper.splitASTMRecordsByOrder(part.split(/<CR>/)));
      expect(reprocessed).toHaveLength(1);
    });

    it('does not acknowledge a frame until its checksum has arrived', async () => {
      const wire = harness();
      const frame = astmFrames([ABBOTT_M2000_HEADER])[0];

      await wire.receive(ENQ);
      await wire.receive(frame.slice(0, -4));
      expect(wire.sent()).toEqual([ACK]);

      await wire.receive(frame.slice(-4));
      expect(wire.sent()).toEqual([ACK, ACK]);
    });

    it('records a transmission that carries no order as a failure without inventing a result', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames([ABBOTT_M2000_HEADER, 'P|1', TERMINATOR])));

      expect(wire.saved()).toHaveLength(0);
      expect(wire.failures()).toContain('no_results_extracted');
      expect(wire.raw()).toHaveLength(1);
    });

    it('stores an order without a result as Failed', async () => {
      const wire = harness();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_NO_RESULT)));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0]).toMatchObject({
        order_id: 'SAMPLE-M2000-ERR',
        results: 'Failed',
        test_unit: null,
        result_status: 0
      });
    });

    it('tolerates EOT with nothing before it', async () => {
      const wire = harness();

      await wire.receive(ENQ + EOT);
      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)));

      expect(wire.raw()).toHaveLength(1);
      expect(wire.saved()).toHaveLength(1);
    });

    it('responds to a NAK from the instrument without corrupting the next session', async () => {
      const wire = harness();

      await wire.receive(NAK);
      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_HIV_VL)));

      expect(wire.failures()).toContain('instrument_nak');
      expect(wire.saved()).toHaveLength(1);
    });

    it('passes unframed text through and still frames what follows', async () => {
      const wire = harness();
      const frames = astmFrames(ABBOTT_M2000_HIV_VL);

      await wire.receive(ENQ + 'READY' + CR + LF + frames.join('') + EOT);

      expect(wire.sent().filter(byte => byte === NAK)).toHaveLength(0);
      expect(wire.saved()).toHaveLength(1);
    });

    it('reports a persistence failure per result and keeps processing', async () => {
      const wire = harness();
      wire.failPersistence();

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_BATCH)));

      expect(wire.saved()).toHaveLength(0);
      expect(wire.failures().filter(code => code === 'result_persistence_failed')).toHaveLength(3);
    });

    it('drops an unfinished frame when the instrument goes quiet and starts the next session clean', async () => {
      vi.useFakeTimers();
      const wire = harness();
      const frame = astmFrames([ABBOTT_M2000_HEADER])[0];

      await wire.receive(ENQ + frame.slice(0, 10));
      vi.advanceTimersByTime(ASTMHelperService.BUFFER_INACTIVITY_TIMEOUT_MS);

      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
      expect((wire.astmHelper as any).astmFrameBuffers.has('ANALYZER-1')).toBe(false);
      expect(wire.sent()).toEqual([ACK]);

      await wire.receive(astmSession(astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED)));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.raw()[0]).not.toContain('m2000');
    });

    it('drops an unfinished frame that grows beyond the buffer limit', async () => {
      const wire = harness();

      await wire.receive('\x02' + '1' + 'X'.repeat(ASTMHelperService.MAX_INCOMPLETE_BUFFER_BYTES + 1));

      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
      expect((wire.astmHelper as any).astmFrameBuffers.has('ANALYZER-1')).toBe(false);
      // Several megabytes pass through the byte-by-byte decoding, which takes
      // longer than the default timeout on a busy machine.
    }, 30_000);

    it('clears partial state on disconnect so a reconnect starts clean', async () => {
      const wire = harness();
      const frames = astmFrames(ABBOTT_M2000_HIV_VL);

      await wire.receive(ENQ + frames.slice(0, 3).join(''));
      wire.disconnect();
      await wire.receive(astmSession(astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED)));

      expect(wire.saved()).toHaveLength(1);
      expect(wire.saved()[0].order_id).toBe('SAMPLE-GX-001');
      expect(wire.raw()[0]).not.toContain('SAMPLE-M2000-001');
    });
  });

  describe('saves a message before its last frame is acknowledged', () => {
    const [header, patient, order, result, terminator] = ABBOTT_M2000_HIV_VL;
    const allButLast = ENQ + astmFrames([header, patient, order, result]).join('');
    const lastFrame = astmFrame(5, terminator + CR);
    const failOnce = (method: any) => method.mockImplementationOnce((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));

    it('answers the last frame only when the message and its result are saved', async () => {
      const wire = harness();
      let finishSave: () => void;
      wire.dbService.recordTestResultsTogether.mockImplementationOnce((_data: any, success: (row: any) => void) => {
        finishSave = () => success({ lastID: 1 });
      });

      await wire.receive(allButLast);
      await wire.receive(lastFrame + EOT);
      expect(wire.sent()).toHaveLength(5);

      finishSave();
      await wire.receive('');
      expect(wire.sent()).toEqual(Array(7).fill(ACK));
      expect(wire.raw()).toHaveLength(1);
    });

    it('asks for the last frame again when nothing could be saved, and then stores the result once', async () => {
      const wire = harness();
      failOnce(wire.dbService.recordRawData);
      failOnce(wire.dbService.recordTestResultsTogether);

      await wire.receive(allButLast + lastFrame);
      expect(wire.sent().at(-1)).toBe(NAK);
      expect(wire.saved()).toHaveLength(0);

      await wire.receive(lastFrame + EOT);
      expect(wire.sent().slice(-2)).toEqual([ACK, ACK]);
      expect(wire.saved().map(saved => saved.results)).toEqual(['1250']);
      expect(wire.raw()).toHaveLength(1);
      expect(wire.raw()[0].match(/L\|1/g)).toHaveLength(1);
    });

    it('saves the message at EOT when the instrument does not send the last frame again', async () => {
      const wire = harness();
      failOnce(wire.dbService.recordRawData);
      failOnce(wire.dbService.recordTestResultsTogether);

      await wire.receive(allButLast + lastFrame + EOT);

      expect(wire.sent().slice(-2)).toEqual([NAK, ACK]);
      expect(wire.saved()).toHaveLength(1);
      expect(wire.raw()[0]).toContain('L|1');
    });

    it('answers the last frame only when the raw data is saved too', async () => {
      const wire = harness();
      let finishSave: () => void;
      wire.dbService.recordRawData.mockImplementationOnce((_data: any, success: () => void) => { finishSave = success; });

      await wire.receive(allButLast + lastFrame + EOT);
      expect(wire.saved()).toHaveLength(1);
      expect(wire.sent()).toHaveLength(5);

      finishSave();
      await wire.receive('');
      expect(wire.sent()).toEqual(Array(7).fill(ACK));
    });

    it('stores nothing of a message that it asks for again, also when one order cannot be read', async () => {
      const wire = harness();
      const extract = wire.astmHelper.extractSampleResultFromASTM.bind(wire.astmHelper);
      vi.spyOn(wire.astmHelper, 'extractSampleResultFromASTM').mockImplementation((dataArray: any, partData: string) =>
        dataArray['O']?.[0]?.[2] === 'SAMPLE-BATCH-002' ? null : extract(dataArray, partData)
      );
      failOnce(wire.dbService.recordRawData);
      const frames = astmFrames(ABBOTT_M2000_BATCH);

      await wire.receive(ENQ + frames.join(''));
      expect(wire.sent().at(-1)).toBe(NAK);
      await wire.receive(frames.at(-1) + EOT);

      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-BATCH-001', 'SAMPLE-BATCH-003']);
      expect(wire.raw()).toHaveLength(1);
    });

    it('keeps the late line end of a refused frame out of the value that the frame continues', async () => {
      const wire = harness();
      const stream = ABBOTT_M2000_HIV_VL.join(CR) + CR;
      const cut = stream.indexOf('1250') + 2;
      const first = astmFrame(1, stream.slice(0, cut), { terminator: 'ETB' });
      const last = astmFrame(2, stream.slice(cut));
      failOnce(wire.dbService.recordRawData);
      failOnce(wire.dbService.recordTestResultsTogether);

      await wire.receive(ENQ + first + last.trimEnd());
      expect(wire.sent().at(-1)).toBe(NAK);
      await wire.receive(CR + LF);
      await wire.receive(last + EOT);

      expect(wire.saved().map(saved => saved.results)).toEqual(['1250']);
    });

    it('keeps both messages whole when the instrument goes on instead of sending a frame again', async () => {
      const wire = harness();
      const stream = ABBOTT_M2000_HIV_VL.join(CR) + CR;
      const cut = stream.indexOf('1250') + 2;
      failOnce(wire.dbService.recordRawData);
      failOnce(wire.dbService.recordTestResultsTogether);

      await wire.receive(ENQ + astmFrame(1, stream.slice(0, cut), { terminator: 'ETB' }) + astmFrame(2, stream.slice(cut))
        + astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED, 3).join('') + EOT);

      expect(wire.saved().map(saved => [saved.order_id, saved.results])).toEqual([
        ['SAMPLE-M2000-001', '1250'], ['SAMPLE-GX-001', 'Target Not Detected']
      ]);
    });

    it('stores the results that it can at EOT, also when the raw data cannot be saved', async () => {
      const wire = harness();
      failOnce(wire.dbService.recordRawData);
      failOnce(wire.dbService.recordTestResultsTogether);
      failOnce(wire.dbService.recordTestResults);

      await wire.receive(ENQ + astmFrames(ABBOTT_M2000_BATCH.slice(0, -1)).join('') + EOT);

      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-BATCH-002', 'SAMPLE-BATCH-003']);
    });

    it('counts as receiving while a next message of the session is not complete', async () => {
      const wire = harness();
      const next = astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED, 6);

      await wire.receive(allButLast + lastFrame + next.slice(0, -1).join(''));
      expect(wire.saved()).toHaveLength(1);
      expect(wire.connection.transmissionStatusSubject.value).toBe(true);

      await wire.receive(next.at(-1));
      expect(wire.saved()).toHaveLength(2);
      expect(wire.connection.transmissionStatusSubject.value).toBe(false);
    });

    it('keeps records that follow a saved message without a header', async () => {
      const wire = harness();

      await wire.receive(allButLast + lastFrame + astmFrames([
        terminator, orderRecord(1, 'SAMPLE-LATE', '^^^HIV1RNA'), resultRecord(1, '^^^HIV1RNA', '77', 'copies/mL')
      ], 6).join('') + EOT);

      expect(wire.raw()).toHaveLength(2);
      expect(wire.raw()[1]).toContain('SAMPLE-LATE');
      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-M2000-001', 'SAMPLE-LATE']);
    });

    it('stores the other results when the database refuses one of them', async () => {
      const wire = harness();
      failOnce(wire.dbService.recordTestResultsTogether);
      failOnce(wire.dbService.recordTestResults);

      await wire.receive(astmSession(astmFrames(ABBOTT_M2000_BATCH)));

      expect(wire.sent()).not.toContain(NAK);
      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-BATCH-002', 'SAMPLE-BATCH-003']);
      expect(wire.failures()).toEqual(['result_persistence_failed']);
    });

    it('saves the messages that wait behind a save when the instrument disconnects', async () => {
      const wire = harness();
      const save = wire.dbService.recordTestResultsTogether.getMockImplementation();
      let finishSave: () => void;
      wire.dbService.recordTestResultsTogether.mockImplementationOnce((records: any, success: any, failure: any) => {
        finishSave = () => save(records, success, failure);
      });

      await wire.receive(allButLast + lastFrame + astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED, 6).join('') + EOT);
      wire.disconnect();
      finishSave();
      await wire.receive('');

      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-M2000-001', 'SAMPLE-GX-001']);
      expect(wire.raw()).toHaveLength(2);
    });

    it('does not hold up the instrument for a result that the database refuses', async () => {
      const wire = harness();
      wire.failPersistence();

      await wire.receive(allButLast + lastFrame + EOT);

      expect(wire.sent()).not.toContain(NAK);
      expect(wire.raw()).toHaveLength(1);
      expect(wire.failures()).toContain('result_persistence_failed');
    });

    it('stores each message of a session once, also when a last frame is sent again', async () => {
      const wire = harness();
      const second = astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED, 6);

      await wire.receive(allButLast + lastFrame);
      await wire.receive(lastFrame);
      await wire.receive(second.join('') + second.at(-1) + EOT);

      expect(wire.sent()).not.toContain(NAK);
      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-M2000-001', 'SAMPLE-GX-001']);
      expect(wire.raw()).toHaveLength(2);
      expect(wire.failures()).toEqual([]);
    });

    it('still stores a message without a terminator at EOT', async () => {
      const wire = harness();

      await wire.receive(allButLast);
      expect(wire.saved()).toHaveLength(0);
      await wire.receive(EOT);

      expect(wire.saved()).toHaveLength(1);
    });

    it('recognises a terminator that is cut across two frames', async () => {
      const wire = harness();

      await wire.receive(allButLast + astmContinuationFrames(terminator, 2, 5).join(''));

      expect(wire.saved()).toHaveLength(1);
    });

    it('keeps a new session that starts while the save of the one before it is running', async () => {
      const wire = harness();
      let finishSave: () => void;
      wire.dbService.recordTestResultsTogether.mockImplementationOnce((_data: any, success: (row: any) => void) => {
        finishSave = () => success({ lastID: 1 });
      });
      const frames = astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED);

      await wire.receive(allButLast + lastFrame);
      wire.disconnect();
      await wire.receive(ENQ + frames.slice(0, 3).join(''));
      finishSave();
      await wire.receive(frames.slice(3).join('') + EOT);

      expect(wire.saved().map(saved => saved.order_id)).toEqual(['SAMPLE-GX-001']);
    });
  });

  describe('isolates instruments', () => {
    it('keeps interleaved frames from two analyzers apart', async () => {
      const first = createWireHarness({ protocol: 'astm-checksum', instrumentId: 'ANALYZER-A', port: 5001 });
      const second = createWireHarness({ protocol: 'astm-checksum', instrumentId: 'ANALYZER-B', port: 5002 });
      const framesA = astmFrames(ABBOTT_M2000_HIV_VL);
      const framesB = astmFrames(GENEXPERT_HIV_VL_NOT_DETECTED);

      await first.receive(ENQ + framesA[0]);
      await second.receive(ENQ + framesB[0] + framesB[1]);
      await first.receive(framesA.slice(1).join(''));
      await second.receive(framesB.slice(2).join('') + EOT);
      await first.receive(EOT);

      expect(second.saved()[0].order_id).toBe('SAMPLE-GX-001');
      expect(first.saved()[0].order_id).toBe('SAMPLE-M2000-001');
      expect(first.raw()[0]).not.toContain('SAMPLE-GX-001');
      expect(second.raw()[0]).not.toContain('SAMPLE-M2000-001');
    });
  });
});

describe('ASTM over the wire (without checksum)', () => {
  const harness = () => createWireHarness({ protocol: 'astm-nonchecksum', machineType: 'roche-elecsys' });

  // Without checksums there is no frame boundary to detect, so an analyzer in
  // this mode is expected to send each frame, and the final EOT, as its own
  // chunk and wait for the ACK, which is how E1381 sessions run anyway.
  const sendSession = async (wire: ReturnType<typeof harness>, frames: string[]) => {
    await wire.receive(ENQ);
    for (const frame of frames) {
      await wire.receive(frame);
    }
    await wire.receive(EOT);
  };

  it('stores a result from frames that carry no checksum at all', async () => {
    const wire = harness();
    const frames = ABBOTT_M2000_HIV_VL.map((record, index) => `\x02${(index + 1) % 8}${record}${CR}\x03${CR}${LF}`);

    await sendSession(wire, frames);

    expect(wire.sent()).toEqual(Array(frames.length + 2).fill(ACK));
    expect(wire.saved()).toHaveLength(1);
    expect(wire.saved()[0]).toMatchObject({ order_id: 'SAMPLE-M2000-001', results: '1250', test_unit: 'copies/mL' });
  });

  it('stores a result from bare records with no framing bytes', async () => {
    const wire = harness();

    await wire.receive(ABBOTT_M2000_HIV_VL.join(CR) + CR);
    await wire.receive(EOT);

    expect(wire.saved()).toHaveLength(1);
    expect(wire.saved()[0].order_id).toBe('SAMPLE-M2000-001');
  });

  it('never sends NAK, even for frames whose checksum digits are wrong', async () => {
    const wire = harness();
    const frames = ABBOTT_M2000_HIV_VL.map((record, index) => astmFrame(index + 1, record + CR, { checksum: 'ZZ' }));

    await sendSession(wire, frames);

    expect(wire.sent()).not.toContain(NAK);
    expect(wire.saved()).toHaveLength(1);
  });

  it('stores one result per patient in a batch upload', async () => {
    const wire = harness();

    await wire.receive(ABBOTT_M2000_BATCH.join(CR) + CR);
    await wire.receive(EOT);

    expect(wire.saved().map(result => result.order_id)).toEqual(['SAMPLE-BATCH-001', 'SAMPLE-BATCH-002', 'SAMPLE-BATCH-003']);
  });

  it('asks again for a whole message in one read that could not be saved, and stores it once', async () => {
    const wire = harness();
    const message = ABBOTT_M2000_BATCH.join(CR) + CR;
    wire.dbService.recordRawData.mockImplementationOnce((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));
    wire.dbService.recordTestResultsTogether.mockImplementationOnce((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));

    await wire.receive(message);
    expect(wire.sent()).toEqual([NAK]);
    await wire.receive(message);
    await wire.receive(EOT);

    expect(wire.sent()).toEqual([NAK, ACK, ACK]);
    expect(wire.saved()).toHaveLength(3);
  });

  it.each(['R|1', '|\\^&'])('takes back a whole frame that arrived in two reads, cut before %s', async cutBefore => {
    const wire = harness();
    const frame = astmFrame(1, ABBOTT_M2000_HIV_VL.join(CR) + CR);
    const cut = frame.indexOf(cutBefore);
    expect(cut).toBeGreaterThan(0);
    const failOnce = (method: any) => method.mockImplementationOnce((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));
    failOnce(wire.dbService.recordRawData);
    failOnce(wire.dbService.recordTestResultsTogether);

    await wire.receive(ENQ + frame.slice(0, cut));
    await wire.receive(frame.slice(cut));
    expect(wire.sent().at(-1)).toBe(NAK);
    await wire.receive(frame + EOT);

    expect(wire.saved().map(saved => saved.results)).toEqual(['1250']);
  });

  it('waits for the end of a terminator that is padded with a space', async () => {
    const wire = harness();

    await wire.receive(ABBOTT_M2000_HIV_VL.join(CR) + ' ');
    expect(wire.saved()).toHaveLength(0);

    await wire.receive(CR);
    expect(wire.saved()).toHaveLength(1);
  });

  it('saves before EOT also when the header is cut across two reads', async () => {
    const wire = harness();
    const stream = ENQ + astmFrames(ABBOTT_M2000_HIV_VL).join('');
    const cut = stream.indexOf('H|') + 1;

    await wire.receive(stream.slice(0, cut));
    await wire.receive(stream.slice(cut));

    expect(wire.saved()).toHaveLength(1);
  });

  it('keeps a refused message until EOT when the end of its frame arrives in another read', async () => {
    const wire = harness();
    const frame = `\x021${ABBOTT_M2000_HIV_VL.join(CR)}${CR}`;
    const failOnce = (method: any) => method.mockImplementationOnce((_data: any, _success: any, failure: (error: any) => void) => failure(new Error('disk full')));
    failOnce(wire.dbService.recordRawData);
    failOnce(wire.dbService.recordTestResultsTogether);

    await wire.receive(ENQ + frame);
    expect(wire.sent()).toEqual([ACK, NAK]);
    await wire.receive('\x03');
    await wire.receive(CR + LF);
    await wire.receive(EOT);

    expect(wire.saved()).toHaveLength(1);
    expect(wire.raw()[0]).toContain('L|1');
  });
});
