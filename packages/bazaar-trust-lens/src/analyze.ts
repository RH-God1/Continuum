import {
  CAPABILITY_DIMENSIONS,
  type BazaarCandidate,
  type BazaarToolObservation,
  type BlastRadius,
  type BlastRadiusFinding,
  type CandidateCapabilityReport,
  type CandidateExposureLabel,
  type CapabilityDimension,
  type CapabilityExposure,
  type CapabilitySignal,
  type EvidenceEntry,
  type EvidenceKind,
  type ExposureLevel,
  type TransparencyFinding,
} from './types.js';
import { fingerprintObservableSurface } from './fingerprint.js';

interface ToolClassification {
  readonly tool: BazaarToolObservation;
  readonly toolIndex: number;
  readonly evidenceId: string;
  readonly text: string;
  readonly dimensions: ReadonlySet<CapabilityDimension>;
  readonly irreversible: boolean;
  readonly batch: boolean;
  readonly authorityChange: boolean;
  readonly financialAction: boolean;
  readonly privateData: boolean;
  /** A public tool that delegates to an unspecified downstream action. */
  readonly opaqueActionBroker: boolean;
  readonly radii: ReadonlySet<BlastRadius>;
}

const words = (value: string): string =>
  value
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/[^A-Za-z0-9]+/gu, ' ')
    .toLowerCase()
    .trim();

const has = (text: string, terms: readonly string[]): boolean =>
  terms.some((term) => text.includes(term));

const READ_TERMS = [
  ' get ',
  ' list ',
  ' search ',
  ' read ',
  ' retrieve ',
  ' fetch ',
  ' find ',
  ' lookup ',
  ' download ',
  ' inspect ',
  ' show ',
  ' query ',
  ' view ',
] as const;
const WRITE_TERMS = [
  ' create ',
  ' update ',
  ' modify ',
  ' patch ',
  ' put ',
  ' set ',
  ' add ',
  ' assign ',
  ' upload ',
  ' replace ',
  ' rename ',
  ' archive ',
  ' restore ',
  ' untrash ',
  ' mark ',
] as const;
const DELETE_TERMS = [
  ' delete ',
  ' remove ',
  ' trash ',
  ' purge ',
  ' destroy ',
  ' erase ',
] as const;
const COMMUNICATE_TERMS = [
  ' send ',
  ' send email ',
  ' send message ',
  ' post message ',
  ' publish ',
  ' tweet ',
  ' reply ',
  ' comment ',
  ' notify ',
  ' broadcast ',
  ' share ',
  ' invite ',
] as const;
const FINANCIAL_TERMS = [
  ' payment ',
  ' pay ',
  ' charge ',
  ' refund ',
  ' invoice ',
  ' checkout ',
  ' payout ',
  ' transfer ',
  ' transaction ',
  ' subscription ',
  ' price ',
  ' balance ',
  ' billing ',
] as const;
const FINANCIAL_ACTION_TERMS = [
  ' pay ',
  ' charge ',
  ' refund ',
  ' checkout ',
  ' payout ',
  ' transfer ',
  ' create invoice ',
  ' update subscription ',
  ' cancel subscription ',
] as const;
const AUTHORITY_TERMS = [
  ' oauth ',
  ' authenticated ',
  ' authentication ',
  ' credential ',
  ' permission ',
  ' role ',
  ' admin ',
  ' member ',
  ' invite ',
  ' access scope ',
  ' account ',
  ' api key ',
] as const;
const AUTHORITY_CHANGE_TERMS = [
  ' permission ',
  ' role ',
  ' admin ',
  ' invite ',
  ' revoke ',
  ' credential ',
  ' api key ',
  ' connect account ',
  ' update member ',
  ' remove member ',
] as const;
const PRIVATE_DATA_TERMS = [
  ' email ',
  ' mailbox ',
  ' message ',
  ' calendar ',
  ' contact ',
  ' profile ',
  ' attachment ',
  ' document ',
  ' file ',
  ' customer ',
  ' draft ',
] as const;
const IRREVERSIBLE_TERMS = [
  ' permanent ',
  ' cannot be undone ',
  ' irreversible ',
  ' purge ',
] as const;
const OPAQUE_ACTION_BROKER_TERMS = [
  ' execute action ',
  ' execute a specific tool action ',
  ' invoke action ',
  ' invoke tool ',
  ' call tool ',
  ' tools call ',
  ' tool action with ',
] as const;
const AUTHORITY_CONNECTION_CHANGE_TERMS = [
  ' connect user ',
  ' initiate an oauth connection ',
  ' create oauth connection ',
  ' authorize user ',
] as const;

