import { describe, expect, it } from 'vitest';

import {
  analyzeBazaarCandidate,
  attachBazaarSearchSummary,
  BazaarShapeError,
  normalizeBazaarCandidate,
} from '../src/index.js';
import {
  FULL_GMAIL_APP_ID,
  OBSERVED_AT,
  fullGmailCandidate,
  readOnlyGmailCandidate,
  searchItemFor,
  skillCandidate,
} from './fixtures.js';

describe('Bazaar normalization', () => {
  it('normalizes the currently observed public app-detail field names', () => {
    const candidate = normalizeBazaarCandidate(
      'app',
      {
        appId: FULL_GMAIL_APP_ID,
        appName: 'Gmail',
        description: 'Gmail tools',
        provider: 'Composio',
        toolCount: 1,
        tools: [
          {
            toolName: 'GMAIL_SEARCH_EMAILS',
            toolSlug: 'gmail_search_emails',
            toolDescription: 'Search email messages',
            method: 'get',
          },
        ],
      },
      {
        sourceEndpoint: 'https://api.build.hellominds.ai/v1/bazaar/apps/example',
        observedAt: OBSERVED_AT,
      },
    );

    expect(candidate).toMatchObject({
      kind: 'app',
      id: FULL_GMAIL_APP_ID,
      name: 'Gmail',
      toolSurface: 'observed',
      declaredToolCount: 1,
    });
    expect(candidate.tools).toEqual([
      {
        name: 'GMAIL_SEARCH_EMAILS',
        slug: 'gmail_search_emails',
        description: 'Search email messages',
        method: 'GET',
      },
    ]);
  });

  it('records a list/detail tool-count contradiction instead of hiding it', () => {
    const detail = fullGmailCandidate({ declaredToolCount: null });
    const enriched = attachBazaarSearchSummary(
      detail,
      searchItemFor(detail, { declaredToolCount: 60 }),
    );
    expect(enriched.declaredToolCount).toBe(60);
    expect(enriched.normalizationIssues).toContain(
      `declared_tool_count_mismatch:60:${String(detail.tools.length)}`,
    );
  });

  it('fills missing public detail metadata while preserving list/detail conflicts', () => {
    const detail = fullGmailCandidate({
      provider: null,
      tier: null,
      version: 'detail-v1',
    });
    const enriched = attachBazaarSearchSummary(
      detail,
      searchItemFor(detail, {
        provider: 'google',
        tier: 'verified',
        version: 'list-v2',
      }),
    );
    expect(enriched).toMatchObject({
      provider: 'google',
      tier: 'verified',
      version: 'detail-v1',
    });
    expect(enriched.normalizationIssues).toContain(
      'list_detail_mismatch:version',
    );
  });

  it('strips terminal control bytes and rejects an unsafe identifier', () => {
    const candidate = normalizeBazaarCandidate(
      'skill',
      {
        skillId: 'safe-id',
        name: 'Bad\u001b[2J Name\u0000',
        description: '<script>alert(1)</script>',
      },
      {
        sourceEndpoint: 'https://api.build.hellominds.ai/v1/bazaar/skills/safe-id',
        observedAt: OBSERVED_AT,
      },
    );
    expect(candidate.name).not.toMatch(/[\u0000-\u001f]/u);
    expect(candidate.description).toBe('<script>alert(1)</script>');
    expect(() =>
      normalizeBazaarCandidate(
        'skill',
        { skillId: '../escape', name: 'unsafe' },
        { sourceEndpoint: 'fixed', observedAt: OBSERVED_AT },
      ),
    ).toThrow(BazaarShapeError);
  });
});

