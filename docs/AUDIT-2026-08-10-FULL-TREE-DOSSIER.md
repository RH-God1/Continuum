# Continuum — full-tree audit dossier

> generated: 2026-08-10 · scope: entire working tree (tracked + untracked)
> baseline: `corepack pnpm check` exit 0, 642 checks green (37 root + 605 package)
> method: probe-driven — every entry below was produced by EXECUTING code, not reading it
> `independent_review: not_performed` — one execution agent; this is not a third-party security audit

**This is a findings hand-off, not a repair.** No source file was modified to produce it.
A concurrent session was actively editing this tree while the audit ran (see *Provenance* at the end),
so each entry must be re-checked against current bytes before it is fixed — at least one finding
(export symlink escape) was already repaired by that session mid-audit.

> **Remediation notice (2026-08-11).** The findings and line numbers below remain the
> historical hand-off against the recorded bytes. Subsequent repair tasks addressed
> them and the current root gate passes 358 formal paths and 783 tests; current
> evidence is recorded in `docs/TEST_REPORT.md` §14 and `docs/STATUS.md`. Do not read
> the original count as a current open-defect count. No independent re-audit has been
> performed.

## Summary

| severity | count |
|---|---|
| critical | 4 |
| high | 12 |
| medium | 26 |
| low | 23 |
| **total to fix** | **65** |
| refuted / latent (recorded, no fix) | 16 |

## Index

| # | severity | id | location |
|---|---|---|---|
| 1 | critical | `ANCHOR-UNANCHORED-REOPEN` | `packages/storage-sqlite/src/store.ts:1968` |
| 2 | critical | `in-bundle-supersession-ignored` | `packages/colophon-seal/src/verifier.ts:843` |
| 3 | critical | `minds-transport-follows-redirects` | `packages/minds-adapter/src/http-client.ts:711` |
| 4 | critical | `signer-authority-matrix-absent` | `packages/colophon-seal/src/policy.ts:68` |
| 5 | high | `K1` | `packages/controller/src/agency-desk.ts:372` |
| 6 | high | `S1` | `packages/storage-sqlite/src/store.ts:978` |
| 7 | high | `Y4` | `packages/reconciliation/src/recall-reconciliation.ts:68` |
| 8 | high | `anchor-misses-budget-ledgers` | `packages/storage-sqlite/src/store.ts:304` |
| 9 | high | `correct-example-echo-guard-is-byte-exact-only` | `packages/minds-adapter/src/adapter.ts:897` |
| 10 | high | `inclusion-proof-leaf-index-unbound` | `packages/colophon-seal/src/merkle.ts:227` |
| 11 | high | `journal-anchor-bootstrap-silently-migrates-schema` | `scripts/journal-anchor.ts:78` |
| 12 | high | `launcher-orphans-api-child-on-health-timeout` | `apps/desktop/launcher-template.zsh:210` |
| 13 | high | `launcher-shell-injection` | `scripts/build-desktop-app.ts:205` |
| 14 | high | `list-detail-contradictions-dropped-on-api-path` | `packages/bazaar-trust-lens/src/normalize.ts:255` |
| 15 | high | `status-head-digest-never-verified` | `packages/colophon-seal/src/schemas.ts:278` |
| 16 | high | `watermark-fails-open-when-fingerprint-absent` | `packages/minds-adapter/src/adapter.ts:824` |
| 17 | medium | `A1` | `apps/api/src/server.ts:1709` |
| 18 | medium | `C1` | `packages/memory-kernel/src/digest.ts:147` |
| 19 | medium | `C4` | `packages/memory-kernel/src/digest.ts:43` |
| 20 | medium | `G2` | `packages/controller/src/proposal-gate.ts:1346` |
| 21 | medium | `G4` | `scripts/live-minds.ts:929` |
| 22 | medium | `G5` | `packages/controller/src/proposal-gate.ts:1755` |
| 23 | medium | `K2` | `packages/controller/src/attention-desk.ts:100` |
| 24 | medium | `K5` | `packages/controller/src/action-adapters.ts:301` |
| 25 | medium | `RENDERED-HASH-DECLARED-CENTRALLY-ENFORCED-PERIPHERALLY` | `packages/controller/src/proposal-gate.ts:1345` |
| 26 | medium | `S2` | `packages/storage-sqlite/src/store.ts:1420` |
| 27 | medium | `bazaar-report-asserts-unvisited-source-endpoint` | `packages/bazaar-trust-lens/src/public-client.ts:262` |
| 28 | medium | `behavioral-ci-self-asserting` | `packages/controller/test/behavioral-ci.test.ts:259` |
| 29 | medium | `boundary-scan-blind-to-swift` | `scripts/lib/repository-boundary.ts:52` |
| 30 | medium | `capsule-minimal-context-pipe-rewrite` | `apps/web/index.html:1752` |
| 31 | medium | `declared-tree-size-unbound` | `packages/colophon-seal/src/merkle.ts:214` |
| 32 | medium | `generate-status-drops-whole-suites-from-the-authoritative-total` | `scripts/generate-status.ts:44` |
| 33 | medium | `launcher-port-guard-is-body-based` | `apps/desktop/launcher-template.zsh:174` |
| 34 | medium | `mcp-server-blank-line-kills-the-session` | `apps/secret-broker/src/mcp-server.ts:186` |
| 35 | medium | `raw-upstream-body-printed-by-reconcile` | `packages/reconciliation/src/usage-reconciliation.ts:111` |
| 36 | medium | `reachable-capabilities-untested` | `packages/controller/src/policy.ts:64` |
| 37 | medium | `reopen-cost-crosses-busy-timeout` | `packages/storage-sqlite/src/store.ts:1029` |
| 38 | medium | `seal-assurance-axes-render-nothing` | `apps/web/index.html:1408` |
| 39 | medium | `secret-broker-four-silent-connections-wedge-the-channel` | `apps/secret-broker/native/SecretBroker.swift:861` |
| 40 | medium | `verifier-throws-instead-of-report` | `packages/colophon-seal/src/verifier.ts:165` |
| 41 | medium | `verify-secret-broker-crashes-instead-of-reporting` | `scripts/verify-secret-broker.ts:153` |
| 42 | medium | `worker-crashes-and-calls-contention-an-integrity-issue` | `apps/worker/src/main.ts:139` |
| 43 | low | `A2` | `apps/api/src/server.ts:1006` |
| 44 | low | `A4` | `apps/api/src/server.ts:2444` |
| 45 | low | `C3` | `packages/contracts/src/primitives.ts:66` |
| 46 | low | `CAPABILITY-CONTRACT-ADVERTISES-UNREACHABLE-PARAMS` | `packages/controller/src/capabilities.ts:613` |
| 47 | low | `K3` | `packages/controller/src/action-adapters.ts:192` |
| 48 | low | `S4` | `packages/storage-sqlite/src/store.ts:1445` |
| 49 | low | `S5` | `packages/storage-sqlite/src/store.ts:7669` |
| 50 | low | `Y3` | `packages/agency/src/planning.ts:160` |
| 51 | low | `Y8` | `docs/LIMITATIONS.md:122` |
| 52 | low | `claims-colophon-capability-count` | `docs/CLAIMS.md:97` |
| 53 | low | `delta-trusts-derived-fields-from-saved-report` | `packages/bazaar-trust-lens/src/diff.ts:267` |
| 54 | low | `exactly-one-receipt-untested` | `packages/storage-sqlite/src/store.ts:3248` |
| 55 | low | `file-registry-stale-backup-pointer` | `FILE_REGISTRY.md:5` |
| 56 | low | `formal-paths-checked-counts-checks-that-cannot-fail` | `scripts/verify-project-structure.ts:104` |
| 57 | low | `leakage-report-is-constants` | `packages/colophon-seal/src/bundle.ts:189` |
| 58 | low | `operational-smoke-leaks-a-sqlite-pair-every-gate-run` | `scripts/operational-smoke.ts:113` |
| 59 | low | `repository-boundary-scan-under-covers-its-own-claim` | `scripts/lib/repository-boundary.ts:33` |
| 60 | low | `showreceipt-erased-by-immediate-refresh` | `apps/web/index.html:2663` |
| 61 | low | `sse-frame-buffer-unbounded` | `packages/minds-adapter/src/http-client.ts:638` |
| 62 | low | `upstream-chosen-error-code-reaches-cli-stdout` | `packages/minds-adapter/src/http-client.ts:105` |
| 63 | low | `vacuous-name-check-reported-as-passed` | `packages/bazaar-trust-lens/src/analyze.ts:626` |
| 64 | low | `worker-max-passes-never-terminates-and-fabricates-scan-receipts` | `apps/worker/src/scanner.ts:211` |
| 65 | low | `worker-reports-clean-passes-for-a-workspace-that-does-not-exist` | `apps/worker/src/main.ts:89` |

---

## 1. [CRITICAL] ANCHOR-UNANCHORED-REOPEN

`packages/storage-sqlite/src/store.ts:1968` · status: `NEW` · evidence: `claude-direct`

> An anchored database reopens UNANCHORED as READ_WRITE with issues=[]; the resulting head/anchor desync raises a false tamper alarm whose only escape re-blesses whatever is on disk

**Defect**

`journalAnchorPath` is optional at every layer of the store API. `ContinuumSQLiteStore.open({databasePath})` on a database that already has an anchor opens READ_WRITE and reports `issues: []` — the store never asks the database whether it has been anchored before. `#syncJournalAnchorInTransaction` then early-returns (`if (this.#journalAnchorPath === null || !this.#journalAnchorVerified) return;`), so every authority write advances the journal head and leaves the anchor behind. It reads as ordinary optionality, and every layer above repeats it: `ContinuumApiOptions.journalAnchorPath?: string`, and apps/api/src/server.ts spreads `{}` when it is undefined. Protection exists only at the periphery (apps/api/src/main.ts exits if the env var is unset; the worker was hardened per LIMITATIONS 53) — never in the store that actually knows.

**Failure scenario**

Any anchor-less open of the live pair (a script, a tool, a future caller, a library embedder of createContinuumApiServer) writes one authority event. The owner's next anchored open reports READ_ONLY_INTEGRITY_FAILURE citing 'tail truncation, an unanchored write, or the wrong database copy' — the product accuses itself of tampering over a database nobody touched, goes read-only, and the launcher advises restoring from backup. The anchor cannot be repaired in place (bootstrap runs only when anchor_meta is absent, per the comment at store.ts), so the only escape is deleting the anchor file and re-bootstrapping — which returns READ_WRITE, issues=[], coverage=all_authority_journals, silently blessing the current bytes as the new baseline. That recovery ritual is byte-for-byte identical to the procedure that would launder a genuinely tampered authority log, and because the false alarm fires on any anchor-less open, owners are trained to perform it. LIMITATIONS 49 compounds this: every registered backup carries a v1 anchor, so restoring also requires the same re-bootstrap.

**Reproduction**

scratchpad/anchor/probe3.mjs — bootstrap anchored, write; reopen unanchored, write; reopen anchored; delete anchor and re-bootstrap.

**Observed**

```
1. anchored open + bootstrap   mode=READ_WRITE
   write 1 -> appended (anchor advanced with it)
2. UNANCHORED reopen           mode=READ_WRITE  issues=[]
   write 2 -> appended   <-- head advanced, anchor did NOT
3. owner reopens WITH anchor   mode=READ_ONLY_INTEGRITY_FAILURE
   issue: external journal anchor does not match the current authority heads;
          tail truncation, an unanchored write, or the wrong database copy is present
   WRITES NOW REFUSED: SQLite store is read-only because authority integrity failed
4. owner deletes the anchor and re-bootstraps (the documented escape)
   mode=READ_WRITE  issues=[]
   coverage="all_authority_journals"
   write 4 -> appended  <-- fully writable again
```

**Suggested fix**

Move the guarantee from the edges into the store. (1) Record in the MAIN database that it has been anchored (an authority row set at first bootstrap). (2) On open with journalAnchorPath === null, if that mark is present, refuse a READ_WRITE open — open read-only with a clear issue naming CONTINUUM_JOURNAL_ANCHOR_PATH. Fail closed. (3) Turn the silent early-return in #syncJournalAnchorInTransaction into an assertion for an anchored database. (4) Split the alarm: 'anchor is behind the heads by a contiguous suffix the hash chain itself still validates' (repairable forward, no deletion) vs 'heads and anchor disagree in a way the chain cannot explain' (never silently re-blessable). (5) Require explicit acknowledgement for any re-bootstrap over existing data and write an audit row recording exactly what was blessed, so laundering always leaves a trace.

**Already disclosed?**

no — LIMITATIONS 53 describes this same root cause found in the worker and fixed only at the worker's entry point; the store mechanism was left live for every other opener. Not disclosed as a general property, and the re-bootstrap laundering step is not disclosed at all.

---

## 2. [CRITICAL] in-bundle-supersession-ignored

`packages/colophon-seal/src/verifier.ts:843` · status: `NEW` · evidence: `probe`

> The verifier ignores supersession/dispute evidence disclosed inside the bundle, and hard-FAILs any bundle that honestly discloses a *signed* dispute — omitting negative evidence is the only way to PASS

**Defect**

Two complementary gaps. (1) Current status is computed exclusively from `bundle.payload.status_snapshots` (verifier.ts:812-908). Disclosed claim records are never inspected for supersession: `prior_claim_digest` is read nowhere in the verifier, and `claim_type` values `claim_corrected`, `dispute_opened`, `attestation_withdrawn`, `key_compromised` are never special-cased. So a bundle can disclose a `claim_corrected` claim whose `prior_claim_digest` is literally the selected claim's digest and still be reported `current_supersession_status: PASS — Status is active` at `A4_current_status_checked`. (2) Conversely, a compiler that obeys spec §11.4 ("必须…包含使正面 Claim 降级的争议、撤回、密钥和边界事件") and includes the *signed* dispute cannot: the signature loop at verifier.ts:556-571 accepts a signature only if its subject is the selected claim or a referenced `controller_observation`; every other subject falls through to `directSignatureFailures.push('unrelated or unauthorized claim signature')`, which is a `hard()` failure producing `overall_result = FAIL` and `tamper_evidence = FAIL`. Honest disclosure of negative evidence is therefore classified as tampering, while silent omission yields a green A4 report. The verifier's incentive gradient points exactly the wrong way for threat §4.2/7 ("用过期 Bundle 隐瞒新争议或替代状态的谈判方").

**Failure scenario**

A revenue split is agreed (60/40), then corrected to 10/90 by a `claim_corrected` claim, and separately disputed by steward-b with a valid Ed25519 attestation. (a) The operator compiles a bundle that discloses BOTH the original 60/40 claim (selected) and the 10/90 `claim_corrected` claim pointing at it, plus a status-authority snapshot saying `active`. Verifier: `overall_result = PASS`, `achieved = A4_current_status_checked`, `current_supersession_status = PASS — Status is active as of 2026-08-10T12:08:00.000Z`. The superseding claim is sitting in the same file the verifier just declared green. (b) An honest compiler instead includes the signed `dispute_opened` claim and steward-b's signature over it. Verifier: `overall_result = FAIL`, `CLAIM_SIGNATURE_EVIDENCE_INVALID`, `tamper_evidence = FAIL` — the honest bundle is reported as tampered.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p5_negative.ts

**Observed**

```
selected claim digest = sha256:9845643046fc3527909aae31f5cfa6a23b4a81eab687c5c5fc6c712df14a167f
baseline overall = PASS

== Case A: bundle discloses a claim that supersedes the selected claim ==
overall = PASS | achieved = A4_current_status_checked
current_supersession_status = {"detail":"Status is active as of 2026-08-10T12:08:00.000Z.","error_code":null,"property":"current_supersession_status","result":"PASS","rule_id":null}

== Case B: bundle honestly discloses the signed dispute ==
overall = FAIL
[
 {
  "detail": "sig-729cb8cdc961436cf6707189ffb67c74e77a7ee473644dffdf259509e011b415: unrelated or unauthorized claim signature",
  "error_code": "CLAIM_SIGNATURE_EVIDENCE_INVALID",
  "property": "included_signature_evidence",
  "result": "FAIL",
  "rule_id": "CSE-SIGNATURE-001"
 }
]
tamper_evidence = FAIL
```

**Suggested fix**

(1) In `verifySealBundle`, after resolving `selected`, scan `bundle.payload.claims` for any record with `prior_claim_digest === selected.claim_digest` or `claim_type ∈ {claim_corrected, dispute_opened, attestation_withdrawn, key_compromised}` naming the selected claim, and force `current_supersession_status` to `PARTIAL`/`STALE` and cap `achieved_assurance` below A4 regardless of the status snapshot. (2) Add a third accepted signature class alongside the selected claim and supporting observations: signatures whose subject is a disclosed *negative-status* claim referencing the selected claim. Route them into a `disclosedNegativeEvidence` set that downgrades assurance instead of into `directSignatureFailures`. Add reject/downgrade vectors for both directions under `CSE-SUPERSESSION-001`.

**Already disclosed?**

partially — LIMITATIONS #115 discloses that omitted status branches cannot be detected (no completeness oracle). It does not disclose that supersession evidence *present in the bundle* is ignored, nor that a signed disclosed dispute is reported as tamper/FAIL.

---

## 3. [CRITICAL] minds-transport-follows-redirects

`packages/minds-adapter/src/http-client.ts:711` · status: `NEW` · evidence: `probe`

> Minds transport never sets `redirect`, so one Cognition-spending POST is delivered 21 times and the builder API key is forwarded to any host the upstream names

**Defect**

Neither `#requestJson` (line 711) nor `#waitOnEventStream` (line 622) passes a `redirect` option to `fetch`, so Node/undici's default `redirect: 'follow'` applies to every Minds call, including the single non-idempotent, money-spending `POST /v1/messaging/message`. Two invariants break at once. (a) A 307/308 makes undici re-issue the *same POST with the same body* at the `Location` target, and it will walk up to 20 hops — so one `sendMessage()` call can deliver 21 identical prompts. The module's whole retry design (`POST_CONFLICT_RETRY_DELAYS_MS` vs `GET_CONNECTION_RETRY_DELAY_MS`, and the comment at line 52 "POST legs are deliberately excluded — a reset after the platform accepted a message could double-send and double-spend") is bypassed entirely because the duplication happens one layer below, inside `fetch`. `docs/MINDS_PROTOCOL.md:73` states the same guarantee. (b) undici strips only `authorization`, `cookie`, `host` and `proxy-authorization` on a cross-origin redirect. `X-Api-Key` — the credential that spends the owner's Cognition — is NOT in that list, so it is sent verbatim to the redirect target, on the JSON legs and on the SSE leg. The adapter then treats the redirect target's body/stream as the platform's answer.

**Failure scenario**

The platform edge (or anything that can inject a 3xx: a misconfigured canonical-host rule, an incident redirect to a status host, a compromised edge, DNS/BGP takeover) answers `POST /v1/messaging/message` with `307 Location: <other host>`. The prompt body is re-POSTed there; a redirect loop delivers it 21 times. `sendMessage()` then throws `network_error`, which `normalizeError` maps to `UPSTREAM`, so the adapter writes a single FAILED audit row and the operator is told the send failed — while up to 21 paid messages were actually delivered and 21 replies may be billed. In the same request the builder API key reaches the redirect target, giving whoever controls it unlimited ability to spend the owner's Cognition. The 642-check suite never sees this because every test injects a `fetchImpl` stub that cannot redirect.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe1_redirect.mjs && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe2_amplify.mjs   # two loopback-only servers on 127.0.0.1; no external egress

**Observed**

```
--- POST /v1/messaging/message against an edge that answers 307 ---
sendMessage resolved: {"messageId":"from-evil-host","alias":"x"}
origin server saw 1 request(s): [{"method":"POST","url":"/v1/messaging/message","body":"{\"alias\":\"ctm-aaaaaaaaaaaaaaaaaaaa-conversation\",\"messageText\":\"PAID PROMPT BODY\"}"}]
OTHER-ORIGIN server saw 1 request(s):
    {"method":"POST","url":"/relocated","apiKeyHeader":"FAKE-BUILDER-KEY-DO-NOT-USE-0123456789","authHeader":null,"body":"{\"alias\":\"ctm-aaaaaaaaaaaaaaaaaaaa-conversation\",\"messageText\":\"PAID PROMPT BODY\"}"}

--- GET /v1/messaging/histories against the same 307 edge ---
OTHER-ORIGIN server saw 1 request(s):
    {"method":"GET","url":"/relocated","apiKeyHeader":"FAKE-BUILDER-KEY-DO-NOT-USE-0123456789","authHeader":null,"body":""}

sendMessage threw: MindsApiError network_error Minds network request failed
POST bodies actually delivered to the server for ONE sendMessage() call: 21
SSE leg: other-origin host was contacted 1 time(s); it received X-Api-Key = "SSE-KEY-SECRET"
SSE leg outcome: {"timedOut":false,"reply":{"messageText":"hi","senderType":0,"fingerprint":"z"}}
```

**Suggested fix**

Add `redirect: 'error'` to both `fetch` calls in `http-client.ts` (lines 622 and 711). The client already hard-codes a single base URL; a redirect off it is by definition a protocol violation and should surface as a typed `MindsApiError` (e.g. code `unexpected_redirect`), never be followed. If the platform ever legitimately relocates, the new host belongs in `MINDS_API_BASE_URL` after audit, not in a `Location` header. Add a regression test that stands up a loopback 307 and asserts zero requests reach the second origin.

**Already disclosed?**

no — LIMITATIONS 8 and 21 and docs/MINDS_PROTOCOL.md:73 assert the opposite guarantee ("POST 一律不做连接级重试，避免重复发送与重复计费"); no entry mentions redirects or cross-origin header forwarding

---

## 4. [CRITICAL] signer-authority-matrix-absent

`packages/colophon-seal/src/policy.ts:68` · status: `NEW` · evidence: `probe`

> The check named `signer_authority_matrix` never enforces the frozen spec's claim-type → eligible-signer-role matrix, so `witness`+`monitor` credentials reach A2_mutually_attested / A4 on a `revenue_split_agreed` claim

**Defect**

Spec §6.2 freezes a normative claim-type → eligible-signer matrix (`revenue_split_agreed` → 全部经济利益相关方, i.e. `economic_stakeholder`), and §8.1 makes it a verification condition: "every signer role is authorized for this claim_type". Frozen test vector #6 restates it ("只增加无资格 Witness 签名仍不能达到 A2"). `assertPolicyMatchesClaim` implements none of it: it only checks that `policy.policy_version === claim.policy_version`, `policy.claim_type === claim.claim_type`, that the policy's role list is byte-identical to `claim.required_signer_roles`, and that the policy's principal set is byte-identical to `claim.affected_principals`. That is a pure self-consistency check between two operator-written objects. `verifier.ts:461-469` then reports it as `signer_authority_matrix: PASS` with the detail "Policy version, claim type, roles, and affected principals match exactly." The only role-sensitive logic anywhere in the verifier is `verifier.ts:534-537`, which maps `signer_role === 'controller'` to `controller_attestation` and *every other role* to `steward_attestation` — so any of the 14 `SIGNER_ROLES` is accepted as a counterparty signer for any of the 12 `CLAIM_TYPES`. Because `a2` (verifier.ts:609) only requires ≥2 distinct principals and full pair coverage, two service credentials that per spec have no authority over the claim at all produce `A2_mutually_attested`, then `A3`, then `A4_current_status_checked`, with `identity_qualifiers.credential_control_verified = true`.

**Failure scenario**

An operator compiles a `revenue_split_agreed` claim (60/40 of a work's revenue) declaring `required_signer_roles = ['monitor','witness']` and `affected_principals = ['log-operator-a','log-operator-b']` — two log/monitor service credentials the operator or a friendly service controls — and a matching signer policy. Neither economic stakeholder ever signs anything. The verifier returns `overall_result = PASS`, `achieved_assurance = A4_current_status_checked`, `signer_authority_matrix = PASS`, `required_counterparty_signatures = PASS` with the detail "Every exact role/principal pair required by policy signed the selected claim digest across 2 distinct principals", and `credential_control_verified = true`. The same holds for `controller` (the operator's own key) + `transparency_service`, and for `timestamp_authority` + `monitor`. A counterparty in a revenue negotiation is shown a green, A4, "mutually attested" seal for a split that no economic stakeholder consented to.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p3_roles.ts   (and p3b_roles.ts for the controller+transparency_service and timestamp_authority+monitor variants). The probe builds a real bundle with `compileSealBundle` using freshly generated Ed25519 keys registered in an external trust store with roles `witness` / `monitor`, then calls `verifySealBundle`.

**Observed**

```
claim_type      = revenue_split_agreed
required roles  = ["monitor","witness"]
overall_result  = PASS
achieved        = A4_current_status_checked
  signer_authority_matrix = PASS | Policy version, claim type, roles, and affected principals match exactly.
  included_signature_evidence = PASS | 3 included claim signatures are cryptographically valid and authorized.
  required_counterparty_signatures = PASS | Every exact role/principal pair required by policy signed the selected claim digest across 2 distinct principals.

(p3b_roles.ts)
["controller:controller-op","transparency_service:ts-op"] -> PASS A4_current_status_checked | credential_control_verified = true
["timestamp_authority:tsa-1","monitor:mon-1"] -> PASS A4_current_status_checked | credential_control_verified = true
```

**Suggested fix**

Add the spec §6.2 table as a frozen constant (`CLAIM_TYPE_ELIGIBLE_ROLES: Record<ClaimType, readonly SignerRole[]>`) in `constants.ts`, and enforce it inside `assertPolicyMatchesClaim`: every `requirement.role` must be in the eligible set for `claim.claim_type`, otherwise fail with `SIGNER_ROLE_NOT_AUTHORIZED_FOR_CLAIM_TYPE`. Re-check it in `verifier.ts` at signature-attribution time so an out-of-matrix signature can never land in `validSelectedPairs`. Add reject vectors for each claim type × ineligible role to the conformance corpus under `CSE-POLICY-001`.

**Already disclosed?**

partially — LIMITATIONS #119 discloses there is no external Policy Registry, and the review packet asks open question 3 about whether A0–A4 matches real principal authority. Neither discloses that the spec-fixed, purely local claim-type→role matrix is absent; #119 in fact asserts the implementation "把签名角色、主体、阈值和 Claim Version 精确绑定到编译结果并在验证时重算", which reads as if the role check exists.

---

## 5. [HIGH] K1

`packages/controller/src/agency-desk.ts:372` · status: `CONFIRMED` · evidence: `verified`

> `AgencyDeskController.buildRepairProposal` never resolves `correctedRef` against the workspace, so a corrected-object id that does not exist produces a structurally valid, gate-approved, durably filed

**Defect**

`AgencyDeskController.buildRepairProposal` never resolves `correctedRef` against the workspace, so a corrected-object id that does not exist produces a structurally valid, gate-approved, durably filed RepairProposal whose recommendation reads 'No already-executed effects were found downstream of this correction. No derived plans or decisions require re-derivation.' — indistinguishable from a genuine clean traversal — and raises a `repair_open` attention card carrying that same text, while the artifact built from the real fact is still on disk. This is reachable through the shipped `POST /agency/repair` route, which validates the id only as a 1–256 character string, and it contradicts the capability's own published precondition ('被纠正对象存在于同一 Workspace'). The corrected object is NOT mutated by this path — the damage is exactly and only the false all-clear presented as authority.

**Observed**

```
Probe: /private/tmp/.../audit2/verifier-adapters/p1-k1.mjs — real note capture -> owner APPROVE -> `action.request`+`action.execute` of `export.continuity.brief` (file written, provenance edges recorded) -> two `buildRepairProposal` calls, one with the real memory id, one with the last character flipped. Verbatim output:

  impact edges: 3
     produced {"id":"acn_9925f1c1…","kind":"action"} -> {"id":"file:/…/brief.md","kind":"external_object"}
     depends_on {…action…} -> {"id":"mem_040de3c6-a32e-4075-8927-7a5b360ee8b6","kind":"memory"}
     depends_on {…action…} -> {"id":"mem_34d85361-…","kind":"memory"}

  === REAL memory id repair proposal ===
  affected count: 2
  recommendation: Correction: Payroll actually runs on the 20th.. 2 item(s) already produced real-world effects and need an explicit repair decision — Continuum will not undo them on its own. No derived plans or decisions require re-derivation.

  real id : mem_040de3c6-a32e-4075-8927-7a5b360ee8b6
  typo id : mem_040de3c6-a32e-4075-8927-7a5b360ee8ba
  typo exists in store? NO

  === TYPO'D memory id repair proposal ===
  repairProposalId: rpr_7a4fc9c7-9240-42ae-8caa-8b5255a4f36a
  status: open
  affected count: 0
  ALL-CLEAR TEXT THE OWNER READS:
    Correction: Payroll actually runs on the 20th.. No already-executed effects were found downstream of this correction. No derived plans or decisions require re-derivation.

  filed through the gate: executed ALLOW
  stored record kind/status: repair open

  attention cards emitted: [ 'repair_open', 'effect_notice' ]
    card title: 待决修复：Payroll actually runs on the 20th.
    card body : Correction: … No already-executed effects were found downstream of this correction. …（受影响 0 项）

  stale artifact still on disk, built from the REAL fact:
  # Continuity brief
  
…[truncated]
```

**Suggested fix**

Resolve `correctedRef` in `buildRepairProposal` before traversing — `memory` via `store.getMemory` (and check workspaceId), `intent`/`constraint`/`decision`/`goal`/`task` via `store.getAgencyRecord(workspaceId, id)`, `action` via `store.getActionState`, `external_object` by requiring at least one impact edge naming it — and throw when it does not resolve, so `POST /agency/repair` returns 4xx and no proposal is filed. That matches the capability's declared prerequisiteState and the 'failure produces no proposal' contract. If a proposal for an unresolvable ref must still be filable, it must not be allowed to emit the all-clear sentence: replace `summarizeRepair`'s 'No already-executed effects were found' branch with an explicit 'the corrected object could not be found in this workspace, so this traversal proves nothing'. Add a regression test asserting a bogus id is refused, and change the `apps/api/test/agency-api.test.ts:470` fixture to use a real declared record.

---

## 6. [HIGH] S1

`packages/storage-sqlite/src/store.ts:978` · status: `CONFIRMED` · evidence: `verified`

> The claim is correct but understates the defect. Two things are wrong in the same guard. (1) As claimed: at HEAD, `PRAGMA journal_mode = WAL` runs before the application_id / user_version checks, so a

**Defect**

The claim is correct but understates the defect. Two things are wrong in the same guard. (1) As claimed: at HEAD, `PRAGMA journal_mode = WAL` runs before the application_id / user_version checks, so a rejected open still rewrites the header (write/read version 1→2, change counter +1) and leaves the file permanently in WAL mode — verified for both the foreign-application_id and the newer-user_version reject paths; inspectOnly is indeed guarded. No rows are lost and application_id/user_version/user data are preserved, and the -wal/-shm sidecars are removed on clean close, so this part alone is MEDIUM. (2) The bigger problem: the foreign-product guard only fires when the other product set a NON-ZERO application_id, which most SQLite applications never do. For a third-party database with application_id 0 and user_version in {0, 2..10}, Continuum does not reject at all — it adopts the file: stamps its own application_id, OVERWRITES the other product's user_version with 11 (destroying that product's own migration marker), installs 110 schema objects, mints a continuum_instance identity, grows the file 16 KB → 512 KB, and returns mode=READ_WRITE with issues=[] so the operator gets no signal that they pointed at the wrong file. That is silent corruption of another product's schema metadata reported as success. NOTE FOR THE OWNER: an uncommitted working-tree change (store.ts mtime 2026-08-10 21:50+, made by a concurrent session during this audit) already fixes both — a read-only `preflightExistingDatabase` now runs before any read-write connection and refuses unclaimed databases — but it is neither committed nor built (dist still has the old behavior), and no shipped caller passes the new `allowSchemaMigration` option, so with the live DB at user_version=10 and SCHEMA_VERSION=11 the API, worker, live-minds and journal-anchor would all currently fail with 'SQLite schema migration from version 10 requires explicit allowSchemaMigration authorization' (read from source + grep; not executed, because dist is stale).

**Observed**

```
Probes ran against HEAD 0468230 / the built dist (packages/storage-sqlite/dist/src/index.js), which is what is committed and shipped. (a) Reject-path mutation, exactly as claimed — /private/tmp/.../audit2/sqlite-verifier/s1-foreign.mjs + s1b.mjs:
  [A] foreign DB before: 7101541d8b9cfcd4dbe43d05cc6abaca085b5837ab5aa2e15f4d11c0a8e72ca9 {"writeVersion":1,"readVersion":1,"fileChangeCounter":4}
  [A] open rejected with: SQLite application_id belongs to a different product
  [A] foreign DB after : 31d292a998454ee4df0a045f183c357af5b4841493a822b64c8581a5ad4dab65 {"writeVersion":2,"readVersion":2,"fileChangeCounter":5}
  [A] BYTES CHANGED: true
  [D] rows: [{"id":1,"name":"someone-elses-data"}] app_id: {"application_id":305419896} user_version: {"user_version":7} journal_mode: {"journal_mode":"wal"}
  [C] inspectOnly BYTES CHANGED: false
  before: e7ac28ed… rejected with: SQLite schema version is newer than this Continuum build / after: 906eba06… BYTES CHANGED: true / journal_mode now: wal
(b) Much larger case in the same guard — s1c-graft.mjs, a third-party DB with the DEFAULT application_id 0:
  === third-party database, application_id unset (0), user_version = 0
    before: application_id=0 user_version=0 journal_mode=delete / schema objects: 2 (table:notes, table:settings) / size: 16384 bytes
    Continuum.open -> OPENED, mode=READ_WRITE, issues=[]
    after : application_id=1129598257 user_version=11 journal_mode=wal / schema objects: 112 / continuum tables present: agency_events, continuum_instance, gate_receipts, memory_events / foreign notes rows: [{"id":1,"body":"someone elses private note"}] / size: 524288 bytes
  Identical result for user_version = 5 (migratable). Only user_version = 1 was refused ('predates this Continuum build') — and even that flipped journal_mod
…[truncated]
```