const paddedToolText = (tool: BazaarToolObservation): string =>
  ` ${words(
    [tool.name, tool.slug ?? '', tool.description ?? '', tool.method ?? ''].join(
      ' ',
    ),
  )} `;

const dimensionSetFor = (
  tool: BazaarToolObservation,
  text: string,
): ReadonlySet<CapabilityDimension> => {
  const dimensions = new Set<CapabilityDimension>();
  const explicitMutation =
    has(text, WRITE_TERMS) ||
    has(text, DELETE_TERMS) ||
    has(text, COMMUNICATE_TERMS) ||
    has(text, FINANCIAL_ACTION_TERMS) ||
    has(text, AUTHORITY_CONNECTION_CHANGE_TERMS) ||
    has(text, OPAQUE_ACTION_BROKER_TERMS);
  const readShapedPost =
    tool.method === 'POST' && has(text, READ_TERMS) && !explicitMutation;
  if (tool.method === 'GET' || has(text, READ_TERMS)) dimensions.add('read');
  // A public POST/PUT/PATCH method is evidence of a mutating transport
  // surface even when the action name is generic (for example ExecuteAction).
  // A clearly read-shaped POST remains read-only so an RPC-style search body
  // is not automatically called a mutation. This still describes exposure,
  // not that a particular mutation will occur.
  if (
    (tool.method === 'POST' && !readShapedPost) ||
    tool.method === 'PUT' ||
    tool.method === 'PATCH' ||
    has(text, WRITE_TERMS)
  ) {
    dimensions.add('write');
  }
  if (tool.method === 'DELETE' || has(text, DELETE_TERMS)) {
    dimensions.add('delete');
  }
  if (has(text, COMMUNICATE_TERMS)) dimensions.add('communicate');
  if (has(text, FINANCIAL_TERMS)) dimensions.add('financial');
  if (has(text, AUTHORITY_TERMS)) dimensions.add('authority');
  return dimensions;
};

const radiiFor = (
  text: string,
  dimensions: ReadonlySet<CapabilityDimension>,
): ReadonlySet<BlastRadius> => {
  const radii = new Set<BlastRadius>();
  if (has(text, [' local ', ' localhost ', ' file system ', ' filesystem ', ' on device '])) {
    radii.add('local');
  }
  if (
    has(text, [
      ' email ',
      ' mailbox ',
      ' calendar ',
      ' contact ',
      ' personal ',
      ' draft ',
      ' task ',
    ])
  ) {
    radii.add('personal');
  }
  if (
    has(text, [
      ' slack ',
      ' channel ',
      ' workspace ',
      ' repository ',
      ' repo ',
      ' pull request ',
      ' issue ',
      ' project ',
      ' team ',
      ' collaborator ',
    ])
  ) {
    radii.add('team');
  }
  if (has(text, [' publish ', ' public ', ' tweet ', ' broadcast '])) {
    radii.add('public');
  }
  if (dimensions.has('financial')) radii.add('financial');
  if (
    has(text, [
      ' account wide ',
      ' entire account ',
      ' all messages ',
      ' batch delete ',
      ' batch modify ',
      ' workspace admin ',
    ])
  ) {
    radii.add('account_wide');
  }
  return radii;
};

class EvidenceLedger {
  readonly observed: EvidenceEntry[] = [];
  readonly inferred: EvidenceEntry[] = [];
  readonly unknown: EvidenceEntry[] = [];

  add(
    kind: EvidenceKind,
    id: string,
    statement: string,
    sourceField: string,
    toolName: string | null = null,
  ): string {
    const entry: EvidenceEntry = {
      id,
      kind,
      statement,
      sourceField,
      toolName,
    };
    this[kind].push(entry);
    return id;
  }
}