describe('deterministic capability analysis', () => {
  it('does not confuse reading a message with communicating externally', () => {
    const report = analyzeBazaarCandidate(readOnlyGmailCandidate());
    expect(
      report.capabilityExposure.find((entry) => entry.dimension === 'read'),
    ).toMatchObject({ level: 'high' });
    expect(
      report.capabilityExposure.find(
        (entry) => entry.dimension === 'communicate',
      ),
    ).toMatchObject({ level: 'none_observed', matchedTools: [] });
    expect(
      report.signals.find((entry) => entry.type === 'external_side_effect'),
    ).toMatchObject({ finding: 'not_detected' });
  });

  it('does not turn a clearly read-shaped POST search into write exposure', () => {
    const report = analyzeBazaarCandidate(
      readOnlyGmailCandidate({
        tools: [
          {
            name: 'SearchMessages',
            slug: 'search-messages',
            description: 'Search and retrieve messages using a filter body.',
            method: 'POST',
          },
        ],
        declaredToolCount: 1,
      }),
    );
    expect(
      report.capabilityExposure.find((entry) => entry.dimension === 'read'),
    ).toMatchObject({ level: 'low' });
    expect(
      report.capabilityExposure.find((entry) => entry.dimension === 'write'),
    ).toMatchObject({ level: 'none_observed' });
    expect(
      report.signals.find((entry) => entry.type === 'external_side_effect'),
    ).toMatchObject({ finding: 'not_detected' });
  });

  it('exposes broad actions without turning breadth into a safety verdict', () => {
    const report = analyzeBazaarCandidate(fullGmailCandidate());
    expect(report.assessment.label).toBe(
      'BROAD_OBSERVED_CAPABILITY_SURFACE',
    );
    expect(
      report.capabilityExposure.find(
        (entry) => entry.dimension === 'communicate',
      ),
    ).toMatchObject({ level: 'high' });
    expect(
      report.signals.find((entry) => entry.type === 'sensitive_action'),
    ).toMatchObject({ finding: 'detected' });
    expect(report.disclaimers).toContain('Not a guarantee of safety.');
    expect(report.assessment.label).not.toMatch(/SAFE|RISK_SCORE/u);
  });

  it('detects a restrictive listing whose returned tools are broader', () => {
    const report = analyzeBazaarCandidate(
      fullGmailCandidate({
        name: 'Read Only Gmail Summary',
        description: 'A read-only inbox summarizer.',
      }),
    );
    expect(
      report.signals.find(
        (entry) => entry.type === 'name_capability_mismatch',
      ),
    ).toMatchObject({ finding: 'detected' });
    expect(
      report.signals.find(
        (entry) => entry.type === 'declared_observed_scope_mismatch',
      ),
    ).toMatchObject({ finding: 'detected' });
  });

  it('reports non-applicable name and purpose comparisons as indeterminate', () => {
    const report = analyzeBazaarCandidate(
      fullGmailCandidate({
        name: 'Acme Suite',
        description: 'A collection of connected productivity actions.',
      }),
    );
    expect(
      report.signals.find(
        (entry) => entry.type === 'name_capability_mismatch',
      ),
    ).toMatchObject({ finding: 'indeterminate' });
    expect(
      report.signals.find(
        (entry) => entry.type === 'declared_observed_scope_mismatch',
      ),
    ).toMatchObject({ finding: 'indeterminate' });
  });

  it('treats a generic action broker and declared tool-count gap conservatively', () => {
    // Shape observed from a live public Bazaar candidate: the detail exposed
    // only a generic executor subset while the listing declared many more
    // tools. A passing fixture made only of named CRUD methods does not cover
    // this capability-broker case.
    const report = analyzeBazaarCandidate(
      fullGmailCandidate({
        id: '10ee782c-bb2e-f111-ad1d-0ea9a5017e89',
        name: 'Integration Auth Gateway',
        description:
          'Authenticate and fetch data from many services through a unified gateway.',
        declaredToolCount: 135,
        tools: [
          {
            name: 'ConnectUser',
            slug: null,
            description: 'Initiate an OAuth connection flow for a user and toolkit.',
            method: 'POST',
          },
          {
            name: 'ExecuteAction',
            slug: null,
            description:
              'Execute a specific tool action with provided arguments.',
            method: 'POST',
          },
          {
            name: 'ListTools',
            slug: null,
            description: 'List available tools for a toolkit.',
            method: 'GET',
          },
        ],
        normalizationIssues: ['declared_tool_count_mismatch:135:3'],
      }),
    );
    expect(
      report.capabilityExposure.find((entry) => entry.dimension === 'write'),
    ).toMatchObject({
      level: 'medium',
      matchedTools: ['ConnectUser', 'ExecuteAction'],
    });
    for (const dimension of ['delete', 'communicate', 'financial']) {
      expect(
        report.capabilityExposure.find(
          (entry) => entry.dimension === dimension,
        ),
      ).toMatchObject({ level: 'unknown', matchedTools: ['ExecuteAction'] });
    }
    expect(
      report.capabilityExposure.find(
        (entry) => entry.dimension === 'authority',
      ),
    ).toMatchObject({ level: 'high' });
    expect(
      report.signals.find(
        (entry) => entry.type === 'declared_observed_scope_mismatch',
      ),
    ).toMatchObject({ finding: 'detected' });
    expect(
      report.signals.find((entry) => entry.type === 'external_side_effect'),
    ).toMatchObject({ finding: 'detected' });
    expect(
      report.signals.find((entry) => entry.type === 'sensitive_action'),
    ).toMatchObject({ finding: 'detected' });
    expect(report.assessment.label).toBe('BROAD_OBSERVED_CAPABILITY_SURFACE');
    expect(
      report.evidence.unknown.some((entry) =>
        entry.statement.includes('generic action broker'),
      ),
    ).toBe(true);
  });

  it('returns indeterminate for a public skill detail with no tool surface', () => {
    const report = analyzeBazaarCandidate(skillCandidate());
    expect(report.evidenceCompleteness).toBe('limited');
    expect(report.assessment.label).toBe('INDETERMINATE');
    expect(report.capabilityExposure.every((entry) => entry.level === 'unknown')).toBe(
      true,
    );
    expect(
      report.evidence.unknown.some((entry) =>
        entry.statement.includes('bounded English action lexicon'),
      ),
    ).toBe(true);
  });
});
