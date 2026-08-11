#!/usr/bin/env node

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { analyzeBazaarCandidate } from './analyze.js';
import {
  compareCandidateCapabilityReports,
  parseSavedCandidateCapabilityReport,
} from './diff.js';
import { attachBazaarSearchSummary } from './normalize.js';
import { PublicBazaarClient } from './public-client.js';
import {
  renderDeltaText,
  renderHtmlReport,
  renderTextReport,
} from './report.js';
import type {
  BazaarCandidate,
  BazaarItemKind,
  BazaarSearchPage,
} from './types.js';

const MAX_SAVED_REPORT_BYTES = 2 * 1024 * 1024;

const USAGE = `Bazaar Trust Lens v0.1

Read-only capability due diligence for the public Minds Bazaar catalog.

Usage:
  continuum-bazaar-lens search <query> [--kind app|skill|all] [--max 1..50] [--tier <tier>] [--format text|json]
  continuum-bazaar-lens inspect app|skill <id> [--format text|json|html]
  continuum-bazaar-lens diff <before.json> <after.json> [--format text|json]

The inspect command never equips an item. HTML is self-contained and written to stdout.
`;

type SearchKind = BazaarItemKind | 'all';
type OutputFormat = 'text' | 'json' | 'html';

interface ParsedArguments {
  readonly positionals: readonly string[];
  readonly options: ReadonlyMap<string, string>;
}

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

interface BazaarReadPort {
  searchApps(options: {
    readonly query: string;
    readonly max?: number;
    readonly tier?: string;
  }): Promise<BazaarSearchPage>;
  searchSkills(options: {
    readonly query: string;
    readonly max?: number;
  }): Promise<BazaarSearchPage>;
  inspectApp(id: string): Promise<BazaarCandidate>;
  inspectSkill(id: string): Promise<BazaarCandidate>;
}

export interface BazaarTrustLensCliDependencies {
  readonly client?: BazaarReadPort;
  readonly readTextFile?: (path: string) => Promise<string>;
  readonly stdout?: (text: string) => void;
  readonly stderr?: (text: string) => void;
}

const parseArguments = (
  values: readonly string[],
  allowedOptions: ReadonlySet<string>,
): ParsedArguments => {
  const positionals: string[] = [];
  const options = new Map<string, string>();
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (!value.startsWith('--')) {
      positionals.push(value);
      continue;
    }
    if (!allowedOptions.has(value)) {
      throw new CliUsageError(`unsupported option ${value}`);
    }
    if (options.has(value)) {
      throw new CliUsageError(`option ${value} was provided more than once`);
    }
    const next = values[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new CliUsageError(`option ${value} requires a value`);
    }
    options.set(value, next);
    index += 1;
  }
  return { positionals, options };
};

const oneOf = <Value extends string>(
  value: string | undefined,
  fallback: Value,
  accepted: readonly Value[],
  label: string,
): Value => {
  const candidate = value ?? fallback;
  if (!accepted.includes(candidate as Value)) {
    throw new CliUsageError(`${label} must be one of ${accepted.join(', ')}`);
  }
  return candidate as Value;
};

const maximumFrom = (raw: string | undefined): number => {
  if (raw === undefined) return 20;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 50) {
    throw new CliUsageError('--max must be an integer from 1 to 50');
  }
  return parsed;
};

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const renderSearchPage = (page: BazaarSearchPage): string => {
  const lines = [
    `${page.items[0]?.kind.toUpperCase() ?? 'BAZAAR'} SEARCH RESULTS`,
    `Returned ${String(page.items.length)} of ${String(page.totalCount)} catalog items`,
    '',
    ...page.items.flatMap((item) => [
      `${item.name} [${item.id}]`,
      `  provider=${item.provider ?? 'NOT OBSERVED'} tier=${item.tier ?? 'NOT OBSERVED'} tools=${item.declaredToolCount === null ? 'NOT OBSERVED' : String(item.declaredToolCount)}`,
      ...(item.description === null ? [] : [`  ${item.description}`]),
    ]),
  ];
  return `${lines.join('\n')}\n`;
};

const renderCombinedSearch = (
  pages: readonly BazaarSearchPage[],
  format: Exclude<OutputFormat, 'html'>,
): string => {
  if (format === 'json') {
    return json({
      protocol: 'continuum.bazaar-trust-lens.search.v1',
      readOnly: true,
      pages,
    });
  }
  return pages.map(renderSearchPage).join('\n');
};

const findMatchingSummary = async (
  client: BazaarReadPort,
  candidate: BazaarCandidate,
  warn: (text: string) => void,
): Promise<BazaarCandidate> => {
  try {
    const page =
      candidate.kind === 'app'
        ? await client.searchApps({ query: candidate.name, max: 50 })
        : await client.searchSkills({ query: candidate.name, max: 50 });
    const summary = page.items.find(
      (item) => item.kind === candidate.kind && item.id === candidate.id,
    );
    return summary === undefined
      ? candidate
      : attachBazaarSearchSummary(candidate, summary);
  } catch (error) {
    warn(
      `warning: detail inspection succeeded but list-summary enrichment failed (${safeError(error)})\n`,
    );
    return candidate;
  }
};