const classifyTools = (
  candidate: BazaarCandidate,
  ledger: EvidenceLedger,
): readonly ToolClassification[] =>
  candidate.tools.map((tool, toolIndex) => {
    const evidenceId = ledger.add(
      'observed',
      `obs.tool.${String(toolIndex + 1).padStart(3, '0')}`,
      `Bazaar returned tool ${tool.name}${tool.method === null ? '' : ` with method ${tool.method}`}.`,
      `tools[${String(toolIndex)}]`,
      tool.name,
    );
    const text = paddedToolText(tool);
    const dimensions = dimensionSetFor(tool, text);
    return {
      tool,
      toolIndex,
      evidenceId,
      text,
      dimensions,
      irreversible: has(text, IRREVERSIBLE_TERMS),
      batch: has(text, [' batch ', ' many ', ' all ']),
      authorityChange:
        has(text, AUTHORITY_CHANGE_TERMS) ||
        has(text, AUTHORITY_CONNECTION_CHANGE_TERMS),
      financialAction: has(text, FINANCIAL_ACTION_TERMS),
      privateData: has(text, PRIVATE_DATA_TERMS),
      opaqueActionBroker: has(text, OPAQUE_ACTION_BROKER_TERMS),
      radii: radiiFor(text, dimensions),
    };
  });

const exposureLevel = (
  dimension: CapabilityDimension,
  matches: readonly ToolClassification[],
): ExposureLevel => {
  if (matches.length === 0) return 'none_observed';
  switch (dimension) {
    case 'read':
      return matches.length >= 4 || matches.some((match) => match.privateData)
        ? 'high'
        : matches.length >= 2
          ? 'medium'
          : 'low';
    case 'write':
      return matches.length >= 3 || matches.some((match) => match.batch)
        ? 'high'
        : matches.length >= 1
          ? 'medium'
          : 'low';
    case 'delete':
      return matches.some((match) => match.irreversible || match.batch) ||
        matches.length >= 2
        ? 'high'
        : 'medium';
    case 'communicate':
      return matches.some((match) =>
        has(match.text, [' send ', ' publish ', ' broadcast ', ' tweet ']),
      )
        ? 'high'
        : 'medium';
    case 'financial':
      return matches.some((match) => match.financialAction) ? 'high' : 'medium';
    case 'authority':
      return matches.some((match) => match.authorityChange) ? 'high' : 'medium';
  }
};

const capabilitySummary = (
  dimension: CapabilityDimension,
  level: ExposureLevel,
  count: number,
): string => {
  if (level === 'unknown') {
    return 'The public detail did not expose a usable tool surface for this dimension.';
  }
  if (level === 'none_observed') {
    return `No ${dimension} action was found in the currently returned tool metadata.`;
  }
  return `${String(count)} returned tool${count === 1 ? '' : 's'} suggest ${dimension} capability; ${level} describes observed catalog exposure, not runtime permission or safety.`;
};

