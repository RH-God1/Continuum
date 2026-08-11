import type {
  BazaarCandidate,
  BazaarItemKind,
  BazaarSearchItem,
  BazaarSearchPage,
  BazaarToolObservation,
  ToolSurfaceState,
} from './types.js';

const MAX_ID_LENGTH = 256;
const MAX_NAME_LENGTH = 300;
const MAX_DESCRIPTION_LENGTH = 12_000;
const MAX_METADATA_LENGTH = 300;
const MAX_TOOL_COUNT = 1_000;
const MAX_LIST_COUNT = 200;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;

export class BazaarShapeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BazaarShapeError';
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const sanitizeCatalogText = (
  value: string,
  maxLength: number,
  field: string,
): string => {
  if (value.length > maxLength) {
    throw new BazaarShapeError(
      'field_too_large',
      `${field} exceeds the accepted catalog field size`,
    );
  }
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
};

const requiredText = (
  source: Record<string, unknown>,
  field: string,
  maxLength: number,
): string => {
  const value = source[field];
  if (typeof value !== 'string') {
    throw new BazaarShapeError(
      'missing_required_field',
      `Bazaar response is missing required string field ${field}`,
    );
  }
  const sanitized = sanitizeCatalogText(value, maxLength, field);
  if (sanitized.length === 0) {
    throw new BazaarShapeError(
      'empty_required_field',
      `Bazaar response field ${field} is empty`,
    );
  }
  return sanitized;
};

const optionalText = (
  source: Record<string, unknown>,
  field: string,
  maxLength: number,
  issues: string[],
): string | null => {
  const value = source[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    issues.push(`invalid_optional_field:${field}`);
    return null;
  }
  const sanitized = sanitizeCatalogText(value, maxLength, field);
  return sanitized.length === 0 ? null : sanitized;
};

const optionalCount = (
  source: Record<string, unknown>,
  field: string,
  issues: string[],
): number | null => {
  const value = source[field];
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    issues.push(`invalid_optional_field:${field}`);
    return null;
  }
  return value as number;
};

const optionalBoolean = (
  source: Record<string, unknown>,
  field: string,
  issues: string[],
): boolean | null => {
  const value = source[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') {
    issues.push(`invalid_optional_field:${field}`);
    return null;
  }
  return value;
};

export const assertBazaarIdentifier = (value: string, label: string): string => {
  const sanitized = sanitizeCatalogText(value, MAX_ID_LENGTH, label);
  if (!SAFE_ID.test(sanitized)) {
    throw new BazaarShapeError(
      'invalid_identifier',
      `${label} is not a valid Bazaar identifier`,
    );
  }
  return sanitized;
};

const normalizeTool = (
  raw: unknown,
  index: number,
  issues: string[],
): BazaarToolObservation | null => {
  if (!isRecord(raw)) {
    issues.push(`invalid_tool_entry:${String(index)}`);
    return null;
  }
  const localIssues: string[] = [];
  const explicitName = optionalText(
    raw,
    'toolName',
    MAX_NAME_LENGTH,
    localIssues,
  );
  const slug = optionalText(
    raw,
    'toolSlug',
    MAX_NAME_LENGTH,
    localIssues,
  );
  const fallbackName = optionalText(
    raw,
    'name',
    MAX_NAME_LENGTH,
    localIssues,
  );
  const name = explicitName ?? slug ?? fallbackName;
  if (name === null) {
    issues.push(`tool_missing_name:${String(index)}`);
    issues.push(...localIssues.map((issue) => `${issue}:${String(index)}`));
    return null;
  }
  const description =
    optionalText(
      raw,
      'toolDescription',
      MAX_DESCRIPTION_LENGTH,
      localIssues,
    ) ??
    optionalText(raw, 'description', MAX_DESCRIPTION_LENGTH, localIssues);
  const rawMethod = optionalText(raw, 'method', 16, localIssues);
  const method = rawMethod === null ? null : rawMethod.toUpperCase();
  if (
    method !== null &&
    !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(
      method,
    )
  ) {
    localIssues.push(`unrecognized_tool_method:${method}`);
  }
  issues.push(...localIssues.map((issue) => `${issue}:${String(index)}`));
  return {
    name,
    slug,
    description,
    method,
  };
};

