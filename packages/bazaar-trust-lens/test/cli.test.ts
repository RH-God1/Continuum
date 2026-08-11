import { describe, expect, it } from 'vitest';

import {
  analyzeBazaarCandidate,
  runBazaarTrustLensCli,
  type BazaarCandidate,
  type BazaarSearchPage,
} from '../src/index.js';
import {
  fullGmailCandidate,
  searchPageFor,
  skillCandidate,
} from './fixtures.js';

class FakeBazaarClient {
  readonly calls: string[] = [];
  readonly app = fullGmailCandidate({ declaredToolCount: null });
  readonly skill = skillCandidate();

  async searchApps(): Promise<BazaarSearchPage> {
    this.calls.push('searchApps');
    return searchPageFor(this.app, {
      items: [
        {
          ...searchPageFor(this.app).items[0]!,
          declaredToolCount: 60,
        },
      ],
    });
  }

  async searchSkills(): Promise<BazaarSearchPage> {
    this.calls.push('searchSkills');
    return searchPageFor(this.skill);
  }

  async inspectApp(): Promise<BazaarCandidate> {
    this.calls.push('inspectApp');
    return this.app;
  }

  async inspectSkill(): Promise<BazaarCandidate> {
    this.calls.push('inspectSkill');
    return this.skill;
  }
}

const run = async (
  argv: readonly string[],
  overrides: Parameters<typeof runBazaarTrustLensCli>[1] = {},
) => {
  let stdout = '';
  let stderr = '';
  const code = await runBazaarTrustLensCli(argv, {
    ...overrides,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
};

describe('Bazaar Trust Lens CLI', () => {
  it('searches both public catalogs and emits a machine-readable envelope', async () => {
    const client = new FakeBazaarClient();
    const result = await run(['search', 'gmail', '--format', 'json'], { client });
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(client.calls).toEqual(['searchApps', 'searchSkills']);
    expect(JSON.parse(result.stdout)).toMatchObject({
      protocol: 'continuum.bazaar-trust-lens.search.v1',
      readOnly: true,
    });
  });

  it('inspects, enriches, analyzes, and renders without equipping', async () => {
    const client = new FakeBazaarClient();
    const result = await run(
      ['inspect', 'app', client.app.id, '--format', 'json'],
      { client },
    );
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(client.calls).toEqual(['inspectApp', 'searchApps']);
    const report = JSON.parse(result.stdout) as {
      readonly reportType: string;
      readonly candidate: {
        readonly declaredToolCount: number;
        readonly normalizationIssues: readonly string[];
      };
      readonly disclaimers: readonly string[];
    };
    expect(report.reportType).toBe('Candidate Capability Report');
    expect(report.candidate.declaredToolCount).toBe(60);
    expect(report.candidate.normalizationIssues).toContain(
      `declared_tool_count_mismatch:60:${String(client.app.tools.length)}`,
    );
    expect(report.disclaimers.at(-1)).toContain('No equip decision');
  });

  it('emits the standalone HTML report and no active catalog markup', async () => {
    const client = new FakeBazaarClient();
    const result = await run(
      ['inspect', 'skill', client.skill.id, '--format', 'html'],
      { client },
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('<!doctype html>');
    expect(result.stdout).not.toMatch(/<script\b/iu);
  });

  it('compares two saved reports without network access', async () => {
    const before = analyzeBazaarCandidate(fullGmailCandidate());
    const after = analyzeBazaarCandidate(
      fullGmailCandidate({ version: '2.0.0' }),
    );
    const result = await run(['diff', 'before.json', 'after.json', '--format', 'json'], {
      readTextFile: async (path) =>
        JSON.stringify(path === 'before.json' ? before : after),
    });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      protocol: 'continuum.bazaar-trust-lens.delta.v1',
      changed: true,
    });
  });

  it('separates usage errors from bounded runtime failures', async () => {
    const usage = await run(['search', 'gmail', '--format', 'xml']);
    expect(usage.code).toBe(2);
    expect(usage.stderr).toContain('--format must be one of text, json');

    const failure = await run(['diff', 'before.json', 'after.json'], {
      readTextFile: async () => '{not-json',
    });
    expect(failure.code).toBe(3);
    expect(failure.stderr).toBe(
      'Bazaar Trust Lens failed: saved report is not valid JSON\n',
    );
    expect(failure.stderr).not.toContain(' at ');
  });
});