const buildCapabilityExposure = (
  candidate: BazaarCandidate,
  classified: readonly ToolClassification[],
  ledger: EvidenceLedger,
): readonly CapabilityExposure[] =>
  CAPABILITY_DIMENSIONS.map((dimension) => {
    if (candidate.toolSurface !== 'observed' || candidate.tools.length === 0) {
      const evidenceId = ledger.add(
        'unknown',
        `unk.capability.${dimension}`,
        `The public detail does not expose enough tool metadata to determine ${dimension} capability.`,
        'tools',
      );
      return {
        dimension,
        level: 'unknown',
        basis: 'unknown',
        summary: capabilitySummary(dimension, 'unknown', 0),
        matchedTools: [],
        evidenceIds: [evidenceId],
      };
    }
    const matches = classified.filter((item) =>
      item.dimensions.has(dimension),
    );
    const opaqueBrokers = classified.filter((item) => item.opaqueActionBroker);
    if (
      matches.length === 0 &&
      opaqueBrokers.length > 0 &&
      ['delete', 'communicate', 'financial'].includes(dimension)
    ) {
      const evidenceId = ledger.add(
        'unknown',
        `unk.capability.${dimension}.opaque_action_broker`,
        `A returned generic action broker can dispatch downstream tools whose ${dimension} behavior was not exposed by the public detail.`,
        'tools',
      );
      return {
        dimension,
        level: 'unknown',
        basis: 'unknown',
        summary: `The public detail exposes generic action execution, so absence of ${dimension} capability cannot be established from the returned tool subset.`,
        matchedTools: opaqueBrokers.map((item) => item.tool.name),
        evidenceIds: [
          evidenceId,
          ...opaqueBrokers.map((item) => item.evidenceId),
        ],
      };
    }
    const level = exposureLevel(dimension, matches);
    if (matches.length === 0) {
      const evidenceId = ledger.add(
        'inferred',
        `inf.capability.${dimension}`,
        `No ${dimension} pattern was found in the currently returned tool metadata.`,
        'tools',
      );
      return {
        dimension,
        level,
        basis: 'inferred',
        summary: capabilitySummary(dimension, level, 0),
        matchedTools: [],
        evidenceIds: [evidenceId],
      };
    }
    const evidenceId = ledger.add(
      'inferred',
      `inf.capability.${dimension}`,
      `${dimension} capability was inferred from ${String(matches.length)} returned tool metadata entr${matches.length === 1 ? 'y' : 'ies'}.`,
      'tools',
    );
    return {
      dimension,
      level,
      basis: 'inferred',
      summary: capabilitySummary(dimension, level, matches.length),
      matchedTools: matches.map((match) => match.tool.name),
      evidenceIds: [evidenceId, ...matches.map((match) => match.evidenceId)],
    };
  });

const buildBlastRadius = (
  candidate: BazaarCandidate,
  classified: readonly ToolClassification[],
  ledger: EvidenceLedger,
): readonly BlastRadiusFinding[] => {
  if (candidate.toolSurface !== 'observed' || candidate.tools.length === 0) {
    const evidenceId = ledger.add(
      'unknown',
      'unk.blast_radius',
      'Blast radius cannot be determined without a usable public tool surface.',
      'tools',
    );
    return [
      {
        radius: 'unknown',
        basis: 'unknown',
        summary: 'Public metadata is insufficient to infer an impact radius.',
        evidenceIds: [evidenceId],
      },
    ];
  }
  const findings: BlastRadiusFinding[] = [];
  const ordered: readonly BlastRadius[] = [
    'local',
    'personal',
    'team',
    'public',
    'financial',
    'account_wide',
  ];
  for (const radius of ordered) {
    const matches = classified.filter((item) => item.radii.has(radius));
    if (matches.length === 0) continue;
    const evidenceId = ledger.add(
      'inferred',
      `inf.blast_radius.${radius}`,
      `${radius} impact radius was inferred from returned tool names and descriptions.`,
      'tools',
    );
    findings.push({
      radius,
      basis: 'inferred',
      summary: `${radius} is a candidate impact radius; tenant policy and runtime scopes were not observed.`,
      evidenceIds: [evidenceId, ...matches.map((match) => match.evidenceId)],
    });
  }
  if (findings.length > 0) return findings;
  const evidenceId = ledger.add(
    'unknown',
    'unk.blast_radius',
    'Returned tool metadata did not contain enough resource context to infer blast radius.',
    'tools',
  );
  return [
    {
      radius: 'unknown',
      basis: 'unknown',
      summary: 'No impact radius could be inferred from the current catalog fields.',
      evidenceIds: [evidenceId],
    },
  ];
};

const restrictionClaim = (value: string | null): boolean => {
  if (value === null) return false;
  const text = ` ${words(value)} `;
  return has(text, [
    ' read only ',
    ' readonly ',
    ' non mutating ',
    ' never modifies ',
    ' without modifying ',
    ' summary only ',
  ]);
};

const narrowPurposeClaim = (value: string | null): boolean => {
  if (value === null) return false;
  const text = ` ${words(value)} `;
  const narrow = has(text, [
    ' summarizer ',
    ' summary ',
    ' digest ',
    ' monitor ',
    ' search ',
    ' read ',
    ' report ',
  ]);
  const declaresBroadActions = has(text, [
    ' full crud ',
    ' manage ',
    ' send ',
    ' delete ',
    ' update ',
    ' modify ',
    ' create ',
    ' publish ',
    ' payment ',
  ]);
  return narrow && !declaresBroadActions;
};