const normalizeTools = (
  source: Record<string, unknown>,
  issues: string[],
): {
  readonly tools: readonly BazaarToolObservation[];
  readonly state: ToolSurfaceState;
} => {
  if (!Object.prototype.hasOwnProperty.call(source, 'tools')) {
    return { tools: [], state: 'not_exposed' };
  }
  const rawTools = source['tools'];
  if (!Array.isArray(rawTools)) {
    issues.push('invalid_tool_surface');
    return { tools: [], state: 'invalid' };
  }
  if (rawTools.length > MAX_TOOL_COUNT) {
    throw new BazaarShapeError(
      'too_many_tools',
      'Bazaar response exceeds the accepted tool count',
    );
  }
  const tools = rawTools
    .map((raw, index) => normalizeTool(raw, index, issues))
    .filter((tool): tool is BazaarToolObservation => tool !== null);
  if (tools.length !== rawTools.length) {
    issues.push(
      `tool_entries_omitted:${String(rawTools.length - tools.length)}`,
    );
  }
  return { tools, state: 'observed' };
};

const unwrapDetail = (raw: unknown): Record<string, unknown> => {
  if (!isRecord(raw)) {
    throw new BazaarShapeError(
      'invalid_detail_shape',
      'Bazaar detail response is not an object',
    );
  }
  const nested = raw['item'];
  return isRecord(nested) ? nested : raw;
};

export interface NormalizeCandidateOptions {
  readonly sourceEndpoint: string;
  readonly observedAt: string;
}

export const normalizeBazaarCandidate = (
  kind: BazaarItemKind,
  raw: unknown,
  options: NormalizeCandidateOptions,
): BazaarCandidate => {
  const source = unwrapDetail(raw);
  const issues: string[] = [];
  const idField = kind === 'app' ? 'appId' : 'skillId';
  const nameField = kind === 'app' ? 'appName' : 'name';
  const id = assertBazaarIdentifier(
    requiredText(source, idField, MAX_ID_LENGTH),
    idField,
  );
  const name = requiredText(source, nameField, MAX_NAME_LENGTH);
  const tools = normalizeTools(source, issues);
  const declaredToolCount = optionalCount(source, 'toolCount', issues);
  if (
    declaredToolCount !== null &&
    tools.state === 'observed' &&
    declaredToolCount !== tools.tools.length
  ) {
    issues.push(
      `declared_tool_count_mismatch:${String(declaredToolCount)}:${String(tools.tools.length)}`,
    );
  }
  return {
    kind,
    id,
    name,
    description: optionalText(
      source,
      'description',
      MAX_DESCRIPTION_LENGTH,
      issues,
    ),
    provider: optionalText(
      source,
      'provider',
      MAX_METADATA_LENGTH,
      issues,
    ),
    tier: optionalText(source, 'tier', MAX_METADATA_LENGTH, issues),
    source: optionalText(source, 'source', MAX_METADATA_LENGTH, issues),
    version: optionalText(source, 'version', MAX_METADATA_LENGTH, issues),
    createdAt: optionalText(
      source,
      'createdAt',
      MAX_METADATA_LENGTH,
      issues,
    ),
    equippedCount: optionalCount(source, 'equippedCount', issues),
    authType: optionalText(
      source,
      'authType',
      MAX_METADATA_LENGTH,
      issues,
    ),
    approvedCatalogField: optionalBoolean(source, 'approved', issues),
    minCoreVersion: optionalText(
      source,
      'minCoreVersion',
      MAX_METADATA_LENGTH,
      issues,
    ),
    declaredToolCount,
    tools: tools.tools,
    toolSurface: tools.state,
    normalizationIssues: [...new Set(issues)],
    sourceEndpoint: options.sourceEndpoint,
    observedAt: options.observedAt,
  };
};

/**
 * Attach a matching list observation without re-fetching detail. This makes
 * list/detail contradictions (for example a declared tool count that differs
 * from the returned tool array) explicit evidence instead of hiding either
 * value.
 */
