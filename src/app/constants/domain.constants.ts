export const CONNECTION_MODE = {
  SERVER: 'tcpserver',
  CLIENT: 'tcpclient'
} as const;

export type ConnectionMode = typeof CONNECTION_MODE[keyof typeof CONNECTION_MODE];

export const COMMUNICATION_PROTOCOL = {
  HL7: 'hl7',
  ASTM_CHECKSUM: 'astm-checksum',
  ASTM_NON_CHECKSUM: 'astm-nonchecksum'
} as const;

export type CommunicationProtocol = typeof COMMUNICATION_PROTOCOL[keyof typeof COMMUNICATION_PROTOCOL];

export const AUTO_CONNECT = {
  ENABLED: 'yes',
  DISABLED: 'no'
} as const;

export const LIMS_SYNC_STATUS = {
  PENDING: 0,
  SYNCED: 1,
  FAILED: 2
} as const;

export const BACKGROUND_INTERVAL_MS = {
  CONNECTION_STATUS: 5_000,
  MYSQL_HEALTH: 15_000,
  RESULT_API_RETRY_INITIAL: 30_000,
  RESULT_API_RETRY_MAX: 15 * 60_000,
  RESULT_API_IDLE: 5 * 60_000,
  LIMS_STATUS_PULL: 30_000,
  RESULT_REFRESH: 5 * 60_000,
  WAL_CHECKPOINT: 30 * 60_000
} as const;

/** The analyzer types an instrument can have, as Settings lists them. */
export const ANALYZER_TYPES: ReadonlyArray<{ maker: string; types: ReadonlyArray<{ value: string; label: string }> }> = [
  {
    maker: 'Roche',
    types: [
      { value: 'roche-cobas-taqman', label: 'Roche Cobas Taqman' },
      { value: 'roche-cobas-4800', label: 'Roche Cobas 4800' },
      { value: 'roche-cobas-5800', label: 'Roche Cobas 5800' },
      { value: 'roche-cobas-6800', label: 'Roche Cobas 6800/8800' }
    ]
  },
  {
    maker: 'Abbott',
    types: [
      { value: 'abbott-m2000', label: 'Abbott m2000' },
      { value: 'abbott-alinity-m', label: 'Abbott Alinity M' }
    ]
  },
  { maker: 'Cepheid', types: [{ value: 'cepheid-genexpert', label: 'Cepheid GeneXpert' }] },
  {
    maker: 'Other',
    types: [
      { value: 'other-astm-nonchecksum', label: 'Other ASTM (without checksum)' },
      { value: 'other-astm-checksum', label: 'Other ASTM (with checksum)' },
      { value: 'other-hl7', label: 'Other HL7' }
    ]
  }
];

/** The name of an analyzer type. A type this version does not list shows as it is stored. */
export function analyzerTypeLabel(value: string): string {
  return ANALYZER_TYPES.flatMap(group => group.types).find(type => type.value === value)?.label ?? value ?? '';
}

export const PROTOCOL_LABELS: Readonly<Record<CommunicationProtocol, string>> = {
  [COMMUNICATION_PROTOCOL.ASTM_CHECKSUM]: 'ASTM (with checksum)',
  [COMMUNICATION_PROTOCOL.ASTM_NON_CHECKSUM]: 'ASTM (without checksum)',
  [COMMUNICATION_PROTOCOL.HL7]: 'HL7'
};

export function protocolLabel(protocol: string): string {
  return PROTOCOL_LABELS[protocol as CommunicationProtocol] ?? protocol ?? '';
}