const buildSignals = (
  candidate: BazaarCandidate,
  classified: readonly ToolClassification[],
  exposure: readonly CapabilityExposure[],
  unknownEvidenceIds: readonly string[],
): readonly CapabilitySignal[] => {
  const usableTools =
    candidate.toolSurface === 'observed' && candidate.tools.length > 0;
  const broadActionTools = classified.filter(
    (item) =>
      item.dimensions.has('write') ||
      item.dimensions.has('delete') ||
      item.dimensions.has('communicate') ||
      item.dimensions.has('financial') ||
      item.authorityChange,
  );
  const sensitiveTools = classified.filter(
    (item) =>
      item.dimensions.has('delete') ||
      item.dimensions.has('financial') ||
      item.authorityChange,
  );
  const sideEffectTools = classified.filter(
    (item) =>
      item.dimensions.has('write') ||
      item.dimensions.has('delete') ||
      item.dimensions.has('communicate') ||
      item.financialAction ||
      item.authorityChange,
  );
  const opaqueActionTools = classified.filter((item) => item.opaqueActionBroker);
  const nameRestricted = restrictionClaim(candidate.name);
  const descriptionRestricted =
    restrictionClaim(candidate.description) ||
    narrowPurposeClaim(candidate.description);
  const nameMismatch = nameRestricted && broadActionTools.length > 0;
  const scopeMismatch = descriptionRestricted && broadActionTools.length > 0;
  const declaredObservedMismatchEvidenceIds = candidate.normalizationIssues
    .flatMap((issue, index) =>
      issue.startsWith('declared_tool_count_mismatch:')
        ? [`obs.normalization.${String(index + 1).padStart(3, '0')}`]
        : [],
    );
  const declaredObservedMismatch =
    usableTools && declaredObservedMismatchEvidenceIds.length > 0;
  const transparencyGapIds = [...unknownEvidenceIds];
  const profileUnknown = exposure.filter((item) => item.level === 'unknown');

  return [
    {
      type: 'name_capability_mismatch',
      finding: !usableTools
        ? 'indeterminate'
        : nameMismatch
          ? 'detected'
          : nameRestricted
            ? 'not_detected'
            : 'indeterminate',
      summary: !usableTools
        ? 'Name-to-capability comparison requires a public tool surface.'
        : nameMismatch
          ? 'The name makes a restrictive claim while returned tools expose broader actions.'
          : nameRestricted
            ? 'The restrictive name claim was not contradicted by the returned public tools.'
            : 'The name makes no restrictive capability claim, so this comparison is not applicable and does not establish consistency.',
      evidenceIds: nameMismatch
        ? broadActionTools.map((item) => item.evidenceId)
        : [],
    },
    {
      type: 'declared_observed_scope_mismatch',
      finding: !usableTools
        ? 'indeterminate'
        : scopeMismatch || declaredObservedMismatch
          ? 'detected'
          : candidate.description === null || !descriptionRestricted
            ? 'indeterminate'
            : 'not_detected',
      summary:
        !usableTools
          ? 'A declared-versus-observed comparison is not supported without a usable tool surface.'
          : declaredObservedMismatch
            ? 'The catalog-declared tool count differs from the returned public tool subset; observed scope is incomplete and must not be treated as the full capability surface.'
            : candidate.description === null
              ? 'A stated-purpose comparison is not supported because no public description was returned.'
            : !descriptionRestricted
              ? 'The description makes no narrow or restrictive purpose claim, so this comparison is not applicable and does not establish consistency.'
          : scopeMismatch
            ? 'Returned app actions appear broader than the narrowly stated purpose; necessity was not proven.'
            : 'No conservative declared-versus-observed scope mismatch was detected.',
      evidenceIds: [
        ...declaredObservedMismatchEvidenceIds,
        ...(scopeMismatch
          ? broadActionTools.map((item) => item.evidenceId)
          : []),
      ],
    },
    {
      type: 'sensitive_action',
      finding: !usableTools
        ? 'indeterminate'
        : sensitiveTools.length > 0
          ? 'detected'
          : opaqueActionTools.length > 0
            ? 'indeterminate'
            : 'not_detected',
      summary: !usableTools
        ? 'Sensitive actions cannot be excluded without tool metadata.'
        : sensitiveTools.length > 0
          ? 'Returned metadata includes destructive, financial, or authority-changing action patterns.'
          : opaqueActionTools.length > 0
            ? 'A generic action broker is exposed, but its downstream destructive, financial, and authority-changing actions were not enumerated.'
            : 'No destructive, financial, or authority-changing pattern was found in returned tools.',
      evidenceIds: (sensitiveTools.length > 0
        ? sensitiveTools
        : opaqueActionTools
      ).map((item) => item.evidenceId),
    },
    {
      type: 'external_side_effect',
      finding: !usableTools
        ? 'indeterminate'
        : sideEffectTools.length > 0
          ? 'detected'
          : opaqueActionTools.length > 0
            ? 'indeterminate'
            : 'not_detected',
      summary: !usableTools
        ? 'External side effects cannot be assessed without a tool surface.'
        : sideEffectTools.length > 0
          ? 'Returned tools suggest actions that can change or communicate through an external service.'
          : opaqueActionTools.length > 0
            ? 'A generic action broker is exposed, so external side effects cannot be excluded from the public subset.'
            : 'No external mutation or communication pattern was found in returned tools.',
      evidenceIds: (sideEffectTools.length > 0
        ? sideEffectTools
        : opaqueActionTools
      ).map((item) => item.evidenceId),
    },
    {
      type: 'source_transparency',
      finding: transparencyGapIds.length > 0 ? 'detected' : 'not_detected',
      summary:
        transparencyGapIds.length > 0
          ? 'Catalog provenance and implementation transparency are incomplete.'
          : 'No catalog transparency gap was recorded.',
      evidenceIds: transparencyGapIds,
    },
    {
      type: 'incomplete_evidence',
      finding:
        unknownEvidenceIds.length > 0 || profileUnknown.length > 0
          ? 'detected'
          : 'not_detected',
      summary:
        unknownEvidenceIds.length > 0 || profileUnknown.length > 0
          ? 'The public catalog does not establish complete schemas, effective scopes, runtime policy, rollback, or source behavior.'
          : 'No evidence gap was recorded by this bounded catalog parser.',
      evidenceIds: unknownEvidenceIds,
    },
  ];
};

