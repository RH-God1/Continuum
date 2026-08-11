import { describe, expect, it } from 'vitest';

import {
  analyzeBazaarCandidate,
  compareCandidateCapabilityReports,
  parseSavedCandidateCapabilityReport,
} from '../src/index.js';
import { fullGmailCandidate } from './fixtures.js';

describe('observable-surface fingerprint and local delta', () => {
  it('ignores observation time and popularity, but detects capability changes', () => {
    const before = analyzeBazaarCandidate(fullGmailCandidate());
    const sameSurface = analyzeBazaarCandidate(
      fullGmailCandidate({
        observedAt: '2026-08-09T00:00:00.000Z',
        equippedCount: 9999,
      }),
    );
    expect(sameSurface.observableSurfaceFingerprint).toBe(
      before.observableSurfaceFingerprint,
    );
    const reordered = analyzeBazaarCandidate(
      fullGmailCandidate({ tools: [...fullGmailCandidate().tools].reverse() }),
    );
    expect(reordered.observableSurfaceFingerprint).toBe(
      before.observableSurfaceFingerprint,
    );
    expect(compareCandidateCapabilityReports(before, sameSurface).changed).toBe(
      false,
    );

    const after = analyzeBazaarCandidate(
      fullGmailCandidate({
        version: '2.0.0',
        declaredToolCount: 5,
        tools: [
          ...fullGmailCandidate().tools,
          {
            name: 'GMAIL_BATCH_DELETE_MESSAGES',
            slug: 'gmail_batch_delete_messages',
            description: 'Permanently batch delete all selected messages.',
            method: 'DELETE',
          },
        ],
      }),
    );
    const delta = compareCandidateCapabilityReports(before, after);
    expect(delta.changed).toBe(true);
    expect(delta.version).toEqual({
      before: '1.0.0',
      after: '2.0.0',
      changed: true,
    });
    expect(delta.tools).toEqual([
      expect.objectContaining({
        identity: 'slug:gmail_batch_delete_messages',
        change: 'added',
      }),
    ]);
    expect(delta.limitations[0]).toContain('does not discover missing history');
  });

  it('rejects tampered fingerprints and incomplete capability profiles', () => {
    const report = analyzeBazaarCandidate(fullGmailCandidate());
    const tampered = structuredClone(report) as unknown as Record<string, unknown>;
    tampered['observableSurfaceFingerprint'] = `sha256:${'0'.repeat(64)}`;
    expect(() => parseSavedCandidateCapabilityReport(tampered)).toThrow(
      /fingerprint is invalid/u,
    );

    const incomplete = structuredClone(report) as unknown as Record<string, unknown>;
    incomplete['capabilityExposure'] = report.capabilityExposure.slice(0, 5);
    expect(() => parseSavedCandidateCapabilityReport(incomplete)).toThrow(
      /exposure is incomplete/u,
    );
  });

  it('rejects doctored derived findings even when the raw surface fingerprint is valid', () => {
    const report = analyzeBazaarCandidate(fullGmailCandidate());
    const doctored = structuredClone(report) as unknown as Record<string, any>;
    doctored['capabilityExposure'] = report.capabilityExposure.map((entry, index) => ({
      ...entry,
      level:
        index === 0
          ? entry.level === 'high'
            ? 'low'
            : 'high'
          : entry.level,
    }));
    expect(() => parseSavedCandidateCapabilityReport(doctored)).toThrow(
      /derived findings do not match/u,
    );
  });

  it('refuses to compare different Bazaar identities', () => {
    const before = analyzeBazaarCandidate(fullGmailCandidate());
    const after = analyzeBazaarCandidate(
      fullGmailCandidate({ id: '11111111-1111-4111-8111-111111111111' }),
    );
    expect(() => compareCandidateCapabilityReports(before, after)).toThrow(
      /same Bazaar item/u,
    );
  });
});