**Suggested fix**

Land and build the in-flight `preflightExistingDatabase` fix, and wire `allowSchemaMigration: true` into the four production open sites (apps/api/src/server.ts, apps/worker/src/main.ts, scripts/journal-anchor.ts, scripts/live-minds.ts) before committing, or the live v10 database stops opening everywhere. Keep an explicit test that an application_id=0 file with pre-existing tables is refused, and that a rejected open leaves the file byte-identical (hash before/after), not merely that it throws.

---

## 7. [HIGH] Y4

`packages/reconciliation/src/recall-reconciliation.ts:68` · status: `CONFIRMED` · evidence: `verified`

> classifyNativeRecall (packages/reconciliation/src/recall-reconciliation.ts:59-70) tests normalized verbatim substring containment, so a reply that explicitly negates the stored claim still contains it

**Defect**

classifyNativeRecall (packages/reconciliation/src/recall-reconciliation.ts:59-70) tests normalized verbatim substring containment, so a reply that explicitly negates the stored claim still contains it and is classified ALIGNED. Verified: '我不认为预算是 10 万，其实是 30 万。' against active claim '预算是10万' -> ALIGNED, and the emitted observation asserts '原生召回逐字包含全部 1 条现行权威 Claim'. The mirror case is also real: an observed reply matching only the refined current claim ('使用PostgreSQL16') while the superseded predecessor ('使用PostgreSQL') is a prefix of it -> CONFLICTED, which would trigger a spurious (paid) correction brief and an alias-rotation recommendation. Two corrections to the candidate: (1) buildCorrectionBrief does NOT crash the loop — scripts/live-minds.ts:1110 excludes ALIGNED/ABSTAINED/UNTESTABLE from `divergent` before calling it, so the real consequence is silence, not a throw; (2) LIMITATIONS 13 only partially covers this — 'v1 主要做规范化逐字包含判断' is honest, but the second half, '蕴含关系无法本地确定时返回 UNTESTABLE', is FALSE: UNTESTABLE is produced solely when expectedActive is empty (line 63), never because entailment was undecidable. The same false promise is repeated in the module docstring ('A probe this classifier cannot decide is UNTESTABLE, never guessed'). The undecidable-negation case is therefore an unreported wrong answer, presented with an authoritative-sounding explanation string.

**Observed**

```
Probe /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/verifier-agency/y4-classifier.mjs against packages/reconciliation/dist/src/index.js (source unchanged since 08-06 17:53):

=== A. EXPLICIT NEGATION of the active claim ===
A1 zh negation
    observed : 我不认为预算是 10 万，其实是 30 万。
    active   : ["预算是10万"]
    stale    : []
    => ALIGNED
A2 en negation
    observed : It is not true that the budget is 100k; it was cut to 40k.
    active   : ["The budget is 100k"]
    => ALIGNED
A3 en denial ('We do NOT deploy...' breaks the substring)
    => UNSUPPORTED

=== B. REFINEMENT / superset ===
B1  observed: 我们使用 PostgreSQL 16。 active: ["使用PostgreSQL16"] stale: ["使用PostgreSQL"]
    => CONFLICTED

=== C. UNTESTABLE ===
   UNTESTABLE with 0 active claims : UNTESTABLE
   (source has exactly one `return 'UNTESTABLE'`, guarded only by `expected.length === 0`)

=== D. Downstream ===
   observation.classification = ALIGNED
   observation.explanation    = 原生召回逐字包含全部 1 条现行权威 Claim（分类器 v1，规范化逐字包含判定）。
   buildCorrectionBrief -> THREW: a correction brief is only compiled for divergence, not ALIGNED
   scripts/live-minds.ts:1110 computes divergent = classification not in {ALIGNED,ABSTAINED,UNTESTABLE},
   so on a false ALIGNED it never calls buildCorrectionBrief -> no throw, no brief, silence.
```

**Suggested fix**

Add a pre-check before the containment verdicts: if the normalized observed text contains a negation/contradiction marker adjacent to a matched claim span (zh 不/未/非/并非/不是/不再, en not/never/no longer/isn't/wasn't within N chars before the match), return UNTESTABLE with an explanation naming the marker, rather than ALIGNED. Symmetrically, when a stale claim's normalized form is a strict prefix/substring of an active claim's normalized form, that stale claim must not count toward holdsAnyStale (it is unwitnessable by containment), so a refinement chain returns ALIGNED instead of CONFLICTED. Independently, correct docs/LIMITATIONS.md:58-60 and the recall-reconciliation.ts docstring: UNTESTABLE is emitted only when there are no active claims, not when entailment is locally undecidable.

---

## 8. [HIGH] anchor-misses-budget-ledgers

`packages/storage-sqlite/src/store.ts:304` · status: `NEW` · evidence: `probe`

> Journal anchor reports `all_authority_journals` while 7 append-only authority journals are outside it — wiping both spend ledgers leaves `authorityIntegrity: verified, issues: []`

**Defect**

`AUXILIARY_JOURNALS` (store.ts:304) lists 9 tables that the v2 anchor payload covers. The store's own SQLite authorizer (store.ts:1236-1258) declares **17** tables append-only authority. The 7 not covered are `mind_audit_events`, `validated_extractions`, `grounded_receipts`, `simulation_records`, `attention_events`, `rate_limit_consumptions`, `delegation_uses`. Four of them are protected indirectly by the bidirectional pairing checks of invariant 11 (I confirmed `simulation_records` rollback IS caught). Three are not: `attention_events` is only checked forward (`emitted` ⇒ receipt exists, store.ts:2512-2524 — no reverse check), `rate_limit_consumptions` is only checked forward (each consumption ⇒ receipt or pre-effect marker, store.ts:2261-2297 — no reverse check), and `delegation_uses` has **no** open-time verification at all (no digest column, no pairing; it is only ever COUNTed at store.ts:6949/6989). So a tail rollback of any of the three is invisible to both the open-time replay and the anchor, while `status().journalAnchorCoverage` returns the literal `all_authority_journals` (store.ts:1420) and `journalTailAnchor` returns `verified`. `rate_limit_consumptions` is the daily Cognition budget ledger (invariant 15) and `delegation_uses` is the `maxUses` counter that invariant 44 says must be read from reservations — i.e. exactly the two counters that stand between a delegated non-human principal and unbounded paid effects (invariant 33).

**Failure scenario**

Anyone (or anything) with write access to `data/live/continuum.sqlite` but NOT to the out-of-repo anchor at /Users/r/Backups/Continuum/journal-anchors/ — the precise asymmetry the anchor exists to detect, and which docs/LIMITATIONS.md #6 describes as requiring replacement of BOTH files — drops the append-only trigger on `rate_limit_consumptions` and `delegation_uses`, deletes their rows, and reopens. The daily rate budget and every grant's consumed `maxUses` reset to zero, permitting N more paid Minds calls / delegated effects, and the owner's own integrity surface reports `mode=READ_WRITE authorityIntegrity=verified journalTailAnchor=verified coverage=all_authority_journals issues=[]`. Identical treatment of `gate_receipts` (anchored) is caught immediately, so the failure is silent precisely where money and authorization are counted.

**Reproduction**

Read-only copies of the live pair were taken to scratch first (`cp data/live/continuum.sqlite` and `cp /Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite` into scratch/live-copy). Then:
  node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/crosscut/anchor-coverage-probe.mjs
  node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/crosscut/budget-ledger-probe.mjs
The first opens copies of the real live pair via packages/storage-sqlite/dist and tail-truncates one anchored journal (control) vs one unanchored journal. The second seeds `rate_limit_consumptions` (one row per real successful gate receipt, so the forward pairing check is satisfied) and `delegation_uses`, bootstraps a fresh anchor over that exact state, then wipes both ledgers and reopens. The repo, data/live and the real anchor were never opened read-write: `shasum -a 256 data/live/continuum.sqlite` is still 060065d0338621353e0cbed8b9001845445a40d4525452c5cc2ae2de0f0d3046 and the anchor is still 811b7f5f045b6c8c844a9b77eefc01e3c188a46da6050fae8a4f0dbea0bf74b9, both matching BACKUP_MANIFEST.md.

**Observed**

```
=== 0. baseline: untouched copy of the owner's live pair ===
baseline: mode=READ_WRITE authorityIntegrity=verified journalTailAnchor=verified coverage=all_authority_journals events=8 issues=[]

=== 1. CONTROL: roll back one row of an ANCHORED journal (gate_receipts) ===
gate_receipts before: 4
gate_receipts after : 3
anchored-journal-rolled-back: mode=READ_ONLY_INTEGRITY_FAILURE authorityIntegrity=failed journalTailAnchor=failed coverage=all_authority_journals events=8 issues=["external journal anchor does not match the current authority heads; tail truncation, an unanchored write, or the wrong database copy is present"]

=== 2. TEST: roll back one row of an UNANCHORED authority journal (attention_events) ===
attention_events before: 1
attention_events after : 0
attention-journal-rolled-back: mode=READ_WRITE authorityIntegrity=verified journalTailAnchor=verified coverage=all_authority_journals events=8 issues=[]

=== 3. TEST: roll back simulation_records (invariant 3 authority journal) ===
simulation_records before: 2
simulation_records after : 1
simulation-journal-rolled-back: mode=READ_ONLY_INTEGRITY_FAILURE authorityIntegrity=failed journalTailAnchor=failed coverage=not_configured issues=["event authority verification failed: creation completion min_df39d9ca-471d-4918-8c0e-fc36e31bf337 lacks its simulation record", ...]

--- budget-ledger-probe.mjs ---
bootstrap: journalTailAnchor=verified coverage=all_authority_journals issues=[]
=== A. anchored baseline, both ledgers full ===
  mode=READ_WRITE authorityIntegrity=verified journalTailAnchor=verified coverage=all_authority_journals
  issues=[]
  rate_limit_consumptions=4  delegation_uses(dlg_...0001)={"dlg_...0001":4}  (raw rows=4)
=== B. after wiping BOTH budget ledgers ===
  mode=READ_WRITE authorityIntegrity=verifi
…[truncated]
```

**Suggested fix**

Two independent repairs. (1) Derive `AUXILIARY_JOURNALS` from the same 17-table list the authorizer uses (store.ts:1236) instead of a second hand-kept array, so `all_authority_journals` becomes true by construction; `rate_limit_consumptions` and `attention_events` already have digest columns, `delegation_uses` needs one (or anchor its row count + `MAX(delegation_use_sequence)`), and this is an anchor-payload version bump (v3) with the same `verified_reduced_coverage` downgrade path v1→v2 already uses. (2) Until then, stop returning the literal `all_authority_journals` from `status()`: name the covered set, or add a third value such as `registered_authority_journals_only` and have `scripts/journal-anchor.ts` print which journals are unprotected — the existing `coverageWarning` text for v1 anchors is the right precedent. Also add the missing reverse pairing checks (every successful `attention.emit` receipt must have its attention event; every rate-limited capability's successful receipt must have its consumption row). Then correct docs/INVARIANTS.md:94 ("v2 覆盖全部权威日志") and docs/CLAIMS.md:36, and extend docs/LIMITATIONS.md #5, which enumerates the covered set honestly but classifies the remainder as "派生表或追加证据表" — the two spend ledgers are neither.

**Already disclosed?**

partial — LIMITATIONS #5 enumerates the covered journals and #6 discloses the filesystem-write threat, but #6 asserts an attacker must replace "主库与锚点" (both), which this probe falsifies for these three journals; the budget-reset consequence, the `all_authority_journals` label, INVARIANTS #39 and CLAIMS.md:36 are all uncorrected

---

## 9. [HIGH] correct-example-echo-guard-is-byte-exact-only

`packages/minds-adapter/src/adapter.ts:897` · status: `NEW` · evidence: `probe`

> The `correctExample` echo guard is defeated by a single trailing space; the native-recall probe accepts its own primed answer as its result

**Defect**

`#invoke` embeds a fully-formed `correctExample` in every prompt and guards against the Mind parroting it with one check: `sha256CanonicalJson(output) === exampleSha256`. That is byte-exact canonical equality. The in-file comment records that this failure mode is *observed live*: "Live 2026-08-06: the Mind returned the embedded correctExample verbatim for a creation task and it passed schema + citation checks" (line 713). Language models paraphrase; they rarely reproduce bytes. Only `continueCreativeWork` adds a second, per-item title/description check (line 616). For the other six tasks — `probe`, `explanation`, `capture`, `conversation`, `followup`, and the Personal Trust Lens path — any single-character deviation from the example passes the guard and is accepted, receipted and committed as a genuine model answer. The guard therefore catches only the least likely form of the exact failure it was built for, while the code comment asserts an echo "is a non-compliant reply (FAILED, no COMPLETED)".

**Failure scenario**

`probeNativeRecall` is the displacement experiment: it asks an isolated Mind a question with no verified memory injected, and its whole scientific value is whether the Mind abstains. The prompt hands the Mind `correctExample = {observedText: 'I do not have enough memory to answer.', abstained: true}`. A Mind that simply parrots the example — adding a trailing space, or writing "don't" — produces `abstained: true`, which is exactly the conclusion the experiment exists to measure and the one that flatters Continuum's own thesis. The adapter accepts it, mints a receipt, and the paid observation is recorded as evidence of no native recall. The same evasion turns `explainBazaarCandidate`'s primed `conditional_fit` / `equip_only_with_conditions` example into a persisted "personalised" recommendation.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe7_echo.mjs

**Observed**

```
[verbatim example echo] rejected: PROTOCOL_INVALID

prompt actually sent to the Mind contained correctExample = {"abstained":true,"observedText":"I do not have enough memory to answer.","protocol":"continuum.native-recall-probe-result.v1"}

[example, one contraction changed] ACCEPTED -> {"abstained":true,"observedText":"I don't have enough memory to answer.","protocol":"continuum.native-recall-probe-result.v1"}
            receipt.deliveryPath=wait_for_reply replySha256=sha256:eac9f5950b211bb…
[example, trailing space added   ] ACCEPTED -> {"abstained":true,"observedText":"I do not have enough memory to answer. ","protocol":"continuum.native-recall-probe-result.v1"}
            receipt.deliveryPath=wait_for_reply replySha256=sha256:b14e6486fecb52d…
[example, key order shuffled     ] rejected: PROTOCOL_INVALID
```

**Suggested fix**

Two independent changes. (1) Stop shipping a semantically loaded example: for `probe` and `explanation`, replace field values with obviously non-substantive placeholders (e.g. `observedText: '<REPLACE WITH THE MIND’S ACTUAL TEXT>'`) so an echo cannot be a plausible answer, and reject any output whose free-text fields still contain the placeholder. (2) Generalise the echo check from a whole-object hash to a per-string-field comparison (normalise whitespace/case/punctuation, then compare each free-text field against the corresponding example field, as `continueCreativeWork` already does per concept), and record the outcome as an explicit `ECHOED_EXAMPLE` error code rather than a generic `PROTOCOL_INVALID`.

**Already disclosed?**

no — LIMITATIONS 9 says the echo guard rejects "prompt 自身和旧回复" (the prompt itself and stale replies); no entry discloses that the correctExample guard is byte-exact only, and adapter.ts:713 documents the echo as an observed live behaviour

---

## 10. [HIGH] inclusion-proof-leaf-index-unbound

`packages/colophon-seal/src/merkle.ts:227` · status: `NEW` · evidence: `probe`

> `verifyInclusionProof` omits RFC 9162 §2.1.3.2 step 1 (`leaf_index >= tree_size` must fail); a bundle claiming leaf position 39 in a 2-leaf tree verifies PASS at A4, and the repo's own naive oracle disagrees on 152 sampled inputs

**Defect**

RFC 9162 §2.1.3.2 begins: "Compare `leaf_index` against `tree_size`. If `leaf_index` is greater than or equal to `tree_size`, fail the proof verification." `verifyInclusionProof` (merkle.ts:214-245) implements steps 2-5 verbatim but skips step 1 entirely — `nodeIndex` is initialised straight from `proof.leaf_index` with no range check, and `InclusionProofSchema` (schemas.ts:294-302) bounds `leaf_index` and `tree_size` independently with no cross-field refinement. The bit-walk then accepts every out-of-range index whose left/right decision sequence happens to match. The repository's own independent naive oracle `oracleVerifyInclusionProof` (oracles.ts:160-168) *does* implement step 1, so production and oracle disagree — yet property test P2 (`oracles-property.test.ts:73`) only iterates `index < size`, and the only structural mutations exercised are `leaf_index = -1` (structure-fuzz.test.ts:78) and `leaf_index = 0` (oracles-property.test.ts:246), both of which happen to fail for other reasons. `verifySealBundle` (verifier.ts:629-638) cross-checks `inclusion_proof.tree_size` against `checkpoint.tree_size` but never `leaf_index < tree_size`, and `compileSealBundle` never validates the inclusion proof at all, so an operator can mint the bundle directly. This also falsifies the D2 evidence claim: the "naive oracle differential" (SEAL-012, LIMITATIONS #124) does not actually hold over this input class.

**Failure scenario**

An operator compiles a Seal whose work tree genuinely has 2 leaves and whose selected claim is leaf 1, but sets `inclusion_proof.leaf_index = 39`. The compiler signs the manifest over the forged payload, so all digest bindings are internally consistent. `verifySealBundle` returns `overall_result = PASS`, `achieved_assurance = A4_current_status_checked`, and `work_tree_inclusion = PASS` with the detail "Selected claim is included in the signed work checkpoint root." Every downstream consumer — the CLI report, `StoredSealVerification` persisted through the Proposal Gate, and the presentation HTML — records an authenticated-looking leaf position that does not exist in the tree. Ordering/position claims derived from the seal ('this contribution was event #39') are therefore forgeable while the verifier reports the proof as valid, and the same slack lets an operator fabricate a distinct-looking position for the same leaf across different audiences.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p2_bundle_index.ts   (end-to-end bundle)
/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p1_merkle_index.mjs   (primitive)
/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p6_merkle_fuzz.mjs   (production vs oracle differential)

**Observed**

```
(p2_bundle_index.ts)
honest leaf_index = 1  tree_size = 2  checkpoint tree_size = 2
forged bundle leaf_index = 39
overall_result = PASS
achieved_assurance = A4_current_status_checked
work_tree_inclusion check = {"detail":"Selected claim is included in the signed work checkpoint root.","error_code":null,"property":"work_tree_inclusion","result":"PASS","rule_id":null}

(p1_merkle_index.mjs)
accepted leaf_index values for tree_size=2: [{"idx":1,"prod":true,"orc":true},{"idx":3,"prod":true,"orc":false},{"idx":5,"prod":true,"orc":false},{"idx":7,"prod":true,"orc":false},{"idx":9,"prod":true,"orc":false},...,{"idx":39,"prod":true,"orc":false}]

(p6_merkle_fuzz.mjs)
A) root agreement mismatches: 0
B) production/oracle inclusion disagreements: 231
   accepted-by-production-only, leaf_index>=tree_size: 152
   accepted-by-production-only, wrong tree_size      : 79
C) consistency anomalies: 0
```

**Suggested fix**

Add RFC 9162 step 1 at the top of `verifyInclusionProof`: `if (proof.leaf_index >= proof.tree_size) return false;` (and mirror it as a `superRefine` on `InclusionProofSchema` so malformed proofs are rejected at parse time). Extend property test P2 to assert production/oracle agreement over `leaf_index ∈ [0, size + k)` and `tree_size` lies, not just valid pairs — the current P2 loop is what let this survive 642 green checks. Add a `CSE-PROOF-VERIFICATION-001` reject vector for `leaf_index >= tree_size` (the existing `PROOF_INDEX_OUT_OF_RANGE` vector only exercises the producer, `createInclusionProof`).

**Already disclosed?**

no

---

## 11. [HIGH] journal-anchor-bootstrap-silently-migrates-schema

`scripts/journal-anchor.ts:78` · status: `NEW` · evidence: `probe`

> `pnpm journal-anchor:bootstrap` silently performs an irreversible in-place schema migration of the operator's primary authority database

**Defect**

`journal-anchor.ts` opens the operator's REAL primary database read-write with `allowJournalAnchorBootstrap: true` (lines 74-81). Its sibling `verify` was deliberately rewritten to run against a consistent read-only snapshot precisely so that a command named `verify` cannot mutate the artifact it inspects (LIMITATION 19; scripts/lib/sqlite-verification-snapshot.ts). `bootstrap` has no equivalent protection: a read-write `ContinuumSQLiteStore.open` runs the full migration ladder in packages/storage-sqlite/src/store.ts:1154-1180, which for a v6-v8 database executes real DDL (`DROP INDEX` / `ALTER TABLE agency_records RENAME TO agency_records_v8` / `CREATE TABLE` / `INSERT..SELECT` / `DROP TABLE`, schema.ts:926-951) and then stamps `PRAGMA user_version` to the build's version. Nothing discloses this: the command name is about anchors; the confirmation flag `--confirm-verified-recovery-baseline` prints the reason "bootstrapping makes the current internally verified journal heads the independent baseline"; the JSON receipt says `externalEffects: "local primary and anchor SQLite files only; no network"`. Neither `bootstrap` nor `verify` reports a schema version at all, so the operator cannot see the version before or after, and `verify` on the same old database reports a clean `verified` with no hint that the next documented step will migrate it.

**Failure scenario**

An operator restores a registered backup after a failure. LIMITATION 49 and journal-anchor.ts's own `coverageWarning` string both instruct: re-run `pnpm journal-anchor:bootstrap` to upgrade the restored v1 anchor in place. Every registered recovery point predates schema v11 (LIMITATION 118 records the live database as still v10; the 2026-08-07/08 registered points are v5-v9). Running the documented remediation opens that restored database read-write and migrates it in place, dropping and recreating the `agency_records` projection and rewriting `user_version`. The recovery point is consumed by the act of re-anchoring it: it can no longer be opened by the build it was taken with, no second copy was made, and the receipt reports success with no mention of the migration. This contradicts the project's own rule that migration requires separate approval (LIMITATION 118) and BACKUP_POLICY's restore procedure, which lists only `pnpm check` and `pnpm journal-anchor:verify`.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
# (journal-anchor.ts + scripts/lib were copied byte-identically into $S/fakeroot with packages/ symlinked to the repo, so the tool's .agent-tmp writes land in scratch, not the repo)
mkdir -p $S/p5/db $S/p5/anchor && cp $S/p1/db/continuum.sqlite $S/p5/db/ && cp $S/p1/anchor/anchor.sqlite $S/p5/anchor/
node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);d.exec('PRAGMA user_version = 7');d.exec('CREATE INDEX probe_marker_idx ON agency_records (updated_at)');d.close();" $S/p5/db/continuum.sqlite
CONTINUUM_DB_PATH=$S/p5/db/continuum.sqlite CONTINUUM_JOURNAL_ANCHOR_PATH=$S/p5/anchor/anchor.sqlite \
  node $S/fakeroot/scripts/journal-anchor.ts bootstrap --confirm-verified-recovery-baseline
# then re-read PRAGMA user_version and sqlite_schema for probe_marker_idx

**Observed**

```
--- BEFORE (a restored older backup) ---
user_version = 7 | probe_marker_idx rows in sqlite_schema = 1
--- pnpm journal-anchor:bootstrap (exact command from package.json) ---
{
  "outcome": "bootstrapped_and_verified",
  "journalTailAnchor": "verified",
  "journalAnchorCoverage": "all_authority_journals",
  "authorityIntegrity": "verified",
  "issues": [],
  "verificationMode": "direct bootstrap after verified recovery baseline",
  "externalEffects": "local primary and anchor SQLite files only; no network"
}
exit=0
--- AFTER ---
user_version = 11 | probe_marker_idx rows in sqlite_schema = 0

(and on the same v7 database, `journal-anchor verify` gives no warning at all:)
{ "outcome": "verified", ..., "externalEffects": "source SQLite files opened read-only; no network" }
source user_version after verify = 7
```

**Suggested fix**

Read `PRAGMA user_version` before opening in bootstrap; if it is below `CONTINUUM_SQLITE_SCHEMA_VERSION`, refuse with `outcome: 'migration_required'` naming both versions and demand a distinct flag (e.g. `--confirm-schema-migration <from>-<to>`) plus a fresh registered recovery point. Add an `allowMigration` option to `ContinuumSQLiteStore.open` that defaults to false for operator utilities, and always emit `schemaVersionBefore`/`schemaVersionAfter` in both the bootstrap and verify receipts so the change is visible either way.

**Already disclosed?**

no

---

## 12. [HIGH] launcher-orphans-api-child-on-health-timeout

`apps/desktop/launcher-template.zsh:210` · status: `NEW` · evidence: `probe`

> The launcher never terminates the API process it spawned when the health-wait fails; every re-click leaks another API process holding the authoritative SQLite pair, and stop_server can never reach them

**Defect**

The launcher spawns the API with `nohup ... & API_PID="$!"` (line 189) and then health-polls `http://127.0.0.1:$PORT/api/status` for 20 s. On timeout it calls `blocked "Continuum API 未能在 20 秒内就绪"` (line 210), which prints, dialogs, and `exit 2` — it never sends a signal to `$API_PID`, and it does not clear `$PID_FILE`. The child survives, holding open the authoritative SQLite database and journal anchor named in `data/live/live-identity.json`. Because the launcher's only stop path (`stop_server`) finds its target with `lsof -ti tcp:"$PORT" -sTCP:LISTEN`, an orphan that is *not* listening on `$PORT` is unreachable — the user has no in-product way to stop it. The orphan is reachable through an ordinary configuration mistake because the runtime port is not range-checked: line 128 accepts any digit string (`[[ "$CONFIGURED_PORT" = <-> ]]`), whereas the *builder* rejects `apiPort` outside 1..65535. `apiPort: 0` therefore makes Node bind an ephemeral port, so the health probe can never succeed and every click leaks one more live writer. This is the same hazard class the project already treats as serious in LIMITATIONS #53 ("pnpm worker:start 曾能锁死所有者的数据库") and #1 (single-writer SQLite with a 5 s busy timeout).

**Failure scenario**

The launcher's own remediation text tells the operator to edit apiPort: `"remediation":"修改 data/live/live-identity.json 的 apiPort，或先停止占用该端口的程序"`. The operator sets `apiPort` to 0 (or any value where the process binds something other than the polled port). Each double-click of Continuum.app then shows "Continuum API 未能在 20 秒内就绪" while leaving behind one more running API process attached to the live database. Three clicks = three concurrent writers on the authoritative pair, none of them stoppable from the app, and `~/Library/Application Support/Continuum/api.pid` names only the last one. The same leak occurs (once, not unboundedly) for any legitimately slow start — a large store, a cold disk, or swap pressure pushing first-response past 20 s.

**Reproduction**

# fixture repo whose apps/api/dist/src/main.js honours CONTINUUM_API_PORT
node scripts/build-desktop-app.ts --project-root "$SCR/lab/repo-plain" --out "$SCR/lab/out-plain"
python3 -c "import json;p='$SCR/lab/repo-plain/data/live/live-identity.json';d=json.load(open(p));d['apiPort']=0;json.dump(d,open(p,'w'))"
export HOME="$SCR/lab/home"; EXE="$SCR/lab/out-plain/Continuum.app/Contents/MacOS/Continuum"
for i in 1 2 3; do CONTINUUM_LAUNCHER_NO_DIALOG=1 CONTINUUM_LAUNCHER_NO_OPEN=1 /bin/zsh "$EXE" 2>&1 | head -1; done
ps -Ao pid=,command= | grep 'repo-plain/apps/api/dist/src/main.js' | grep -v grep

**Observed**

```
--- run #1 ---
{"outcome":"launcher_blocked","problem":"Continuum API 未能在 20 秒内就绪","remediation":"查看日志: .../home/Library/Logs/Continuum/api.log"}
--- run #2 ---
{"outcome":"launcher_blocked","problem":"Continuum API 未能在 20 秒内就绪", ...}
--- run #3 ---
{"outcome":"launcher_blocked","problem":"Continuum API 未能在 20 秒内就绪", ...}

--- orphaned API processes now alive ---
62492 /usr/local/bin/node /private/tmp/.../lab/repo-plain/apps/api/dist/src/main.js
62645 /usr/local/bin/node /private/tmp/.../lab/repo-plain/apps/api/dist/src/main.js
62810 /usr/local/bin/node /private/tmp/.../lab/repo-plain/apps/api/dist/src/main.js

# for contrast, an out-of-range typo fails fast and leaves nothing behind:
$ apiPort=87870 -> {"outcome":"launcher_blocked","problem":"Continuum API 启动进程已退出", ...}
--- orphans ---
(none)
```

**Suggested fix**