const buildTransparency = (
  candidate: BazaarCandidate,
  knownIds: Readonly<Record<string, string | undefined>>,
  unknownIds: Readonly<Record<string, string>>,
): readonly TransparencyFinding[] => [
  {
    field: 'provider_label',
    state: candidate.provider === null ? 'not_observed' : 'observed',
    summary:
      candidate.provider === null
        ? 'No provider label was returned.'
        : `Bazaar returned provider label ${candidate.provider}; this does not prove publisher identity.`,
    evidenceIds:
      knownIds['provider'] === undefined ? [unknownIds['provider']!] : [knownIds['provider']],
  },
  {
    field: 'publisher_identity',
    state: 'not_observed',
    summary: 'The public fields do not establish a verified legal publisher identity.',
    evidenceIds: [unknownIds['publisherIdentity']!],
  },
  {
    field: 'bazaar_tier',
    state: candidate.tier === null ? 'not_observed' : 'observed',
    summary:
      candidate.tier === null
        ? 'No Bazaar tier was returned.'
        : `Bazaar tier ${candidate.tier} is a catalog field, not a Continuum safety finding.`,
    evidenceIds:
      knownIds['tier'] === undefined ? [unknownIds['tier']!] : [knownIds['tier']],
  },
  {
    field: 'tool_surface',
    state: candidate.toolSurface === 'observed' ? 'partial' : 'not_observed',
    summary:
      candidate.toolSurface === 'observed'
        ? `${String(candidate.tools.length)} tool metadata entries were returned; completeness is not guaranteed.`
        : 'No usable public tool surface was returned.',
    evidenceIds:
      candidate.tools.length > 0
        ? candidate.tools.map((_, index) =>
            `obs.tool.${String(index + 1).padStart(3, '0')}`,
          )
        : [unknownIds['toolSurface']!],
  },
  {
    field: 'tool_schemas',
    state: 'not_observed',
    summary: 'Complete input/output Tool Schemas were not observed in the public detail.',
    evidenceIds: [unknownIds['toolSchemas']!],
  },
  {
    field: 'account_connection',
    state: candidate.authType === null ? 'not_observed' : 'partial',
    summary:
      candidate.authType === null
        ? 'Effective account connection method and scopes were not established.'
        : `Catalog authType ${candidate.authType} was returned, but effective grants were not observed.`,
    evidenceIds:
      knownIds['authType'] === undefined
        ? [unknownIds['accountConnection']!]
        : [knownIds['authType'], unknownIds['effectiveScopes']!],
  },
  {
    field: 'version_metadata',
    state:
      candidate.version !== null || candidate.createdAt !== null
        ? 'partial'
        : 'not_observed',
    summary:
      candidate.version !== null || candidate.createdAt !== null
        ? 'Some version or creation metadata was returned; change history was not.'
        : 'No version or creation metadata was returned.',
    evidenceIds:
      knownIds['version'] !== undefined
        ? [knownIds['version']]
        : knownIds['createdAt'] !== undefined
          ? [knownIds['createdAt']]
          : [unknownIds['version']!],
  },
  {
    field: 'rollback_information',
    state: 'not_observed',
    summary: 'Rollback or compensation behavior was not exposed.',
    evidenceIds: [unknownIds['rollback']!],
  },
  {
    field: 'source_code',
    state: 'not_observed',
    summary: 'Source code provenance was not exposed by the public detail.',
    evidenceIds: [unknownIds['sourceCode']!],
  },
];