export const attachBazaarSearchSummary = (
  candidate: BazaarCandidate,
  summary: BazaarSearchItem,
): BazaarCandidate => {
  if (candidate.kind !== summary.kind || candidate.id !== summary.id) {
    throw new BazaarShapeError(
      'summary_identifier_mismatch',
      'Bazaar summary and detail do not identify the same item',
    );
  }
  const issues = new Set(candidate.normalizationIssues);
  const comparableFields: readonly (keyof Pick<
    BazaarSearchItem,
    'name' | 'provider' | 'tier' | 'source' | 'version' | 'createdAt'
  >)[] = ['name', 'provider', 'tier', 'source', 'version', 'createdAt'];
  for (const field of comparableFields) {
    const detailValue = candidate[field];
    const summaryValue = summary[field];
    if (
      detailValue !== null &&
      summaryValue !== null &&
      detailValue !== summaryValue
    ) {
      issues.add(`list_detail_mismatch:${field}`);
    }
  }
  if (
    summary.declaredToolCount !== null &&
    candidate.declaredToolCount !== null &&
    summary.declaredToolCount !== candidate.declaredToolCount
  ) {
    issues.add(
      `list_detail_mismatch:toolCount:${String(summary.declaredToolCount)}:${String(candidate.declaredToolCount)}`,
    );
  }
  if (
    summary.declaredToolCount !== null &&
    candidate.toolSurface === 'observed' &&
    summary.declaredToolCount !== candidate.tools.length
  ) {
    issues.add(
      `declared_tool_count_mismatch:${String(summary.declaredToolCount)}:${String(candidate.tools.length)}`,
    );
  }
  return {
    ...candidate,
    description: candidate.description ?? summary.description,
    provider: candidate.provider ?? summary.provider,
    tier: candidate.tier ?? summary.tier,
    source: candidate.source ?? summary.source,
    version: candidate.version ?? summary.version,
    createdAt: candidate.createdAt ?? summary.createdAt,
    equippedCount: candidate.equippedCount ?? summary.equippedCount,
    declaredToolCount:
      candidate.declaredToolCount ?? summary.declaredToolCount,
    normalizationIssues: [...issues],
  };
};

const normalizeSearchItem = (
  kind: BazaarItemKind,
  raw: unknown,
  index: number,
): BazaarSearchItem => {
  if (!isRecord(raw)) {
    throw new BazaarShapeError(
      'invalid_list_item',
      `Bazaar list item ${String(index)} is not an object`,
    );
  }
  const issues: string[] = [];
  const idField = kind === 'app' ? 'appId' : 'skillId';
  const nameField = kind === 'app' ? 'appName' : 'name';
  return {
    kind,
    id: assertBazaarIdentifier(
      requiredText(raw, idField, MAX_ID_LENGTH),
      idField,
    ),
    name: requiredText(raw, nameField, MAX_NAME_LENGTH),
    description: optionalText(
      raw,
      'description',
      MAX_DESCRIPTION_LENGTH,
      issues,
    ),
    provider: optionalText(
      raw,
      'provider',
      MAX_METADATA_LENGTH,
      issues,
    ),
    tier: optionalText(raw, 'tier', MAX_METADATA_LENGTH, issues),
    source: optionalText(raw, 'source', MAX_METADATA_LENGTH, issues),
    version: optionalText(raw, 'version', MAX_METADATA_LENGTH, issues),
    createdAt: optionalText(
      raw,
      'createdAt',
      MAX_METADATA_LENGTH,
      issues,
    ),
    equippedCount: optionalCount(raw, 'equippedCount', issues),
    declaredToolCount: optionalCount(raw, 'toolCount', issues),
  };
};

export const normalizeBazaarSearchPage = (
  kind: BazaarItemKind,
  raw: unknown,
): BazaarSearchPage => {
  if (!isRecord(raw) || !Array.isArray(raw['items'])) {
    throw new BazaarShapeError(
      'invalid_list_shape',
      'Bazaar list response does not expose an items array',
    );
  }
  if (raw['items'].length > MAX_LIST_COUNT) {
    throw new BazaarShapeError(
      'too_many_list_items',
      'Bazaar list response exceeds the accepted page size',
    );
  }
  const issues: string[] = [];
  const totalCount = optionalCount(raw, 'totalCount', issues);
  const page = optionalCount(raw, 'page', issues);
  const pageSize = optionalCount(raw, 'pageSize', issues);
  if (totalCount === null) {
    throw new BazaarShapeError(
      'missing_total_count',
      'Bazaar list response is missing totalCount',
    );
  }
  return {
    totalCount,
    page: page ?? 1,
    pageSize: pageSize ?? raw['items'].length,
    items: raw['items'].map((item, index) =>
      normalizeSearchItem(kind, item, index),
    ),
  };
};
