import { describe, expect, it } from 'vitest';

import {
  analyzeBazaarCandidate,
  compareCandidateCapabilityReports,
  renderDeltaText,
  renderHtmlReport,
  renderTextReport,
} from '../src/index.js';
import { fullGmailCandidate } from './fixtures.js';

describe('report renderers', () => {
  it('renders the report contract and all trust disclaimers as text', () => {
    const text = renderTextReport(
      analyzeBazaarCandidate(fullGmailCandidate()),
    );
    expect(text).toContain('CANDIDATE CAPABILITY REPORT');
    expect(text).toContain('Not a security certification.');
    expect(text).toContain('Not an audit.');
    expect(text).toContain('No equip decision was made');
    expect(text).toContain('Declared tool count: 4');
    expect(text).not.toMatch(/SAFE TO EQUIP|RISK SCORE/u);
  });

  it('escapes untrusted catalog markup in a script-free, offline HTML dossier', () => {
    const report = analyzeBazaarCandidate(
      fullGmailCandidate({
        name: '<script>alert("name")</script>',
        description: '<img src=x onerror=alert(1)>',
        tools: [
          {
            name: '<svg onload=alert(1)>',
            slug: 'read_item',
            description: 'Read a document',
            method: 'GET',
          },
        ],
        declaredToolCount: 1,
      }),
    );
    const html = renderHtmlReport(report);
    expect(html).toContain('&lt;script&gt;alert(&quot;name&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toMatch(/<script\b/iu);
    expect(html).not.toMatch(/<(?:img|svg|iframe|object)\b/iu);
    expect(html).not.toMatch(/<[a-z][^>]*\b(?:src|href)\s*=/iu);
    expect(html).not.toContain('@import');
    expect(html).toContain('@media (prefers-reduced-motion: reduce)');
    expect(html).toContain('@media print');
    expect(html).toContain('bounded English action lexicon');
    expect(html).toContain('Observed transparency fields and evidence state');
  });

  it('makes a list/detail count contradiction visible outside JSON', () => {
    const report = analyzeBazaarCandidate(
      fullGmailCandidate({
        declaredToolCount: 60,
        normalizationIssues: ['declared_tool_count_mismatch:60:4'],
      }),
    );
    const text = renderTextReport(report);
    const html = renderHtmlReport(report);
    const expected =
      'List/detail contradiction: the catalog declared 60 tools while detail returned 4 usable entries.';
    expect(text).toContain(expected);
    expect(html).toContain(expected);
  });

  it('renders local capability delta limitations', () => {
    const before = analyzeBazaarCandidate(fullGmailCandidate());
    const after = analyzeBazaarCandidate(
      fullGmailCandidate({ version: '1.1.0' }),
    );
    const text = renderDeltaText(
      compareCandidateCapabilityReports(before, after),
    );
    expect(text).toContain('CAPABILITY DELTA');
    expect(text).toContain('1.0.0 → 1.1.0');
    expect(text).toContain('does not discover missing history');
  });
});