const defaultReadTextFile = async (path: string): Promise<string> => {
  const contents = await readFile(path);
  if (contents.byteLength > MAX_SAVED_REPORT_BYTES) {
    throw new Error('saved report exceeds the 2 MiB input limit');
  }
  return contents.toString('utf8');
};

const parseReportText = (text: string): ReturnType<typeof parseSavedCandidateCapabilityReport> => {
  if (Buffer.byteLength(text, 'utf8') > MAX_SAVED_REPORT_BYTES) {
    throw new Error('saved report exceeds the 2 MiB input limit');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    throw new Error('saved report is not valid JSON');
  }
  return parseSavedCandidateCapabilityReport(raw);
};

const safeError = (error: unknown): string =>
  error instanceof Error ? error.message.replace(/[\r\n]+/gu, ' ').slice(0, 300) : 'unknown error';

const usageFailure = (message: string, stderr: (text: string) => void): 2 => {
  stderr(`error: ${message}\n\n${USAGE}`);
  return 2;
};

export const runBazaarTrustLensCli = async (
  argv: readonly string[],
  dependencies: BazaarTrustLensCliDependencies = {},
): Promise<number> => {
  const stdout = dependencies.stdout ?? ((text) => process.stdout.write(text));
  const stderr = dependencies.stderr ?? ((text) => process.stderr.write(text));
  const readTextFile = dependencies.readTextFile ?? defaultReadTextFile;
  const command = argv[0];
  if (command === undefined || command === '--help' || command === '-h') {
    stdout(USAGE);
    return 0;
  }

  try {
    if (command === 'search') {
      const parsed = parseArguments(
        argv.slice(1),
        new Set(['--kind', '--max', '--tier', '--format']),
      );
      if (parsed.positionals.length === 0) {
        return usageFailure('search requires a query', stderr);
      }
      const query = parsed.positionals.join(' ');
      const kind = oneOf<SearchKind>(
        parsed.options.get('--kind'),
        'all',
        ['app', 'skill', 'all'],
        '--kind',
      );
      const format = oneOf<Exclude<OutputFormat, 'html'>>(
        parsed.options.get('--format'),
        'text',
        ['text', 'json'],
        '--format',
      );
      const maximum = maximumFrom(parsed.options.get('--max'));
      const tier = parsed.options.get('--tier');
      if (tier !== undefined && kind === 'skill') {
        return usageFailure('--tier is only supported for app searches', stderr);
      }
      const client = dependencies.client ?? new PublicBazaarClient();
      const pages: BazaarSearchPage[] = [];
      if (kind === 'app' || kind === 'all') {
        pages.push(
          await client.searchApps({
            query,
            max: maximum,
            ...(tier === undefined ? {} : { tier }),
          }),
        );
      }
      if (kind === 'skill' || kind === 'all') {
        pages.push(await client.searchSkills({ query, max: maximum }));
      }
      stdout(renderCombinedSearch(pages, format));
      return 0;
    }

    if (command === 'inspect') {
      const parsed = parseArguments(argv.slice(1), new Set(['--format']));
      if (parsed.positionals.length !== 2) {
        return usageFailure('inspect requires app|skill and one Bazaar id', stderr);
      }
      const kind = oneOf<BazaarItemKind>(
        parsed.positionals[0],
        'app',
        ['app', 'skill'],
        'inspect kind',
      );
      const format = oneOf<OutputFormat>(
        parsed.options.get('--format'),
        'text',
        ['text', 'json', 'html'],
        '--format',
      );
      const id = parsed.positionals[1]!;
      const client = dependencies.client ?? new PublicBazaarClient();
      const detail =
        kind === 'app'
          ? await client.inspectApp(id)
          : await client.inspectSkill(id);
      const candidate = await findMatchingSummary(client, detail, stderr);
      const report = analyzeBazaarCandidate(candidate);
      stdout(
        format === 'json'
          ? json(report)
          : format === 'html'
            ? `${renderHtmlReport(report)}\n`
            : renderTextReport(report),
      );
      return 0;
    }

    if (command === 'diff') {
      const parsed = parseArguments(argv.slice(1), new Set(['--format']));
      if (parsed.positionals.length !== 2) {
        return usageFailure('diff requires before.json and after.json', stderr);
      }
      const format = oneOf<Exclude<OutputFormat, 'html'>>(
        parsed.options.get('--format'),
        'text',
        ['text', 'json'],
        '--format',
      );
      const before = parseReportText(await readTextFile(parsed.positionals[0]!));
      const after = parseReportText(await readTextFile(parsed.positionals[1]!));
      const delta = compareCandidateCapabilityReports(before, after);
      stdout(format === 'json' ? json(delta) : renderDeltaText(delta));
      return 0;
    }

    return usageFailure(`unsupported command ${command}`, stderr);
  } catch (error) {
    if (error instanceof CliUsageError) {
      return usageFailure(error.message, stderr);
    }
    stderr(`Bazaar Trust Lens failed: ${safeError(error)}\n`);
    return 3;
  }
};

const entryPath = process.argv[1];
if (entryPath !== undefined && import.meta.url === pathToFileURL(entryPath).href) {
  process.exitCode = await runBazaarTrustLensCli(process.argv.slice(2));
}
