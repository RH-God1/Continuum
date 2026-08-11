import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

// Root tests execute with Node after the root gate has built every workspace.
// Import the shipped artifact so this test validates the same bytes consumers
// load instead of relying on a TypeScript source loader.
import { LOCAL_CONFORMANCE_CORPUS_DIGEST } from '../packages/colophon-seal/dist/src/assurance.js';

const read = (path: string): string => readFileSync(resolve(path), 'utf8');

const spec = read('docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md');
const adr = read('docs/adr/ADR-009-colophon-seal-trust-core.md');
const priorAdr = read('docs/adr/ADR-008-continuum-colophon.md');
const claims = read('docs/CLAIMS.md');
const limitations = read('docs/LIMITATIONS.md');
const reviewPacket = read('docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md');
const assuranceProfile = read('docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md');
const profileHistory = read('docs/colophon-seal/PROFILE_HISTORY.md');
const assuranceAdr = read(
  'docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md',
);

test('Colophon Seal remains a review candidate and not a self-approved security claim', () => {
  for (const document of [spec, adr]) {
    assert.match(document, /model_review.*adversarial_review_only/u);
    assert.match(
      document,
      /independent_crypto_review.*(?:required_not_performed|required.*not_performed)/u,
    );
    assert.match(document, /production_security_approval.*false/u);
  }
  assert.match(spec, /implementation_status: `specification_only`/u);
  assert.match(spec, /scitt_status: `profile_alignment_only_not_claimed_compliant`/u);
});

test('the security specification freezes every load-bearing review boundary', () => {
  for (const heading of [
    '## 4. Threat Model',
    '## 5. Controller Observation Boundary',
    '## 6. Canonical Claim Model',
    '## 8. Countersignature Envelope',
    '## 9. Role-aware Assurance',
    '## 10. Private Per-work Tree 与 Checkpoint',
    '## 11. Supersession 与 Current Status',
    '## 12. Claim Compiler 与 Proof Airlock',
    '## 13. Seal Bundle 与 Verifier Trust Boundary',
    '## 14. Key Lifecycle',
    '## 17. Test Vector 冻结清单',
    '## 20. 独立审查交付要求',
  ]) {
    assert.ok(spec.includes(heading), `missing specification heading: ${heading}`);
  }
});

test('role authority, status freshness and non-claims cannot collapse into a green boolean', () => {
  for (const level of [
    'A0_observed',
    'A1_unilateral_attested',
    'A2_mutually_attested',
    'A3_transparency_anchored',
    'A4_current_status_checked',
  ]) {
    assert.ok(spec.includes(level), `missing assurance level: ${level}`);
  }
  for (const result of ['PASS', 'FAIL', 'PARTIAL', 'STALE', 'NOT_PROVEN']) {
    assert.ok(spec.includes(result), `missing verifier result: ${result}`);
  }
  for (const nonClaim of [
    'legal_authorship',
    'originality',
    'complete_contributor_list',
    'absence_of_hidden_events',
    'internal_mind_state',
    'current_status_after_status_as_of',
  ]) {
    assert.ok(spec.includes(nonClaim), `missing non-claim: ${nonClaim}`);
  }
});

test('the retained MVP is explicitly prevented from masquerading as the new trust core', () => {
  assert.match(priorAdr, /trust_core_notice/u);
  assert.match(priorAdr, /Proposal Gate.*不是交易对手/u);
  assert.match(claims, /MVP.*不是新 Seal Trust Core/u);
  assert.match(claims, /Gate\/Journal Anchor 不能冒充共同签名/u);
  assert.match(limitations, /Gate 不是 Counterparty Signature/u);
  assert.match(limitations, /本地 Journal Anchor 不是独立透明度/u);
});

test('the verifier is separate from the pure-data bundle and presentation HTML', () => {
  assert.match(spec, /\.colophon-seal.*纯数据/u);
  assert.match(spec, /Bundle 内自带的公钥/u);
  assert.match(spec, /就自动受信/u);
  assert.match(spec, /`report\.html` 可以是单文件/u);
  assert.match(spec, /presentation_only/u);
  assert.match(spec, /This lineage is true/u);
  assert.match(spec, /Selected cryptographic checks passed/u);
});

test('the named-review packet preserves v0.1 bytes and pins the v0.2 supplement', () => {
  const digest = createHash('sha256').update(spec, 'utf8').digest('hex');
  assert.equal(
    digest,
    'd40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010',
  );
  assert.ok(reviewPacket.includes(`frozen_v0_1_sha256: \`${digest}\``));
  assert.ok(profileHistory.includes(`\`${digest}\``));
  const assuranceDigest = createHash('sha256')
    .update(assuranceProfile, 'utf8')
    .digest('hex');
  assert.ok(
    reviewPacket.includes(`assurance_v0_2_sha256: \`${assuranceDigest}\``),
  );
  assert.match(reviewPacket, /independent_crypto_review: `none`/u);
  assert.match(
    reviewPacket,
    /runtime_implementation: `experimental_local_operable_not_production_approved`/u,
  );
  assert.match(reviewPacket, /reviewer_legal_name/u);
  assert.match(reviewPacket, /approve_with_required_changes/u);
});

test('every external-review corpus digest replica matches the executable corpus', () => {
  const token = LOCAL_CONFORMANCE_CORPUS_DIGEST;
  // The review packet carries the digest in its metadata, reproducibility
  // input block, and reviewer worksheet; the assurance profile carries the
  // fourth documented replica identified by the census.
  assert.equal(reviewPacket.split(token).length - 1, 3);
  assert.equal(assuranceProfile.split(token).length - 1, 1);
  assert.match(profileHistory, /任何规范性改变都要新增版本、更新 corpus digest/u);
});

test('v0.2 separates assurance axes and freezes the high-assurance placement', () => {
  for (const level of [
    'N0_operator_only',
    'N1_externally_published',
    'N2_consistency_validated_and_anchored',
    'N3_independently_monitored',
    'D0_basic_examples',
    'D1_normative_accept_and_reject_vectors',
    'D2_naive_oracles_property_testing_fuzzing',
    'D3_independently_reviewed_spec_and_corpus',
    'D4_independent_spec_implementation',
    'T0_official_binary_only',
    'T1_open_spec_and_open_verifier',
    'T2_independently_buildable_verifier',
    'T3_externally_maintained_implementation',
  ]) {
    assert.ok(assuranceProfile.includes(level), `missing assurance level: ${level}`);
  }
  for (const target of ['A3_external', 'A4_external', 'cross_org_untrusted']) {
    assert.ok(assuranceProfile.includes(target), `missing assurance gate: ${target}`);
  }
  assert.match(assuranceProfile, /Reject Coverage Matrix/u);
  assert.match(assuranceProfile, /P1 batch_root/u);
  assert.match(assuranceProfile, /manual_override = prohibited/u);
  assert.match(assuranceProfile, /publication_status: `not_published`/u);
  assert.match(assuranceAdr, /status: accepted/u);
  assert.match(assuranceAdr, /production_security_approval=false/u);
});

test('primary standards are pinned as references without claiming current compliance', () => {
  for (const reference of [
    'rfc9943.html',
    'rfc9942.html',
    'rfc9162.html',
    'rfc3161.html',
    'webauthn-3',
  ]) {
    assert.ok(spec.includes(reference), `missing primary reference: ${reference}`);
  }
  assert.match(adr, /禁止 `SCITT compliant` 声明/u);
});
