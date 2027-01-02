import { describe, expect, it, vi } from 'vitest';
import { IntelisConnectionService } from './intelis-connection.service';
import {
  buildIntelisApiUrl,
  formatIntelisConnectionCode,
  getIntelisResultDeliveryLimits,
  isValidIntelisConnectionCode,
  normalizeIntelisBaseUrl,
  normalizeIntelisConnectionCode,
  planIntelisResultBatches
} from '../../../shared/intelis-connection';

describe('InteLIS URL contract', () => {
  it('normalizes a secure base URL and builds the versioned endpoint', () => {
    expect(normalizeIntelisBaseUrl(' https://vlsm.test/ ')).toBe('https://vlsm.test');
    expect(normalizeIntelisBaseUrl('https://vlsm.test/vlsm///')).toBe('https://vlsm.test/vlsm');
    expect(normalizeIntelisBaseUrl('https://vlsm.test/a/b')).toBe('https://vlsm.test/a/b');
    expect(buildIntelisApiUrl('https://vlsm.test/', 'connection'))
      .toBe('https://vlsm.test/api/v1/interface/connection');
    expect(buildIntelisApiUrl('https://vlsm.test/', 'results'))
      .toBe('https://vlsm.test/api/v1/interface/results');
  });

  it('rejects insecure or credential-bearing URLs', () => {
    for (const url of ['http://vlsm.test', 'http://192.168.1.20', 'ftp://vlsm.test']) {
      expect(() => normalizeIntelisBaseUrl(url)).toThrow(/https:\/\//);
    }
    expect(() => normalizeIntelisBaseUrl('https://user:secret@vlsm.test')).toThrow(/cannot contain credentials/);
    expect(() => normalizeIntelisBaseUrl('https://vlsm.test?facility=1')).toThrow(/query parameters/);
  });
});

describe('InteLIS result delivery contract', () => {
  const row = (id: number, orderId: string, testId = orderId) => ({
    id,
    order_id: orderId,
    test_id: testId,
    test_type: 'HIV',
    results: '1250',
    test_unit: 'cp/mL',
    machine_used: 'ANALYZER-1'
  });

  it('uses only server-advertised result limits', () => {
    const profile = {
      capabilities: { operations: { resultsWrite: true } },
      limits: { results: { maxItems: 250, maxBodyBytes: 1_000_000 } }
    } as any;

    expect(getIntelisResultDeliveryLimits(profile)).toEqual({
      maxItems: 250,
      maxBodyBytes: 1_000_000
    });
    expect(getIntelisResultDeliveryLimits({
      ...profile,
      capabilities: { operations: { resultsWrite: false } }
    })).toBeNull();
  });

  it('never splits a duplicate-unit comparison group', () => {
    const plan = planIntelisResultBatches(
      [row(1, 'SAMPLE-1'), row(2, 'SAMPLE-1'), row(3, 'SAMPLE-2')],
      { maxItems: 1, maxBodyBytes: 1_000_000 }
    );

    expect(plan.oversizedResultIds).toEqual([1, 2]);
    expect(plan.batches).toEqual([[row(3, 'SAMPLE-2')]]);
  });

  it('packs complete identifier groups within the advertised item limit', () => {
    const plan = planIntelisResultBatches(
      [row(1, 'SAMPLE-1'), row(2, 'SAMPLE-1'), row(3, 'SAMPLE-2')],
      { maxItems: 2, maxBodyBytes: 1_000_000 }
    );

    expect(plan.batches.map(batch => batch.map(result => result.id))).toEqual([[1, 2], [3]]);
    expect(plan.oversizedResultIds).toEqual([]);
  });

  it('sends each run of a control on its own, so many runs are never too large', () => {
    const control = (id: number) => ({ ...row(id, 'HIV_NEG'), control_type: 'negative' });
    const plan = planIntelisResultBatches(
      [control(1), control(2), control(3)],
      { maxItems: 2, maxBodyBytes: 1_000_000 }
    );

    expect(plan.batches.map(batch => batch.map(result => result.id))).toEqual([[1, 2], [3]]);
    expect(plan.oversizedResultIds).toEqual([]);
  });
});

describe('InteLIS Connection Code contract', () => {
  it('formats a manually entered code into three readable groups', () => {
    expect(formatIntelisConnectionCode('abcd efgh-jkmp')).toBe('ABCD-EFGH-JKMP');
  });

  it('normalizes common look-alike characters', () => {
    expect(normalizeIntelisConnectionCode('oilU-2345-6789')).toBe('011V23456789');
  });

  it('accepts exactly 12 normalized characters', () => {
    expect(isValidIntelisConnectionCode('ABCD-EFGH-JKMP')).toBe(true);
    expect(isValidIntelisConnectionCode('ABCD-EFGH')).toBe(false);
    expect(isValidIntelisConnectionCode('ABCD-EFGH-JKMP-Q')).toBe(false);
  });
});

describe('IntelisConnectionService', () => {
  function createService(response: any) {
    const electron = {
      isElectron: true,
      ipcRenderer: { invoke: vi.fn().mockResolvedValue(response) }
    } as any;
    return { service: new IntelisConnectionService(electron), electron };
  }

  it('activates through the main process without exposing a credential', async () => {
    const state = {
      configured: true,
      baseUrl: 'https://vlsm.test',
      installation: {
        installationId: 'server-id',
        sourceInstallationId: 'source-id',
        displayName: 'Lab computer',
        scopes: ['connection:read'],
        credentialVersion: 1
      }
    };
    const { service, electron } = createService({ ok: true, data: state });

    const result = await service.connect({
      baseUrl: 'https://vlsm.test',
      connectionCode: 'ABCD-EFGH-JKMP',
      displayName: 'Lab computer'
    });

    expect(result.data).toEqual(state);
    expect((result.data as any).credential).toBeUndefined();
    expect((result.data as any).encryptedCredential).toBeUndefined();
    expect((result.data as any).installation.credential).toBeUndefined();
    expect(electron.ipcRenderer.invoke).toHaveBeenCalledWith('intelis-connection-connect', {
      baseUrl: 'https://vlsm.test',
      connectionCode: 'ABCD-EFGH-JKMP',
      displayName: 'Lab computer'
    });
  });

  it('adopts the canonical identity returned after reconnect', async () => {
    const { service } = createService({
      ok: true,
      data: {
        configured: true,
        installation: {
          installationId: 'existing-server-id',
          sourceInstallationId: 'existing-source-id',
          displayName: 'Existing installation',
          scopes: ['connection:read'],
          credentialVersion: 3
        }
      }
    });

    await service.connect({ baseUrl: 'https://vlsm.test', connectionCode: 'ABCD-EFGH-JKMP', displayName: '' });

    expect(service.currentState().installation).toMatchObject({
      installationId: 'existing-server-id',
      sourceInstallationId: 'existing-source-id',
      credentialVersion: 3
    });
  });

  it('retains revoked state returned by a failed refresh', async () => {
    const revoked = {
      configured: true,
      health: 'revoked',
      lastError: { code: 'invalid_credential', message: 'Credential revoked', httpStatus: 401 }
    };
    const { service } = createService({ ok: false, data: revoked, error: revoked.lastError });

    const result = await service.refresh();

    expect(result.ok).toBe(false);
    expect(service.currentState()).toEqual(revoked);
  });

  it('submits result rows through the credential-owning main process', async () => {
    const response = {
      ok: true,
      data: {
        status: 'success',
        imported: 1,
        results: [{ id: 7, outcome: 'accepted', limsSyncStatus: 1, reason: 'updated' }]
      }
    };
    const { service, electron } = createService(response);
    const rows = [{
      id: 7,
      order_id: 'SAMPLE-7',
      test_id: 'SAMPLE-7',
      test_type: 'HIV',
      results: '1250',
      test_unit: 'cp/mL',
      machine_used: 'ANALYZER-1'
    }];

    await service.submitResults(rows);

    expect(electron.ipcRenderer.invoke).toHaveBeenCalledWith('intelis-results-submit', { results: rows });
  });
});