const assessmentFor = (
  candidate: BazaarCandidate,
  exposure: readonly CapabilityExposure[],
): { readonly label: CandidateExposureLabel; readonly summary: string } => {
  if (candidate.toolSurface !== 'observed' || candidate.tools.length === 0) {
    return {
      label: 'INDETERMINATE',
      summary: 'The public catalog does not expose enough tool metadata for a capability-surface breadth assessment.',
    };
  }
  const active = exposure.filter(
    (item) => item.level !== 'none_observed' && item.level !== 'unknown',
  );
  const level = (dimension: CapabilityDimension): ExposureLevel =>
    exposure.find((item) => item.dimension === dimension)?.level ?? 'unknown';
  const consequentialHigh = ['delete', 'communicate', 'financial', 'authority'].some(
    (dimension) => level(dimension as CapabilityDimension) === 'high',
  );
  const hasReadOrWrite = ['read', 'write'].some(
    (dimension) =>
      !['none_observed', 'unknown'].includes(
        level(dimension as CapabilityDimension),
      ),
  );
  if (active.length >= 4 || (consequentialHigh && hasReadOrWrite)) {
    return {
      label: 'BROAD_OBSERVED_CAPABILITY_SURFACE',
      summary: 'Returned tool metadata spans several capability dimensions or combines consequential actions with data access. This is breadth, not a safety verdict.',
    };
  }
  if (active.length >= 2 || consequentialHigh) {
    return {
      label: 'MATERIAL_OBSERVED_CAPABILITY_SURFACE',
      summary: 'Returned tool metadata exposes more than a narrowly bounded read surface or includes a consequential action.',
    };
  }
  if (active.length === 1) {
    return {
      label: 'LIMITED_OBSERVED_CAPABILITY_SURFACE',
      summary: 'The currently returned tools map to one capability dimension; catalog completeness and runtime scope remain unverified.',
    };
  }
  return {
    label: 'INDETERMINATE',
    summary: 'No capability pattern was recognized, which does not establish absence of capability.',
  };
};