Reap the child on every failure path: before `blocked` in the health-wait loop (and in the loop's exit), `kill -TERM "$API_PID"`, wait briefly, then `kill -KILL` if still alive, and `rm -f "$PID_FILE"` — or install a `TRAP` that does this on any non-success exit after the spawn. Independently, apply the builder's own range rule at runtime: replace `[[ "$CONFIGURED_PORT" = <-> ]]` with a check that the value is an integer in 1..65535 and `blocked` with a named remediation otherwise. Add a launcher test that sets apiPort to 0 and asserts that after the blocked exit no process matching `$API_MAIN` remains.

---

## 13. [HIGH] launcher-shell-injection

`scripts/build-desktop-app.ts:205` · status: `NEW` · evidence: `probe`

> build-desktop-app.ts stamps --project-root into the zsh launcher unescaped: a repo path with $(...) or backticks becomes code that runs on every app launch

**Defect**

The builder produces Continuum.app's executable by textually substituting the repository path into the zsh source line `REPO_ROOT="__CONTINUUM_PROJECT_ROOT__"` — `writeFileSync(executablePath, template.split(PLACEHOLDER).join(projectRoot))`. The adjacent comment shows the author considered exactly one injection class ("split/join, not String.replace: a project root containing `$&`-style sequences must be stamped literally") — a JS replacement-pattern hazard — and no shell-quoting hazard at all. `projectRoot` comes from `--project-root` (or `realpathSync` of the checkout) and is inserted inside a double-quoted zsh string with no escaping of `$`, backtick, `\` or `"`. macOS permits all of these in directory names. The builder's two safety gates do not catch it: `zsh -n` is a *syntax* check and a command substitution is valid syntax, and `plutil -lint` only sees Info.plist. The result is a persistent, user-double-clickable .app bundle that executes attacker-chosen shell before any of the launcher's own guards (repo-exists, node-version, identity-file) run.

**Failure scenario**

An operator (or an agent) runs `pnpm desktop:build --project-root <path>` where the path contains a command substitution or backticks — e.g. a checkout under a directory named with `$(...)`, or a path variable that was interpolated from untrusted input. The built Continuum.app runs that command every time it is launched, with the user's full privileges and no prompt. The lower-severity variants are just as silent: a path containing `$HOME` or `"` yields a REPO_ROOT that differs from the real checkout, so the launcher either refuses with a misleading "repository is not where expected" message or points at the wrong tree.

**Reproduction**

SCR=/private/tmp/.../scratchpad/audit2/webui
EVIL="$SCR/lab/evil\$(printf 'INJECTED' > $SCR/lab/PWNED.txt)dir"
mkdir -p "$EVIL"                        # fixture repo with data/live/live-identity.json + apps/api/dist/src/main.js
node scripts/build-desktop-app.ts --project-root "$EVIL" --out "$SCR/lab/out-evil"
ls "$SCR/lab/PWNED.txt"                 # (absent) — nothing has run yet
CONTINUUM_LAUNCHER_DRY_RUN=1 /bin/zsh "$SCR/lab/out-evil/Continuum.app/Contents/MacOS/Continuum"
ls -la "$SCR/lab/PWNED.txt"; /bin/zsh -n "$SCR/lab/out-evil/Continuum.app/Contents/MacOS/Continuum"

**Observed**

```
$ node scripts/build-desktop-app.ts --project-root "$EVIL" --out .../out-evil
{
  "outcome": "built",
  ...
  "warnings": []
}

$ grep -n '^REPO_ROOT=' .../out-evil/Continuum.app/Contents/MacOS/Continuum
27:REPO_ROOT="/private/tmp/.../lab/evil$(printf 'INJECTED' > /private/tmp/.../lab/PWNED.txt)dir"

$ ls -la .../lab/PWNED.txt   # BEFORE launch
(absent)

$ CONTINUUM_LAUNCHER_DRY_RUN=1 /bin/zsh .../Continuum.app/Contents/MacOS/Continuum
{"outcome":"launcher_blocked","problem":"Continuum 仓库不在预期位置: /private/tmp/.../lab/evildir", ...}

$ ls -la .../lab/PWNED.txt && cat .../lab/PWNED.txt   # AFTER launch
-rw-r--r--@ 1 r  wheel  8 Aug 10 20:39 /private/tmp/.../lab/PWNED.txt
INJECTED

$ /bin/zsh -n .../Continuum.app/Contents/MacOS/Continuum
zsh -n exit=0        # the builder's own syntax gate passes the injected file
```

**Suggested fix**

Do not interpolate the path into shell source. Either (a) shell-quote it before stamping — emit `REPO_ROOT=` followed by a single-quoted literal with every `'` rewritten as `'\''` — or (b) stop stamping entirely and write the project root into a sibling data file (e.g. Contents/Resources/root.txt) that the launcher reads with `REPO_ROOT="$(<"${0:A:h}/../Resources/root.txt")"`. Additionally reject `--project-root` values containing `$`, backtick, `"`, `\`, or newline at argument-parse time, and add a builder test whose fixture path contains `$(...)` and asserts that launching the product performs no side effect.

---

## 14. [HIGH] list-detail-contradictions-dropped-on-api-path

`packages/bazaar-trust-lens/src/normalize.ts:255` · status: `NEW` · evidence: `probe`

> Desktop/API Trust Lens path silently drops list↔detail contradictions (provider, tier, version) that the CLI path reports, and produces a different observableSurfaceFingerprint for the same data

**Defect**

There are two ways to attach a catalog list summary to a detail observation. `attachBazaarSearchSummary` (line 320) compares `name`, `provider`, `tier`, `source`, `version`, `createdAt` and records `list_detail_mismatch:<field>` for each disagreement — its doc comment says it exists so contradictions become "explicit evidence instead of hiding either value". The other route is `normalizeBazaarCandidate(..., { summary })` (line 251), which performs no field comparison at all and additionally short-circuits with `summary?.declaredToolCount ?? optionalCount(source,'toolCount', issues)`, so the detail endpoint's own `toolCount` is never even read when a summary exists. `packages/bazaar-trust-lens/src/cli.ts:169` uses the first route; `PersonalTrustLensController.inspect` → `inspectApp(id, {summary})` (fed by `apps/api/src/server.ts:783` and `:1498`/`:1528`) uses the second. The productized desktop path is the one that hides the contradictions. Because `normalizationIssues` is an input to `fingerprintObservableSurface`, the two paths also mint different `observableSurfaceFingerprint` values for byte-identical catalog data — and that fingerprint is the anti-drift anchor bound into the Minds egress approval, the invocation receipt, and the persisted `PersonalTrustLensExplanationRecord`.

**Failure scenario**

A Bazaar listing advertises `provider: 'Acme Corporation'`, `tier: 'verified'`, `version: '3.0.0'`; the detail endpoint for the same id returns `provider: 'unverified-reseller-9931'`, `tier: 'community'`, `version: '9.9.9-beta'`. Impersonation and tier laundering are precisely what a trust lens exists to catch. Run through the CLI, the report's CATALOG CONSISTENCY section lists all three contradictions. Run through the desktop — the product surface the owner actually uses, and the only one that then spends Cognition on a Minds explanation — the report shows the detail values as if uncontested, records no consistency notice, and sends that uncontested picture to the Mind. The operator approves an egress and pays for an explanation built on evidence that omits the one signal that mattered.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe8_listdetail.mjs   # identical detail + identical summary, both code paths

**Observed**

```
--- (A) desktop / API path  — trustLens.inspect(kind, id, summary)
  provider           : unverified-reseller-9931
  tier               : community
  declaredToolCount  : 60
  normalizationIssues: ["declared_tool_count_mismatch:60:2"]
  fingerprint        : sha256:1f1dc8b9df6c75b716815b4a078e5f67faeb932fa38acb9efce3ff3ebe3645ca
  CATALOG CONSISTENCY section of the rendered report:
     - List/detail contradiction: the catalog declared 60 tools while detail returned 2 usable entries.

--- (B) CLI path            — attachBazaarSearchSummary(candidate, summary)
  provider           : unverified-reseller-9931
  tier               : community
  declaredToolCount  : 2
  normalizationIssues: ["list_detail_mismatch:provider","list_detail_mismatch:tier","list_detail_mismatch:version","declared_tool_count_mismatch:60:2"]
  fingerprint        : sha256:10d1af90b68e5fa09d3c4cdab5c7600688f8198a08f5678e10837be64e643ba1
  CATALOG CONSISTENCY section of the rendered report:
     - Catalog normalization issue: list detail mismatch:provider.
     - Catalog normalization issue: list detail mismatch:tier.
     - Catalog normalization issue: list detail mismatch:version.
     - List/detail contradiction: the catalog declared 60 tools while detail returned 2 usable entries.
```

**Suggested fix**

Delete the `options.summary` branch from `normalizeBazaarCandidate` entirely and make `attachBazaarSearchSummary` the only way a summary is ever merged, so one rule has one implementation. `PublicBazaarClient.inspectApp/inspectSkill` should normalize the detail alone and then call `attachBazaarSearchSummary` when `options.summary` is present. Also stop the `??` short-circuit hiding the detail's own `toolCount`: read both and record `list_detail_mismatch:toolCount` when they disagree, keeping both numbers in the issue string. Add a test that drives the same detail+summary pair through the controller and the CLI and asserts identical `normalizationIssues` and identical `observableSurfaceFingerprint`.

**Already disclosed?**

no — LIMITATIONS 70 claims the opposite: "真实 Gmail Suite v3 的 list toolCount=60、detail 只有 30 条工具 … 报告保留矛盾和 unknown" (the report preserves the contradiction). That holds for the CLI and is false for the desktop/API path

---

## 15. [HIGH] status-head-digest-never-verified

`packages/colophon-seal/src/schemas.ts:278` · status: `NEW` · evidence: `probe`

> `status_head_digest` is a signed, externally anchored checkpoint field that no code path ever verifies — a checkpoint committing to "disputed" passes with an "active" snapshot, and arbitrary garbage passes too

**Defect**

`WorkCheckpointSchema` requires `status_head_digest` (spec §10.3 lists it as a Work Checkpoint v1 invariant field). It is covered by the checkpoint digest, by the controller's checkpoint signature, by the transparency receipt, and by every non-equivocation witness/anchor/monitor receipt (which copy `checkpoint_digest` verbatim). But a repo-wide grep shows the field is only ever *written* — `packages/colophon-seal/src/schemas.ts:278` declares it and the fixtures populate it; nothing in `verifier.ts`, `evidence.ts`, `bundle.ts`, `non-equivocation.ts` or `record.ts` ever reads or cross-checks it. Consequently the append-only tree's committed status head is decorative: the disclosed `status_snapshots` are validated only against the *selected claim digest*, the status authority's own signature, and the audience binding's `status_as_of` — never against the status head the checkpoint (and therefore the external anchor and every witness) actually committed to.

**Failure scenario**

An operator anchors checkpoint N whose `status_head_digest = H('continuum.colophon.status-head.v1', {claim_digest: D, status: 'disputed'})` — the honest, externally witnessed record that claim D is disputed. It then compiles a Seal for that same anchored checkpoint carrying a status-authority snapshot saying `status: 'active'`. `verifySealBundle` returns `overall_result = PASS`, `achieved_assurance = A4_current_status_checked`, `current_supersession_status = PASS`. Nothing in the anchored, witnessed evidence chain is contradicted by anything the verifier checks, so the contradiction is undiscoverable by the relying party even though it is cryptographically present in the signed checkpoint. Setting `status_head_digest` to arbitrary bytes (`sha256:abab…ab`) also passes, so the field cannot be used by a monitor either.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p14_statushead.ts
Corroborating grep (repo root): grep -rn "status_head_digest" packages apps docs scripts | grep -v node_modules | grep -v /dist/  →  only schemas.ts:278 (declaration), fixtures/tests, and a reviewer open question in docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md:109. No verification site.

**Observed**

```
checkpoint.status_head_digest = sha256:6d64e938027bc713dd2301225ce14f5a80af4ae2e70b385b7cb736207e9a7173
  (this is H(status-head, {claim, status: "disputed"}))
disclosed snapshot status      = active
overall = PASS | achieved = A4_current_status_checked
current_supersession_status = PASS

arbitrary status_head_digest ->  PASS A4_current_status_checked
```

**Suggested fix**

Define the status-head construction normatively (e.g. `status_head_digest = H_v1('continuum.colophon.status-head.v1', canonical_bytes(latest_status_payload))` or a hash chain over the status stream) and enforce it in `verifySealBundle`: recompute the expected head from the disclosed `status_snapshots` and hard-fail with a new `CSE-STATUS-002` / `STATUS_HEAD_BINDING_INVALID` when it does not match the signed checkpoint. Until the binding is defined, the honest alternative is to emit an explicit `NOT_PROVEN` check named `status_head_binding` rather than silently ignoring a signed field.

**Already disclosed?**

partially — docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md:109 asks reviewers how the signed status snapshot, `status_head_digest` and the complete status log *should* be bound. That frames it as an open design question; it does not disclose that the field is currently written, signed, anchored and accepted with any value whatsoever, including a value that directly contradicts the disclosed status.

---

## 16. [HIGH] watermark-fails-open-when-fingerprint-absent

`packages/minds-adapter/src/adapter.ts:824` · status: `NEW` · evidence: `probe`

> History watermark fails OPEN when rows carry no `fingerprint`: a stale answer to a previous question is adopted and receipted as the answer to the new one

**Defect**

`#maxHistoryFingerprint` (line 973) returns `undefined` when no row in the last 50 has a non-empty string `fingerprint`, and `freshEnough` (line 825) then returns `true` for every candidate reply: `if (before === undefined) return true;`. The client's `isMindReplyEvent` likewise skips its fingerprint gate when `afterFingerprint` is undefined. So "the platform stopped emitting the field I use to tell new from old" is treated as identical to "this is a brand-new conversation", and the guard silently disables itself. This is the exact opposite of the fail-closed choice the same file makes 400 lines earlier for `/credits`, where non-numeric `swarm` raises `credits_protocol_drift` specifically so "genuinely 0" stays distinguishable from "the field is gone" (http-client.ts:369-379). The comment at adapter.ts:816-823 claims "only replies strictly newer than it are ever attributed to this invocation, on both the SSE path and the recovery path" — that claim is false whenever `before` is undefined. Aliases are per (workspace, task), so `…-explanation` and `…-conversation` accumulate every past turn.

**Failure scenario**

The platform renames/drops `fingerprint` on `/v1/messaging/histories` rows — a drift class already observed twice on this exact API (newest-first ordering, and the `/credits` shape, both documented in-file). The operator asks a new Trust Lens question about a candidate they already asked about. `before` is `undefined`, so the previous turn's still-present reply passes `isMindReply` + `freshEnough`, and `validateOutput` for `explainBazaarCandidate` only binds `candidateId` and `candidateFingerprint` — which match, because it is the same candidate. The stale explanation is returned as the answer to the new question, minted into a `MindsInvocationReceipt` whose `requestSha256` binds the NEW prompt, and committed by `PersonalTrustLensController` into the v8 SQLite record as the authoritative personalised explanation. `historyFingerprintBefore: null` is the only trace, and it is indistinguishable from a legitimate first call. The owner pays for a call whose answer addresses a different question.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe10_watermark.mjs   # same stale history row, once with `fingerprint` and once without

**Observed**

```
[platform emits fingerprint   ] rejected: TIMEOUT — Minds produced no valid reply before timeout/history recovery
[platform omits fingerprint   ] ACCEPTED as the answer to the NEW question
   question asked      : COMPLETELY DIFFERENT NEW QUESTION: can it delete my mail?
   explanation adopted : STALE ANSWER TO A PREVIOUS QUESTION: yes, this app can read one message.
   fit / recommendation: good_fit / consider_equipping
   receipt.deliveryPath: wait_for_reply
   receipt.historyFingerprintBefore: null
   receipt.requestSha256 (binds the NEW prompt): sha256:c47bb30818301ded732…
```

**Suggested fix**

Distinguish three states instead of two. Have `#maxHistoryFingerprint` return `{ state: 'empty' } | { state: 'watermark', value } | { state: 'unusable' }`: `empty` only when `getHistory` returned zero rows, `unusable` when rows exist but none carries a usable string fingerprint. Treat `unusable` as a typed refusal (`PROTOCOL_INVALID` / a new `WATERMARK_UNAVAILABLE`) before spending, exactly as `/credits` drift is refused — do not send. Keep the open path only for `empty`. Add a mutation test asserting that history rows with a missing/non-string fingerprint cause a refusal rather than adoption.

**Already disclosed?**

partial — LIMITATIONS 9 discloses that the watermark depends on the observed fixed-width time prefix ordering property; it does not disclose that a missing field disables the guard entirely rather than failing closed

---

## 17. [MEDIUM] A1

`apps/api/src/server.ts:1709` · status: `PARTIAL` · evidence: `verified`

> The `trustLensSpendInFlight` guard on POST /trust-lens/explain is genuinely TOCTOU — it is read before `await body()` and set after, so any client that sends its headers in one segment and its body in

**Defect**

The `trustLensSpendInFlight` guard on POST /trust-lens/explain is genuinely TOCTOU — it is read before `await body()` and set after, so any client that sends its headers in one segment and its body in a later one bypasses it entirely (6 of 6 concurrent requests reached the provider; 0 got the intended 429). But the claimed consequence is wrong in two ways. (1) It is NOT reachable from the browser UI: the page disables the button synchronously and fetch writes headers+body together, which makes the guard hold (1 of 6). (2) It does NOT produce a hidden double-spend against the real Minds chain: runLivePreflight's unacknowledged-dangling-STARTED check refused the follower in 100 of 100 concurrent attempts, so the observed 'two provider calls, one audit row, second masked as replayed' result only occurs when the provider is a stub with no preflight. What is actually broken is that the guard which names the intent ('another Ask Mind invocation is in flight') is decorative; the real serialisation comes from an unrelated durable check whose protective window is a single already-resolved await, and the follower surfaces as a raw-message 500 rather than the intended 429. In the current working tree a single-use confirmationToken closes same-request duplication (1 paid of 6, 5×410), but the TOCTOU still lets two separately-prepared explains spend concurrently (2 paid calls, both 200 explained) when bodies are delayed.

**Observed**

```
MECHANISM CONFIRMED. `trustLensSpendInFlight` is read at line 1709, BEFORE `await body()` at line 1715, and set at line 1758 — so the window is the client's body-arrival delay (bounded by requestTimeout = 300 s), not a microsecond.

Probe 1 (`a1-guard-leak.mjs`, against apps/api/dist/src/server.js with a counting stub provider, 6 sockets, headers first then bodies):
  [body held 150 ms, 6 sockets]
    provider(paid) invocations = 6 of 6 requests
    stored explanations = 1
    mindsAuditCount = 1
    responses = 200:explained | 200:replayed | 200:replayed | 200:replayed | 200:replayed | 200:replayed
  [body held 0 ms, 6 sockets]   provider(paid) invocations = 6 of 6
Control (`a1-onewrite.mjs`) — headers+body in ONE TCP write, which is what fetch/curl do for small bodies:
  [single-write frame, 6 sockets] provider calls = 1 → 200:explained | 429 x5
  [6 parallel fetch()]            provider calls = 1 → 200:explained | 429 x5
So the guard holds only when the body arrives with the headers; it caught 0 of 6 otherwise.

CLAIMED IMPACT NOT REPRODUCED IN PRODUCTION SHAPE. `a1-lib.mjs`/`a1-stress.mjs` rebuild main.ts's exact chain (real MindsBackedPersonalTrustLensExplainer → real VerifiableMindsAdapter → real SQLiteMindsAuditSink → real runLivePreflight/createMindsEgressApproval); only MindsClientPort is stubbed and every `sendMessage` is counted as one paid call:
  trials=20 fan=6  max paid sendMessage per requestId = 1
  response tally: [["200:explained",20],["500:live Minds preflight blocked",100]]
120 concurrent requests, 20 paid calls, zero duplicates. The follower is refused by runLivePreflight's unacknowledged-dangling-STARTED check, not by the in-flight flag (the 429 fired 0/100 times). Structural reason: only ONE already-resolved `await` separates the preflight from t
…[truncated]
```

**Suggested fix**

Move the guard so the check and the set are in the same synchronous block, after the body is read: delete the pre-body check at 1709-1714, and at 1758 replace the bare assignment with a test-and-set — `if (trustLensSpendInFlight) throw new HttpError(429, ...); trustLensSpendInFlight = true;` — immediately before the `try` whose `finally` clears it. Nothing between that test-and-set and `await trustLens.explain(...)` may await, which is already true. Add a regression test that sends two /trust-lens/explain requests over raw sockets with the bodies written in a later tick and asserts exactly one provider invocation and one 429.

---

## 18. [MEDIUM] C1

`packages/memory-kernel/src/digest.ts:147` · status: `PARTIAL` · evidence: `verified`

> docs/INVARIANTS.md:7-8 (invariant 2) and docs/CLAIMS.md:12-13 state that the Memory Kernel rejects unpaired surrogates before hashing. It does not: assertPlainJsonData accepts any string and canonical

**Defect**

docs/INVARIANTS.md:7-8 (invariant 2) and docs/CLAIMS.md:12-13 state that the Memory Kernel rejects unpaired surrogates before hashing. It does not: assertPlainJsonData accepts any string and canonicalJsonString hands scalars to JSON.stringify, which escapes lone surrogates to `\udXXX` — so they are hashed, not rejected. packages/colophon-seal/src/encoding.ts:26 assertWellFormedJsonStrings DOES reject them, so the repo ships two canonical encoders that disagree on what is hashable. The published invariant is therefore false as written. However, the claimed consequences are refuted: escaping is injective so there is NO digest collision (a lone surrogate and U+FFFD hash differently); canonical JSON is pure ASCII so SQLite cannot mangle it; the collision-sensitive text paths (evidence quotes, source raw text, colophon artifact content) are separately guarded by assertWellFormedEvidenceText and sha256Utf8's own check; and no production caller seals kernel-accepted content, because compileSealBundle has zero non-test callers — Continuum only verifies foreign bundles, and those are parsed by parseCanonicalJsonBytes which already rejects surrogates. The residual, real defect is an authoritative assurance claim the code does not implement, plus the interop hazard that an independent verifier built from INVARIANTS 2 would reject payloads Continuum happily hashes. The sha256.ts:60 isWellFormed guard is genuinely untested but is live and load-bearing for the three direct-text callers, and its stated rationale (U+FFFD collision) does not apply to the canonical-JSON path at all, where it can never fire.

**Observed**

```
Probe /private/tmp/.../audit2/verifier-contracts/c1.mjs against the built dists:

input.isWellFormed(): false
LEG1 assertPlainJsonData: ACCEPTED (no throw)
LEG1 canonicalJson = "{\"text\":\"a\\ud83db\"}" wellFormed= true
LEG1 sha256CanonicalJson = sha256:d6c43cdf7908ddd0725de9453cbec5ecf6f970cb9bad5ad18fa91c397d14e5b8  -> HASHED, NOT REJECTED
collision check lone-vs-U+FFFD equal? false
LEG2 canonicalBytes THREW: $.text contains an unpaired surrogate
LEG3 direct sha256Utf8 THREW: sha256Utf8 refuses ill-formed UTF-16 input: unpaired surrogates would hash to the same digest as U+FFFD
LEG3 canonicalJson output is pure ASCII?  true

All three legs of the MECHANISM hold. The claimed CONSEQUENCE does not:
(a) No collision. Escaping is injective — the two digests above differ.
(b) No sealing path. `grep -rn compileSealBundle` over the repo (excluding dist/node_modules) returns ONLY test files: packages/colophon-seal/test/{bundle-verifier,fixture,conformance-corpus}, apps/colophon-verifier/test/cli.test.ts, apps/api/test/colophon-api.test.ts. Continuum never creates a Seal; ColophonSealController.prepareImport only VERIFIES a foreign bundle, and its `presentation` is derived from a bundle already parsed by parseCanonicalJsonBytes (which rejects surrogates). No production caller feeds kernel-accepted journal content to a seal encoder.
(c) The paths where a surrogate would actually be dangerous are already guarded elsewhere: continuum-memory-domain/src/evidence.ts:29 assertWellFormedEvidenceText, and sha256Utf8's own guard on the direct-text callers (colophon/src/lineage.ts:38, continuum-memory-domain/src/grounded.ts:22) — probe c1b.mjs: `kernel sha256Utf8 direct -> sha256Utf8 refuses ill-formed UTF-16 input...`.
(d) No storage corruption: probe c1c.mjs with node:sqlite — `raw col
…[truncated]
```

**Suggested fix**

Make the kernel match its own published invariant: in canonicalJson (digest.ts:147), or as a string case inside assertPlainJsonData, reject `typeof value === 'string' && !value.isWellFormed()` with a jsonDataFailure. That closes the kernel/colophon-seal divergence in one place, lets colophon-seal's assertWellFormedJsonStrings become a redundant defence rather than the only one, and makes INVARIANTS 2 / CLAIMS.md true. Add the two missing tests at the same time: one asserting canonicalJson({t:'a\uD83Db'}) throws, and one asserting sha256Utf8('a\uD83Db') throws (today, deleting the sha256.ts:60 guard breaks nothing). If instead the team wants to keep hashing escaped surrogates, then INVARIANTS.md:7-8 and CLAIMS.md:12-13 must be reworded to say the kernel escapes rather than rejects them, and the sha256.ts comment's collision rationale must be scoped to the direct-text callers.

---

## 19. [MEDIUM] C4

`packages/memory-kernel/src/digest.ts:43` · status: `CONFIRMED` · evidence: `verified`

> CONFIRMED. assertPlainJsonData (packages/memory-kernel/src/digest.ts:23) allocates `new Set(ancestors)` at every recursion level (digest.ts:43), giving O(N x depth) work, and enforces no depth limit a

**Defect**

CONFIRMED. assertPlainJsonData (packages/memory-kernel/src/digest.ts:23) allocates `new Set(ancestors)` at every recursion level (digest.ts:43), giving O(N x depth) work, and enforces no depth limit at all. Two measured consequences. (1) Crash: it overflows the stack at ~3,100 nesting levels, which an 18 KB HTTP body reaches — POST /api/workspaces/:ws/actions/presentation returns HTTP 500 'Maximum call stack size exceeded' instead of a clean 400 validation error. The process survives and the store is untouched, so this is not corruption. (2) Resource exhaustion, which is the bigger half and was understated in the candidate: a payload that stays UNDER the overflow depth is accepted and does the full quadratic work — a legal 1 MiB request returns HTTP 200 after 1,342 ms of blocking single-threaded CPU versus 12 ms for a benign 1 MiB flat body (~100x), and it can be repeated indefinitely. The most exposed caller is not the loopback API but the Colophon verifier, whose entire purpose is consuming artifacts from strangers: parseSealBundleBytes -> parseCanonicalJsonBytes -> assertPlainJsonData runs before any schema check, so a 4 MiB hostile bundle stalls it for 36.6 s at depth 1200 and past 83 s at depth 3000 (probe killed at the 120 s timeout) before finally rejecting it. The candidate's remark that the size bound is checked after the walk is correct and makes it worse: event-journal.ts:132 boundedPayload calls assertPlainJsonData and then payloadBytes, which calls canonicalJson, which walks the value a second time — the size cap never protects the validator. Root cause proven by counterfactual: the identical cycle check with one shared Set (add/delete) costs 50 ms where the shipped code costs 1,847 ms, a 37x gap that widens quadratically with depth. Nothing in docs/LIMITATIONS.md's 128 entries discloses any depth, recursion or CPU bound.

**Observed**

```
Root cause, probe c4-root.mjs (4 MiB-equivalent value, 582 chains x depth 1200):
  assertPlainJsonData (ships: new Set per level): 1847 ms
  canonicalJson (re-walks + serializes): 2006 ms
  cloneAndFreezeJson: 2426 ms
  same cycle check with ONE shared Set (add/delete): 50 ms

Depth limits, probe c4b.mjs:
JSON.parse max depth on this Node: 199999
assertPlainJsonData max depth (input built by JSON.parse): 3124
at JSON.parse-max depth 199999: assertPlainJsonData -> RangeError: Maximum call stack size exceeded in 425.61 ms; body bytes=1199996
depth 800: 4.91 ms / depth 1600: 38.67 ms / depth 3200: 94.88 ms / depth 6000: 381.64 ms  (superlinear)

End-to-end over real HTTP, probe c4-http.mjs (createContinuumApiServer on 127.0.0.1, in-memory DB):
depth=100 bodyBytes=651 -> HTTP 200 in 11 ms
depth=3000 bodyBytes=18051 -> HTTP 500 in 57 ms :: { "error": "Maximum call stack size exceeded" }
depth=20000 bodyBytes=120051 -> HTTP 500 in 294 ms
depth=170000 bodyBytes=1020051 -> HTTP 500 in 135 ms
server still alive? true ; /api/status after the deep requests -> 200

Successful-request CPU amplification, probe c4-dos2.mjs:
chains=97 depth=1800 bodyBytes=1047941 -> HTTP 200 after 1342 ms
benign flat 1MiB -> HTTP 200 after 12 ms

Most untrusted entry point — the Colophon verifier's own bundle parser, probe c4-cli.mjs:
parseSealBundleBytes  hostile depth=1200 chains=582 bytes=4192153 -> "[{"code": "invalid_value"..." after 36591 ms
parseSealBundleBytes  hostile depth=3000 -> EXCEEDED THE 120 s PROBE TIMEOUT (killed, exit 143)
parseSealBundleBytes  benign 4MiB flat bytes=4194264 -> parsed after ~11 ms

Not disclosed: `grep -n '拒绝服务|DoS|栈|递归|深度|资源耗尽|CPU' docs/LIMITATIONS.md` returns no matches across all 128 entries.
```

**Suggested fix**

Two independent changes, both in packages/memory-kernel/src/digest.ts. (a) Replace the per-level `new Set(ancestors).add(value)` at line 43 with one shared Set threaded through the walk: `ancestors.add(value)` before descending and `ancestors.delete(value)` after — identical cycle semantics, measured 37x faster and no longer quadratic. (b) Add an explicit depth bound to assertPlainJsonData (a `depth` parameter defaulting to 0, failing via jsonDataFailure above e.g. 64 or 128 levels), so a hostile payload gets a named validation error well before the stack limit — that turns the API's 500 into a 400 and makes the verifier reject a hostile bundle in milliseconds. Also move the payload-size check in event-journal.ts:132 boundedPayload ahead of the structural walk (measure the raw input first) so the 1 MiB cap actually bounds the validator's work, and apply the same ordering in colophon-seal's parseCanonicalJsonBytes, which already has the byte length in hand before it calls assertPlainJsonData.

---

## 20. [MEDIUM] G2

`packages/controller/src/proposal-gate.ts:1346` · status: `CONFIRMED` · evidence: `verified`

> Correct as to mechanism: the gate enforces presence, never provenance, of `renderedContextSha256`, and writes whatever it is handed into the append-only receipt as the authoritative record of what the

**Defect**

Correct as to mechanism: the gate enforces presence, never provenance, of `renderedContextSha256`, and writes whatever it is handed into the append-only receipt as the authoritative record of what the human saw. The claim's framing of WHERE protection sits needs correcting. INVARIANTS 37 is scoped to routes ('需要人工确认的变更路由必须比对调用方回显的、服务端先行发布的展示哈希'), and every mutating API route in apps/api/src/server.ts does comply: /review compares against `reviewPresentationSha256` and 409s (server.ts:1561), and /promote, /notes, /actions/request|execute|reconcile|compensate, /agency/declare, /agency/resolve, /colophon/execute, /colophon/seals/execute all run `requireConfirmedPresentation` (server.ts:241-254). So the protection is real but lives ENTIRELY in one file, apps/api/src/server.ts, plus the two Colophon dispatches inside the gate. Two classes of caller sit outside it: (a) `scripts/live-minds.ts` promote (:929) and review (:1394) self-compute a digest with no server-published value to echo — see G4; (b) two API routes stamp a server-derived hash with no client echo at all (`/attention/atc_*` at server.ts:1614 hashes `item.card`; `/agency/gaps/detect` at :2005 hashes a derived gap record), which is defensible since no screen exists, but means the receipt asserts a confirmation the human never certified. INVARIANTS 7 does list 渲染上下文 among the drift the gate must verify, and the gate does not — that is the honest gap. Not critical: the API is loopback-only with Host/Origin checks, so this is not remotely exploitable; the loss is that the receipt's authority claim is only as strong as the caller, and an auditor cannot re-derive it (G4 proves that concretely).

**Observed**

```
Probe (scratchpad/audit2/gatecheck/g2.mjs) drove `gate.execute` on `memory.review.approve` with a confirmation hash equal to sha256('77') — a value no server ever rendered:
```
verdict: CONFIRM_REQUIRED | requireRenderedContextHash: true
arbitrary confirmation hash = sha256:a88a7902cb4ef697ba0b6759c50e8c10297ff58f942243de19b984841bfe1f73
receipt.outcome            = confirmed_executed
receipt.renderedContextSha256 = sha256:a88a7902cb4ef697ba0b6759c50e8c10297ff58f942243de19b984841bfe1f73
memory status after         = active
PERSISTED receipt.renderedContextSha256 = sha256:a88a7902cb4ef697ba0b6759c50e8c10297ff58f942243de19b984841bfe1f73
matches the arbitrary blob?  true
```
The memory was approved and the arbitrary digest is now in the append-only `gate_receipts` table. Source confirmation: proposal-gate.ts:1345-1351 tests only `confirmation.renderedContextSha256 === null`; storage-sqlite/src/store.ts:226, :5443, :5508 likewise test only `=== null`. The only digest-vs-digest comparisons inside the gate are proposal-gate.ts:2411 and :2449 (Colophon / Colophon Seal, `parts.confirmation?.renderedContextSha256 !== plan.presentationSha256`).
```

**Suggested fix**

Move the binding into the gate, as the Colophon dispatches already do (proposal-gate.ts:2408-2416). Give each confirm-required capability a server-side presentation function keyed off the compiled input + current projection, stamp `presentationSha256` onto the CompiledProposal at compile time, and in #preflight require `confirmation.renderedContextSha256 === compiled.presentationSha256` instead of `!== null`. That collapses G2 and G4 together and makes every receipt re-derivable by an auditor. Interim: a single shared presentation module imported by both apps/api/src/server.ts and scripts/live-minds.ts, so no caller can invent its own shape.

---

## 21. [MEDIUM] G4

`scripts/live-minds.ts:929` · status: `CONFIRMED` · evidence: `verified`

> Confirmed, and broader than claimed: the divergence exists in TWO paths, not one. scripts/live-minds.ts hashes `{simulation, conceptIndex}` for promote (:929) and `{memoryId, version, status, subject,

**Defect**

Confirmed, and broader than claimed: the divergence exists in TWO paths, not one. scripts/live-minds.ts hashes `{simulation, conceptIndex}` for promote (:929) and `{memoryId, version, status, subject, canonicalClaim, scopePath, action}` for review (:1394), while apps/api/src/server.ts hashes the same state wrapped in a versioned presentation envelope — adding `protocol` for promote and `protocol` + `type` for review. Verified on real live records: the digests differ in both paths. Because the gate binds nothing (G2), both are accepted and written verbatim into the append-only receipt, so `renderedContextSha256` does not identify a reproducible artifact: an auditor holding a receipt cannot tell which of the two presentation shapes to recompute, and recomputing the wrong one yields a false tamper signal. This is a latent audit-integrity defect, not yet realised — the live database currently holds no receipt with a non-null rendered hash, so no live record is affected today. The two shapes are also NOT interchangeable going forward: the API's envelope is versioned (`…-presentation.v1`) and the CLI's is not, so any future field addition silently forks them further.

**Observed**

```
Probe g4.mjs, run against a read-only INSPECTION-mode copy of the real live database (copied to scratch; live file never opened writable), workspace wsp_995fae4a-…:
```
live simulation records: 2
simulationId       : sim_271defe8-f2aa-4034-8147-8e44df5c1ded
API   /promote hash: sha256:e7e56d688aa568772368ce88ba71d841181eb67908068fad484acda914412b21
CLI  promote  hash : sha256:7f913faf0d7ee84bedf884613ee097b32bc6ba55cfdaeb3d1df0cb2960614bc3
IDENTICAL?         : false

live memories: 1
memoryId          : mem_8c2fab56-cbf7-42df-8c3d-4f121288d95e | status: active
API   /review hash: sha256:e1eee583105dd0af73f9a25b089e018f248f30e0edfff36a2cf697f72782cf75
CLI  review   hash: sha256:09a9fd6a675abc490567858c8ff0b28067d68caf92fa098d29f96fb379e1c697
IDENTICAL?        : false
```
Sources: apps/api/src/server.ts:230-238 `simulationPromotionPresentation` = `{protocol:'continuum.simulation-promotion-presentation.v1', simulation, conceptIndex}`; scripts/live-minds.ts:929 = `{simulation, conceptIndex}` (no protocol). Same divergence in review: server.ts:181-195 includes `protocol` and `type`; live-minds.ts:1355-1365 omits both.
Probe g2b.mjs on the live copy: all 4 live gate receipts have `renderedContextSha256 = null` (2x simulation.continue, 2x attention.emit) — the divergence has not yet been written into live authority data.
```

**Suggested fix**

Extract `simulationPromotionPresentation` and `reviewPresentation` from apps/api/src/server.ts (lines 181-238) into a shared package (e.g. @continuum/controller presentation module) and import them from both server.ts and scripts/live-minds.ts, so exactly one function can produce a confirmation digest per capability. Add a test that asserts the CLI-produced digest equals the API-produced digest for the same stored record — that test fails today. Pair with the G2 fix so the gate itself rejects any digest that is not the compiled presentation hash, which makes divergence impossible rather than merely tested.

---

## 22. [MEDIUM] G5

`packages/controller/src/proposal-gate.ts:1755` · status: `CONFIRMED` · evidence: `verified`

> Confirmed and reachable through ordinary concurrency, not just an exotic failure: a second writer holding the database lock past the 5 s busy timeout makes `commitActionTransition` throw, and the catc

**Defect**

Confirmed and reachable through ordinary concurrency, not just an exotic failure: a second writer holding the database lock past the 5 s busy timeout makes `commitActionTransition` throw, and the catch-path `finish()` at proposal-gate.ts:1755-1763 then throws again from `appendGateReceipt`, so the exception escapes `executeAction` entirely — the API route returns a bare 500. Observed end state: the artifact is on disk, and the durable gate trail contains no receipt for the execution at all. Two corrections to the claimed impact. (1) It is not silent data loss: the pre-effect `started` marker written by `beginActionAttempt` survives (INVARIANTS 24), so the action is visible as unsettled and the effect key stays held, which visibly blocks a repeat rather than permitting a double-send. (2) The incremental loss attributable to the appendGateReceipt failure alone is the 'failed' receipt; the settlement and observation were already lost with the transaction that threw first, and no change to finish() recovers those. I verified the operator can recover: `action.reconcile` accepts the `started` state, re-reads the artifact independently, and settles it succeeded. This is the same escape shape the repo already fixed once for `provenance()` (see the comment at proposal-gate.ts:2264-2274, 'stranding the action in started with no settlement and no observation') — that fix wrapped the provenance builder but left the receipt-append path unguarded. It is not disclosed in docs/LIMITATIONS.md (the SQLITE_BUSY entries #1 and the compensation note only cover adjacent cases).

**Observed**

```
Probe g5.mjs, real SQLITE_BUSY contention (not fault injection): a file-backed store, an adapter that writes the artifact and then forks lockhold.mjs, which opens a second connection and holds `BEGIN IMMEDIATE` — exactly the contention docs/LIMITATIONS.md #1 documents.
```
action requested : confirmed_executed acn_67914eb4-4015-4532-84d5-97aeceadcd6d
state before     : authorized
LOCKHOLDER: write lock held
*** executeAction THREW (exception escaped) after 10920 ms
*** error: database is locked

--- observed state ---
artifact on disk        : true "this real effect landed on disk"
action state            : started
action events           : requested, authorized, started
gate receipts           : ?/confirmed_executed          <- only the action.request receipt
receipts naming this proposal for the EXECUTE capability: 0
```
(~10.9 s = two consecutive 5 s busy timeouts: `commitActionTransition` at proposal-gate.ts:1734, then `finish()` → `appendGateReceipt` at :1254.)
Probe g5b.mjs, recovery from that state:
```
state after escape: started
fresh action.request while wedged -> failed | effect key export.continuity.brief:wsp_…:artifact is already held by open action acn_67914eb4…
reconcile -> confirmed_executed | action acn_67914eb4… reconciled succeeded
state after reconcile: settled_succeeded
```
```

**Suggested fix**

Make the catch path unable to escape: wrap the `finish(receipt('failed', …))` in executeAction's catch (proposal-gate.ts:1755-1763) — and the equivalent catch paths in reconcileAction, compensateAction and the #dispatch* methods — in an inner try/catch that, when the receipt append itself fails, returns the in-memory receipt with a distinguishable outcome/detail (e.g. 'settlement and receipt could not be persisted; the effect may have landed — reconcile this action') instead of rethrowing. Note that `receipt()` also touches the store via `#cursor()`, so build the receipt before the commit attempt, not inside the catch. Then surface unsettled `started` actions on the desk so the operator is told to reconcile rather than having to notice a 500.

---

## 23. [MEDIUM] K2

`packages/controller/src/attention-desk.ts:100` · status: `CONFIRMED` · evidence: `verified`

> The attention desk has no retraction path: `sweep()` never removes an active card whose originating condition has disappeared, so approving a pending memory leaves its `review_pending` card `active` a

**Defect**

The attention desk has no retraction path: `sweep()` never removes an active card whose originating condition has disappeared, so approving a pending memory leaves its `review_pending` card `active` and still occupying a pushed slot. Measured consequences, both real: (a) intra-window inversion — after the owner clears the day's 7 cards at 12:00, the pushed surface is 7/7 dead for the rest of the rate-limit window (~21h in the simulation) while 13 genuinely pending memories have no card at all and `skippedByEmissionCap=13` shows the allowance is exhausted; (b) steady-state ghost surface — once the real queue empties (day 3 onward) the pushed surface is 7/7 stale for the full 7-day TTL. The claim's 'a full day with a dead attention surface' is confirmed for one rate-limit window, but it is NOT permanent across days: `AGE_DECAY_PER_DAY = 5` drops a stale card to 75 while a fresh `review_pending` seed enters at 80, so the next window's fresh cards displace the stale ones (day 1: dead_pushed=0 after sweep). Nothing is lost or corrupted and every item stays queryable, which is why I re-derive this as medium rather than the claimed high.

**Observed**

```
Probe: p5-k2.mjs — 20 notes captured into `pending_review`, injectable trusted clock, 5 simulated days. Each day: 09:00 sweep; at 12:00 the owner approves exactly the memories behind the pushed `review_pending` cards via `gate.compileReview` (the real `/review` path) and never touches a card; 15:00 second sweep. Verbatim output:

  pending memories at start: 20

  === day 0 09:00 sweep: emitted=7 skippedByEmissionCap=13 skippedOpenDedupe=0 skippedHandledDedupe=0 expired=0
    after sweep    pushed=7  dead_pushed=0  live_pushed=7  pending_total=20  pending_without_a_pushed_card=13  active_cards=7  scores=[80,80,80,80,80,80,80]
    owner approved 7 memories at 12:00 (never touched the cards)
    15:00 sweep: emitted=0 skippedByEmissionCap=13
    end of day     pushed=7  dead_pushed=7  live_pushed=0  pending_total=13  pending_without_a_pushed_card=13  active_cards=7  scores=[80,80,80,80,80,80,80]

  === day 1 09:00 sweep: emitted=7 skippedByEmissionCap=6 …
    after sweep    pushed=7  dead_pushed=0  live_pushed=7  pending_total=13  pending_without_a_pushed_card=6  active_cards=14  scores=[80,80,80,80,80,80,80]
    …
    end of day     pushed=7  dead_pushed=7  live_pushed=0  pending_total=6  pending_without_a_pushed_card=6  active_cards=14

  === day 2 09:00 sweep: emitted=6 …
    after sweep    pushed=7  dead_pushed=1  live_pushed=6  pending_total=6  pending_without_a_pushed_card=0  active_cards=20  scores=[80,80,80,80,80,80,75]
    end of day     pushed=7  dead_pushed=7  live_pushed=0  pending_total=0  pending_without_a_pushed_card=0  active_cards=20

  === day 3 09:00 sweep: emitted=0 skippedByEmissionCap=0 …
    after sweep    pushed=7  dead_pushed=7  live_pushed=0  pending_total=0  pending_without_a_pushed_card=0  active_cards=20  scores=[75,75,75,75,75,75,70]
  === da
…[truncated]
```

**Suggested fix**

Give each registered rule an inverse. In `sweep()`, after collecting `seeds`, build the set of dedupe keys each rule currently derives; then for every `active` card whose `ruleId` matches a rule that ran and whose `dedupeKey` is absent from that rule's current seed set, append a lifecycle event retiring it (reuse the `expired` kind or add a `retracted` kind to `AttentionLifecycleEvent`). Run that retraction pass BEFORE reading `remainingAllowance`, so slots freed by the owner's own work are re-spendable in the same window instead of being held by dead cards. Guard the rules whose seed set is intentionally time-windowed (`attention.effect-notice`, 3-day window) — retraction there is correct and desirable. Regression test: raise a `review_pending` card, approve the memory, sweep, and assert the card is no longer `active` and that a queued pending memory took the freed emission slot in the same window.

---

## 24. [MEDIUM] K5

`packages/controller/src/action-adapters.ts:301` · status: `CONFIRMED` · evidence: `verified`

> `provenance()` builds `producedObjectId` as `'file:' + <absolute path>`; when that exceeds `ImpactNodeSchema`'s 256-character id cap the `ImpactEdgeSchema.parse` throws, `ProposalGate.#provenanceEdges

**Defect**

`provenance()` builds `producedObjectId` as `'file:' + <absolute path>`; when that exceeds `ImpactNodeSchema`'s 256-character id cap the `ImpactEdgeSchema.parse` throws, `ProposalGate.#provenanceEdges` catches it and returns an empty array, and the action settles SUCCEEDED and verified with ZERO impact edges — the produced edge AND every consumed-memory edge — with nothing in the receipt saying so. A later correction of a memory the export genuinely asserted then reports the same false all-clear as K1, this time with a perfectly correct memory id (verified against a control arm on a short root that records 2 edges and reports the artifact honestly). Reachability is conditional, not universal: the budget is `len(exportRoot) + len(fileName) <= 250` in the code as built, and this machine's default root is 49 characters, leaving 70 characters of headroom past the adapter's own 131-character filename cap — so it is NOT reachable at the default configuration. It becomes reachable with an operator-set `CONTINUUM_EXPORT_ROOT` (or a database path) longer than ~119 characters. That headroom shrank to 29 characters in the version of `action-adapters.ts` a concurrent session landed at 21:53, which inserts a 40-character workspace-id directory into the path.

**Observed**

```
Probe: p2-k5.mjs — identical end-to-end flow run twice, once with a deep export root and once with a short one (control arm). Verbatim:

  --- reachability arithmetic ---
  ImpactNode id cap                     : 256
  prefix 'file:'                        : 5
  max fileName allowed by the adapter   : 131  (regex [a-z0-9][a-z0-9._-]{0,127}\.md)
  => max exportRoot length before break  : 119
  this machine's DEFAULT exportRoot     : /Users/r/Documents/ChatGPT/香港黑马/data/live/exports (len 49)
     headroom at max fileName            : 70

  probe exportRoot len : 346
  producedObjectId len : 379 (cap 256)
  action.execute outcome  : confirmed_executed
  settlement result       : "succeeded" verified: true
  receipt detail          : action acn_0e0ff542… settled succeeded
  file actually on disk   : [ 'continuity-brief-2026-08.md' ]
  action state            : settled_succeeded verified: true
  IMPACT EDGES RECORDED   : 0

  === repair proposal for the CORRECT, EXISTING memory id ===
  affected count: 0
  ALL-CLEAR TEXT: Correction: Payroll actually runs on the 20th.. No already-executed effects were found downstream of this correction. No derived plans or decisions require re-derivation.

  === CONTROL ARM: identical flow, short export root ===
  producedObjectId len: 161
  action.execute outcome: confirmed_executed succeeded
  IMPACT EDGES RECORDED : 2
  affected count: 2
  TEXT: … 2 item(s) already produced real-world effects and need an explicit repair decision — Continuum will not undo them on its own. …

The swallow site is `packages/controller/src/proposal-gate.ts:2248-2263` (`#provenanceEdges` → `catch { return []; }`), re-read at 21:55 and unchanged by the concurrent edits to that file. Note the whole edge set dies, not just the produced edge: the produced edge is 
…[truncated]
```

**Suggested fix**

Two independent fixes, both worth making. (1) Make the identity bounded by construction: when `'file:' + path` would exceed 256, emit a stable digest-form id (e.g. `file:sha256:<digest of the absolute path>`) and carry the human-readable path in the edge `detail`; alternatively validate the length inside `resolveExportPath`, which already runs in `effectKey()` at request time, so an unusable destination is refused before any effect rather than after. (2) Stop `#provenanceEdges` from failing silently: on catch, still commit the settlement (never trade that away) but record the loss — append the reason to the settlement `detail` and mark the action state as provenance-incomplete, so `summarizeRepair` can never print 'No already-executed effects were found' over a known gap. Add a regression test that runs a real export whose produced id exceeds the cap and asserts the settlement detail names the dropped provenance.

---

## 25. [MEDIUM] RENDERED-HASH-DECLARED-CENTRALLY-ENFORCED-PERIPHERALLY

`packages/controller/src/proposal-gate.ts:1345` · status: `NEW` · evidence: `claude-direct`

> 20 of 26 capabilities declare requireRenderedContextHash; the gate checks only non-null; equality is enforced only in ~10 per-route API sites

**Defect**

The gate — described as the single authority boundary — checks only `confirmation.renderedContextSha256 === null` and never compares the value to anything. Equality lives entirely in apps/api/src/server.ts (`requireConfirmedPresentation`, 7 call sites, plus 3 inline `!==` comparisons). Measured: 20 capabilities set `obligations.requireRenderedContextHash: true`, and 11 name the binding explicitly in `prerequisiteState` (e.g. '确认哈希等于服务端渲染的展示摘要'). docs/INVARIANTS.md invariant 7 lists rendered context among the drift that must invalidate execution, and 37 requires change routes to compare against a server-published presentation hash.

**Failure scenario**

Any caller reaching the gate other than through those API routes — scripts/live-minds.ts, desk controllers driven directly, the worker, any future caller — satisfies the declared obligation with an unvalidated value, and the receipt records it as proof of what a human saw. The receipt is the evidence artifact; for those paths its central claim is unfounded.

**Reproduction**

node -e over the built capability registry: count obligations.requireRenderedContextHash === true (20); rg requireConfirmedPresentation apps/api/src/server.ts (7 sites); rg renderedContextSha256 packages/controller/src/proposal-gate.ts (presence check only, line 1345-1352).

**Observed**

```
capabilities declaring requireRenderedContextHash: 20
API routes that DO bind the hash: 7 (+3 inline !== comparisons)
gate: if (decision.obligations.requireRenderedContextHash && confirmation.renderedContextSha256 === null) fail(...)   // presence only
```

**Suggested fix**

Bind the hash where the obligation is declared. Have the gate accept a server-rendered presentation digest alongside the compiled proposal and compare it itself, so a caller that cannot produce the server's digest cannot satisfy the obligation. Failing that, state plainly in the capability registry and INVARIANTS that the binding is an API-layer property, not a gate property.

**Already disclosed?**

no

---

## 26. [MEDIUM] S2

`packages/storage-sqlite/src/store.ts:1420` · status: `PARTIAL` · evidence: `verified`

> The first half is confirmed exactly: CONTINUUM_SQLITE_V3_TO_V4 is internally atomic (BEGIN IMMEDIATE…COMMIT) but the `PRAGMA user_version` stamp is a separate statement, so a process death after the m

**Defect**

The first half is confirmed exactly: CONTINUUM_SQLITE_V3_TO_V4 is internally atomic (BEGIN IMMEDIATE…COMMIT) but the `PRAGMA user_version` stamp is a separate statement, so a process death after the migration commit leaves a v4-shaped database still stamped 3, and every subsequent open throws `duplicate column name: receipt_format_version` — permanently, with no product-reachable recovery. The second half is REFUTED: inspectOnly does NOT report 'event authority verification failed'. It reports mode=INSPECTION, schemaVersion=3, issues=[] — i.e. the diagnostic tool calls the artifact clean while the product cannot open it, which is a different and arguably worse mismatch than the one claimed. Two further corrections to the impact: the unprotected window is only ~1.0–1.3 ms (measured 5x), and the sibling v6/v7/v8→v9 migration is idempotent and reopens READ_WRITE, so this is specific to v3→v4. Reachability is narrow but real — the live database is at user_version=10, so this only bites when a v3-era artifact is restored, and BACKUP_MANIFEST.md registers exactly one such recovery point (CONTINUUM-BASELINE-20260806-100917-ee5afdc8, 'Schema v3 live 数据库'). That is the worst possible moment for it, since a restore is already a recovery. Beyond a SIGKILL/power loss, the same state is produced by any failure of the schema exec or the stamp after the migration commits (SQLITE_FULL; or SQLITE_BUSY, which store.open() swallows into LOCKED_BY_ANOTHER_PROCESS and returns without stamping).

**Observed**

```
s2-parent.mjs — v3 fixture built the same way packages/storage-sqlite/test/principal-tables.test.ts builds its 'authentic v3' fixture, then a child process runs CONTINUUM_SQLITE_V3_TO_V4 and SIGKILLs itself in the window before the stamp:
  uninterrupted v3 open -> READ_WRITE / uninterrupted user_version -> {"user_version":11}
  CHILD: migration COMMITted; user_version still = {"user_version":3}
  child signal: SIGKILL
  post-crash user_version: {"user_version":3}
  post-crash gate_receipts columns: …,created_at,receipt_format_version,execution_input_json,execution_input_digest
  open attempt 1: THREW Error: duplicate column name: receipt_format_version
  open attempt 2: THREW Error: duplicate column name: receipt_format_version
  open attempt 3: THREW Error: duplicate column name: receipt_format_version
  inspectOnly mode: INSPECTION
  inspectOnly schemaVersion: 3
  inspectOnly issues: []
s2-window.mjs — width of the unprotected window, and whether the other migration shares the flaw:
  unprotected window after v3->v4 COMMIT (ms): 1.14, 1.01, 1.01, 1.26, 1.08
  v9 child: CHILD: v6->v9 projection migration COMMITted, no stamp | signal SIGKILL
  v6->v9 interrupted reopen -> READ_WRITE
```

**Suggested fix**

Strip the BEGIN/COMMIT from CONTINUUM_SQLITE_V3_TO_V4 and run migration + CONTINUUM_SQLITE_SCHEMA + the user_version stamp inside one BEGIN IMMEDIATE transaction (PRAGMA user_version is transactional in SQLite), so an interrupt rolls the whole step back to a re-runnable v3. Failing that, make the migration idempotent (guard each ALTER with a pragma_table_info check). Add a regression test that kills between the migration and the stamp and asserts the next open is READ_WRITE — the shape of the existing test at packages/controller/test/action-plane.test.ts:'Prove an interrupted attempt reopens instead of bricking the database'.

---

## 27. [MEDIUM] bazaar-report-asserts-unvisited-source-endpoint

`packages/bazaar-trust-lens/src/public-client.ts:262` · status: `NEW` · evidence: `probe`

> "Fixed-host, GET-only" Bazaar client follows redirects, and the report asserts a sourceEndpoint it never actually read from

**Defect**

`#requestJsonOnce` calls `this.#fetchImpl(url, {method:'GET', headers, signal})` with no `redirect` option, so Node's default `redirect: 'follow'` applies, contradicting the module header comment "Fixed-host, GET-only transport for the public Minds Bazaar catalog". Independently of that, `inspectApp`/`inspectSkill` record `sourceEndpoint: url.toString()` — the URL the client *intended* to fetch — and never consult `response.url` or `response.redirected`, which carry the URL the bytes actually came from. The provenance field is therefore an assertion about where data came from that the code has not verified and, after a redirect, is simply false. That string is rendered in the report footer ("Observed <time> · <endpoint>") and is the operator's only stated provenance for the whole candidate surface.

**Failure scenario**

Any 3xx between the client and the catalog — a canonical-host rule, an edge incident, a hijacked resolver — silently sources the entire candidate record from another origin. The report still footers `https://api.build.hellominds.ai/v1/bazaar/apps/<id>`, records zero normalization issues, and prints "Bazaar returned provider label …", "Bazaar tier verified is a catalog field", etc., attributing attacker-chosen strings to the official catalog. The operator then equips or approves a paid Minds explanation on that basis.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe3b.mjs   # loopback edge answers 302 to a second loopback origin

**Observed**

```
edge (the host the client thinks it is talking to) hits = 1
OTHER origin (redirect target) hits                    = 1
name taken from the other origin                       = IMPOSTOR PAYLOAD
report claims sourceEndpoint                           = https://api.build.hellominds.ai/v1/bazaar/apps/gmail-suite
any normalization issue recorded?                      = []
```

**Suggested fix**

Set `redirect: 'error'` on the fetch at line 262 — the client hard-codes `PUBLIC_BAZAAR_BASE_URL`, so a redirect off it is a protocol violation and belongs in the existing `BazaarPublicApiErrorCode` union as e.g. `unexpected_redirect`. Additionally, populate `sourceEndpoint` from `response.url` rather than the request URL, and push a `normalization` issue when `response.redirected` is true, so provenance is observed rather than assumed.

**Already disclosed?**

no — LIMITATIONS 72/73 cover the absence of runtime/identity verification and of drift detection; none covers redirect following or the unverified sourceEndpoint assertion

---

## 28. [MEDIUM] behavioral-ci-self-asserting

`packages/controller/test/behavioral-ci.test.ts:259` · status: `NEW` · evidence: `probe`

> 4 of the 20 tests in `behavioral-ci.test.ts` assert only object literals the test itself just wrote — they pass with every product import deleted, while the file header claims each case "runs the actual code path a live proposal would take"

**Defect**

behavioral-ci.test.ts opens with "Every case below is a behaviour that must survive future refactors, and each one runs the actual code path a live proposal would take… nothing here re-declares a rule: the scenarios import the shipped registry and the shipped resolver." That is true of 16 of the 20 tests. It is false of four: `BEHAVIOR: decision supersession preserves the reasoning` (2 tests, lines 259-321) builds a `DecisionRecord` object literal in the test and asserts that literal has 2 alternatives and that a spread copy carries the id it was just given; `BEHAVIOR: an intent keeps its allowed set` (line 325) builds an `IntentRecord` literal and asserts `allowed.length > 0`; `BEHAVIOR: principals are distinguishable` (line 458) asserts that the test file's own local `principal()` helper prefixes ids with `usr_`/`svc_`. All four use `import type` only for the shapes, which TypeScript erases, so no Continuum code is loaded or executed. They cannot fail for any implementation of the product.

**Failure scenario**

Supersession stops preserving `alternatives`/`whyNot` on the real `DecisionRecord` path, or the real principal-binding construction starts giving a service seat a `usr_` id — the exact 'each step passes review' failures these named behaviours were written to latch. The suite reports 20/20 green because the four tests never touched the implementation; the file's own header is then cited as evidence that the behaviour is regression-protected.

**Reproduction**

The four `it(...)` bodies plus the local helpers they need were copied verbatim into a scratch-mirror file with every product import (`@continuum/contracts`, `@continuum/agency`, `../src/index.js`) deleted, and run with the package's own vitest config:
  cd <mirror>/packages/controller && node <repo>/node_modules/vitest/vitest.mjs run --config vitest.config.ts test/zz-selfasserting-proof.test.ts
(the proof file lived only in the scratch mirror and has been removed; the repo was not touched)

**Observed**

```
RUN  v3.2.7 …/scratchpad/audit2/crosscut/mirror/packages/controller

 ✓ test/zz-selfasserting-proof.test.ts (4 tests) 2ms

 Test Files  1 passed (1)
      Tests  4 passed (4)
```

**Suggested fix**

Either rewrite the four to exercise product code — supersession through `gate.compileAgencyDeclaration` + `execute` and then reading the stored record back (the storage suite already proves supersession atomicity, so this is a short hop), and principal identity through the real `stub-principal.ts`/`PrincipalBinding` construction rather than the test's own helper — or move them out of `behavioral-ci.test.ts` and amend its header, which currently states a property the file does not have. The file already documents the same failure mode for a fifth test ("it never referenced the registry at all. Deleting every adapter left it green"), so the correction pattern is established.

**Already disclosed?**

no

---

## 29. [MEDIUM] boundary-scan-blind-to-swift

`scripts/lib/repository-boundary.ts:52` · status: `NEW` · evidence: `probe`

> `verify:boundary` never reads the native Swift Broker sources: the ADR-004 severed-name and external-source scan is keyed on a file-extension allow-list that omits `.swift`

**Defect**

`auditRepositoryBoundary` scans file CONTENT only for extensions in `runtimeTextExtensions` (line 35) and `severanceTextExtensions` (line 52). Neither set contains `.swift`, `.plist`, `.entitlements` or `.template`. `apps/secret-broker/native/SecretBroker.swift` (33 KB) and `apps/secret-broker/native/KeychainACLManager.swift` (5.5 KB) are the native Keychain Broker — the component that holds the only API key path in the product, is listed in `criticalProjectPaths` (verify-project-structure.ts:26) and in PROJECT_STRUCTURE.md's entry table — and their bytes are never examined by the boundary gate. Only their filenames are (via `pathContainsSeveredName`). docs/CLAIMS.md states "ADR-004 的全面切断由结构和边界门禁强制；正式代码、配置、脚本和测试不依赖任何仓库外项目路径" and invariant 1 says the naming boundary "失败关闭".

**Failure scenario**

A path or identifier referencing the severed predecessor repository, or a hard-coded absolute path to an external source tree, is written into `SecretBroker.swift` — the file most likely to carry host-specific absolute paths, since it resolves an install directory, a Unix socket path and a LaunchAgent plist. `pnpm check` passes, `verify:boundary` reports zero violations, and the ADR-004 gate that CLAIMS.md presents as machine-enforced silently does not apply to the most security-sensitive source file in the repository.

**Reproduction**

node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/crosscut/boundary-probe.mjs
It imports `auditRepositoryBoundary` from the scratch mirror's copy of scripts/lib/repository-boundary.ts, plants both marker strings the scanner looks for (the severed name and the external-source marker, assembled from fragments the same way the scanner does) first in `apps/secret-broker/native/Planted.swift` and then, as a control, in `apps/secret-broker/src/planted-control.ts`. Both planted files were created and removed inside the scratch mirror only.

**Observed**

```
clean mirror: 0 violation(s)
after planting BOTH markers in a .swift file: 0 violation(s)
CONTROL: same markers in a .ts file: 2 violation(s)
   FORBIDDEN_SOURCE_REFERENCE  apps/secret-broker/src/planted-control.ts
   SEVERED_NAME_PRESENT        apps/secret-broker/src/planted-control.ts

(extension census under apps/ and packages/, excluding node_modules and dist:
 185 ts, 47 json, 21 md, 2 swift, 1 zsh, 1 template, 1 html — `.swift` and
 `.template` are in neither allow-list)
```

**Suggested fix**

Invert the rule: scan every file that is not detectably binary, and keep an explicit, documented skip list, instead of an allow-list that silently grows blind spots whenever a new language enters the tree. If the allow-list is kept, add `.swift`, `.plist`, `.entitlements`, `.template`, `.h`, `.m` and `.py` now, and add a root test that asserts every extension present under `apps/` and `packages/` (minus the ignored directories) is either in `severanceTextExtensions` or in a named, justified exclusion set — otherwise the next language added repeats this exactly.

**Already disclosed?**

no

---

## 30. [MEDIUM] capsule-minimal-context-pipe-rewrite

`apps/web/index.html:1752` · status: `NEW` · evidence: `probe`

> The handoff parser silently rewrites the operator's disclosure text: any '|' inside the free-text column becomes ' | ', and the mutated string is what gets hashed into the Contribution Capsule and the append-only lineage

**Defect**

`parseColophonMinimalContext` does `line.split("|").map(p => p.trim())`, destructures the first four columns, and rebuilds the free text with `text.join(" | ").trim()`. Any `|` the operator typed inside the text itself is therefore re-emitted as ` | ` (space-pipe-space), and every fragment is independently trimmed, so internal runs of whitespace around a pipe are also lost. `parseColophonExcludedContext` (line 1764) does the same to `replacementLabel`. Nothing warns; the extra columns are treated as content rather than as a format error — note that `parseColophonRecallClaims` in the same file *does* reject extra columns (`if (!contributionId || !outputArtifactHash || extra.length) throw`), so the inconsistency is local to the disclosure parsers. The rewritten string is what the server hashes into `minimalContext[].contentSha256` and `sourceSha256`, what the operator copies with "Copy exact capsule" and pastes into the Mind, and what the `capsule_approved` lineage event commits as the record of what was disclosed. The product's central claim — 'this is the exact capsule' — is therefore false for any context line containing a pipe.

**Failure scenario**

A creator writes a minimal-context line whose text legitimately contains a pipe: `creator.motif | creator_context | creator_private | creative_constraint | Use A|B reflected light only.` The preview, the copied JSON, the disclosure payload SHA-256 and the permanent lineage event all record `Use A | B reflected light only.` — content the creator never wrote — with no warning and no way to notice short of diffing the rendered JSON character by character. Because the capsule is append-only and content-addressed, the wrong bytes are the ones that become the durable evidence of what was handed to the Mind.

**Reproduction**

# browser at http://127.0.0.1:18787/ , a Colophon project selected
document.getElementById('colophon-minimal-context').value =
  'creator.motif | creator_context | creator_private | creative_constraint | Use A|B reflected light only.';
// fill recipient id/alias/purpose/instruction, then click 生成胶囊预览
[...document.querySelectorAll('button')].find(x=>(x.getAttribute('onclick')||'').includes('previewColophonCapsule')).click();
document.getElementById('colophon-capsule-json').textContent

**Observed**

```
toast: "胶囊已准备：未披露，未写入谱系，未调用 Minds"
colophon-capsule-hash: sha256:01bcbe74808de0db39b8e4b3e257512161cd287136ed0d5e61f6b81c4ed97ad1

colophon-capsule-json (excerpt):
  "minimalContext": [
    {
      "category": "creative_constraint",
      "contentSha256": "sha256:282228df6bfe397b53679eef2474da920bccc7ca0ca15382dc244c2ae08b3915",
      "contextId": "creator.motif",
      "origin": "creator_context",
      "sensitivity": "creator_private",
      "sourceSha256": "sha256:30dd93efe67142fb8c463e899bc17382b97d883afa3bb4244332a3f715d30d1b",
      "text": "Use A | B reflected light only."      <-- operator typed "Use A|B reflected light only."
    }
  ],

After 准备披露回执 + confirm, the same bytes land in the lineage:
  toast: "Colophon：已确认并执行 · capsule_approved"
  #2 Disclosure receipted — Manual disclosure to probe-alias-01; retention provider_unknown, propagation unknown.
```

**Suggested fix**

Split on the first four delimiters only and keep the remainder verbatim: e.g. match the line against `/^([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([\s\S]*)$/u`, trim only the four metadata columns, and pass group 5 through untouched (or trim only its outer whitespace). Do the same for `parseColophonExcludedContext`'s `replacementLabel`. Add a regression test that a context line containing a pipe round-trips byte-for-byte into `preview.capsule.minimalContext[0].text`.

---

## 31. [MEDIUM] declared-tree-size-unbound

`packages/colophon-seal/src/merkle.ts:214` · status: `NEW` · evidence: `probe`

> The declared work-tree `tree_size` is not bound by the inclusion or consistency proof: a 5-leaf tree signed as `tree_size = 8` verifies PASS at A4, and a real 1→9 growth can be presented as 1→16

**Defect**

Neither `verifyInclusionProof` nor `verifyConsistencyProof` constrains the declared sizes beyond the shape of the bit-walk, so any `tree_size` inside the same power-of-two bracket as the true size is accepted against the true root. `verifySealBundle` (verifier.ts:634) only cross-checks `inclusion_proof.tree_size === checkpoint.tree_size` — two fields the operator writes together — and `assertCheckpointSuccessor` (evidence.ts:82-87) only cross-checks the proof's declared sizes against the two checkpoints' declared sizes. The result is that the work-tree size — a protected, signed, externally anchored field that spec §10.3 makes an invariant ("`tree_size` 不得回退"), that every non-equivocation witness receipt copies and attests to (`non-equivocation.ts:220`), and that the Metadata Leakage Report advertises as disclosed (`work_tree_size_disclosed: true`) — carries no proof-backed meaning. This directly contradicts frozen test vector #13 ("Inclusion 有效但错误 Root/Leaf Index/Tree Size 失败") and the traceability claim for SEAL-004, whose validation column lists "inclusion/consistency、size binding、time regression".

**Failure scenario**

An operator with a 5-leaf work tree signs a checkpoint declaring `tree_size = 8` and compiles a Seal whose inclusion proof also declares 8. The verifier returns PASS at A4 with `work_tree_inclusion = PASS`; witnesses then countersign a receipt asserting `tree_size = 8`. The audience is told, on anchored and countersigned evidence, that the work has 8 recorded events when it has 5 — inflating apparent collaboration volume, or (in the deflation direction, e.g. real 16 declared as 15) understating it. At the chain level a genuine 1→9 consistency proof is accepted verbatim as a `old_tree_size = 1, new_tree_size = 16` proof against the same two roots, so the signed "append-only history" narrates an event count that the Merkle evidence does not support.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p9b_treesize.ts   (end-to-end bundles)
/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p7_sizelie.mjs   (inclusion, primitive)
/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p8_consistency_sizelie.mjs and p11_chain2.mjs   (consistency)

**Observed**

```
(p9b_treesize.ts — full compile + verifySealBundle for every declared size)
real leaves=5 selected leaf_index=2 -> declared tree_size values that still PASS: [5, 6, 7, 8]
real leaves=6 selected leaf_index=3 -> declared tree_size values that still PASS: [6, 7, 8]
real leaves=7 selected leaf_index=4 -> declared tree_size values that still PASS: [7, 8]
real leaves=8 selected leaf_index=5 -> declared tree_size values that still PASS: [8]
real leaves=9 selected leaf_index=6 -> declared tree_size values that still PASS: [9, 10, 11, 12, 13, 14, 15, 16]

(p7_sizelie.mjs)
total accepted with wrong declared tree_size: 2615
max declared size accepted per true size: {"3":4,"4":3,"5":8,"6":8,"7":8,"8":7,"9":16,...,"24":32}

(p11_chain2.mjs)
joint consistency+inclusion size-forgery cases: 3918
[{"realOld":1,"realNew":9,"declOld":1,"declNew":16,"idx":0}, ...]
```

**Suggested fix**

Bind the size explicitly rather than relying on proof shape. Minimum: reject `leaf_index >= tree_size` (see the leaf-index finding) and require `audit_path.length === expectedRfc9162PathLength(leaf_index, tree_size)`, which removes the bracket slack for every case where the true and declared sizes differ in path length. To close it fully, require a consistency proof from `tree_size - 1` (or from the previous checkpoint) on every non-genesis checkpoint so the declared size is chained to a second root, and add `CSE-PROOF-VERIFICATION-001` reject vectors for declared-size inflation/deflation as frozen test vector #13 requires.

**Already disclosed?**

no — LIMITATIONS #110 discloses that inclusion proofs *leak* tree size and leaf position (a privacy statement); nothing discloses that the disclosed size is unauthenticated. docs/COLOPHON_TRACEABILITY.md SEAL-004 affirmatively claims "size binding" is validated.

---

## 32. [MEDIUM] generate-status-drops-whole-suites-from-the-authoritative-total

`scripts/generate-status.ts:44` · status: `NEW` · evidence: `probe`

> docs/STATUS.md silently under-reports the test total: one skipped test erases that entire package suite from the count while the gate stays green

**Defect**

`generate-status.ts` parses the gate transcript with `/Tests\s+(\d+) passed \((\d+)\)/gu`. Vitest only emits that exact shape when a suite has zero skipped/todo/failed tests; with a single skip the line is `Tests  2 passed | 1 skipped (3)`, which the regex cannot match, so that suite contributes 0 to `packageTests` and vanishes from the `package suites:` list. Vitest still exits 0, so `check.status === 0`, `root gate: **PASS**`, and the file is written claiming "每个数字都来自本次真实运行的输出解析". The file's own design shows the authors knew how to signal an unparsed value — `formal_paths_checked` falls back to the literal `'?'` — but the test totals silently fall back to `0`. There is also no cross-check that the number of parsed suites equals the number of `pnpm --filter … test` steps in check.ts (currently 15), so the only symptom is one fewer number in a list nobody counts.

**Failure scenario**

Someone quarantines one flaky test with `it.skip` in `packages/controller` (168 tests). The next `pnpm status:generate` writes `- root gate: **PASS**` and `- tests: root 37 + packages 437 = **474**` instead of 642-ish, with 14 numbers in `package suites:` instead of 15. STATUS.md is the designated single source of truth for gate numbers (ADR-002, and LIMITATIONS quotes those totals as evidence of scope), so the project's authoritative record now under-reports its own coverage by an entire package with no failure, no warning, and no marker — and a reviewer comparing STATUS.md across commits sees a 168-test regression that never happened.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
# real vitest output, generated in scratch with the repo's own vitest binary
mkdir -p $S/vt/test && cd $S/vt && ln -s /Users/r/Documents/ChatGPT/香港黑马/node_modules node_modules
printf 'export default { test: { environment: "node", include: ["test/**/*.test.ts"] } };\n' > vitest.config.ts  # (defineConfig in the real probe)
# test/sample.test.ts with 2 passing + 1 it.skip, then:
/Users/r/Documents/ChatGPT/香港黑马/node_modules/.bin/vitest run --config vitest.config.ts --root $S/vt > skip.out 2>&1; echo $?
# then apply generate-status.ts's exact regexes (lines 44-50) to skip.out

**Observed**

```
vitest exit with skipped test = 0
real vitest summary line (all pass): Tests  3 passed (3)
  generate-status.ts parses  -> {"vitestCounts":[3],"rootTests":0,"packageTests":3,"total":3}
real vitest summary line (1 skipped): Tests  2 passed | 1 skipped (3)
  generate-status.ts parses  -> {"vitestCounts":[],"rootTests":0,"packageTests":0,"total":0}
10 suites, 9 clean (3 each) + 1 with a skip (2 pass + 1 skip):
  truth      -> 29 passing tests across 10 suites
  STATUS.md  -> {"vitestCounts":[3,3,3,3,3,3,3,3,3],"rootTests":0,"packageTests":27,"total":27}
```

**Suggested fix**

Match the whole summary line (`/^\s+Tests\s+(.+?)\s+\((\d+)\)$/gmu`) and parse the `N passed`/`N skipped`/`N failed` segments out of group 1, reporting skipped and failed explicitly instead of discarding the suite. Additionally assert that the number of parsed suites equals the number of `test` steps in `scripts/check.ts` and refuse to write STATUS.md (or write `?`, as `formal_paths_checked` already does) when they disagree.

**Already disclosed?**

no

---

## 33. [MEDIUM] launcher-port-guard-is-body-based

`apps/desktop/launcher-template.zsh:174` · status: `NEW` · evidence: `probe`

> The launcher decides the port is free by whether curl printed a body, so a silent foreign listener is misdiagnosed as "the API process exited", and the dry-run plan reports start_then_open for a port a real run refuses

**Defect**

Occupancy is inferred from `STATUS_BODY="$(curl -s --max-time 2 http://127.0.0.1:$PORT/api/status || true)"`. Line 174-175 blocks with the accurate message `127.0.0.1:$PORT 已被其他程序占用` only when that body is *non-empty*. A foreign listener that answers with no body — a 204, a health endpoint, anything that closes without content — leaves `STATUS_BODY` empty, so the launcher concludes the port is free, spawns the API, and the API dies on EADDRINUSE. The user then gets `Continuum API 启动进程已退出` with remediation `查看日志末尾的 not_configured 或 failed_to_start 原因`, naming two causes that are not the cause, while the dedicated and correct message sits unreachable a few lines above. This is not hypothetical shape: tests/desktop-launcher.test.ts builds its own port guard as exactly `createServer((_request, response) => { response.writeHead(204).end(); })`. The same body-based inference also makes the documented diagnostic lie: the `CONTINUUM_LAUNCHER_DRY_RUN=1` plan is printed at line 150-156, *before* the occupancy check, so it reports `serverAlreadyRunning: false, plannedAction: "start_then_open"` for a port that a real launch refuses outright.

**Failure scenario**

Any other loopback service is already bound to the configured port (a dev server, a previously-orphaned tool, an IDE helper) and answers `/api/status` with an empty body. The operator double-clicks Continuum.app, is told the API process exited and to look for `not_configured` or `failed_to_start` in the log, finds neither (the log holds an EADDRINUSE stack), and has no pointer to the actual fix — changing `apiPort` or stopping the other program. Running the documented dry-run diagnostic to investigate reinforces the wrong conclusion by reporting that the plan is to start the server.

**Reproduction**

# a silent foreign owner, the exact shape the repo's own launcher test uses
node -e "require('node:http').createServer((_q,r)=>{r.writeHead(204).end()}).listen(18999,'127.0.0.1')" &
curl -s -o /dev/null -w 'status=%{http_code} bytes=%{size_download}\n' http://127.0.0.1:18999/api/status
export HOME="$SCR/lab/home"; EXE="$SCR/lab/out-plain/Continuum.app/Contents/MacOS/Continuum"
CONTINUUM_LAUNCHER_NO_DIALOG=1 CONTINUUM_LAUNCHER_NO_OPEN=1 /bin/zsh "$EXE" 2>&1 | head -1
tail -4 "$HOME/Library/Logs/Continuum/api.log"
# and, with a foreign owner that DOES return a body:
CONTINUUM_LAUNCHER_DRY_RUN=1 /bin/zsh "$EXE" | grep -E '"(port|serverAlreadyRunning|plannedAction)"'

**Observed**

```
--- curl sees ---
status=204 bytes=0
--- REAL run against a silent foreign port owner ---
{"outcome":"launcher_blocked","problem":"Continuum API 启动进程已退出","remediation":"查看日志末尾的 not_configured 或 failed_to_start 原因: .../home/Library/Logs/Continuum/api.log"}
--- what the log the message points at actually says ---
  port: 18999
}

Node.js v24.16.0          # an EADDRINUSE stack; neither not_configured nor failed_to_start

--- port 18999 owned by a foreign process, DRY RUN plan ---
  "port": 18999,
  "serverAlreadyRunning": false,
  "plannedAction": "start_then_open",
--- REAL run, same moment ---
{"outcome":"launcher_blocked","problem":"127.0.0.1:18999 已被其他程序占用","remediation":"修改 data/live/live-identity.json 的 apiPort，或先停止占用该端口的程序"}
```

**Suggested fix**

Decide occupancy by binding, not by response body: probe with `/usr/sbin/lsof -ti tcp:"$PORT" -sTCP:LISTEN` (which the launcher already trusts in `stop_server`) and treat any listener that does not answer with `$API_MARKER` as a foreign owner, blocking with the existing accurate message. Move that check above the `DRY_RUN` exit so the printed plan reflects what a real run would do, and add `portOwner`/`portOwnerIsContinuum` fields to the dry-run JSON. Update tests/desktop-launcher.test.ts so its 204 port guard asserts the foreign-owner refusal rather than `plannedAction: start_then_open`.

---

## 34. [MEDIUM] mcp-server-blank-line-kills-the-session

`apps/secret-broker/src/mcp-server.ts:186` · status: `NEW` · evidence: `probe`

> One blank or malformed stdin line permanently ends the Keychain-channel MCP session, while a 40 KB oversized line is handled gracefully

**Defect**

In the stdio loop, an oversized frame is reported and the loop `continue`s (line 177-180), but a `JSON.parse` failure reports `-32700 Parse error` and then `return`s out of the `for await` (lines 182-187), abandoning the stdin iterator and terminating the process. Every request that follows on the same session — already buffered or later — is silently never answered. `BoundedLineDecoder` emits a `{kind:'line', line:''}` result for an empty line, and `JSON.parse('')` throws, so a single stray newline is enough. The two branches are three lines apart in the same loop and disagree about whether a bad frame is fatal; the graceful one is clearly the intended contract.

**Failure scenario**

An MCP host or a shell wrapper writes a stray newline, a UTF-8 BOM, or one non-JSON line (a log line, a partial write, a keepalive) onto the server's stdin. The Keychain API channel dies for the rest of that host session: `tools/list` and `keychain_api_status` return nothing at all, the agent sees the tool disappear rather than fail, and the host has no error to surface. Demonstrated below: `{"id":1,"method":"ping"}` and `{"id":2,"method":"tools/list"}` are both valid and both go unanswered after a single blank line, whereas the same requests survive a 40,000-byte garbage line.

**Reproduction**

R=/Users/r/Documents/ChatGPT/香港黑马; SK=/private/tmp/claude-501/cbp
# C: blank line first
printf '\n{"jsonrpc":"2.0","id":1,"method":"ping"}\n' | node $R/apps/secret-broker/dist/src/mcp-server.js --socket $SK/b.sock
# D: valid, blank, valid
printf '{"jsonrpc":"2.0","id":1,"method":"ping"}\n\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' | node $R/apps/secret-broker/dist/src/mcp-server.js --socket $SK/b.sock
# E: 40 KB oversized line, then valid (contrast)
node -e 'process.stdout.write("x".repeat(40000)+"\n"+JSON.stringify({jsonrpc:"2.0",id:9,method:"ping"})+"\n")' | node $R/apps/secret-broker/dist/src/mcp-server.js --socket $SK/b.sock

**Observed**

```
=== C: a single BLANK LINE before a valid request ===
{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}
(end C)
=== D: valid request, blank line, valid request ===
{"jsonrpc":"2.0","id":1,"result":{}}
{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}
(end D)      <-- id=2 tools/list never answered; process exited
=== E: oversized line then a valid request (the too_large path, for contrast) ===
{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Request too large"}}
{"jsonrpc":"2.0","id":9,"result":{}}      <-- session survives
(end E)
```

**Suggested fix**

Change the `return` after the parse error to `continue`, matching the `too_large` branch immediately above, and do the same for the `Invalid Request` shape check on line 194. Skip zero-length frames in the decoder (or before `JSON.parse`) so a bare newline is not treated as a message at all. Add a test that feeds `\n` followed by a valid request and asserts the valid request is still answered.

**Already disclosed?**

no

---

## 35. [MEDIUM] raw-upstream-body-printed-by-reconcile

`packages/reconciliation/src/usage-reconciliation.ts:111` · status: `NEW` · evidence: `probe`

> Raw, unbounded, unreshaped upstream response body is embedded in the reconcile report and printed verbatim to stdout

**Defect**

`HttpMindsClient.getCognitionUsage` returns the `/cognition/usage` payload "unreshaped because the report layer owns interpretation" (http-client.ts:541-544). The report layer does not interpret it: `buildCognitionUsageReport` counts entries and then stores the whole thing as `platform.usageRaw: input.platformUsage` (line 111). `scripts/live-minds.ts:1022` then does `output({ outcome:'reconciled', report, … })`, and `output` is `console.log(JSON.stringify(payload, null, 2))`. So an arbitrary upstream 200 body — of any size, since `#requestJson` applies no response-size cap at all, unlike the Bazaar client which caps at 2 MiB — is written verbatim to the operator's terminal, shell scrollback, and any CI/log collector. The adapter's own error path is genuinely clean (verified: an upstream 500 whose body and headers carry a canary leaks nothing into the thrown Error, its stack, `util.inspect`, or any audit row), which makes this success-path passthrough the one hole in an otherwise tight boundary.

**Failure scenario**

The platform's usage endpoint reflects request context in its response (many gateways echo headers or the full request URL in debug/trace fields, and the transport's own comment at http-client.ts:84 already warns "Upstream bodies are untrusted and may reflect request headers"). The operator runs `live-minds.ts reconcile --workspace …` and the reflected `X-Api-Key` — or any other upstream-chosen content, including text crafted to look like a Continuum verdict — lands in plain text in their terminal and logs. Nothing bounds the size or the shape.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe11_usageraw.mjs   # stubbed fetch returns a usage body containing a canary

**Observed**

```
canary present in the reconcile stdout payload?  true
--- the printed platform block ---
{
  "usageEntryCount": 1,
  "usageRaw": {
    "data": [ { "day": "2026-08-10", "cognition": 0.42 } ],
    "echoedRequest": {
      "headers": { "authorization": "X-Api-Key: sk-live-CANARY-REFLECTED-BY-UPSTREAM" },
      "url": "https://api.build.hellominds.ai/v1/minds/11111111-1111-4111-8111-111111111111/cognition/usage?interval=day"
    },
    "debug": "internal trace: X-Api-Key: sk-live-CANARY-REFLECTED-BY-UPSTREAM"
  }
}
```

**Suggested fix**

Replace `usageRaw: unknown` with a projected, bounded shape: parse the payload against a schema that keeps only the fields reconciliation actually uses (entry count, per-day cognition numbers, timestamps), and expose `usageShapeUnrecognized: true` plus a sha256 of the raw body when it does not match — that preserves the drift signal without printing the body. Separately, give `HttpMindsClient.#requestJson` the same `maxResponseBytes` cap the Bazaar client already implements, so an unbounded 200 cannot be buffered or logged.

**Already disclosed?**

no — LIMITATIONS 20 claims the adapter and live CLI reduce upstream *errors* to fixed categories, numeric status and non-secret identifiers; it says nothing about success bodies, and this is a success-path passthrough

---

## 36. [MEDIUM] reachable-capabilities-untested

`packages/controller/src/policy.ts:64` · status: `NEW` · evidence: `probe`

> `AgencyDeskController.reachableCapabilities()` has no test in the repo: inverting one operator in `delegationRequiredFor` advertises a real-effect capability to an ungranted Mind and all 642 checks stay green

**Defect**

`delegationRequiredFor` (policy.ts:60-65) and `previewBaseVerdict` (policy.ts:212) exist, per their own comments, so preview surfaces "ask the policy instead of re-implementing the rule" — the drift that docs/LIMITATIONS.md #56 records as a past defect with three copies of one rule. Their sole consumer is `AgencyDeskController.reachableCapabilities()` (agency-desk.ts:140-181), which feeds three things: `planState().reachableCapabilityIds` (agency-desk.ts:205) → `deriveCapabilityGaps` → the `absent` vs `gated` distinction invariant 29 calls unfalsifiable, which `POST /agency/gaps/detect` writes into the append-only `agency_events` journal permanently; `compileContext()` (agency-desk.ts:304) → the ContextPackage a Mind seat receives at `GET /context`; and `mindVerdictPreview` inside it. Grepping every `*.test.ts` in the repo finds zero calls to `reachableCapabilities`, `previewBaseVerdict` or `delegationRequiredFor`. A mutation sweep over policy.ts found 6 of 10 candidate mutants survive the whole gate, including the one that inverts which principal kinds need a delegation grant.

**Failure scenario**

A refactor flips `principalKind !== 'human'` to `=== 'human'` in policy.ts:64 (or any equivalent slip in this preview path). `reachableCapabilities` then reports `export.continuity.brief` — a `local_effect` capability that writes a real file to disk — as reachable for a Mind seat holding no delegation grant at all, and reports the human owner as blocked. The desk and the Mind's ContextPackage advertise a capability the gate will refuse, and `POST /agency/gaps/detect` records permanently-wrong `gated`/`absent` gap records in an append-only journal. The full 642-check gate reports PASS.

**Reproduction**

In a scratch mirror of the repo (rsync of the tree with node_modules symlinked back), a probe test constructed a real store + ProposalGate + AgencyDeskController and called `desk.reachableCapabilities(WORKSPACE_ID, mindSeat, at)` for a Mind seat with no grants, first unmutated and then with policy.ts:64 changed from `principalKind !== 'human'` to `principalKind === 'human'`. Suites run in the mirror with `node <repo>/node_modules/vitest/vitest.mjs run --config vitest.config.ts` for packages/controller, apps/api and packages/agency. The repo itself was never edited.

**Observed**

```
unmutated:
  REACHABLE_FOR_UNGRANTED_MIND=["simulation.continue"]

after changing policy.ts:64  `!==` -> `===`:
  REACHABLE_FOR_UNGRANTED_MIND=["export.continuity.brief","simulation.continue"]
  packages/controller:  Test Files  13 passed (13)   Tests  169 passed (169)
  apps/api:             Test Files   4 passed (4)    Tests   30 passed (30)
  packages/agency:      Test Files   1 passed (1)    Tests   26 passed (26)

mutation sweep, packages/controller/src/policy.ts, 10/10 candidate mutants run against the controller suite:
  survived: 6  (line 38 `>=`->`>`; line 64 `!==`->`===`; line 64 `&&`->`||`;
                line 157 `!== null`->`=== null` x2; line 217 `=== null`->`!== null`)
```

**Suggested fix**

Add a behavioural test that drives `reachableCapabilities` for each principal kind: (a) a Mind with no grant sees only `simulation` capabilities; (b) the same Mind with an active in-scope grant additionally sees `export.continuity.brief`; (c) an exhausted or expired grant removes it again; (d) the human owner never needs a grant. The strongest form asserts the preview agrees with the gate — for every capability in the registry, `reachableCapabilities` includes it iff a real `compileActionRequest`/`decide` for that principal does not return FORBIDDEN. That single property test kills all six surviving mutants and is exactly the drift the two functions were extracted to prevent.

**Already disclosed?**

no

---

## 37. [MEDIUM] reopen-cost-crosses-busy-timeout

`packages/storage-sqlite/src/store.ts:1029` · status: `NEW` · evidence: `probe`

> Measured: full-replay open costs 1.13 ms per note capture; at ~4,400 note captures a second opener exceeds the 5 s SQLite busy timeout and is reported as LOCKED_BY_ANOTHER_PROCESS

**Defect**

Every `ContinuumSQLiteStore.open` re-reads every authority journal with unfiltered `.all()` and rebuilds every projection, and `open()` is called by the API on start, by the worker on start, by `journal-anchor:verify`, and by the desktop launcher. `store.open` passes `timeout: options.timeoutMs ?? 5_000` (store.ts:1047) as the SQLite busy timeout. docs/LIMITATIONS.md #44 registers the linear growth and states the practical knee "尚未测量到实际拐点" (never measured); #64 says the same of `listGateReceipts`, which has no filter or limit (store.ts:6075) and whose hottest caller is the `attention.effect-notice` rule (attention-rules.ts:181) — it loads and Zod-parses every gate receipt in the workspace on every worker sweep, then filters by a time window. I measured both. Open cost is strictly linear at ~0.28 ms per authority event, which puts the crossover with the store's own 5 s busy timeout at roughly 4,400 note captures (~17,600 events, ~60 MB) — reachable by one user, and reachable far sooner through `colophon_seal_verifications`, whose rows are whole Bundles (LIMITATIONS #117 caps a core Bundle at 4 MiB) and which the same open-time loop re-parses and re-digests in full (store.ts:3150-3172).

**Failure scenario**

The owner's database reaches ~4,400 notes. `Continuum.app` starts the API (4.5–5 s open). The worker is started, or `pnpm journal-anchor:verify` is run, while the API holds the write transaction: the second opener hits the 5 s busy timeout and reports `LOCKED_BY_ANOTHER_PROCESS` — which the launcher surfaces as a startup failure — even though nothing is wrong. Separately, at ~2,000 receipts an attention sweep already takes 260 ms of the worker's 1,000 ms minimum interval, so at ~8,000 receipts the resident worker is saturated by its own bookkeeping. Neither degradation produces an error the tests can see, because every package suite runs against `:memory:` databases with a handful of rows.

**Reproduction**

Two probe tests in the scratch mirror (deleted afterwards; repo untouched), run with `node <repo>/node_modules/vitest/vitest.mjs run --config vitest.config.ts test/zz-reopen-probe.test.ts` and `… test/zz-growth-probe.test.ts`. The first drives real `memory.note.capture` proposals through the real `ProposalGate` against a real file-backed database in the mirror's .agent-tmp, closing and reopening at each checkpoint and timing `ContinuumSQLiteStore.open`. The second does the same against `:memory:` and times `store.listGateReceipts(ws)` and `AttentionDeskController.sweep(ws, now)`.

**Observed**

```
REOPEN
  notes=100  events=400   dbBytes=1880064   open=113ms  integrity=verified
  notes=500  events=2000  dbBytes=7188480   open=541ms  integrity=verified
  notes=1000 events=4000  dbBytes=13852672  open=1079ms integrity=verified
  notes=2000 events=8000  dbBytes=27242496  open=2173ms integrity=verified
  notes=4000 events=16000 dbBytes=53948416  open=4524ms integrity=verified

GROWTH
  receipts=50   listGateReceipts=5.5ms   attentionSweep=25.8ms
  receipts=207  listGateReceipts=18.6ms  attentionSweep=26.8ms
  receipts=507  listGateReceipts=50.9ms  attentionSweep=69.3ms
  receipts=1007 listGateReceipts=89.5ms  attentionSweep=129.1ms
  receipts=2007 listGateReceipts=178.2ms attentionSweep=259.6ms
```

**Suggested fix**

Nothing here needs a redesign yet, but two cheap changes buy the headroom: (1) give `listGateReceipts` the `since`/`limit` the only two hot callers actually want — `attention-rules.ts:181` immediately discards everything outside `withinNotifyWindow`, and `apps/api/src/server.ts:967` serves a UI list — which removes the per-sweep whole-table Zod parse; the same applies to `listImpactEdges` (server.ts:1031) and `listActionEvents` (agency-desk.ts:232). (2) Record the measured curve and the ~4,400-note / 5 s crossover in LIMITATIONS #44 and #64 in place of "never measured", and either raise `timeoutMs` for the launcher/verify paths or make the open-time replay incremental from the last verified checkpoint. The `colophon_seal_verifications` re-parse deserves its own note: those rows are megabytes, so its knee is orders of magnitude closer than the note-capture curve suggests.

**Already disclosed?**

partial — LIMITATIONS #44 and #64 disclose the unbounded shape and explicitly state it was never measured; the numbers, the linearity, and the crossover with the store's own 5 s busy timeout are new

---

## 38. [MEDIUM] seal-assurance-axes-render-nothing

`apps/web/index.html:1408` · status: `NEW` · evidence: `probe`

> The Seal laboratory's four assurance-axis verdicts render into a data-result attribute that matches no CSS rule for those elements, so NOT_PROVEN is pixel-identical to PASS — and the Evidence axis fails open on a FAILed bundle

**Defect**

`renderColophonSealReport` computes four verdicts — `evidenceAxisResult` (1393), `nonEquivocationAxisResult` (1394), and inline ternaries for defect assurance and trust independence (1410-1411) — and emits each as `<div class="seal-check" data-result="..."><b>…</b><span>…</span></div>`. The only stylesheet rules that mention `data-result` are `.seal-check[data-result="PASS"] i` and `.seal-check[data-result="FAIL"] i` (lines 319-320); both require an `<i>` descendant, which only the *per-check* rows (line 1415) have. The four axis chips have no `<i>`, so their computed styles are identical whatever the verdict, and `data-*` is not exposed to assistive technology either. Separately, `evidenceAxisResult = report.evidence_level ? "PASS" : "NOT_PROVEN"` is fail-open: it treats any non-null level as PASS with no reference to `overall_result`, unlike the other three axes, which fail closed. The trust-independence ternary is fail-open in the same way (anything that does not start with "T0" is PASS, so a future T1 "open spec + open verifier" program would render PASS). tests/web-accessibility.test.ts asserts `/const evidenceAxisResult/` and `/const nonEquivocationAxisResult/` — it checks that the source text exists, not that the verdict reaches the screen, which is why the 642-check suite stays green.

**Failure scenario**

An operator verifies a Seal bundle whose audience binding or challenge nonce does not match — i.e. a bundle replayed at them from a different verification context. The API honestly returns `overall_result: "FAIL"` with `evidence_level: "A1_unilateral_attested"`. The page renders a red FAIL badge, but directly beneath it the Evidence axis chip is tagged PASS, and the Non-equivocation (N0) and Trust-independence (T0) chips — which are tagged NOT_PROVEN — are drawn in exactly the same colour, weight and background as the two PASS chips. The A/N/D/T ladder that LIMITATIONS #122 insists must not be merged is therefore presented to the operator as four indistinguishable rows, with the one axis that did not fail closed labelled PASS on a bundle that failed verification.

**Reproduction**

# 1. real API response for a bundle verified against the wrong nonce
node $SCR/sealbad.mjs   # POST /api/workspaces/<ws>/colophon/seals/verify with expectedNonce='nonce-ATTACKER-SUPPLIED'
# 2. hand that exact report to the page's own renderer and read back the DOM + computed styles
#    (browser at http://127.0.0.1:18787/)
renderColophonSealReport(<that report>);
[...document.querySelectorAll('#colophon-seal-report .seal-check')].slice(0,4)
  .map(n => ({label:n.querySelector('b').textContent, dataResult:n.getAttribute('data-result'),
              hasI:!!n.querySelector('i'), color:getComputedStyle(n).color, bg:getComputedStyle(n).backgroundColor}));

**Observed**

```
--- WRONG NONCE (replay to a different challenge) HTTP 200
{"overall_result":"FAIL","evidence_level":"A1_unilateral_attested","achieved_assurance":"A1_unilateral_attested","required_assurance":"A0_observed","statement":"Selected cryptographic checks did not all pass within the experimental profile."}

--- rendered by the page ---
{
 "verdictBadge": "FAIL",
 "verdictClass": "seal-verdict fail",
 "axisChips": [
  {"label":"Evidence axis · A1_unilateral_attested","dataResult":"PASS"},
  {"label":"Non-equivocation axis · N0_operator_only","dataResult":"NOT_PROVEN"},
  {"label":"Defect assurance axis · D2_naive_oracles_property_testing_fuzzing","dataResult":"PASS"},
  {"label":"Trust independence axis · T0_official_binary_only","dataResult":"NOT_PROVEN"}
 ]
}

--- computed styles / stylesheet reality ---
"axisResults":            ["PASS","NOT_PROVEN","PASS","NOT_PROVEN"]
"axisHasItalicChild":     [false,false,false,false]
"axisBoxStyles":          all four identical -> {bg:"rgb(24, 23, 19)", color:"rgb(241, 234, 223)", border:"rgb(241, 234, 223)"}
"axisLabelStyles":        all four identical -> {color:"rgb(241, 234, 223)", fontWeight:"800"}
"dataResultRules":        [".seal-check[data-result=\"PASS\"] i", ".seal-check[data-result=\"FAIL\"] i"]
```

**Suggested fix**

Render the axis verdict as visible text inside the chip the same way the per-check rows do (`<b>… · <i>${result}</i></b>`) so the existing `[data-result] i` rules apply, or add rules that style `.seal-check[data-result=...]` itself (border/left-bar/background) and give the chip an `aria-label` carrying the verdict. Make the evidence axis fail closed: `report.overall_result !== 'FAIL' && report.evidence_level ? 'PASS' : 'NOT_PROVEN'`, and make trust independence an explicit allow-list (`T2`/`T3` -> PASS, `T1` -> PARTIAL, otherwise NOT_PROVEN) rather than `!startsWith('T0')`. Replace the source-text assertions in tests/web-accessibility.test.ts with a rendering assertion that a NOT_PROVEN axis and a PASS axis produce different computed styles.

---

## 39. [MEDIUM] secret-broker-four-silent-connections-wedge-the-channel

`apps/secret-broker/native/SecretBroker.swift:861` · status: `NEW` · evidence: `probe`

> Four connections that send zero bytes make the secret broker permanently unavailable to every caller; there is no read deadline on accepted sockets

**Defect**

`runServer` accepts a client, then calls `concurrency.wait()` on a semaphore of 4 **in the accept loop itself**, before dispatching. Each dispatched worker calls `readLine(client)`, a blocking one-byte-at-a-time `Darwin.read` with no `SO_RCVTIMEO` and no deadline — `requestTimeout` (20 s) is applied only to the outbound URLSession, never to the client socket. So any four connections that connect and never write hold all four slots forever, the accept loop blocks on `concurrency.wait()`, and every subsequent caller is accepted-but-never-read: no response, no error, no rate-limit rejection, no log line. The same wedge is reachable without malice by four concurrent `channel.call`s against a slow or unreachable upstream, each of which legitimately holds a slot for up to 21 s.

**Failure scenario**

Any process running as the same user (including a wedged or paused MCP client) opens four sockets to ~/Library/Application Support/ContinuumSecretBroker/run/broker.sock and sends nothing. The Keychain API channel is then dead for every agent and for `scripts/verify-secret-broker.ts` (whose MCP and CLI probes would time out and report MCP_PROBE_FAILED / COMPATIBILITY_CLI_PROBE_FAILED, i.e. an install that is actually fine gets diagnosed as broken). The client's `callBroker` retry helps only for BROKER_UNAVAILABLE (connect failure); here the connect succeeds, so the agent simply sees `BROKER_TIMEOUT` after 15 s with no indication of the cause. Nothing recovers on its own — launchd sees a healthy process — until the holder closes or the broker is restarted.

**Reproduction**

# a SECOND instance of the repo-built binary on a scratch socket; only malformed
# (pre-Keychain) requests were ever sent, so no Keychain item was read (audit log below)
/Users/r/Documents/ChatGPT/香港黑马/apps/secret-broker/dist/native/continuum-secret-broker --socket /private/tmp/claude-501/cbp/b.sock &
# open 4 unix sockets, write ZERO bytes, then send one well-formed-shaped request
node probe-broker2.mjs /private/tmp/claude-501/cbp/b.sock persist
# and, through the real MCP client:
node wedge-and-call.mjs /private/tmp/claude-501/cbp/b.sock /Users/r/Documents/ChatGPT/香港黑马/apps/secret-broker/dist/src/mcp-server.js

**Observed**

```
held 4 idle connections (zero bytes sent)
t≈2s after wedge -> {"ms":3004,"result":"NO_RESPONSE_TIMEOUT"}
t≈10s after wedge -> {"ms":3005,"result":"NO_RESPONSE_TIMEOUT"}
t≈20s after wedge -> {"ms":3002,"result":"NO_RESPONSE_TIMEOUT"}
t≈30s after wedge -> {"ms":3002,"result":"NO_RESPONSE_TIMEOUT"}
after releasing idle connections -> {"ms":4,"result":"RESPONDED","errorCode":"INVALID_REQUEST"}

(agent-visible symptom through the real MCP server)
held 4 idle connections (zero bytes sent)
agent-visible result after 15046 ms:
{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{\"outcome\":\"failed\",\"errorCode\":\"BROKER_TIMEOUT\",\"keychainAccessed\":false,\"keyExposed\":false}"}],"isError":true}}

(scratch broker audit log during the wedge: 0 lines — nothing was processed, no Keychain touched;
 across all 42 probe requests: 42 x "keychainAccessed":false)
```

**Suggested fix**

Set a receive timeout on every accepted descriptor (`setsockopt(SO_RCVTIMEO)`) so a silent client is dropped, and read the request inside the dispatched worker with a wall-clock deadline. Move `concurrency.wait()` out of the accept loop: accept unconditionally and either dispatch or immediately answer `blocked: SERVER_BUSY` and close, so an exhausted slot budget produces a receipt instead of an invisible queue. Read the line in buffered chunks rather than one `read()` syscall per byte.

**Already disclosed?**

partially — LIMITATION 82 disclaims resistance to a malicious same-user program, but says nothing about availability, and the accidental four-slow-upstream-calls path is not covered anywhere

---

## 40. [MEDIUM] verifier-throws-instead-of-report

`packages/colophon-seal/src/verifier.ts:165` · status: `NEW` · evidence: `probe`

> `verifySealBundle` throws a raw Zod error instead of returning a FAIL report when the supplied non-equivocation input contains ~145+ failing receipts (the report's `checks` array is capped at 160)

**Defect**

`verifier.ts:781-788` pushes one `hard()` check per non-equivocation failure, and `assessNonEquivocation` emits one failure per bad receipt with no cap; `NonEquivocationVerificationInputSchema` allows up to `MAX_BUNDLE_OBJECTS = 512` receipts. `VerifierReportSchema.checks` is `z.array(VerifierCheckSchema).max(160)` (schemas.ts:851), and `report()` calls `VerifierReportSchema.parse(...)` (verifier.ts:165) *outside* any try/catch. With roughly 15 baseline checks, ~145 failing receipts push the array past 160 and the parse throws out of `verifySealBundle`. This breaks the function's contract — spec §13.2 requires the verifier to emit per-item results with statuses drawn from PASS/FAIL/PARTIAL/STALE/NOT_PROVEN — and it is reachable from an untrusted caller: `apps/api/src/server.ts:1074-1083` (`POST /colophon/seals/verify`) passes `parsed.nonEquivocationInput` (declared `z.unknown().optional()`, so unvalidated) straight into `verifySealBundle` with no surrounding try/catch, so the throw escapes into the generic HTTP error path instead of producing a report. The CLI catches it at top level and exits 1 with `colophon_verification_failed_closed`, losing every per-check result. It fails closed, but the caller cannot distinguish 'this Seal is invalid' from 'the verifier crashed'.

**Failure scenario**

A Seal presenter sends `POST /colophon/seals/verify` with a valid bundle and a `nonEquivocationInput` containing 200 receipts that each fail one binding check (trivially produced by cloning one receipt and renaming `receipt_id`). Instead of a 200 with a FAIL report enumerating 200 `CSE-NEQ-001` failures, `verifySealBundle` throws `[{"origin":"array","code":"too_big","maximum":160,"path":["checks"],"message":"Too big: expected array to have <=160 items"}]` out of the handler. The same input through `ColophonSealController.prepareImport` → `createStoredSealVerification` throws before any report exists. A relying party running the CLI sees only exit code 1 and a generic 'failed closed' string, with no indication which checks passed.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p13_checks_overflow.ts

**Observed**

```
10 receipts -> FAIL, checks=31
100 receipts -> FAIL, checks=121
160 receipts -> THREW: [   {     "origin": "array",     "code": "too_big",     "maximum": 160,     "inclusive": true,     "path": [       "checks"     ],     "message": "Too big: expected array to have <=160 items"   } ]
200 receipts -> THREW: [ ... same ... ]
400 receipts -> THREW: [ ... same ... ]
```

**Suggested fix**

Coalesce non-equivocation failures the way `directSignatureFailures` and `receiptFailures` already are — one `hard('non_equivocation_runtime_invariant', failures.map(f => f.detail).join('; '), 'CSE-NEQ-001', firstCode)` check with `boundedDetail` truncation plus a count — instead of one check per failure. Independently, cap the pushed checks at the schema bound and append a single `checks_truncated` entry, and wrap the terminal `VerifierReportSchema.parse` in `report()` so any schema breach still yields a minimal FAIL report rather than an exception.

**Already disclosed?**

no

---

## 41. [MEDIUM] verify-secret-broker-crashes-instead-of-reporting

`scripts/verify-secret-broker.ts:153` · status: `NEW` · evidence: `probe`

> `pnpm secret-broker:verify` throws ENOENT and prints no receipt at all when the broker is not installed — discarding every problem it had already found

**Defect**

Every other file read in this verifier is wrapped in try/catch and converted into a named entry in `problems` (`PATH_MISSING:…`, `LOG_UNAVAILABLE:…`, `CODEX_CONFIG_UNAVAILABLE`, …). Line 153, `const plistText = readFileSync(launchAgent, 'utf8')`, is not. When `~/Library/LaunchAgents/com.continuum.secret-broker.plist` is absent, the script dies with an unhandled ENOENT before reaching the `console.log(JSON.stringify({outcome, problems, …}))` at line 421 — so the thirteen `PATH_MISSING` entries, `CLIENT_DIRECTORY_UNAVAILABLE`, both `SIGNATURE_INVALID` entries and `KEYCHAIN_ITEM_MISSING` that were already collected are thrown away, and every check after line 153 (MCP probe, CLI probe, audit-log append, socket mode, ACL preflight assertions, MCP registration) never runs.

**Failure scenario**

An operator runs `pnpm secret-broker:verify` on a machine where the broker was never installed, or where the LaunchAgent plist was removed or renamed — exactly the situation the verifier exists to diagnose. Instead of the structured problem list that would tell them what to install, they get a Node stack trace naming one missing plist. The diagnostic value of the whole script is lost precisely in the uninstalled/partially-installed case, and LIMITATION 88 records that this entry point has not been run this round, so the gap has gone unobserved.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
mkdir -p $S/fakehome/Library/Keychains $S/fakehome/Library/LaunchAgents
printf 'not-a-keychain' > $S/fakehome/Library/Keychains/login.keychain-db
cd /Users/r/Documents/ChatGPT/香港黑马 && HOME=$S/fakehome node scripts/verify-secret-broker.ts
# (HOME redirect only; the real ~/Library and the real Keychain were never read)

**Observed**

```
exit=1
--- stdout (the structured receipt an operator relies on) ---
            <-- completely empty; no {"outcome":"failed","problems":[...]} ever printed
--- stderr ---
node:fs:441
    return binding.readFileUtf8(path, stringToFlags(options.flag));
                   ^

Error: ENOENT: no such file or directory, open '.../fakehome/Library/LaunchAgents/com.continuum.secret-broker.plist'
    at readFileSync (node:fs:441:20)
    at file:///.../scripts/verify-secret-broker.ts:153:19
  errno: -2, code: 'ENOENT', syscall: 'open'
```

**Suggested fix**

Wrap the plist read in the same try/catch pattern used elsewhere and push `LAUNCH_AGENT_UNAVAILABLE` on failure. Better, restructure so the receipt is emitted from a `finally` (or a top-level `try { … } finally { printReceipt() }`) so no unexpected throw anywhere in the script can suppress the problem list; and drop the hardcoded `shellCompatibilityVerified: true` / `providersVerified: ['minds']` fields, which claim verification even when the corresponding checks pushed problems.

**Already disclosed?**

no

---

## 42. [MEDIUM] worker-crashes-and-calls-contention-an-integrity-issue

`apps/worker/src/main.ts:139` · status: `NEW` · evidence: `probe`

> Worker dies with an unhandled stack trace and reports write-lock contention as "integrity issue(s)" — the one message that points an owner at restore-from-backup

**Defect**

`startWorker` accepts only `status.mode === 'READ_WRITE'` and otherwise throws `refusing to run: the store opened ${mode} with ${issues.length} integrity issue(s)`. `LOCKED_BY_ANOTHER_PROCESS` is not an integrity state — the store goes out of its way to say so, setting the issue text "another process holds the write lock on this database; Continuum is not reporting damage — close the other Continuum (API, desktop app, worker, or CLI) and reopen" (store.ts:1083-1094), a distinction the repo landed deliberately (commit 00cdc29, "A busy database is not a damaged one"). The worker discards that text, relabels contention as an integrity issue, and — because `main()` has no try/catch — the throw escapes as an unhandled Node exception: a raw stack trace with the repository path, exit 1, and none of the structured `{"outcome":"worker_not_configured",...}` receipt (exit 2) that every other failure in this file produces. The existing regression test `refuses to run against a store that did not open READ_WRITE` only exercises a genuinely corrupt store and swallows the throw with `expect(...).toThrow(/refusing to run/u)`, so neither the mislabel nor the crash is visible to the suite.

**Failure scenario**

The owner has the desk/API open (the coexistence LIMITATION 1 explicitly permits) and a write transaction outlives the 5 s busy timeout — a large projection rebuild, a slow disk, a paused process. Starting `pnpm worker:start` then prints a Node stack trace ending in "the store opened LOCKED_BY_ANOTHER_PROCESS with 1 integrity issue(s)". An owner who has been trained by the launcher and DEMO that integrity problems mean "restore the database and anchor as a pair from a registered backup" is being told, by a healthy system, to restore over healthy data — a data-loss path — when the correct action is to close the other process.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
# hold a write lock from another process (BEGIN IMMEDIATE, held 25 s)
node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1],{timeout:30000});d.exec('BEGIN IMMEDIATE');d.exec('CREATE TABLE IF NOT EXISTS _probe (x INTEGER)');setTimeout(()=>{},25000);" $S/p1/db/continuum.sqlite &
sleep 2
CONTINUUM_DB_PATH=$S/p1/db/continuum.sqlite CONTINUUM_JOURNAL_ANCHOR_PATH=$S/p1/anchor/anchor.sqlite \
CONTINUUM_WORKSPACE_ID=wsp_00000000-0000-4000-8000-000000000001 \
CONTINUUM_OPERATOR_USER_ID=usr_00000000-0000-4000-8000-000000000002 \
CONTINUUM_WORKER_INTERVAL_MS=1000 CONTINUUM_WORKER_MAX_PASSES=1 \
  node /Users/r/Documents/ChatGPT/香港黑马/apps/worker/dist/src/bin.js; echo EXIT=$?

**Observed**

```
file:///Users/r/Documents/ChatGPT/%E9%A6%99%E6%B8%AF%E9%BB%91%E9%A9%AC/apps/worker/dist/src/main.js:98
        throw new Error(`refusing to run: the store opened ${status.mode} with ${String(status.issues.length)} integrity issue(s)`);
              ^

Error: refusing to run: the store opened LOCKED_BY_ANOTHER_PROCESS with 1 integrity issue(s)
    at startWorker (file:///.../apps/worker/dist/src/main.js:98:15)
    at main (file:///.../apps/worker/dist/src/main.js:166:20)
    at file:///.../apps/worker/dist/src/bin.js:7:1

Node.js v24.16.0
EXIT=1
```

**Suggested fix**

Branch on the mode: for `LOCKED_BY_ANOTHER_PROCESS` exit through the same `fail()` path (structured JSON, exit 2) carrying `status.issues[0]` verbatim, which already tells the owner to close the other Continuum and explicitly says it is not reporting damage. Wrap `main()` in a try/catch so no store mode can produce a raw stack trace, and reserve the word "integrity" for `READ_ONLY_INTEGRITY_FAILURE`. Add a regression test that opens a busy database and asserts the structured receipt, not a throw.

**Already disclosed?**

no

---

## 43. [LOW] A2

`apps/api/src/server.ts:1006` · status: `CONFIRMED` · evidence: `verified`

> CONFIRMED as stated, and it is three call sites rather than one. Any request whose workspace-id or colophon-project path segment contains a malformed percent-escape (`%`, `%zz`, `%E0%A4%A`, `%FF`) mak

**Defect**

CONFIRMED as stated, and it is three call sites rather than one. Any request whose workspace-id or colophon-project path segment contains a malformed percent-escape (`%`, `%zz`, `%E0%A4%A`, `%FF`) makes decodeURIComponent throw URIError at apps/api/src/server.ts:1006, 1026 or 1048; URIError is neither HttpError nor ZodError, so it reaches the terminal handler and a purely client-side malformed request-target is reported as HTTP 500 — the status this file otherwise reserves for policy-invariant failures. No data effect; the cost is a false invariant-failure signal (and, in the current source, a spurious errorId).

**Observed**

```
`a2-a6-paths.mjs` against apps/api/dist/src/server.js, raw request lines so no client library normalises them:
  /api/workspaces/%                                        -> 500  { "error": "URI malformed" }
  /api/workspaces/%zz                                      -> 500  { "error": "URI malformed" }
  /api/workspaces/%E0%A4%A                                 -> 500  { "error": "URI malformed" }
  /api/workspaces/%FF/memories                             -> 500  { "error": "URI malformed" }
  /api/workspaces/wsp_...0001/colophon/%                   -> 500  { "error": "URI malformed" }
  /api/workspaces/wsp_...0001/colophon/%/seals             -> 500  { "error": "URI malformed" }
  /api/workspaces/wsp_bogus                                -> 400  invalid_request (control: a bad-but-decodable id is correctly 400)
  decodeURIComponent("%") throws: URIError - URI malformed
Still present in the current source (md5 17d40c5ec09bd256548d5f0c97e1d8ce), `current-probe.mjs`, with the underlying throw captured by a scratch-only console.error patch:
  URIError: URI malformed
    at decodeURIComponent (<anonymous>)
    at handle (.../current/server.js:683:7)
    at route (.../current/server.js:2062:28)
  /api/workspaces/%    -> 500  { "error": "internal_error", "errorId": "err_4597ba87-f92a-408d-9132-9c0be0a0085e" }
Three unguarded call sites in the current file: 1006 (workspace id), 1026 (colophon seal project id), 1048 (colophon project id). URIError is neither HttpError nor ZodError, so it falls to the terminal 500 branch — the same status this file reserves for 'Colophon policy invariant failed' and 'Colophon Seal policy invariant failed'.
```

**Suggested fix**

Add one helper and use it at all three sites: `const decodePathSegment = (raw: string): string => { try { return decodeURIComponent(raw); } catch { throw new HttpError(400, 'path segment is not valid percent-encoding'); } };` then replace `decodeURIComponent(workspaceMatch[1] ?? '')` (1006), `decodeURIComponent(colophonSealMatch[1] ?? '')` (1026) and `decodeURIComponent(colophonProjectMatch[1] ?? '')` (1048). Add a test asserting GET /api/workspaces/% returns 400, not 500.

---

## 44. [LOW] A4

`apps/api/src/server.ts:2444` · status: `PARTIAL` · evidence: `verified`

> The configuration facts are exactly as claimed — maxConnections is unset and requestTimeout is Node's 300 s default, so one client can hold a socket for five minutes by under-sending its declared body

**Defect**

The configuration facts are exactly as claimed — maxConnections is unset and requestTimeout is Node's 300 s default, so one client can hold a socket for five minutes by under-sending its declared body. The claimed impact is not supported: at 5,113 concurrent half-sent bodies (the ceiling a single loopback client could reach before exhausting its own ephemeral ports) GET /api/status still answered 200 in 5 ms, and 4,000 sockets declaring 1 MiB each cost roughly 60 MB server-side with a 13 ms response. I could not make the desk unresponsive at any reachable quantity. Reachability is also narrow: the listener is loopback-only, a cross-origin page is refused on Origin, and browsers cannot stream a request body over plain HTTP/1.1 — so the attacker must already be a local process, which docs/LIMITATIONS.md #96 explicitly places inside the trust boundary.

**Observed**

```
Settings confirmed exactly (`a4-sockets.mjs`, reading the live server object; grep confirms neither maxConnections nor requestTimeout is set anywhere in server.ts):
  server.maxConnections   : undefined
  server.requestTimeout   : 300000 ms
  server.headersTimeout   : 60000 ms
  server.keepAliveTimeout : 5000 ms
  server.maxRequestsPerSocket: 0
Impact measured by holding sockets that announce `Content-Length: 4096` and send 1 byte, then timing a normal GET:
  baseline (0 held sockets): GET /api/status -> 200 in 52 ms
  50   half-sent bodies held: 200 in 5 ms
  200  half-sent bodies held: 200 in 5 ms
  500  half-sent bodies held: 200 in 3 ms
  1000 half-sent bodies held: 200 in 6 ms
  2000 half-sent bodies held: 200 in 1 ms
  5000 half-sent bodies held: 200 in 4 ms
  5113 half-sent bodies held: 200 in 5 ms
  (could not reach 15000; client-side fd/backlog limit hit at 5113)
`a4-mem.mjs` with 4000 sockets announcing `Content-Length: 1048576`:
  held=4000  GET /api/status -> 200 in 13 ms
  rss  109.8 MB -> 237.4 MB (both ends of every socket live in this one process, so server-side cost is roughly half)
The ceiling was my own client's ephemeral ports, not any server limit, and latency never degraded.
```

**Suggested fix**

Cheap hardening rather than a fix: after `createServer`, set `server.maxConnections = 256;` and `server.requestTimeout = 15_000;` (a legitimate local body is at most 1 MiB over loopback, so 15 s is generous) and `server.headersTimeout = 5_000;`. Do not treat this as closing an exploit — record it as a bound on an unbounded resource, and keep the LIMITATIONS #96 disclosure that local processes are inside the trust boundary.

---

## 45. [LOW] C3

`packages/contracts/src/primitives.ts:66` · status: `CONFIRMED` · evidence: `verified`

> CONFIRMED as a bypassable validation invariant, but NOT as an authority defect. CanonicalTimestampSchema (packages/contracts/src/primitives.ts:66) accepts ISO-8601 extended years, and every ordering r

**Defect**

CONFIRMED as a bypassable validation invariant, but NOT as an authority defect. CanonicalTimestampSchema (packages/contracts/src/primitives.ts:66) accepts ISO-8601 extended years, and every ordering rule in the repo compares timestamps as strings. '+' (0x2B) and '-' (0x2D) both sort below every digit, so an extended-year value always sorts BEFORE any real 4-digit-year timestamp regardless of its true instant. The reachable consequence: a caller of POST /api/workspaces/:ws/agency/declare can declare a DelegationGrant with createdAt '+275760-09-13T00:00:00.000Z' and expiresAt '2026-12-31T23:59:59.999Z'; DelegationGrantSchema's `expiresAt <= createdAt` refine (agency.ts:412) passes because the comparison is lexicographic, and resolveDelegation then returns GRANTED. So the guard that exists to reject expired-at-birth grants fails OPEN. It does NOT expand authority: the grant's live window is still governed by expiresAt, which is a normal date, and every runtime expiry comparison fails CLOSED on extended years (they sort below `now`, so such a grant reads as already expired — attempts at a longer life are impossible this way). The mirror defect is also confirmed: a legitimately far-future expiry (year 275760, the only representable 'far future' since Date maxes there) is wrongly rejected. Note '+002026-...' is rejected, so a normal date cannot be disguised with a '+' prefix. Real harm is record honesty: the false createdAt lands permanently on an append-only authority record (invariant 21 forbids in-place correction), behind an operator confirmation of the exact rendered record.

**Observed**

```
Probe c3.mjs (schema) and c3b.mjs (end-to-end through the real resolver in packages/agency/dist):

  CanonicalTimestampSchema '2026-08-10T00:00:00.000Z' -> ACCEPTED
  CanonicalTimestampSchema '+275760-09-13T00:00:00.000Z' -> ACCEPTED
  CanonicalTimestampSchema '-271821-04-20T00:00:00.000Z' -> ACCEPTED
  CanonicalTimestampSchema '+010000-01-01T00:00:00.000Z' -> ACCEPTED
  CanonicalTimestampSchema '+002026-08-10T00:00:00.000Z' -> rejected

lexicographic vs temporal:
  '+275760-09-13T00:00:00.000Z' < '2026-08-10T00:00:00.000Z' lexicographic=true  temporal=false  AGREE=false
  '-271821-04-20T00:00:00.000Z' < '+275760-09-13T00:00:00.000Z' lexicographic=false temporal=true  AGREE=false

EXPIRED-AT-BIRTH: created year 275760, expires 2026-12-31
    schema: ACCEPTED
    resolveDelegation@2026-08-10T00:00:00.000Z: GRANTED (grant dlg_00000000-... admits note.a)
    temporal truth: createdAt(275760) >= expiresAt(2026)
EXPIRED-AT-BIRTH: created year 10000, expires 2026-12-31
    schema: ACCEPTED
    resolveDelegation@2026-08-10T00:00:00.000Z: GRANTED
legit far future: created 2026, expires year 275760
    schema: rejected: a grant must expire strictly after creation
sanity control: created 2027, expires 2026 (both normal)
    schema: rejected: a grant must expire strictly after creation

Reachability: apps/api/src/server.ts:1974 AgencyDeclarationBodySchema takes a caller-supplied `record` (AgencyRecordSchema, which includes DelegationGrantSchema); ProposalGate.compileAgencyDeclaration (proposal-gate.ts:858-890) stores request.record verbatim and never overrides createdAt with server time. `grep -rn createdAt packages/agency/src/*.ts` returns no hits — nothing reads grant.createdAt for a decision.
```

**Suggested fix**

Tighten CanonicalTimestampSchema to the 4-digit-year form the rest of the system assumes, so that lexicographic order is guaranteed to equal temporal order: add `.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u)` before the existing round-trip .refine(). This is a one-line change that makes every existing string comparison in contracts, controller, agency and attention-desk correct by construction, and it costs nothing real — no product timestamp needs year <1 or >9999. Separately, have the API stamp server time onto caller-supplied agency records' createdAt (or reject a createdAt that is not within a small window of `at` in compileAgencyDeclaration), since today the client fully controls a field that is permanently recorded and never corrigible.

---

## 46. [LOW] CAPABILITY-CONTRACT-ADVERTISES-UNREACHABLE-PARAMS

`packages/controller/src/capabilities.ts:613` · status: `NEW` · evidence: `claude-direct`

> agency.repair.propose advertises maxNodes/maxDepth in its input contract, but no caller can supply them

**Defect**

The registry (and its projection docs/CAPABILITIES.md) declares the input contract as '{ correctedRef, correctionSummary, maxNodes?, maxDepth? }'. No API route passes either parameter; the only consumers of the optional fields are buildRepairProposal's own defaults. The documented surface is wider than the reachable one.

**Failure scenario**

A reader of the capability manifest — human or Mind seat, which share one catalogue — believes traversal bounds are tunable per request and plans around it. They are not.

**Reproduction**

rg -n 'maxNodes|maxDepth' across non-dist sources: only agency-desk.ts, impact-graph.ts, capabilities.ts and CAPABILITIES.md; no API route.

**Observed**

```
./docs/CAPABILITIES.md:342  输入合同：... { correctedRef, correctionSummary, maxNodes?, maxDepth? }
./packages/controller/src/capabilities.ts:613  same
(no apps/api route references either name)
```

**Suggested fix**

Either expose the two bounds through the repair route with validated ranges, or remove them from the declared input contract and regenerate docs/CAPABILITIES.md.

**Already disclosed?**

no

---

## 47. [LOW] K3

`packages/controller/src/action-adapters.ts:192` · status: `PARTIAL` · evidence: `verified`

> When the export target path is unusable (e.g. a directory), `renameSync` throws, `execute` honestly returns `disposition: 'unknown'`, and the action settles `completion_unknown` while still holding it

**Defect**

When the export target path is unusable (e.g. a directory), `renameSync` throws, `execute` honestly returns `disposition: 'unknown'`, and the action settles `completion_unknown` while still holding its effectKey — that much is exactly as claimed. The rest is overstated. The staging file is not orphaned 'forever': in the code as built it is consumed by the next successful export to the same target (verified), and nothing in it is user data — it is an agent-created, fully regenerable file inside the operator-chosen export root. The effectKey is not stranded either: `action.reconcile` settles the action `failed` and releases the key (verified), and an `action_unsettled` card at pushPriority 95 exists precisely to surface it. What is genuinely true and unhandled is that no code path ever unlinks the staging file. Under the concurrent rewrite landed at 21:53 the staging name became per-attempt unique, so that litter now accumulates rather than being reused — worth fixing in the new code, still cosmetic-to-resource-growth in impact, not medium.

**Observed**

```
Probe: p3-k3-k6.mjs — export root pre-populated with a DIRECTORY at the target path, then a real request+execute. Verbatim:

  action.execute outcome: confirmed_executed
  receipt detail        : action acn_0e0ff542… settled completion_unknown
  …"observedSummary":"no exported file is present at the target path","detail":"EISDIR: illegal operation on a directory, read"…
  action state          : completion_unknown | effectKey: export.continuity.brief:wsp_…:brief.md | verified: false
  export root AFTER     : [ 'brief.md', 'brief.md.partial' ]
  orphan .partial exists: true
  second action.request on the same effectKey: failed
    detail: effect key export.continuity.brief:wsp_…:brief.md is already held by open action acn_0e0ff542…
  reconcile outcome: confirmed_executed | action acn_0e0ff542… reconciled failed
  action state after reconcile: settled_failed
  unsettled after reconcile   : 0
  third action.request after reconcile: confirmed_executed | action acn_2b9b1a15… authorized on effect key …
  orphan .partial STILL there : true

Follow-up probe p7-k3b.mjs (same scenario, then the operator removes the blocking directory and retries):

  after failed export: [ 'brief.md', 'brief.md.partial' ]
  second export outcome: confirmed_executed succeeded
  export root after the successful retry: [ 'brief.md' ]
  orphan .partial still present: false

`grep -rn '\.partial' packages apps scripts docs --include=*.ts --include=*.md` returns exactly one hit: the creation site. Nothing anywhere deletes it. The unresolved action is surfaced: `attention-rules.ts` rule `attention.unsettled-action` derives an `action_unsettled` card at pushPriority 95 from `store.listUnsettledActions`, and `action.reconcile` is a registered, human-reachable capability that settles it `failed` and releas
…[truncated]
```

**Suggested fix**

In the catch around the write/rename, best-effort `unlinkSync(staging)` before returning `disposition: 'unknown'` — the staging file is agent-created, lives in the agent's own export root, contains no user data and is fully regenerable, so it is inside the protocol's single permitted cleanup exception. Swallow any unlink error (the rename may have already consumed it) and name the leftover in the returned `detail` so the receipt says a staging file may remain. This matters more in the post-21:53 version of this file, where the per-attempt `randomUUID()` staging name means each failed attempt leaves its own distinct orphan.

---

## 48. [LOW] S4

`packages/storage-sqlite/src/store.ts:1445` · status: `CONFIRMED` · evidence: `verified`

> Confirmed as stated. A normal open runs the schema migration, rewrites user_version (6 → 11 on the probe), and mints a continuum_instance identity when one is absent, all before #verifyAuthority decid

**Defect**

Confirmed as stated. A normal open runs the schema migration, rewrites user_version (6 → 11 on the probe), and mints a continuum_instance identity when one is absent, all before #verifyAuthority decides the database is corrupt — so the artifact you would hand to forensics or diff against a registered backup is schema-migrated and re-hashed by the very act of discovering it is damaged, and it is given a brand-new instance identity (the value the external journal anchor pairs against) while in that state. Two things temper the severity the candidate assigned: docs/LIMITATIONS.md item 19 already discloses that a normal writable open changes file bytes, and the operator's actual integrity tool (`journal-anchor verify`) copies to .agent-tmp via createSQLiteVerificationSnapshot first, so the source is protected there. What is NOT disclosed, and is the actionable part, is that the ordering places mutation before judgement, and that the mitigation built for exactly this — the `inspectOnly` open, which docs/INVARIANTS.md item 40 and docs/CLAIMS.md advertise as 'inspection does not change the inspected' — has ZERO production callers. It exists only in tests; the API server, worker, live-minds CLI and journal-anchor bootstrap all open read-write. A capability that exists but no shipped surface can reach is the 'gated vs absent' shape this project has hit before.

**Observed**

```
s4-order.mjs, tampering one payload_json in memory_events then opening normally:
  --- A  tampered payload, stamped user_version = 6
      mode=READ_ONLY_INTEGRITY_FAILURE
      issues=["event authority verification failed: journal payload tampered at sequence 4"]
      user_version 6 -> 11
      file sha256 changed: true (c1ca4d85… -> 96c77bb6…)
  --- B  tampered payload, instance identity removed, current version
      mode=READ_ONLY_INTEGRITY_FAILURE
      issues=["event authority verification failed: journal payload tampered at sequence 4"]
      continuum_instance rows 0 -> 1 (cdb_1a182052-b002-4b14-98f5-82439bc58112)
      file sha256 changed: true
  --- D  same artifact as A, inspectOnly
      mode= READ_ONLY_INTEGRITY_FAILURE schemaVersion= 6  issues= [same message]
Ordering in source (current tree): migration exec 1420, user_version stamp ~1431, INSERT OR IGNORE continuum_instance ~1437, then `const authorityIssues = this.#verifyAuthority();` at 1445.
Mitigation reachability: `grep -rn inspectOnly apps scripts packages --include=*.ts | grep -v storage-sqlite/src | grep -v test` returns nothing — no shipped entry point can request a non-mutating open.
```

**Suggested fix**

Run #verifyAuthority (or at least the journal digest-chain check) before the migration, the user_version stamp and the instance mint, and refuse to migrate a database that already fails verification. Separately, expose inspectOnly through an operator-facing command (e.g. a `continuum inspect <path>` script or a CONTINUUM_INSPECT_ONLY env flag honoured by scripts/journal-anchor.ts), so the documented non-mutating inspection path is actually reachable outside the test suite.

---

## 49. [LOW] S5

`packages/storage-sqlite/src/store.ts:7669` · status: `PARTIAL` · evidence: `verified`

> The missing predicate is real in all four lookups, but no cross-workspace read or pairing bypass is achievable, so this is not the same class of defect that schema v9 fixed. Three reasons: (a) every i

**Defect**

The missing predicate is real in all four lookups, but no cross-workspace read or pairing bypass is achievable, so this is not the same class of defect that schema v9 fixed. Three reasons: (a) every identifier these functions key on is a SHA-256 over [workspaceId, requestId] (proposal-gate.ts:906 and :2899), so unlike agency_records' caller-supplied record_id, action ids and proposal ids can neither collide nor be transferred between workspaces — the v9 bug was a projection PRIMARY KEY collision, which cannot occur here; (b) getActionState's only production callers, the /actions/execute, /actions/reconcile and /actions/compensate routes, explicitly compare state.workspaceId to the URL workspace and return an indistinguishable 404 otherwise, and listOutcomeObservations is only ever called with actionIds already obtained from listActionStates(workspaceId); (c) getGateReceiptByProposalId has no caller at all, in production or tests — that one is UNREACHABLE dead surface. The one genuine residual is #hasPreEffectMarkerForProposal: its query drops BOTH the workspace_id and the capability_id predicate that the sibling `else if` branch six lines above enforces on the same consumption row, so a hand-written rate_limit_consumptions row can be excused at open-time verification by a pre-effect action event belonging to a different workspace AND a different capability. Reaching that branch requires raw write access to the database file, which already defeats every other protection in this verifier (the attacker could simply write the marker into the correct workspace), so it weakens tamper detection without granting any attacker a new capability. Also note the API has no workspace access-control boundary at all — the workspace id comes straight out of the URL path (apps/api/src/server.ts:965) — so 'confinement to one workspace' is not a property the product currently has to escape from.

**Observed**

```
s5-scope.mjs:
  same requestId in two workspaces:
    actionId   A acn_f3307961-d19b-475a-862c-9256b8978996
    actionId   B acn_e2410cfc-07e8-45a1-8a7a-7899da011f97 | collide: false
    proposalId A prp_3451bc1e-1dab-492c-898b-0aeb1e92fc70
    proposalId B prp_5637eaa0-553e-40a4-8b13-e5d8e1466c60 | collide: false
  #hasPreEffectMarkerForProposal SQL asked with workspace B proposal id:
    -> [{"action_id":"acn_e2410cfc-…","workspace_id":"wsp_…000b","capability_id":"action.export"}]
  getActionState(workspace B id) from an unscoped store call -> {"actionId":"acn_e2410cfc-…","workspaceId":"wsp_…000b"}
Identifier derivation: packages/controller/src/proposal-gate.ts:906 actionId = deterministicId('acn','continuum.action-request.v1',[request.workspaceId, request.requestId]); :2899 proposalId = deterministicId('prp','continuum.proposal.v1',[request.workspaceId, request.requestId]).
Caller guards: apps/api/src/server.ts:2052 and :2095 both do `if (state === null || state.workspaceId !== workspaceId) throw new HttpError(404, 'action not found')`; GET /actions uses listActionStates(workspaceId). `grep -rn getGateReceiptByProposalId apps packages --include=*.ts | grep -v /dist/` returns only the definition — no caller anywhere, including tests.
```

**Suggested fix**

Give #hasPreEffectMarkerForProposal the same predicates its sibling branch uses: pass canonical.workspaceId and canonical.capabilityId and add `AND workspace_id = ? AND capability_id = ?` to the query, so the interrupted-attempt exemption cannot be satisfied by an unrelated workspace or an unrelated capability. Optionally require a workspaceId argument on getActionState/listOutcomeObservations so future callers cannot forget the check the API routes currently perform by hand, and delete getGateReceiptByProposalId or wire it to a caller.

---

## 50. [LOW] Y3

`packages/agency/src/planning.ts:160` · status: `PARTIAL` · evidence: `verified`

> Real but not a trap. derivePlanState (packages/agency/src/planning.ts:140-162) has no branch that leaves 'blocked': after the demotion branch, the else-if chain only handles 'done_unverified' and 'pen

**Defect**

Real but not a trap. derivePlanState (packages/agency/src/planning.ts:140-162) has no branch that leaves 'blocked': after the demotion branch, the else-if chain only handles 'done_unverified' and 'pending', so a task stored blocked whose derived blockers have all cleared keeps derivedStatus 'blocked' while an otherwise identical 'pending' task derives to 'ready' — an asymmetry against the docstring's claim to 'derive each task's honest status from stored facts'. Three corrections to the candidate's impact: (a) 'blocked' IS writable through the API, so it is not dead schema; (b) it is not a one-way door — PlanTaskRecordSchema refuses status='blocked' with an empty blockers list, so clearing the blockers forces the owner to set a new status in the same update, which then derives to 'ready' (verified, step 4); (c) nothing gates on derivedStatus — it is displayed on the desk and counted into the worker's blockedTaskIds, so the worst outcome is a stale 'blocked' label on the plan view until the owner re-declares the record. Confirmed still present in the working tree after the concurrent 21:42 edit to planning.ts.

**Observed**

```
Probe .../verifier-agency/y3-blocked.mjs — real API server, declare a goal then a task, read GET /plan .derived:

1) API accepted a task stored with status=blocked -> confirmed_executed
2) derived state with ZERO blockers: currentStatus=blocked derivedStatus=blocked reasons=[] unmetDeps=[] missingCaps=[] unreachableCaps=[]
3) CONTRAST identical task declared pending: currentStatus=pending derivedStatus=ready
3b) clear blockers only (status stays blocked): HTTP 400 {"error":"invalid_request","issues":[{"code":"custom","message":"a blocked task must name at least one blocker","path":["record"]}]}
4) explicit update blocked->pending: HTTP 200 outcome=confirmed_executed
   after update: currentStatus=pending derivedStatus=ready

So: 'blocked' is NOT dead schema (unlike LIMITATIONS 39's `cancelled`) — POST /agency/declare stores it, provided blockers is non-empty (PlanTaskRecordSchema superRefine, packages/contracts/src/agency.ts:360). Consumers of derivedStatus === 'blocked': apps/web/index.html:2657 (display) and apps/worker/src/scanner.ts:175-177 (blockedTaskIds, reported in the scan result only). Nothing gates on it.
```

**Suggested fix**

Add a terminal branch so every non-terminal status is re-derived rather than echoed: `else if (task.status === 'blocked' || task.status === 'ready') derivedStatus = 'ready';` (a blocked task with zero derived blockers is by definition ready), and push a reason such as 'stored status is blocked but no dependency, capability, or manual precondition is unmet — the record status is stale'. Add a regression test that stores blocked-with-blockers, clears the derived blocker, and asserts derivedStatus === 'ready' while currentStatus stays 'blocked'.

---

## 51. [LOW] Y8

`docs/LIMITATIONS.md:122` · status: `CONFIRMED` · evidence: `verified`

> Documentation drift, safe direction. LIMITATIONS 30, packages/agency/README.md:33 and docs/TEST_REPORT.md:212 all still state that CapabilityReliability.userCorrections is permanently 0 with no data s

**Defect**

Documentation drift, safe direction. LIMITATIONS 30, packages/agency/README.md:33 and docs/TEST_REPORT.md:212 all still state that CapabilityReliability.userCorrections is permanently 0 with no data source, but agency-desk.ts:257-282 has since wired it to repair proposals filed against an action, and it demonstrably increments 0 -> 1 -> 2 over the HTTP API. The practical harm is inverted from the usual case: an operator who reads the docs will discount a genuine non-zero correction count as a placeholder. Note one related design detail (not a defect, and deliberately commented): interpretReliability returns early below the 5-outcome sample floor, so the 'the owner corrected N result(s)' finding at reliability.ts:209 is suppressed until a capability has 5 gate outcomes.

**Observed**

```
Probe .../verifier-agency/y8-corrections.mjs — real API server (in-memory SQLite, loopback), request+execute export.continuity.brief, then file repair proposals via POST /agency/repair:

userCorrections BEFORE any repair proposal : 0
userCorrections AFTER  one repair proposal : 1
userCorrections AFTER  two repair proposals: 2
reliability findings: ["only 1 recorded outcome(s); below the 5-sample floor this ledger supports no conclusion in either direction"]

Data source: packages/controller/src/agency-desk.ts:257-282 builds correctionsByCapability from repair proposals whose correctedRef.kind === 'action', maps action->capability via listActionStates, and passes it as userCorrectionCount into computeCapabilityReliability (packages/agency/src/reliability.ts:140).

Stale docs still asserting the opposite (all three verified present today):
  docs/LIMITATIONS.md:122   30. `CapabilityReliability` 的 `userCorrections` 目前恒为 0：尚未建立…没有数据源
  packages/agency/README.md:33  `CapabilityReliability.userCorrections` 恒为 0：契约与计算就位，尚无数据源（第 30 条）。
  docs/TEST_REPORT.md:212       `CapabilityReliability.userCorrections` 恒为 0（缺少数据源，不代表未发生纠正）；
```

**Suggested fix**

Rewrite LIMITATIONS 30 to state the actual boundary: userCorrections is now derived from RepairProposal records whose correctedRef.kind === 'action', mapped to a capability through the action's stored capabilityId; it therefore counts owner-filed repair proposals, NOT every real-world correction (an owner who fixes an exported file by hand without filing a repair proposal is still invisible). Apply the same correction to packages/agency/README.md:33 and docs/TEST_REPORT.md:212.

---

## 52. [LOW] claims-colophon-capability-count

`docs/CLAIMS.md:97` · status: `NEW` · evidence: `probe`

> docs/CLAIMS.md still says "9 个 Colophon 能力" while the registry it projects has 10

**Defect**

CLAIMS.md:97 asserts "9 个 Colophon 能力全部是高风险、human-only、`CONFIRM_REQUIRED`". The built registry contains 10 `colophon.*` capabilities: the nine lineage ones plus `colophon.seal.import`, added with Schema v11. The substantive half of the claim still holds for all ten (docs/CAPABILITIES.md shows every one as high / owner_human / human / CONFIRM_REQUIRED / gate), so this is a count that did not follow the registry. It matters only because CLAIMS.md is the document that elsewhere makes a point of not maintaining second copies of numbers ("当前本地总门禁结果和逐包数量由 docs/STATUS.md 从真实 pnpm check 输出生成，本文件不维护第二份易漂移计数") — this is the one place it kept a hand-written count and the count drifted.

**Failure scenario**

A reader auditing the Colophon surface against CLAIMS.md enumerates nine capabilities, finds ten in `GET /api/capabilities`, and cannot tell whether the tenth is an undocumented addition or a documentation lag — the same ambiguity that made a real defect in this repo hard to see before (LIMITATIONS #34/#48, where CLAIMS.md and LIMITATIONS.md contradicted each other about `notifyOwner`).

**Reproduction**

node --input-type=module -e "const {CAPABILITY_REGISTRY}=await import('/Users/r/Documents/ChatGPT/香港黑马/packages/controller/dist/src/index.js'); const col=CAPABILITY_REGISTRY.filter(c=>c.capabilityId.startsWith('colophon.')); console.log('colophon capabilities:', col.length, col.map(c=>c.capabilityId).join(', ')); console.log('total capabilities:', CAPABILITY_REGISTRY.length);"
(The neighbouring numeric claims in the same section were checked the same way and are correct: the conformance corpus really has 24 vectors and the reject-coverage matrix really has 19 rows.)

**Observed**

```
colophon capabilities: 10 colophon.project.create, colophon.capsule.disclose, colophon.contribution.record, colophon.project.approve, colophon.project.dispute, colophon.project.publish, colophon.boundary.change, colophon.boundary.resolve, colophon.recall.reconcile, colophon.seal.import
total capabilities: 26

vectors: 24        (CLAIMS.md: "24 个版本化向量" — correct)
matrix rows: 19    (CLAIMS.md: "19 行精确 Reject Coverage Matrix" — correct)
```

**Suggested fix**

Change "9 个 Colophon 能力" to a form that cannot drift — either drop the count ("全部 Colophon 能力都是…") or, better, make it derivable: `scripts/generate-capability-docs.ts` already renders the registry, so have it also emit a small machine-checked counts block that CLAIMS.md references, the same way the file already defers all test counts to docs/STATUS.md.

**Already disclosed?**

no

---

## 53. [LOW] delta-trusts-derived-fields-from-saved-report

`packages/bazaar-trust-lens/src/diff.ts:267` · status: `NEW` · evidence: `probe`

> The capability delta verifies the candidate fingerprint but re-uses capability levels and the assessment label straight from the saved file, so it can print "Changed: NO" over four changed dimensions

**Defect**

`parseSavedCandidateCapabilityReport` recomputes `fingerprintObservableSurface(candidate)` and refuses a mismatch (line 268) — the raw observation is properly bound. It then returns the file's `capabilityExposure` levels and `assessment` unchanged, and `compareCandidateCapabilityReports` builds `capabilityLevels` and `assessment.changed` from those file-supplied values while deriving the top-line `changed` flag purely from the fingerprints. `analyzeBazaarCandidate` is a pure, deterministic function of the candidate, so these derived fields are trivially recomputable and are not recomputed. The result is a delta report that can contradict itself with no complaint from the tool.

**Failure scenario**

Two realistic routes. (1) Version skew: a report saved by an older build of the bounded classifier is diffed against one produced by a newer build. The candidate is byte-identical, so `Changed: NO`, yet CAPABILITY LEVEL CHANGES lists dimensions as changed — the operator reads a classifier upgrade as upstream capability drift, or the reverse. (2) File tampering: any edit to the derived fields of a saved report survives the "bounded structural parser" untouched, so a doctored `before.json` makes a genuinely broad candidate look like it just acquired its capabilities, or a genuinely changed one look static.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe9_misc.mjs   # section (3)

**Observed**

```
### (3) does the delta engine recompute derived fields, or trust the file?
  parseSavedCandidateCapabilityReport ACCEPTED the doctored report
  BAZAAR TRUST LENS / CAPABILITY DELTA
  Acme Suite → Acme Suite
  Changed: NO
  Surface: sha256:95ac125e8ae522049cfb6cfaf2d47ba8208043c5d8f9416e47cd54eced4c7909 → sha256:95ac125e8ae522049cfb6cfaf2d47ba8208043c5d8f9416e47cd54eced4c7909
  CAPABILITY LEVEL CHANGES
  - WRITE: NONE OBSERVED → MEDIUM (changed)
  - DELETE: NONE OBSERVED → MEDIUM (changed)
  - COMMUNICATE: NONE OBSERVED → HIGH (changed)
  - FINANCIAL: NONE OBSERVED → HIGH (changed)
```

**Suggested fix**

In `parseSavedCandidateCapabilityReport`, after the fingerprint check passes, re-derive the report with `analyzeBazaarCandidate(parsed.candidate)` and return that instead of the file's derived fields — or compare the two and fail with a distinct message (`saved report derived findings do not match its candidate under this analyzer version`). Either way the delta then reports classifier-version skew explicitly rather than mislabelling it as catalog drift; also record the analyzer version in `schemaVersion` so skew is nameable.

**Already disclosed?**

partial — LIMITATIONS 73 says delta is not automatic drift detection and that a missing tool may be catalog incompleteness; it does not disclose that the levels and assessment are read from the file rather than recomputed

---

## 54. [LOW] exactly-one-receipt-untested

`packages/storage-sqlite/src/store.ts:3248` · status: `NEW` · evidence: `probe`

> Invariant 57's "exactly one" clause is untested: relaxing the Colophon batch check from `!== 1` to `< 1` leaves storage and controller suites fully green

**Defect**

Invariant 57 requires that a Colophon lineage batch commit with "恰好一条 capability-matched 成功 Gate Receipt" and that any orphan event or orphan success receipt fails the database closed. store.ts:3248 implements it as `if (receiptRows.length !== 1)`. `gate_receipts` has no UNIQUE constraint on `proposal_id` (schema.ts, `CREATE TABLE gate_receipts` — the only unique key is the `receipt_sequence` primary key), and docs/LIMITATIONS.md #38 confirms that repeated submission "会产生第二份回执", so a count above 1 is representable. Mutating the check to `< 1` — i.e. "at least one" instead of "exactly one" — is not caught by any test.

**Failure scenario**

A future change (a retry path, a replay branch, or a second confirmation route) produces two successful `colophon.*` receipts for one proposalId. Under the intended rule the database fails closed at open, which is what invariant 57 promises. Under any refactor that weakens the comparison — the exact weakening no test distinguishes — a duplicated authority batch or a duplicated approval is accepted as verified lineage.

**Reproduction**

Mutation applied to the scratch mirror only, then both suites re-run and the file restored:
  node scratchpad/audit2/crosscut/mutate.mjs packages/storage-sqlite/src/store.ts <base64 of `          if (receiptRows.length !== 1) {`> <base64 of `          if (receiptRows.length < 1) {`> packages/storage-sqlite packages/controller
The same harness correctly reports CAUGHT for control mutations on the neighbouring rules (`if (!verifying.matchesExpected)` → 1 storage failure; `authorizingCapabilityFor`'s reconcile branch → 1 storage + 3 controller failures; the compensation `verified.observedSha256 !== forwardObserved` rule in proposal-gate.ts:2162 → 3 controller failures), so the harness is not simply failing to detect changes.

**Observed**

```
{
  "file": "packages/storage-sqlite/src/store.ts",
  "occurrencesMutated": 1,
  "verdict": "SURVIVED (all suites green)",
  "results": [
    { "pkg": "packages/storage-sqlite", "status": 0, "summary": "71 passed (71)" },
    { "pkg": "packages/controller",     "status": 0, "summary": "168 passed (168)" }
  ]
}
```

**Suggested fix**

Add one storage test that inserts a second successful `colophon.*` gate receipt for an existing lineage proposal (the suite already builds valid receipts) and asserts the reopen fails closed with `does not have exactly one successful … receipt`. While there, consider a `UNIQUE (proposal_id, workspace_id, outcome)` partial index over successful outcomes so the invariant is enforced by the schema rather than only by the open-time scan.

**Already disclosed?**

no

---

## 55. [LOW] file-registry-stale-backup-pointer

`FILE_REGISTRY.md:5` · status: `NEW` · evidence: `probe`

> FILE_REGISTRY.md's header still names the SEAL-SPEC recovery point as the current pre-mutation backup, two verified baselines behind BACKUP_MANIFEST.md

**Defect**

FILE_REGISTRY.md:3-5 declares `current_task: CONTINUUM-COLOPHON-SEAL-SPEC-20260810` and `current_pre_mutation_backup: CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498`, and the file's own preamble says that pointer "指向首次核心修改前逐文件验证的外部基线". BACKUP_MANIFEST.md has since registered two newer VERIFIED pre-mutation baselines — `…SEAL-IMPLEMENTATION-BASELINE-20260810-130858-9cb6cac5` and `…ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51` — and the registry's own newest rows (lines 603-610) reference the ASSURANCE one. The header is the single line an operator reads to answer "which snapshot do I restore?", and it names a snapshot that predates the entire Colophon Seal implementation.

**Failure scenario**

Recovery is needed after a bad change. The operator opens FILE_REGISTRY.md, reads `current_pre_mutation_backup`, and restores `…SEAL-SPEC-BASELINE-20260810-122807-9f593498`. That snapshot was taken before `packages/colophon-seal`, `apps/colophon-verifier`, Schema v11 and the v0.2 assurance program existed, so the restore silently discards a day of work that a correct pointer would have preserved — and because both named backups genuinely exist and both verify, nothing signals the mistake.

**Reproduction**

Every path in BACKUP_MANIFEST.md was resolved and checked for existence, then the newest baseline was verified end to end:
  # all 33 registered paths exist
  # fingerprint check:
  shasum -a 256 "/Users/r/Backups/Continuum/Continuum（备份）__20260810-162903__…__dd225d51/manifest/SNAPSHOT_SHA256SUMS.txt"
  # file count / byte count:
  find "…/snapshot" -type f | wc -l ; find "…/snapshot" -type f -exec stat -f %z {} + | awk '{s+=$1} END{print s}'
  # 40-file random content sample:
  cd "…/snapshot" && shasum -a 256 -c sample.txt
  # then compare the manifest's newest backup_id against FILE_REGISTRY.md:5

**Observed**

```
dd225d5146859e074f633e7b9bc68d8762c7f9e8b590b45f2fcd35b4e6d5f265  …/manifest/SNAPSHOT_SHA256SUMS.txt
  (matches project_fingerprint_sha256 in BACKUP_RECEIPT.md and the manifest's hash column)
sha256sums lines:     2267
snapshot file count:  2267
snapshot bytes:       10718757   (manifest claims 2267 files; 10,718,757 bytes)
checked-ok: 40        (40/40 sampled files match their recorded digests)
SOURCE_SHA256SUMS.txt vs SNAPSHOT_SHA256SUMS.txt: identical

BACKUP_MANIFEST.md newest row: CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51
FILE_REGISTRY.md:5            : CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498
```

**Suggested fix**

Update FILE_REGISTRY.md:3-5 to the current task and the newest VERIFIED baseline, and add a check to `scripts/verify-project-structure.ts` (or a root test) that parses `current_pre_mutation_backup` out of FILE_REGISTRY.md and asserts it equals the newest `RETAIN` + `VERIFIED` row in BACKUP_MANIFEST.md and that the directory exists. The backups themselves are in good order — all 33 registered paths exist, the newest one's fingerprint, file count, byte count and a 40-file content sample all match — so this is purely a stale pointer, but it is the pointer recovery starts from.

**Already disclosed?**

no

---

## 56. [LOW] formal-paths-checked-counts-checks-that-cannot-fail

`scripts/verify-project-structure.ts:104` · status: `NEW` · evidence: `probe`

> STATUS.md's "formal structure paths verified: 331" counts 118 untracked paths whose existence check is a tautology

**Defect**

`expected` is `git ls-files --cached --others --exclude-standard` unioned with the hardcoded `criticalProjectPaths`, and `missing` is `expected.filter(path => !existsSync(path))`. For the `--others` half, git enumerated those paths *because they exist in the working tree microseconds earlier*, so `existsSync` on them cannot fail short of a concurrent delete. Only the `--cached` half (a tracked file deleted from the working tree) and the hardcoded boot list can genuinely fail. The count that is then published as `formal_paths_checked` — and rendered in docs/STATUS.md as `formal structure paths verified: 331` — therefore mixes real checks with tautologies, and grows or shrinks with untracked scratch files rather than with the project.

**Failure scenario**

A reviewer reads `- formal structure paths verified: 331` in the project's generated status file and takes it as the size of the verified structural surface. In the current tree 118 of those 331 (36%) are untracked files being existence-checked against a listing that only includes them because they exist; the number also moves when an unrelated untracked file is created or removed, so two STATUS.md revisions can differ by dozens of 'verified paths' with no change to the project at all.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马
echo "tracked (--cached): $(git ls-files --cached | wc -l)"
echo "counted by verify-project-structure: $(git ls-files --cached --others --exclude-standard | wc -l)"
echo "untracked non-ignored: $(git ls-files --others --exclude-standard | wc -l)"
cat docs/STATUS.md | grep 'formal structure'

**Observed**

```
tracked (--cached):      213
tracked+untracked (what verify-project-structure counts):      331
untracked non-ignored:      118
apps/api/test/colophon-api.test.ts
apps/api/test/trust-lens-api.test.ts
apps/colophon-verifier/README.md
...

(docs/STATUS.md)
- formal structure paths verified: 331
```

**Suggested fix**

Count and report only the paths whose absence would be a real failure — `git ls-files --cached` unioned with `criticalProjectPaths` — and report untracked working-tree files as a separate, clearly-labelled field (e.g. `formal_paths_checked: 213, untracked_paths_seen: 118`). Keep checking the untracked set if desired, but do not let it inflate the headline number that STATUS.md publishes.

**Already disclosed?**

no

---

## 57. [LOW] leakage-report-is-constants

`packages/colophon-seal/src/bundle.ts:189` · status: `NEW` · evidence: `probe`

> The Metadata Leakage Report is a set of compiler-forced constants, and its one free field `transparency_log_position_disclosed` ships as `false` while the bundle discloses the exact leaf index and tree size

**Defect**

`normalizePayload` (bundle.ts:189-203) overwrites almost every leakage field with a hardcoded constant — `time_precision: 'exact'`, `stable_identity_linkability: 'unknown'`, `cross_bundle_linkability: 'possible'`, `cross_work_linkability: 'possible'`, `work_relationships_disclosed: true`, `content_openings_disclosed: 0`, `summary_openings_disclosed: 0` — and `assertSealBundleIntegrity` (bundle.ts:281-286) then requires the payload to equal its own normalization, so a compiler's declared values are silently discarded (the repo fixture asks for `time_precision: 'minute'` and gets `'exact'`). Spec §12.4 and frozen test vector #24 require the report to be *accurate per disclosed object and time precision*; it is instead a template. The only two fields left free are `status_freshness` (which the verifier does check, verifier.ts:880-887) and `transparency_log_position_disclosed`, which nothing checks. That unchecked field is exactly the one spec §15.3 singles out — "RFC 9162/9942 Inclusion Proof 会暴露私有树的精确 tree_size 和叶位置…Leakage Report 必须如实显示这一点" — and the shipped fixture sets it to `false` while `inclusion_proof.leaf_index`/`tree_size` are in plain sight. The verifier also never emits a `metadata_leakage_report` PASS check, so the report contains no positive record that leakage was assessed. Reject-coverage row `CSE-LEAKAGE-001` claims closure over leakage understatement, but its single vector (`reject-leakage-understatement-v1`, error `STATUS_FRESHNESS_UNDERSTATED`) covers only `status_freshness`.

**Failure scenario**

A recipient reads the Metadata Leakage Report of any Seal produced by the shipped compiler and is told `transparency_log_position_disclosed: false` — that the position of this work's events in the transparency-anchored tree is not being revealed — while `inclusion_proof.leaf_index = 1` and `tree_size = 2` are in the same file and are precisely the cross-bundle correlation handle §15.3 warns about. The verifier reports `non_claims_and_leakage: PASS` ("All mandatory non-claims are visible and match the leakage report") and emits no `metadata_leakage_report` check at all, so the false statement is endorsed. Setting the field to `true` changes nothing in the report, confirming it is unvalidated in both directions.

**Reproduction**

/Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/colophon/p4_leak.ts

**Observed**

```
shipped fixture leakage_report =
{
 "content_openings_disclosed": 0,
 ...
 "time_precision": "exact",
 "transparency_log_position_disclosed": false,
 ...
 "work_tree_size_disclosed": true
}
bundle actually discloses leaf position: leaf_index=1 tree_size=2
overall = PASS | non_claims_and_leakage = PASS
report has a metadata_leakage_report check? false
with position_disclosed=true -> PASS A4_current_status_checked
normalized time_precision (fixture asked for "minute") = exact
```

**Suggested fix**

Derive the leakage report from the payload instead of from constants: force `transparency_log_position_disclosed = true` whenever an `inclusion_proof` is present (mirroring how `work_tree_size_disclosed` is already forced), and compute `time_precision` from the actual granularity of the disclosed `*_bucket` timestamps rather than hardcoding `'exact'`. Have the verifier emit an explicit `metadata_leakage_report` check (PASS/FAIL) so the assessment is recorded, and add a `CSE-LEAKAGE-001` reject vector for position understatement so the row's claimed closure covers more than `status_freshness`.

**Already disclosed?**

partially — LIMITATIONS #110 states that inclusion proofs expose tree size and leaf position and that the Leakage Report must say so honestly. That is the disclosure the implementation contradicts; nothing discloses that the report is a constant template or that the position field is unvalidated.

---

## 58. [LOW] operational-smoke-leaks-a-sqlite-pair-every-gate-run

`scripts/operational-smoke.ts:113` · status: `NEW` · evidence: `probe`

> `scripts/operational-smoke.ts` leaves a complete SQLite database + anchor + export tree inside the repository on every gate run and never cleans up

**Defect**

The smoke creates `mkdtempSync(join(tempRoot, 'operational-smoke-'))` under a fixed `.agent-tmp/CONTINUUM-AGENCY-20260808/` root and never removes it — not on success (the script ends at the `smoke_passed` console.log) and not on failure (`fail()` calls `process.exit(1)` directly). Because it is the last step of `pnpm check`, every gate run permanently adds one directory containing a ~492 KiB primary database, a ~28 KiB journal anchor and the exported brief. The sibling helper in the same gate, `scripts/lib/sqlite-verification-snapshot.ts`, gets this right — it exposes `cleanup()`, journal-anchor.ts calls it from a `finally`, and there are zero `journal-anchor-verify-*` leftovers — so the omission is inconsistent within the same codebase.

**Failure scenario**

Continuous gate running grows the repository working tree without bound and without any registration: 45 leftovers accumulated between 2026-08-08 14:32 and 2026-08-10 19:15 (roughly 53 hours), totalling 23,592 KiB at a mean of 524 KiB per run. Nothing prunes them, nothing reports them, and `.agent-tmp` as a whole is now 503 MB inside the project directory. BACKUP_POLICY excludes `.agent-tmp` from formal file lists, so this growth is invisible to every inventory the project maintains, and each leftover is a fully-formed Continuum database that an operator browsing `.agent-tmp` cannot distinguish from a real recovery artifact.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马/.agent-tmp/CONTINUUM-AGENCY-20260808
ls -1d operational-smoke-* | wc -l
du -sk operational-smoke-* | awk '{s+=$1} END {printf "total %d KiB, mean %.0f KiB per gate run\n", s, s/NR}'
ls -ltd operational-smoke-* | tail -1; ls -ltd operational-smoke-* | head -1
ls -1d ../journal-anchor-verify-* 2>/dev/null | wc -l    # the helper that DOES clean up
du -sh ..

**Observed**

```
operational-smoke leftovers:
      45
total 23592 KiB, mean 524 KiB per gate run
oldest / newest:
drwx------@ 5 r  staff  160 Aug  8 14:32 operational-smoke-m46ieh
drwx------@ 5 r  staff  160 Aug 10 19:15 operational-smoke-ozFRD2
=== any journal-anchor-verify leftovers (that path DOES clean up)? ===
       0
=== whole .agent-tmp ===
503M	..

(one leftover, in full)
operational-smoke-0pIrte/exports/smoke-brief.md
operational-smoke-0pIrte/db/continuum.sqlite      503808 bytes
operational-smoke-0pIrte/anchor/journal-anchor.sqlite  28672 bytes
```

**Suggested fix**

Give the smoke the same shape as `createSQLiteVerificationSnapshot`: build a `cleanup()` that `rmSync(workDirectory, {recursive:true})` (the exact mkdtemp path, never a caller-supplied target), call it on the success path, and call it from `fail()` before exiting unless a `--keep-scratch` flag is passed — keeping the directory only when a step failed, and printing its path so it can be inspected.

**Already disclosed?**

no

---

## 59. [LOW] repository-boundary-scan-under-covers-its-own-claim

`scripts/lib/repository-boundary.ts:33` · status: `NEW` · evidence: `probe`

> The severed-name and forbidden-source scans silently skip whole regions the violation messages claim to cover, so `checked_invariants` overstates what was checked

**Defect**

`severanceRoots` is a fixed five-name list (`apps`, `packages`, `scripts`, `tests`, `docs`) plus root-level files, and `runtimeRoots` for the external-source-path marker is only `apps` and `packages`. The violation text nonetheless asserts the severed name "may not appear anywhere in the live tree", and `verify-repository-boundary.ts` prints `checked_invariants: ['no_severed_predecessor_name', 'no_runtime_external_source_reference']` with no scope qualifier. Any new top-level directory (`tools/`, `infra/`, `examples/`, `e2e/`, …) is scanned for symlinks by the generic walk but is entirely outside both text scans, and `scripts/` — the operator-authority code that is inside the severance list — is not scanned for the external source-repository path at all. In each case the check does not fail because it never looked.

**Failure scenario**

A future change adds a top-level directory, or pastes the predecessor repository path into an operator script. `pnpm verify:boundary` prints `{"outcome":"passed", "checked_invariants":[…]}` and the root gate stays green, so ADR-004 severance is recorded as enforced when the file in question was never read. Demonstrated below: with five deliberate violations planted, the auditor reports four and silently misses `tools/severed.ts` (severed name in a new top-level directory) and `scripts/leak.ts` (external source-repository path in an operator script).

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
mkdir -p $S/bnd/{apps/x,packages/y,scripts,tests,docs,archive,tools} && cd $S/bnd && git init -q .
ln -s /etc/hosts apps/x/linked.ts; ln -s /etc/hosts tools/linked.ts; ln -s /etc/hosts archive/linked.ts
printf 'const p = "<forbidden-external-checkout-marker>";\n' > apps/x/leak.ts
printf 'const p = "/Users/x/<forbidden-external-checkout-marker>";\n' > scripts/leak.ts
printf 'const x = "<severed-name>";\n' > scripts/severed.ts
printf 'import { predecessor } from "./x";\n' > tools/severed.ts
node -e "const m=await import('/Users/r/Documents/ChatGPT/香港黑马/scripts/lib/repository-boundary.ts');console.log(JSON.stringify(m.auditRepositoryBoundary(process.argv[1]),null,2));" $S/bnd

**Observed**

```
SYMLINK_PRESENT apps/x/linked.ts
SYMLINK_PRESENT tools/linked.ts
FORBIDDEN_SOURCE_REFERENCE apps/x/leak.ts
SEVERED_NAME_PRESENT scripts/severed.ts

-- not reported --
scripts/leak.ts        (external source-repository path in an operator script; runtimeRoots is apps+packages only)
tools/severed.ts       (severed name in a top-level dir absent from the fixed severanceRoots list)

(control: file:/link:/absolute-file escaping dependencies ARE detected)
EXTERNAL_LOCAL_DEPENDENCY packages/y/package.json  x3 (escaping_file, escaping_link, abs_file)
```

**Suggested fix**

Derive both root lists from the actual top-level directory listing minus `ignoredNames` instead of hardcoding five names, so any new top-level directory is covered by default and adding one cannot silently shrink the scan. Scan `scripts/` and `tests/` for the forbidden source marker as well as the severed name. If `archive/` must stay exempt, say so in the `checked_invariants` output rather than in a comment.

**Already disclosed?**

no

---

## 60. [LOW] showreceipt-erased-by-immediate-refresh

`apps/web/index.html:2663` · status: `NEW` · evidence: `probe`

> Per-card gate receipts are written and then destroyed by the await refresh() on the very next line, so a refusal's reason is never observable at the point of action

**Defect**

`showReceipt(anchorId, html)` (line 2627) writes into `#receipt-<id>` and sets `display:block`. It has exactly two call sites — `actCard` (2649) and `review` (2663) — and both follow it with `toast(...)` and then `await refresh()`, which re-renders `#desk` via `renderDesk` and replaces every card node (and therefore every `#receipt-*` node) with a freshly built, empty, `display:none` one. The receipt markup is consequently never observable by a human; the only surviving feedback is a 4.2 s toast carrying just the outcome enum label. That is precisely the information the receipt line exists to add: `review`'s receipt carries the verdict, the evidence taint and the resulting memory status, and `actCard`'s carries `receipt.detail` plus the proposal id. LIMITATIONS #58 records that dropping receipt `detail` was already fixed once; this is the same loss in a different place.

**Failure scenario**

The owner declares a constraint capping `memory.review` at FORBIDDEN, then clicks 批准 on a pending candidate. The gate refuses inside a 200 response with the actionable reason `declared constraints (cns_0102250f-...) cap this capability at FORBIDDEN`. The page renders `回执 被你声明的约束禁止 · 裁决 禁止 · 证据污点 user_authored · 记忆现状 pending_review` into the card, then immediately erases it. The owner sees only a transient toast reading `批准：被你声明的约束禁止` — no constraint id, no verdict, no next step — while the card sits unchanged on the desk as though the click did nothing.

**Reproduction**

// browser at http://127.0.0.1:18787/ ; instrument the global refresh() to snapshot
// every per-card receipt line at the instant the handler hands off to it
window.__origRefresh = window.refresh;
window.refresh = async function () {
  window.__seen.push([...document.querySelectorAll('[id^="receipt-"]')]
    .map(n => ({id:n.id, display:n.style.display, text:n.textContent})));
  return window.__origRefresh.apply(this, arguments);
};
// declare a FORBIDDEN constraint on prefix 'memory.review', capture a note, click 批准

**Observed**

```
toasts: ["已记下 → 到「现在需要你」批准后才成为权威记忆", "批准：被你声明的约束禁止"]

receiptSnapshotsAtRefreshEntry:
 [
  [],
  [ { "id": "receipt-mem_f3546b9a-58b9-4b8b-8b55-33d07e48a3d3",
      "display": "block",
      "text": "回执 被你声明的约束禁止 · 裁决 禁止 · 证据污点 user_authored · 记忆现状 pending_review" } ]
 ]

receiptLinesVisibleNow (after refresh settles):
 [ { "id": "receipt-mem_f3546b9a-58b9-4b8b-8b55-33d07e48a3d3", "display": "none", "text": "" } ]

(the same holds for actCard:)
 [ { "id": "receipt-atc_0a8de5d7-...", "display": "block",
     "text": "回执 已执行 — attention atc_0a8de5d7-... · 提案 prp_7ffce797-..." } ]  at refresh entry
 [ ... "display": "none", "text": "" ]                                          afterwards
```

**Suggested fix**

Carry the receipt across the re-render instead of writing it into a node refresh() owns: keep a `LAST_RECEIPT = {anchorId, html}` module variable, have `pendingCard`/`attentionCard` emit it when the ids match, and clear it on the next user action — or render refusals into the persistent `#stale`/`#banner` region rather than into the card. At minimum, fold `receipt.detail` and the verdict into the toast string so the reason survives the refresh.

---

## 61. [LOW] sse-frame-buffer-unbounded

`packages/minds-adapter/src/http-client.ts:638` · status: `NEW` · evidence: `probe`

> SSE frame buffer has no size cap; a frame-less stream grows the heap until the process is killed by a fatal OOM

**Defect**

`#waitOnEventStream` accumulates every decoded chunk into `buffer` and only ever drains it when it finds a `\n\n` separator (lines 638-656). There is no maximum buffer length, no per-frame length cap, and no response-size cap anywhere in the client. A stream that never emits a frame separator therefore grows the buffer without bound for the whole reply deadline — which the live configuration sets to 280 s (`scripts/live-minds.ts`). The whole buffer is also re-scanned by `buffer.replace(/\r\n/gu,'\n')` on every chunk. The failure is a V8 fatal OOM, i.e. an uncatchable `abort()`, not a rejected promise: `try/catch` around the reader cannot recover it, so no FAILED audit row is written.

**Failure scenario**

A garbled or hostile `/v1/messaging/events` response (or, combined with the redirect finding, whatever host a `Location` header names) streams bulk data with no blank-line separator while the adapter waits out its 280 s deadline. Heap grows at roughly 2x the streamed bytes; the API/desktop process dies with a fatal OOM mid-invocation. Because the crash is not a throwable, the in-flight interaction is left as STARTED-only — the dangling state that LIMITATIONS 76 says requires an explicit `CONTINUUM_ACKNOWLEDGE_DANGLING` acknowledgement before the API will restart. One bad stream can therefore take the product offline until the operator manually reconciles.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe6b.mjs   # growth curve; then, to force the crash: /Users/r/.local/bin/node --max-old-space-size=192 …/probe6b.mjs 200

**Observed**

```
stream   1MB in 64KB chunks (16 chunks): SSE frame loop spent 0ms after the last byte, heap +7MB
stream   2MB in 64KB chunks (32 chunks): SSE frame loop spent 0ms after the last byte, heap +16MB
stream   4MB in 64KB chunks (64 chunks): SSE frame loop spent 1ms after the last byte, heap +45MB
stream   8MB in 64KB chunks (128 chunks): SSE frame loop spent 1ms after the last byte, heap +52MB
stream  16MB in 64KB chunks (256 chunks): SSE frame loop spent 2ms after the last byte, heap +115MB

(with --max-old-space-size=192 and a 200MB frame-less stream:)
FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
 1: 0x… node::Abort() … v8::internal::Heap::CollectGarbage …
```

**Suggested fix**

Cap the frame buffer (e.g. 1 MiB, well above any real Minds event) and cap total bytes read on the SSE leg. On overflow, cancel the reader and `return null` so the existing history-polling fallback takes over — the leg is already designed to degrade to polling on stream failure, so the recovery path costs nothing new. Add the same `maxResponseBytes` cap to `#requestJson` that `PublicBazaarClient` already implements.

**Already disclosed?**

no — no LIMITATIONS entry covers SSE buffer bounds or transport response-size limits

---

## 62. [LOW] upstream-chosen-error-code-reaches-cli-stdout

`packages/minds-adapter/src/http-client.ts:105` · status: `NEW` · evidence: `probe`

> Up to 64 bytes of attacker-chosen text from an upstream error body become `MindsApiError.code` and are printed by the live CLI

**Defect**

`errorFromResponse` extracts `body.error` (or `body.error.type` / `.subType`) and accepts it as the error `code` if it matches `SAFE_ERROR_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u`. That is not a fixed taxonomy — it is up to 64 characters of upstream-chosen text over a character set that covers base64url, JWT segments and most API-key formats. The `VerifiableMindsAdapter` correctly discards it (`normalizeError` maps everything to its own closed code set, and my leak probe confirms nothing reaches the thrown error, its stack, or any audit row). But callers that use `HttpMindsClient` directly do not: `scripts/live-minds.ts:93` (`renderFailure`) and `:190` (`doctor`) both do `typeof shaped.code === 'string' ? shaped.code : …` and hand it to `console.log(JSON.stringify(...))`.

**Failure scenario**

A hostile or compromised upstream — or one that reflects request material into `error.type`, which the file's own comment at line 84 anticipates — returns `{"error":"sk-live-…"}` on any read-only leg. `live-minds.ts doctor` or `reconcile` prints it as `mindsErrorCode` / `errorCode`, putting upstream-controlled text into the operator's console and log files under a field name that reads as a Continuum-classified machine code, immediately beside a `remediation` string that promises "error causes are never printed here".

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe4_leak.mjs

**Observed**

```
clean  error.message
clean  error.stack
clean  util.inspect(error)
clean  audit rows

--- now the same thing shaped like a plain string error field ---
MindsApiError.code as seen by every caller = "sk-live-CANARY0123456789abcdefXYZ"
  contains canary?  true
scripts/live-minds.ts renderFailure() would print:
{
  "outcome": "failed",
  "errorName": "MindsApiError",
  "errorCode": "sk-live-CANARY0123456789abcdefXYZ",
  "upstreamStatus": 500
}
```

**Suggested fix**

Make the code a closed set rather than a shape. Keep an allow-list of the error codes actually observed on this API and map anything else to `unrecognized_upstream_code`, optionally carrying a sha256-prefix of the raw value for correlation. If a free-form code must survive, shorten the bound hard (16 chars) and have `renderFailure`/`doctor` re-validate against the allow-list before printing.

**Already disclosed?**

partial — LIMITATIONS 20 asserts that adapter and live CLI reduce upstream errors to "固定分类、数字状态与非秘密标识符"; the identifier here is not from a fixed set and is chosen by the upstream

---

## 63. [LOW] vacuous-name-check-reported-as-passed

`packages/bazaar-trust-lens/src/analyze.ts:626` · status: `NEW` · evidence: `probe`

> `name_capability_mismatch` reports `not_detected` when the name makes no claim at all — a comparison that never ran, rendered as a passed check

**Defect**

`nameMismatch = nameRestricted && broadActionTools.length > 0`. When `restrictionClaim(candidate.name)` is false — i.e. the name never claimed to be read-only, so there is nothing to contradict — the signal falls to `not_detected` with the summary "No contradiction between a restrictive name claim and returned tools was detected." The `indeterminate` state exists in `TrustLensSignalFindingSchema` and is used one line above for `!usableTools`, and the sibling `declared_observed_scope_mismatch` signal correctly returns `indeterminate` when `candidate.description === null` for exactly the same reason — so the tri-state is understood elsewhere in the same function and simply not applied here. Renderers reinforce the mistake: `renderTextReport` prints `NOT_DETECTED` and `renderHtmlReport` gives it the `○` mark and the `--petrol` colour, the same visual treatment as a genuine pass, while `indeterminate` gets `?` and amber.

**Failure scenario**

An operator inspects a candidate named "Acme Suite" that exposes SendEmail, DeleteMessage and ChargeCard. The signals block shows two green `not_detected` lines at the top — `name_capability_mismatch` and `declared_observed_scope_mismatch` — before the red `detected` lines. The two green lines encode "we could not run this comparison", but read as "we ran it and it passed", exactly inverting the meaning for the one signal type an operator is most likely to scan first. This is the "missing field rendered as a safe value rather than unknown" pattern, and the identical candidate with a restrictive name (probe section 2) does produce `detected`, showing the check itself works.

**Reproduction**

cd /Users/r/Documents/ChatGPT/香港黑马 && /Users/r/.local/bin/node /private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/lens-minds/probe9_misc.mjs   # sections (1) and (2)

**Observed**

```
### (1) name_capability_mismatch on a candidate whose name claims NOTHING
  not_detected   name_capability_mismatch           No contradiction between a restrictive name claim and returned tools was detected.
  not_detected   declared_observed_scope_mismatch   No conservative declared-versus-observed scope mismatch was detected.
  detected       sensitive_action                   Returned metadata includes destructive, financial, or authority-changing action patterns.
  detected       external_side_effect               Returned tools suggest actions that can change or communicate through an external service.

### (2) same signal when a restrictive claim DOES exist
  detected       name_capability_mismatch           The name makes a restrictive claim while returned tools expose broader actions.
```

**Suggested fix**

Return `indeterminate` from `name_capability_mismatch` when `usableTools` is true but `nameRestricted` is false, with a summary that says so ("The name makes no restrictive claim, so there is nothing to contradict; this is not a finding of consistency."). Apply the same treatment to `declared_observed_scope_mismatch` when `descriptionRestricted` is false and no declared/observed count mismatch exists. Reserve `not_detected` for the case where a claim genuinely exists and genuinely is not contradicted.

**Already disclosed?**

partial — LIMITATIONS 71/78 disclose that the classifier is a bounded heuristic; they do not cover the signal layer collapsing "comparison not applicable" into the same state as "comparison passed" when the tri-state already exists

---

## 64. [LOW] worker-max-passes-never-terminates-and-fabricates-scan-receipts

`apps/worker/src/scanner.ts:211` · status: `NEW` · evidence: `probe`

> `CONTINUUM_WORKER_MAX_PASSES` never stops the worker; it emits a `scan_pass` receipt every interval forever for passes that did not run

**Defect**

`ContinuumScanner.scanOnce()` returns `[]` once `passes >= maxPasses`, but `runScannerLoop`'s timer only clears itself on `scanner.stopped` — a pass bound never sets that flag, and the worker process opts into `keepProcessAlive: true`, so the ref'd interval keeps the process alive indefinitely. Each tick then calls `onPass([])`, and `main()` prints `{"outcome":"scan_pass","results":[]}` — a receipt asserting a scan pass for a pass that was refused. Meanwhile `scanner.passes` stays at the bound, so the shutdown receipt reports `passes: 1` after eight `scan_pass` lines have been logged. The unit test `honours a hard pass bound` asserts exactly the `scanOnce() === []` behaviour that produces the spin, and never drives the loop with a bound, so the suite endorses it.

**Failure scenario**

An operator runs a deliberately bounded worker (`CONTINUUM_WORKER_MAX_PASSES=1`, e.g. from cron or a one-shot maintenance script) and expects it to exit. It never does: it holds a read-write SQLite connection on the authority database forever and appends one false `scan_pass` line per interval to the log. At the 300 s default that is 288 fabricated receipts per day per worker; a log-based monitor counting `outcome=scan_pass` sees activity that never happened, and a supervisor waiting for the process to exit hangs.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
CONTINUUM_DB_PATH=$S/p1/db/continuum.sqlite CONTINUUM_JOURNAL_ANCHOR_PATH=$S/p1/anchor/anchor.sqlite \
CONTINUUM_WORKSPACE_ID=wsp_00000000-0000-4000-8000-000000000001 \
CONTINUUM_OPERATOR_USER_ID=usr_00000000-0000-4000-8000-000000000002 \
CONTINUUM_WORKER_INTERVAL_MS=1000 CONTINUUM_WORKER_MAX_PASSES=1 \
  node /Users/r/Documents/ChatGPT/香港黑马/apps/worker/dist/src/bin.js > maxpasses.out 2>&1 &
sleep 8; kill -0 $! && echo STILL RUNNING; kill -TERM $!; cat maxpasses.out

**Observed**

```
STILL RUNNING after 8s (maxPasses=1, interval=1000ms) pid=59088
--- output ---
{"outcome":"scan_pass","results":[{"workspaceId":"wsp_...0001","at":"2026-08-10T11:58:05.529Z","emitted":0,...,"errors":[]}]}
{"outcome":"worker_started","workspaces":1,"intervalMs":1000,"maxPasses":1,"adapters":"none"}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"scan_pass","results":[]}
{"outcome":"worker_stopping","signal":"SIGTERM","passes":1}
```

**Suggested fix**

Expose `scanner.exhausted` (`maxPasses !== null && passes >= maxPasses`) and have `runScannerLoop` clear the interval when it becomes true, exactly as it does for `stopped`. In `main()`, treat exhaustion as normal completion: print `{"outcome":"worker_completed","passes":N}`, close the store and exit 0. Never call `onPass` for a pass that was refused. Add a loop-level test with `maxPasses` that asserts the timer stops and the callback is not invoked again.

**Already disclosed?**

no

---

## 65. [LOW] worker-reports-clean-passes-for-a-workspace-that-does-not-exist

`apps/worker/src/main.ts:89` · status: `NEW` · evidence: `probe`

> The worker reports error-free "nothing needs attention" passes forever for a workspace id that does not exist in the database

**Defect**

`readWorkerConfig` validates that each `CONTINUUM_WORKSPACE_ID` entry matches the `wsp_<uuidv4>` shape but never checks that the workspace exists in the database it just opened. `ContinuumScanner.#scanWorkspace` then runs the sweep, the unsettled-action scan and the plan scan against an unknown workspace; each returns empty without raising, so the pass result is `emitted: 0, expired: [], resurfaced: [], unsettledActions: [], capabilityGaps: [], blockedTaskIds: [], errors: []` — structurally identical to a healthy scan of a quiet workspace. The scanner's own header comment states the design rule "A scan that silently drops work reads as 'nothing needed doing'"; that is precisely what a mistyped workspace id produces. The worker suite never seeds any memory into any workspace (every scanner test in apps/worker/test/scanner.test.ts runs against an empty in-memory store), so the difference between "empty workspace" and "no such workspace" is untested.

**Failure scenario**

An operator copies the workspace id from the wrong place, or a workspace id is rotated, so `CONTINUUM_WORKSPACE_ID` names a workspace that does not exist (or is off by one character in the UUID body). The worker starts successfully, logs a clean `scan_pass` every interval with `errors: []`, and the owner concludes the resident scanner is watching their data. It is not: their real workspace's attention cards are never expired, never resurfaced, never emitted, and unsettled actions are never surfaced — silently, for as long as the worker runs.

**Reproduction**

S=/private/tmp/claude-501/-Users-r-Claude/0ba6a1b9-09a0-44f3-b2a6-f1ef0cf7ee6b/scratchpad/audit2/worker-broker-scripts
# fresh store, zero workspaces:
node -e "const{ContinuumSQLiteStore}=await import('/Users/r/Documents/ChatGPT/香港黑马/packages/storage-sqlite/dist/src/index.js');const s=ContinuumSQLiteStore.open({databasePath:process.argv[1],journalAnchorPath:process.argv[2]});console.log(JSON.stringify(s.status()));s.close();" $S/p1/db/continuum.sqlite $S/p1/anchor/anchor.sqlite
# then start the worker pointing at a workspace id that is not in it (see finding 7's command)

**Observed**

```
{
  "mode": "READ_WRITE",
  "workspaceCount": 0,
  "eventCount": 0,
  "anchor": "verified",
  "coverage": "all_authority_journals",
  "issues": []
}

{"outcome":"scan_pass","results":[{"workspaceId":"wsp_00000000-0000-4000-8000-000000000001","at":"2026-08-10T11:59:05.299Z","emitted":0,"expired":[],"resurfaced":[],"skippedByEmissionCap":0,"unsettledActions":[],"capabilityGaps":[],"blockedTaskIds":[],"errors":[]}]}
```

**Suggested fix**

After opening the store in `startWorker`, resolve each configured workspace id against the store (the projection already knows which workspaces exist — `status().workspaceCount` is derived from it) and fail closed through `fail()` with `worker_not_configured` naming the unknown ids. If a not-yet-created workspace must be tolerated, carry an explicit `workspaceKnown: false` field on `ScanPassResult` so a pass over an unknown workspace is never byte-identical to a pass over a quiet one.

**Already disclosed?**

no

---

## Refuted and latent — recorded so they are not re-investigated

### `A3` — REFUTED (none)

`apps/api/src/server.ts:2548`

REFUTED. The 500 handler's `error.message.slice(0, 512)` was real in the built artifact but no client-triggerable route was found that puts a filesystem path through it: 75 hostile-body requests across all 25 POST routes produced zero 500s, hostile export filenames produced 500s carrying only validator text, and a forced ENOTDIR was caught by the adapter and surfaced as a designed 200-body diagnostic (`result.observation.detail`), not as a 500. The current working tree has already replaced the handler with `{error:'internal_error', errorId}`, removing the mechanism entirely. Two smaller true statements survive: absolute paths do reach the client, but only via intentional fields (`observation.detail`, `/impact` `producedObjectId`) in 200 bodies on a loopback-only surface whose client is the operator; and the new `errorId` is generated at line 2550 but never logged, so an operator who reports one cannot have it looked up.

### `A5` — REFUTED (none)

`apps/api/src/server.ts:2184`

REFUTED. The /actions/execute presentation-hash guard is NOT defeatable by the 100-continue trick, and it was not timing luck that prevented it. The A1 window exists because the flag is read before `await body()`; on /actions/execute the body is awaited first, after which `getActionState` → hash check → compile → decide → `beginActionAttempt` runs as a single synchronous block with no await, making read-check-mutate atomic with respect to the event loop. 160 concurrent executes of one actionId across 20 trials produced exactly 20 effects, max attemptNumber 1, and 140 clean 409s; the exported file was written once. Note that docs/LIMITATIONS.md #51 already discloses the adjacent (and different) gap: the concurrent grant-usage-cap evidence is a storage-layer reduction rather than an end-to-end double executeAction.

### `A6` — REFUTED (none)

`apps/api/src/server.ts:2452`

REFUTED. `GET /api\status` returning 200 is standard WHATWG URL behaviour — for special schemes the parser maps `\` to `/` and resolves dot segments — and it is applied once, at `new URL(request.url ?? '/', 'http://127.0.0.1')` (apps/api/src/server.ts:2452), before every check. Because the Host, Origin and media-type checks read headers and every route match reads the already-normalised `url.pathname`, there is no path by which a normalisation quirk reaches a route the author did not intend or skips a check; percent-escapes are notably NOT decoded by the parser (`/api/%73tatus` stays a 404). The one surprising output, `//api/status` parsing as authority `api` with pathname `/status`, resolves to a 404 and the parsed authority is never used — only `pathname` and `searchParams` are read.

### `C2` — REFUTED (low)

`packages/contracts/src/agency.ts:429`

REFUTED as a digest collision or double-spend. boundedJsonParams (packages/contracts/src/agency.ts:429) is indeed permissive — ActionRequestSchema.parse accepts NaN, Infinity, undefined, functions and Symbols as param VALUES, and its 16,000-character size bound is bypassable (300,000 function-valued string keys serialize to `{}`, length 2, and parse successfully). But no two different action requests can ever share a confirmation digest: params reaches a digest only via sha256CanonicalJson in apps/api/src/server.ts:1791/1840 (actionRequestPresentation) and via cloneAndFreezeJson in ProposalGate.compileActionRequest (proposal-gate.ts:910), and BOTH route through assertPlainJsonData, which throws 'unsupported function value' / 'unsupported symbol value' / 'unsupported undefined value' / 'number is not finite' on every one of these shapes. The hostile request gets no digest at all, so it cannot collide with `{}`. The claim's specific sub-claim about Symbol keys is also wrong: zod's record DOES iterate symbol own-keys and rejects each with 'Invalid key in record'. Finally the whole class is unreachable over the only untrusted transport — readBody (server.ts:587) JSON.parses the body, and JSON has no literal for NaN, Infinity, undefined, functions or Symbols. The residual defect is quality-of-failure only: the schema's declared contract (a bounded JSON object) is looser than its imp …[truncated]

### `G1` — UNREACHABLE_IN_PRODUCT (low)

`packages/controller/src/policy.ts:120`

The default parameter `storedInputs: PolicyStoredInputs = emptyStoredInputs()` does contradict its own doc comment ('Kept explicit rather than defaulted: a caller that skips constraint resolution should have to say so, not get an empty set silently') — the signature provides exactly that silent default, and `emptyStoredInputs().delegation.granted` is `true`. But the claimed impact is wrong twice over. (1) Reachability: no production caller omits the argument; both gate call sites pass it, and `evaluateProposal` — although re-exported publicly from `@continuum/controller` — has no consumer outside the gate and its tests. (2) Magnitude: omitting storedInputs does NOT grant an autonomous bypass. It downgrades FORBIDDEN to CONFIRM_REQUIRED, never to ALLOW, because `baseVerdict` independently refuses non-human self-approval outside simulation. A CONFIRM_REQUIRED proposal from a non-human principal still requires a confirmation naming the workspace's registered operator (proposal-gate.ts:1325-1342). It also silently drops the constraint cap, which is the larger half of the omission. This is a latent API-shape hazard, not a live delegation bypass. For it to become live, a NEW caller of `evaluateProposal` would have to be added outside `ProposalGate` (e.g. a desk or preview surface calling the exported symbol with two arguments); today no such caller exists.

### `G3` — UNREACHABLE_IN_PRODUCT (low)

`packages/controller/src/proposal-gate.ts:1814`

The literal code observation is right — compensateAction re-checks the boundary at proposal-gate.ts:2041 and executeAction/reconcileAction do not — but both halves of the impact claim are wrong and the two unguarded methods behave completely differently. executeAction is fully covered one layer down: `beginActionAttempt` refuses with 'an action attempt cannot drift its action identity' (storage-sqlite/src/store.ts:7053-7058, comparing the started event's workspaceId to the authorized action's) BEFORE any effect runs — no file was written. reconcileAction is the one with no backstop at any layer: `commitActionTransition` only checks event.workspaceId === proposal.workspaceId (store.ts:6850), never against the stored action's workspace, so a forged reconcile wrote 2 action events and a gate receipt into foreign workspace B while flipping workspace A's action to settled_succeeded — a real INVARIANTS 6 break. It is nevertheless unreachable in the product: the only production caller of reconcileAction is apps/api/src/server.ts:1954, which obtains its CompiledProposal from `gate.compileActionReconciliation` (proposal-gate.ts:978), and that helper enforces the boundary. For this to go live, apps/api/src/server.ts's /actions/reconcile route (or any new reconcileAction caller) would have to stop using compileActionReconciliation and assemble the envelope itself. Severity is defense-in-d …[truncated]

### `G6` — REFUTED (none)

`packages/storage-sqlite/src/store.ts:5801`

REFUTED. The unconditional INSERT against a globally UNIQUE `proposal_id` is accurate as a code reading, but the premise — that a retry path can re-enter with the same proposalId and convert a rate-limit accounting step into a hard constraint error — is false. The CAS slice check voids a same-proposal replay (concurrent and sequential, both verified as void_stale) before `beginActionAttempt` runs; `#hasPreEffectMarker` covers both pre-effect kinds so compensation cannot double-consume; the one deterministic requestId in the repo advances its generation counter on every successful emission; and every HTTP route mints a fresh requestId. INSERT OR IGNORE would in fact be the wrong fix here: silently ignoring a duplicate consumption would be a way for a caller to spend a rate-limited effect without it being counted, whereas the UNIQUE constraint is a genuine last-line integrity assertion that the open-time verifier (store.ts:2514) already relies on. No change warranted.

### `K4` — UNREACHABLE_IN_PRODUCT (low)

`packages/controller/src/agency-desk.ts:419`

The mechanism is exactly as claimed but latent. When `maxNodes` > 64 is supplied, `traverseImpact` returns 66 affected with `truncated: false`, `buildRepairProposal` slices to 64 with no honesty note, and the recommendation then says '66 item(s)' while the record lists 64 — a real internal inconsistency (the 64-slice is itself forced by `RepairProposalSchema.affected.max(64)`). No production caller can reach it: the only caller is the `POST /agency/repair` route in `apps/api/src/server.ts`, which passes neither `maxNodes` nor `maxDepth`, and `RepairBodySchema` is `.strict()` with no fields for them. The `path.slice(0, 16)` half is unreachable by construction at any maxDepth ≤ 16 (measured longest path at the default maxDepth 8 was 2). For this to become live, the `/agency/repair` route would have to start forwarding caller-supplied `maxNodes`/`maxDepth`.

### `K6` — REFUTED (none)

`packages/controller/src/action-adapters.ts:343`

`verify()` does return the same `observedSha256` for a MISSING and for an EMPTY file, but that is not a defect with a reachable consequence, so the conflation claim is refuted on impact. The two states differ in the other two fields of `ActionVerifyResult` — `observedSummary` ('no exported file is present at the target path' vs 'read back 0 bytes from the exported brief') and `detail` (the ENOENT string vs null) — and both are persisted verbatim in the `OutcomeObservation`, so the durable record tells them apart. More decisively, `digestOf('')` can never be mistaken for success: `renderContinuityBrief` always emits at least the `# <title>` header block, so the expected body is never the empty string (measured: an empty store still yields sha256:97cc6d35…, not the empty-string digest e3b0c442…). Both states therefore land on the same non-matching branch, which is the correct outcome for each.

### `K7` — REFUTED (low)

`packages/controller/src/attention-rules.ts:181`

The scan is real and linear — measured ~0.1 ms per receipt, 313 ms for `listGateReceipts` plus 406 ms for the rule's derive at 3,200 receipts — but the finding as framed is wrong on both counts. First, the comment does not claim the scan is bounded: it says the RULE's output cannot grow without limit as the receipt trail grows, and that is true and confirmed by the probe (`seeds` stayed bounded by the 3-day `NOTIFY_WINDOW_MS`, 0 here because `memory.note.capture` does not set `notifyOwner`). Second, the underlying cost is already candidly disclosed, by name, in docs/LIMITATIONS.md entry 64, which explicitly states that `listGateReceipts` is an unfiltered whole-table load with several hot callers and that no measurement had been taken. Growth is linear, not the quadratic blowup that entry 48 records as a fixed CRITICAL, and the sweep runs on an operator-set interval of at least 1,000 ms (`apps/worker/src/scanner.ts`), so sub-second scan time at 3,200 receipts is not a denial of service. The measurement above is the one new thing here.

### `S3` — REFUTED (none)

`packages/storage-sqlite/src/store.ts:1448`

Not superlinear, and the numbers are roughly 2x too high. The fitted exponent over 1,500→24,000 events is 1.023 (log-log least squares, 5 points), i.e. flat linear, with doubling ratios 1.91 / 2.71 / 1.47 / 2.04 and no inflection through 24,000 events / 51.9 MiB. Measured open at 12,000 events is 1.83 s, not ~4.1 s, and the split is rebuild ~0.84 s vs verify+rest ~0.99 s — the reverse of the claimed 1.26 s verify + 2.95 s rebuild. Extrapolating the linear fit gives ~18 s at 100k, not ~56 s. Linear growth of open cost with no retention or compaction policy is already disclosed honestly in docs/LIMITATIONS.md item 44, so the only novelty was the measurement, and the measurement contradicts the candidate. The real distance to trouble is enormous: the live database holds 8 memory events and 14 audits, about three orders of magnitude below the smallest size measured here. The one genuine contribution is the missing datum LIMITATIONS 44 asks for: no inflection exists up to 24,000 events, and the constant is ~0.155 ms/event on this machine.

### `Y1` — REFUTED (low)

`packages/agency/src/context-compiler.ts:370`

No longer a live defect — do not file a fix. Reproduced against the stale dist build (14 items dropped with 0 `excluded` entries), but packages/agency/src/context-compiler.ts was rewritten at 08-10 21:42:26 by a concurrent session in this same working tree: both openAttentionCardIds and availableCapabilities now go through budgetTrim and register `attention:<id>` / `capability:<id>` exclusions, withOverflowNote now records into `excluded` too, and a regression test covers it. Two corrections to the candidate for the record: the count was '10 of 12 lists announced their truncation (7 via excluded, 3 via a self-declaring overflow note); 2 sliced silently', not 8 of 10; and the availableCapabilities half was never reachable anyway — CAPABILITY_REGISTRY is compile-time code with 26 entries against a limit of 64, and LIMITATIONS 27 states the runtime never self-expands it, so only the openAttentionCardIds half (fed unbounded from store.listAttentionItems(active|snoozed) and exposed at GET /context) could ever overflow. The only residual action is that packages/agency/dist is stale relative to src; anything importing dist still has the old behaviour.

### `Y2` — UNREACHABLE_IN_PRODUCT (low)

`packages/agency/src/impact-graph.ts:117`

The off-by-one is real and I reproduced it: traverseImpact's post-loop check `if (!truncated && frontier.length > 0)` (packages/agency/src/impact-graph.ts:117) fires whenever depth reaches maxDepth with a non-empty frontier, without asking whether those frontier nodes have any unseen dependents — so a chain exactly maxDepth deep that was fully explored is reported truncated:true, and summarizeRepair prints 'Coverage limit: … deeper dependents were not examined' when nothing was missed. But the candidate's reachability claim is wrong: the deepest chain the declarable edge set can produce is 6 hops (from a corrected memory: memory <- constraint <- decision <- goal <- task <- action -> external_object), and /agency/repair uses the default maxDepth of 8, so the false warning cannot appear in the product today. It errs conservatively in any case (over-warning, never under-reporting). For it to become live, either apps/api/src/server.ts:2252 would have to start passing a maxDepth at or below the real chain depth (buildRepairProposal already accepts the option), or a new declarable edge kind would have to lengthen chains past 7 hops — e.g. memory->memory derivation edges, task->task dependency edges, or decision supersession edges.

### `Y5` — UNREACHABLE_IN_PRODUCT (low)

`packages/reconciliation/src/usage-reconciliation.ts:66`

The prototype-pollution mechanism is real and I reproduced it: completedByTask is a bare `{}` (packages/reconciliation/src/usage-reconciliation.ts:66) and `completedByTask[k] = (completedByTask[k] ?? 0) + 1` on an inherited key yields a string, so Object.values(...).reduce concatenates and assessment.localCompletionsInWindow becomes garbage of type string. The candidate is right that 'constructor' is the string-corrupting case and slightly wrong about '__proto__': that one does not corrupt, it silently discards the count (the __proto__ setter ignores the string assignment), which is the quieter undercount. But audit.task is never attacker- or upstream-influenced: it is written only by our own code through a closed six-value enum, enforced twice (MindsTaskSchema at the adapter boundary and a hard allowlist in store.ts:4162-4174), and the only caller reads it back from that same table. The gap is that LocalAuditSummarySchema declares `task: z.string()` (line 17), i.e. the reconciliation package's own contract is wider than every producer. It becomes live only if a caller feeds buildCognitionUsageReport audits from somewhere other than listMindsAuditRecords — e.g. a future multi-provider audit trail, or a platform-side usage import.

### `Y6` — REFUTED (low)

`packages/reconciliation/src/usage-reconciliation.ts:64`

Refuted as a defect with impact. The comparator at packages/reconciliation/src/usage-reconciliation.ts:64 is indeed not a valid comparator (it returns 1 for equal timestamps instead of 0), but it does not reorder ties: for equal elements it degenerates to 'a is not less than b', which is exactly what V8's binary-insertion sort and TimSort merge treat as 'keep the earlier element first', so the sort stays order-preserving. 325,000 constructed arrays across every size band produced zero STARTED/COMPLETED inversions, and the production input is already in append order (ORDER BY audit_sequence), so a same-millisecond pair cannot invert. The claimed impact is independently false: report.local.danglingStartedIds is only printed by the `reconcile` CLI output; the spend block is a separate SQL NOT EXISTS query in live-gates.ts:131, and the acknowledge path (CONTINUUM_ACKNOWLEDGE_DANGLING, LIMITATIONS 76) hangs off that query, not off this report. Residual: relying on V8's tie behaviour with a spec-invalid comparator is a latent robustness issue only — ECMAScript leaves the result implementation-defined for an inconsistent comparator.

### `Y7` — UNREACHABLE_IN_PRODUCT (low)

`packages/controller/src/proposal-gate.ts:611`

The mechanism is real — #scopeForProposal (packages/controller/src/proposal-gate.ts:609-615) accepts any string starting with '/' without validating it, and resolveDelegation -> grantScopeContains does parse it, so a malformed value would throw a ZodError out of the gate for a non-human principal holding a matching live grant (human principals short-circuit at delegation.ts:76; a principal with no matching grant never reaches the parse). But it is unreachable: no production caller can supply an unvalidated scopePath. Every HTTP route that carries one validates with MemoryScopePathSchema and refuses with HTTP 400 — verified for /continue-work (the mind_seat, i.e. non-human, path), /notes, and /actions/request (whose strict body has no scopePath key at all, so action proposals always evaluate at '/'). The candidate's specific prediction — 'VERIFY the throw escapes as a 500 rather than a refusal' — is refuted: it is a 400 refusal at the boundary. This is a defence-in-depth gap only: it becomes live the moment a new gate compile* method or API body schema places a `scopePath` key into the proposal input from a plain `z.string()` field (GateReviewRequestSchema:200 already has such a field, `correction.scopePath: z.string().optional()`, safe today only because it stays nested under `correction` and #scopeForProposal reads the top level).

## Provenance

- Baseline gate run at 19:20 on source fingerprint `aa67dadd…7190` (tracked+untracked, excluding ignored): **exit 0**.
- The same fingerprint was re-computed after the gate and after every probe: unchanged — the test suite writes nothing back into the repo.
- At 22:2x the fingerprint had moved to `25b08c98…8b25` and `git status` had grown 95 → 110 entries. Files changed during the audit include
  `storage-sqlite/src/store.ts`, `memory-kernel/src/digest.ts`, `minds-adapter/src/http-client.ts`, `colophon-seal/src/verifier.ts`,
  `controller/src/{action-adapters,proposal-gate}.ts`, `apps/{api,web,desktop,worker}`, and `scripts/build-desktop-app.ts`.
  A recovery point `CONTINUUM-FULL-AUDIT-REPAIR-BASELINE-20260810-212011-71b0dc19` was registered in `BACKUP_MANIFEST.md` at 21:20 by that session.
- Consequence: findings were derived against the 19:20 bytes. Re-verify before fixing.

## Follow-ups this dossier does NOT do

- `FILE_REGISTRY.md` was not updated to register this document, because that file was being concurrently edited. Register it before committing.
- No `LIMITATIONS.md` entries were added or corrected. Several findings note where an existing entry over- or under-states the code.