export const analyzeBazaarCandidate = (
  candidate: BazaarCandidate,
): CandidateCapabilityReport => {
  const ledger = new EvidenceLedger();
  const knownIds: Record<string, string | undefined> = {};
  const observe = (
    key: string,
    statement: string,
    field: string,
  ): string => {
    const id = `obs.metadata.${key}`;
    knownIds[key] = ledger.add('observed', id, statement, field);
    return id;
  };
  observe('identity', `${candidate.kind} ${candidate.id} is named ${candidate.name}.`, 'id/name');
  if (candidate.provider !== null) {
    observe('provider', `Bazaar returned provider label ${candidate.provider}.`, 'provider');
  }
  if (candidate.tier !== null) {
    observe('tier', `Bazaar returned tier ${candidate.tier}.`, 'tier');
  }
  if (candidate.version !== null) {
    observe('version', `Bazaar returned version ${candidate.version}.`, 'version');
  }
  if (candidate.createdAt !== null) {
    observe('createdAt', `Bazaar returned createdAt ${candidate.createdAt}.`, 'createdAt');
  }
  if (candidate.authType !== null) {
    observe('authType', `Bazaar returned authType ${candidate.authType}.`, 'authType');
  }
  candidate.normalizationIssues.forEach((issue, index) => {
    ledger.add(
      'observed',
      `obs.normalization.${String(index + 1).padStart(3, '0')}`,
      `Catalog consistency issue: ${issue}.`,
      'normalization',
    );
  });

  const unknownIds: Record<string, string> = {};
  const unknown = (key: string, statement: string, field: string): string => {
    const id = `unk.${key}`;
    unknownIds[key] = ledger.add('unknown', id, statement, field);
    return id;
  };
  if (candidate.provider === null) {
    unknown('provider', 'A provider label was not exposed.', 'provider');
  }
  if (candidate.tier === null) {
    unknown('tier', 'A Bazaar tier was not exposed.', 'tier');
  }
  if (candidate.toolSurface !== 'observed' || candidate.tools.length === 0) {
    unknown('toolSurface', 'A usable public tool surface was not exposed.', 'tools');
  }
  unknown(
    'publisherIdentity',
    'Provider/source labels do not establish a verified legal publisher identity.',
    'publisherIdentity',
  );
  unknown(
    'toolSchemas',
    'Complete tool input/output schemas were not exposed.',
    'toolSchemas',
  );
  unknown(
    'accountConnection',
    'Effective connection mechanism was not established by public metadata.',
    'authType',
  );
  unknown(
    'effectiveScopes',
    'Effective OAuth/API grants and tenant policy were not observed.',
    'effectiveScopes',
  );
  if (candidate.version === null && candidate.createdAt === null) {
    unknown('version', 'Version and creation metadata were not exposed.', 'version/createdAt');
  }
  unknown('rollback', 'Rollback and compensation behavior were not exposed.', 'rollback');
  unknown('sourceCode', 'Source code and build provenance were not exposed.', 'sourceCode');
  unknown(
    'runtimeBehavior',
    'Runtime behavior was not executed or observed by this read-only analysis.',
    'runtime',
  );
  unknown(
    'catalogCompleteness',
    'The public catalog does not guarantee that returned tool metadata is complete.',
    'tools',
  );
  unknown(
    'classifierCoverage',
    'Capability inference uses a bounded English action lexicon plus returned HTTP methods; unfamiliar or non-English tool metadata may remain unclassified.',
    'tools',
  );

  const classified = classifyTools(candidate, ledger);
  const capabilityExposure = buildCapabilityExposure(
    candidate,
    classified,
    ledger,
  );
  const blastRadius = buildBlastRadius(candidate, classified, ledger);
  const transparency = buildTransparency(candidate, knownIds, unknownIds);
  const unknownEvidenceIds = ledger.unknown.map((entry) => entry.id);
  const signals = buildSignals(
    candidate,
    classified,
    capabilityExposure,
    unknownEvidenceIds,
  );

  return {
    schemaVersion: 'continuum.bazaar-trust-lens.report.v1',
    reportType: 'Candidate Capability Report',
    observableSurfaceFingerprint: fingerprintObservableSurface(candidate),
    candidate,
    evidenceCompleteness:
      candidate.toolSurface === 'observed' && candidate.tools.length > 0
        ? 'partial'
        : 'limited',
    capabilityExposure,
    blastRadius,
    signals,
    transparency,
    assessment: assessmentFor(candidate, capabilityExposure),
    evidence: {
      observed: ledger.observed,
      inferred: ledger.inferred,
      unknown: ledger.unknown,
    },
    disclaimers: [
      'Not a security certification.',
      'Not an audit.',
      'Not a guarantee of safety.',
      'No equip decision was made and no capability was changed.',
    ],
  };
};
