import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';

import { CAPABILITY_REGISTRY } from '../packages/controller/src/capabilities.ts';

const html = readFileSync(resolve('apps/web/index.html'), 'utf8');

/** Rebuild a value created inside a VM realm so deepStrictEqual can compare it. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

test('every capability literal in the shipped web client exists in the canonical registry', () => {
  const registered = new Set<string>(
    CAPABILITY_REGISTRY.map((definition) => definition.capabilityId),
  );
  const literals = [
    ...html.matchAll(
      /["']((?:memory|conflict|source|recall|simulation|attention|colophon|agency|action|export)\.[a-z][a-z.-]+)["']/gu,
    ),
  ].map((match) => match[1] as string);
  assert.ok(literals.length > 0, 'web capability inventory is empty');
  for (const capabilityId of new Set(literals)) {
    assert.equal(
      registered.has(capabilityId),
      true,
      `web client references unknown capability ${capabilityId}`,
    );
  }
});

test('the Continuity Desk gives standalone selects accessible names', () => {
  assert.match(
    html,
    /<select id="note-type" aria-label="记忆类型">/u,
  );
  assert.match(
    html,
    /<select id="cns-cap" aria-label="约束裁决上限">/u,
  );
});

test('every standalone Continuity Desk field has a stable accessible name', () => {
  const labelledFieldIds = [
    'note-subject',
    'note-claim',
    'note-note',
    'note-scope',
    'brief',
    'intent-title',
    'intent-goal',
    'intent-allowed',
    'intent-forbidden',
    'intent-scope',
    'intent-reason',
    'cns-statement',
    'cns-prefix',
    'cns-scope',
    'act-title',
    'act-file',
  ];
  for (const id of labelledFieldIds) {
    assert.match(
      html,
      new RegExp(`<(?:input|textarea) id="${id}"[^>]+aria-label="[^"]+"`, 'u'),
      `${id} is missing an accessible name`,
    );
  }
});

test('dynamic status regions expose valid accessibility semantics', () => {
  assert.match(
    html,
    /<div id="toast" role="status" aria-live="polite" aria-atomic="true"><\/div>/u,
  );
  assert.match(
    html,
    /id="trust-confirmation" role="status" aria-live="polite" aria-atomic="true"/u,
  );
  assert.match(
    html,
    /id="colophon-confirm-error"[^>]+role="alert"[^>]+aria-live="assertive"/u,
  );
});

test('the Continuity Desk declares its language and document landmarks', () => {
  assert.match(html, /<html lang="zh-Hans">/u);
  assert.match(html, /<main>/u);
  assert.match(html, /<footer>/u);
});

test('Colophon is the primary Continuum product surface with creator-facing landmarks', () => {
  assert.match(
    html,
    /<title>Continuum Colophon — Verifiable Lineage for Persistent Minds<\/title>/u,
  );
  assert.match(
    html,
    /<section id="sec-colophon"[^>]+aria-labelledby="colophon-title">/u,
  );
  assert.match(html, /<h2 class="colophon-wordmark" id="colophon-title">/u);
  assert.match(html, /aria-label="Colophon 项目目录"/u);
  assert.match(html, /id="colophon-projects"[^>]+aria-live="polite"/u);
  assert.match(html, /id="colophon-studio"[^>]+aria-live="polite"/u);
});

test('Colophon makes the handoff and claim boundaries visible instead of implying automation', () => {
  assert.match(html, /0 Minds calls · 0 publication/u);
  assert.match(html, /预览写入 0 个权威事件/u);
  assert.match(html, /Prepared — not disclosed/u);
  assert.match(html, /provider_unknown/u);
  assert.match(html, /propagation_status/u);
  assert.match(html, /operator_attested/u);
  assert.match(html, /不是法律作者资格/u);
  assert.doesNotMatch(html, /Continuum 会自动发给 Minds/u);
});

test('every Colophon authority mutation uses a separate exact confirmation dialog', () => {
  assert.match(
    html,
    /<dialog id="colophon-confirm"[^>]+aria-labelledby="colophon-confirm-title">/u,
  );
  assert.match(html, /id="colophon-confirm-hash"/u);
  assert.match(html, /id="colophon-confirm-presentation"/u);
  assert.match(html, /CONFIRM_REQUIRED · high risk · one-time request/u);
  assert.match(
    html,
    /post\(wsPath\("\/colophon\/prepare"\), body\)/u,
  );
  assert.match(
    html,
    /executionPath: "\/colophon\/execute"/u,
  );
  assert.match(html, /post\(wsPath\(prepared\.executionPath\)/u);
  assert.match(html, /id="colophon-confirm-cancel"/u);
  assert.match(html, /el\("colophon-confirm-cancel"\)\.focus\(\)/u);
  assert.doesNotMatch(html, /el\("colophon-confirm-execute"\)\.focus\(\)/u);
  assert.match(html, /COLOPHON_CONFIRM_RETURN_FOCUS/u);
});

test('the local desk keeps failures visible and rejects stale async responses', () => {
  assert.match(html, /async function retryBoot\(\)/u);
  assert.match(html, /retryBoot[^]*fatal\("\u521d\u59cb\u5316\u5931\u8d25\u3002"/u);
  assert.match(html, /id="colophon-detail-status"[^>]+role="status"/u);
  assert.match(
    html,
    /async function loadSelectedColophonProject\([^)]*\)[^]*Promise\.allSettled/u,
  );
  for (const generation of [
    'REFRESH_GENERATION',
    'COLOPHON_LOAD_GENERATION',
    'TRUST_SEARCH_GENERATION',
    'TRUST_INSPECT_GENERATION',
    'TRUST_PREPARE_GENERATION',
  ]) {
    assert.match(html, new RegExp(`let ${generation} = 0`, 'u'));
  }
  assert.match(html, /new AbortController\(\)/u);
  assert.match(html, /API_READ_TIMEOUT_MS/u);
  assert.match(html, /API_MUTATION_TIMEOUT_MS/u);
  assert.match(html, /\u516c\u5f00\u76ee\u5f55\u8bfb\u53d6\u5931\u8d25/u);
});

test('Trust Lens paid explanation travels only the durable Minds task protocol', () => {
  // The variant is a named constant passed through the shared durable-task
  // plumbing (W3.3 parameterization); the constant itself still pins the
  // exact variant string, so no other paid surface can borrow this flow.
  assert.match(
    html,
    /const TRUST_TASK_VARIANT = "explanation\.personal_trust_lens"/u,
  );
  assert.match(html, /taskVariant: TRUST_TASK_VARIANT/u);
  assert.match(
    html,
    /candidateFingerprint: TRUST_REPORT\.observableSurfaceFingerprint/u,
  );
  assert.match(html, /wsPath\("\/minds-tasks\/prepare"\)/u);
  // The restored personal layer travels in the prepare request: question,
  // temporary statement, scope, and the explicit memory bindings the owner
  // checked — server-revalidated, never client-trusted.
  assert.match(
    html,
    /question,\n\s*temporaryContext,\n\s*scopePath,\n\s*selectedExactBindings,\n\s*selectedParentBindings,/u,
  );
  assert.match(html, /\/minds-tasks\/egress-candidates\?scopePath=/u);
  assert.match(html, /id="trust-memory-picker"/u);
  assert.match(html, /id="trust-question"/u);
  assert.match(html, /id="trust-context-note"/u);
  // A stale prepare response must never repopulate another candidate's
  // confirmation area.
  assert.match(
    html,
    /if \(generation !== TRUST_PREPARE_GENERATION\) return;/u,
  );
  // The confirmation grid renders the personal layer from the server-bound
  // disclosure, not from local form state, and no hardcoded zero-memory
  // claim survives.
  assert.match(html, /disclosure\.question \? esc\(disclosure\.question\)/u);
  assert.match(html, /disclosure\.personalMemoryCount/u);
  assert.doesNotMatch(html, /不披露任何 Continuum 个人记忆/u);
  // Saved v2 explanations echo their personal layer from the server-side
  // Preparation join, and an unavailable preparation is said out loud rather
  // than rendered as "no personal layer".
  assert.match(html, /entry\.personalLayer \?\? null/u);
  assert.match(html, /个人层仍由 contextSha256 密码学绑定/u);
  // Confirm echoes the preview's binding hashes and authority head verbatim.
  assert.match(html, /wsPath\("\/minds-tasks\/confirm"\)/u);
  assert.match(html, /confirmationToken: preview\.confirmationToken/u);
  assert.match(html, /prepareRequestSha256: preview\.prepareRequestSha256/u);
  assert.match(
    html,
    /renderedManifestSha256: preview\.renderedManifestSha256/u,
  );
  assert.match(html, /authorityHead: preview\.authorityHead/u);
  // A preview claiming any performed external effect is refused client-side.
  assert.match(html, /preview\.providerMessagePostsPerformed !== 0/u);
  assert.match(html, /preview\.externalWritesPerformed !== 0/u);
  // The retired synchronous paid endpoint must never be referenced again.
  assert.doesNotMatch(html, /trust-lens\/explain/u);
  // A fresh report invalidates any pending authorization preview.
  assert.match(
    html,
    /renderTrustReport\(TRUST_REPORT\);\n\s*el\("trust-ask"\)\.style\.display = "block";\n\s*invalidateTrustPreparation\(\);/u,
  );
  // Unknown confirm outcomes stay retryable; rejections force re-prepare.
  assert.match(
    html,
    /error\.code === "timeout" \|\| error\.code === "offline"/u,
  );
  assert.match(html, /clearTrustPreparationForRetry\([^)]*\)/u);
  assert.match(html, /必须重新准备付费任务授权/u);
  // The bearer token is posted, never rendered into markup.
  assert.doesNotMatch(
    html,
    /confirmationToken[^\n]*(?:textContent|innerHTML|esc\()/u,
  );
});

test('CONFIRM_REQUIRED desk paths never fetch a hash and mutate in the same click', () => {
  assert.match(html, /let DESK_CONFIRMATION = null/u);
  assert.match(html, /function openDeskConfirmation\(/u);
  assert.match(html, /async function executeDeskConfirmation\(\)/u);
  assert.match(
    html,
    /onclick="run\(this, executePreparedConfirmation\)"/u,
  );
  assert.doesNotMatch(
    html,
    /return post\(wsPath\("\/agency\/declare"\)/u,
  );
  assert.doesNotMatch(
    html,
    /renderedContextSha256: await actionRequestHash/u,
  );
  assert.doesNotMatch(
    html,
    /async function captureNote\([^]*published[^]*post\(wsPath\("\/notes"\)/u,
  );
  assert.doesNotMatch(
    html,
    /async function promote\([^]*published[^]*post\(wsPath\("\/promote"\)/u,
  );
  assert.doesNotMatch(html, /onclick="[^"]*\breview\(/u);
  assert.doesNotMatch(html, /onclick="[^"]*\brunAction\(/u);
  assert.doesNotMatch(html, /onclick="[^"]*\brecoverAction\(/u);
  assert.doesNotMatch(html, /\bconfirm\s*\(/u);
  const closeSource = /function closeColophonConfirmation\(\)[^]*?(?=\nasync function executePreparedConfirmation)/u.exec(html)?.[0];
  assert.ok(closeSource, 'confirmation cancel/close source is absent');
  assert.doesNotMatch(closeSource, /\bpost\s*\(/u, 'cancel must perform zero writes');
});

test('the desk renders every authority mutation from the exact server object', () => {
  assert.match(
    html,
    /requireServerPresentation\(published, "\/agency\/presentation"\)/u,
  );
  assert.match(html, /presentation: exact\.presentation/u);
  assert.match(html, /changeSummary: exact\.presentation\.changeSummary/u);
  assert.match(html, /presentationKey: "executePresentation"/u);
  assert.match(html, /presentationKey: "reconcilePresentation"/u);
  assert.match(html, /presentationKey: "compensatePresentation"/u);
  assert.match(html, /"request" in exact\.presentation/u);
  assert.match(html, /params: exact\.presentation\.params/u);
  assert.match(html, /goalId: exact\.presentation\.goalId/u);
  assert.match(html, /taskId: exact\.presentation\.taskId/u);
  assert.match(html, /memory\.reviewPresentation\?\.\[action\]/u);
  assert.match(
    html,
    /el\("colophon-confirm-presentation"\)\.textContent = colophonJson\(view\.presentation\)/u,
  );
  for (const mutationPath of [
    '/agency/declare',
    '/actions/request',
    '/actions/execute',
    '/actions/reconcile',
    '/actions/compensate',
    '/review',
    '/notes',
    '/promote',
    // "Needs your decision" has to have a place to decide.
    '/agency/resolve',
  ]) {
    assert.match(
      html,
      new RegExp(`mutationPath: "${mutationPath.replaceAll('/', '\\/')}"`, 'u'),
    );
  }
  assert.match(html, /完整 server presentation/u);
  assert.match(html, /presentation is stale/u);
  assert.doesNotMatch(html, /当前 \/(?:notes|promote|actions)\/presentation 只返回哈希/u);
  assert.doesNotMatch(html, /GET \/pending 只返回哈希/u);
});

test('low-risk attention actions execute in one click yet never bypass the server presentation', () => {
  assert.match(html, /async function runAttentionAction\(cardId, action, snoozedUntil\)/u);
  assert.match(
    html,
    /post\(wsPath\(`\/attention\/\$\{cardId\}\/presentation`\), \{ action, snoozedUntil \}\)/u,
  );
  assert.match(
    html,
    /requireServerPresentation\(published, `\/attention\/\$\{cardId\}\/presentation`\)/u,
  );
  assert.match(html, /action: exact\.presentation\.action/u);
  assert.match(html, /snoozedUntil: exact\.presentation\.snoozedUntil/u);
  assert.match(html, /renderedContextSha256: exact\.renderedContextSha256/u);
  // Historical direct-mutation entry points stay banned: nothing may post an
  // attention mutation without first holding the exact server presentation.
  assert.doesNotMatch(html, /async function actCard\(/u);
  assert.doesNotMatch(html, /async function snoozeCard\(/u);
  // attention.view / attention.dismiss are catalogued approval-free, so the
  // interstitial dialog is gone…
  assert.doesNotMatch(html, /审阅注意力卡片/u);
  // …while CONFIRM_REQUIRED capabilities keep the two-step dialog flow.
  assert.match(html, /function openDeskConfirmation\(/u);
});

test('one attention click posts presentation-then-mutation and reports the precise receipt', async () => {
  const actionSource = /async function runAttentionAction\([^]*?(?=\n\/\*\* The receipt keeps)/u.exec(html)?.[0];
  const textSource = /function attentionResultText\([^]*?(?=\nasync function runSnoozeCard)/u.exec(html)?.[0];
  assert.ok(actionSource, 'attention action source is absent');
  assert.ok(textSource, 'attention receipt text source is absent');

  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const shownReceipts: Array<{ anchorId: string; html: string }> = [];
  const toasts: string[] = [];
  let refreshes = 0;
  const hash = `sha256:${'c'.repeat(64)}`;
  const until = '2026-08-14T22:00:00.000Z';
  const presentation = {
    protocol: 'continuum.attention-action-presentation.v1',
    card: { cardId: 'atc_00000000-0000-4000-8000-000000000000', title: 'Follow up' },
    action: 'snoozed',
    snoozedUntil: until,
  };
  const context: Record<string, unknown> = {
    ApiError: class ApiError extends Error { status = 0; },
    esc: (value: unknown) => String(value),
    toast: (value: string) => { toasts.push(value); },
    showReceipt: (anchorId: string, receiptHtml: string) => {
      shownReceipts.push({ anchorId, html: receiptHtml });
    },
    refresh: async () => { refreshes += 1; },
    wsPath: (path: string) => path,
    localTime: (value: unknown) => String(value),
    outcomeLabel: (value: unknown) => String(value),
    receiptText: (receipt: { outcome?: unknown }) => String(receipt?.outcome),
    requireServerPresentation: (response: Record<string, unknown>) => ({
      presentation: response['presentation'],
      renderedContextSha256: response['renderedContextSha256'],
    }),
    requireServerPresentationFields: (
      candidate: Record<string, unknown>,
      _endpoint: string,
      expected: Record<string, unknown>,
    ) => {
      for (const [field, value] of Object.entries(expected)) {
        assert.equal(candidate[field], value);
      }
      return candidate;
    },
    post: async (path: string, body: Record<string, unknown>) => {
      calls.push({ path, body });
      if (path.endsWith('/presentation')) {
        return {
          presentation: {
            ...presentation,
            action: body['action'],
            snoozedUntil: body['snoozedUntil'] ?? null,
          },
          renderedContextSha256: hash,
        };
      }
      return { outcome: 'confirmed_executed', receipt: { outcome: 'confirmed_executed' } };
    },
  };
  new Script(
    `${actionSource}\n${textSource}\n` +
      'globalThis.runAction = runAttentionAction;',
  ).runInNewContext(context);

  const runAction = context['runAction'] as (
    cardId: string,
    action: string,
    snoozedUntil: string | null,
  ) => Promise<void>;
  await runAction(presentation.card.cardId, 'snoozed', until);
  assert.deepEqual(calls.map(({ path }) => path), [
    `/attention/${presentation.card.cardId}/presentation`,
    `/attention/${presentation.card.cardId}`,
  ]);
  // The mutation echoes the exact server hash and server-confirmed values.
  assert.equal(calls[1]?.body['renderedContextSha256'], hash);
  assert.equal(calls[1]?.body['action'], 'snoozed');
  assert.equal(calls[1]?.body['snoozedUntil'], until);
  // The receipt names the snooze deadline instead of a generic "executed" —
  // and because the snoozed card leaves the active surface on refresh, the
  // receipt anchors to the persistent desk slot with the card title, not to
  // the card DOM that is about to disappear.
  assert.equal(shownReceipts.length, 1);
  assert.equal(shownReceipts[0]?.anchorId, 'desk-last-action');
  assert.match(shownReceipts[0]?.html ?? '', /已暂缓至/u);
  assert.match(shownReceipts[0]?.html ?? '', /Follow up/u);
  assert.ok((shownReceipts[0]?.html ?? '').includes(until));
  assert.match(toasts[0] ?? '', /已暂缓至/u);
  assert.equal(refreshes, 1);

  // "viewed" keeps the card on the surface, so its receipt stays anchored to
  // the card itself.
  await runAction(presentation.card.cardId, 'viewed', null);
  assert.equal(shownReceipts.length, 2);
  assert.equal(shownReceipts[1]?.anchorId, presentation.card.cardId);
  assert.match(shownReceipts[1]?.html ?? '', /已记录/u);
});

test('a mutation receipt survives the automatic refresh until the next user action', () => {
  assert.match(html, /let LAST_RECEIPT = null/u);
  assert.match(
    html,
    /const showReceipt = \(anchorId, html\) => \{\s+LAST_RECEIPT = \{ anchorId, html \}/u,
  );
  assert.match(
    html,
    /const receiptLine = \(anchorId\) => \{[^]*LAST_RECEIPT\?\.anchorId === anchorId/u,
  );
  assert.match(html, /\$\{receiptLine\(memory\.memoryId\)\}/u);
  assert.match(html, /\$\{receiptLine\(card\.cardId\)\}/u);
  // The desk-level slot renders in every desk branch — including the empty
  // ones a departing card leaves behind — so a receipt for an acted,
  // dismissed, or snoozed card survives the refresh that removes its card.
  assert.match(html, /receiptLine\("desk-last-action"\)/u);
  assert.match(html, /el\("desk"\)\.innerHTML = deskReceipt \+/u);
  // Beyond-budget attention cards render collapsed but operable through the
  // exact same card template (and click path) as pushed cards.
  assert.match(html, /queryable\.map\(attentionCard\)/u);
  assert.match(html, /预算外可查询卡片/u);
  assert.match(
    html,
    /async function run\(button, task\) \{\s+if \(button\?\.disabled\) return;\s+clearLastReceipt\(\);/u,
  );
  assert.match(
    html,
    /if \(prepared\.onSuccess\) await prepared\.onSuccess\(result\);\s+await refresh\(\);/u,
  );
});

test('server-presentation guard rejects a hash without the object it authenticates', () => {
  const match = /\/\* SERVER_PRESENTATION_GUARD_START \*\/(?<source>[^]*?)\/\* SERVER_PRESENTATION_GUARD_END \*\//u.exec(html);
  assert.ok(match?.groups?.['source'], 'server-presentation guard source is absent');
  const context: Record<string, unknown> = {};
  new Script(
    `${match.groups['source']}; ` +
      'globalThis.guard = requireServerPresentation; ' +
      'globalThis.guardFields = requireServerPresentationFields;',
  ).runInNewContext(context);
  const guard = context['guard'] as (
    response: unknown,
    endpoint: string,
    presentationKey?: string,
    hashKey?: string,
  ) => { presentation: unknown; renderedContextSha256: string };
  assert.throws(
    () => guard({ renderedContextSha256: `sha256:${'a'.repeat(64)}` }, '/hash-only'),
    /完整 server presentation/u,
  );
  const presentation = { protocol: 'example.v1', request: { fileName: 'brief.md' } };
  const guarded = guard(
    { presentation, renderedContextSha256: `sha256:${'b'.repeat(64)}` },
    '/complete',
  );
  assert.equal(guarded.presentation, presentation);
  assert.equal(guarded.renderedContextSha256, `sha256:${'b'.repeat(64)}`);
  // A bare 64-hex digest is what the server has NEVER emitted; the guard must
  // refuse it, or this test agrees with a broken guard by construction again.
  assert.throws(
    () => guard({ presentation, renderedContextSha256: 'c'.repeat(64) }, '/bare-hex'),
    /完整 server presentation/u,
  );
  const guardFields = context['guardFields'] as (
    presentation: Record<string, unknown>,
    endpoint: string,
    expected: Record<string, unknown>,
  ) => Record<string, unknown>;
  assert.equal(
    guardFields(
      { protocol: 'example.v1', operation: 'execute' },
      '/operation',
      { protocol: 'example.v1', operation: 'execute' },
    ).operation,
    'execute',
  );
  assert.throws(
    () => guardFields(
      { protocol: 'example.v1', operation: 'compensate' },
      '/operation',
      { protocol: 'example.v1', operation: 'execute' },
    ),
    /与刚才选择的操作不一致/u,
  );
});

test('each confirmation validates the operation identity before opening the dialog', () => {
  for (const field of [
    'continuum.agency-declaration-presentation.v1',
    'continuum.action-request-presentation.v1',
    'continuum.action-operation-presentation.v1',
    'continuum.attention-action-presentation.v1',
    'continuum.review-presentation.v1',
    'continuum.simulation-promotion-presentation.v1',
    'note.capture',
  ]) {
    assert.match(html, new RegExp(field.replaceAll('.', '\\.'), 'u'));
  }
  assert.match(html, /operation,\n\s+actionId: action\.actionId/u);
  assert.match(html, /memoryId: memory\.memoryId,\n\s+version: memory\.version,\n\s+action,/u);
  assert.match(html, /presentation\.simulation\?\.simulationId !== simulationId/u);
  assert.match(html, /exact\.presentation\.card\?\.cardId !== cardId/u);
});

test('the Continuity Desk exposes an evidence-backed conflict resolution flow', () => {
  assert.match(html, /\["conflicts", "\/conflicts"\]/u);
  assert.match(html, /continuum\.conflict-review-case\.v1/u);
  assert.match(html, /continuum\.conflict-resolution-presentation\.v1/u);
  for (const action of [
    'KEEP_EXISTING',
    'SUPERSEDE_EXISTING',
    'MERGE_INTO_NEW',
    'SPLIT_SCOPE',
  ]) {
    assert.match(html, new RegExp(action, 'u'));
  }
  assert.match(html, /proposalSource/u);
  assert.match(html, /evidenceBindings/u);
  assert.match(html, /prepareConflictResolution/u);
  assert.match(html, /renderConflictCases/u);
});

test('a repair proposal can actually be decided, not only displayed', () => {
  // The panel used to say "this needs your decision" and give the owner no
  // way to decide: the resolve route shipped, the surface never did.
  assert.match(html, /\["repairs", "\/repairs"\]/u);
  assert.match(html, /continuum\.repair-proposal\.v1/u);
  assert.match(html, /prepareRepairResolution\(index, status\)/u);
  for (const status of ['accepted', 'dismissed']) {
    assert.match(
      html,
      new RegExp(`prepareRepairResolution\\(\\$\\{index\\},'${status}'\\)`, 'u'),
    );
  }
  // The decision goes through the same presentation-then-confirm path as
  // every other authority mutation, and carries the required note.
  assert.match(html, /prepareRecordResolution\(\s*record,\s*status,/u);
  assert.match(html, /el\(`repair-note-\$\{index\}`\)\.value/u);
  assert.match(html, /mutationPath: "\/agency\/resolve"/u);
  // Handled proposals are demoted, not hidden: a dismissal the owner cannot
  // see afterwards is indistinguishable from one that never wrote.
  assert.doesNotMatch(html, /repairs \?\? \[\]\)\.filter\(\(r\) => r\.status === "open"\)/u);
  assert.match(html, /受影响对象与推导路径/u);
});

test('action controls are rendered only from server-published legal operations', () => {
  assert.match(html, /a\.availableOperations/u);
  assert.doesNotMatch(html, /const runnable = a\.state/u);
  assert.doesNotMatch(html, /const unresolved = a\.state/u);
});

test('the inline desk program remains syntactically valid', () => {
  const match = /<script>(?<source>[^]*)<\/script>\s*<\/body>/u.exec(html);
  assert.ok(match?.groups?.['source'], 'inline Continuum script is absent');
  assert.doesNotThrow(
    () => new Script(match.groups!['source']!, { filename: 'apps/web/index.html' }),
  );
});

test('the Seal laboratory exposes a real verify-then-confirm path and explicit non-claims', () => {
  assert.match(html, /id="colophon-seal-title"/u);
  assert.match(html, /id="colophon-seal-bundle" type="file"/u);
  assert.match(html, /id="colophon-seal-trust" type="file"/u);
  assert.match(
    html,
    /id="colophon-seal-non-equivocation" type="file"/u,
  );
  assert.match(html, /id="colophon-seal-report"[^>]+aria-live="polite"/u);
  assert.match(html, /No private key/u);
  assert.match(html, /No legal authorship claim/u);
  assert.match(html, /Verifier profile is not independently reviewed/u);
  assert.match(html, /post\(wsPath\("\/colophon\/seals\/verify"\), body\)/u);
  assert.match(html, /nonEquivocationInput/u);
  assert.match(html, /report\.non_equivocation/u);
  assert.match(html, /report\.defect_assurance/u);
  assert.match(html, /report\.trust_independence/u);
  assert.match(html, /report\.production_gates/u);
  assert.match(html, /const evidenceAxisResult/u);
  assert.match(html, /const nonEquivocationAxisResult/u);
  assert.match(html, /const defectAssuranceAxisResult/u);
  assert.match(html, /const trustIndependenceAxisResult/u);
  assert.match(html, /report\.overall_result !== "FAIL" && report\.evidence_level/u);
  assert.match(html, /trustIndependence\.level\?\.startsWith\("T2"\)/u);
  assert.match(html, /<i>\$\{esc\(evidenceAxisResult\)\}<\/i>/u);
  assert.match(html, /<i>\$\{esc\(trustIndependenceAxisResult\)\}<\/i>/u);
  assert.match(html, /外部 policy\/receipt 输入/u);
  assert.match(html, /post\(wsPath\("\/colophon\/seals\/prepare"\), body\)/u);
  assert.match(html, /executionPath: "\/colophon\/seals\/execute"/u);
  assert.match(html, /response\.authorityEventsWritten !== 0/u);
  assert.match(html, /prepared\.trustStoreKeysRetainedInPreparedPlan !== false/u);
  assert.match(html, /colophonSealCanonicalJson/u);
  assert.match(html, /文件不是精确的实验性规范 JSON 字节/u);
});

test('the Colophon capsule form offers a labeled picker for every internal enum value', () => {
  const enumValues = [
    'creator_context',
    'prior_artifact',
    'public',
    'project_private',
    'creator_private',
    'project_fact',
    'creative_constraint',
    'style_instruction',
    'delivery_requirement',
    'not_required',
    'sensitive',
    'purpose_mismatch',
    'lease_expired',
    'monotonic_narrowing',
  ];
  for (const value of enumValues) {
    assert.match(
      html,
      new RegExp(`<option value="${value}">[^<]+（${value}）</option>`, 'u'),
      `enum value ${value} has no labeled picker option`,
    );
  }
  // The builders compose the exact pipe contract the parser pins below.
  assert.match(html, /function insertColophonContextRow\(/u);
  assert.match(html, /function insertColophonExclusionRow\(/u);
  assert.match(
    html,
    /\$\{id\} \| \$\{el\("ctxb-origin"\)\.value\} \| \$\{el\("ctxb-sensitivity"\)\.value\} \| \$\{el\("ctxb-category"\)\.value\} \| \$\{text\}/u,
  );
  assert.match(html, /\$\{id\} \| \$\{el\("exb-reason"\)\.value\} \| \$\{label\}/u);
  // The free-text lanes keep accessible names now that they sit in div fields.
  assert.match(html, /id="colophon-minimal-context"[^>]+aria-label="[^"]+"/u);
  assert.match(html, /id="colophon-excluded-context"[^>]+aria-label="[^"]+"/u);
});

test('Colophon context parsing preserves literal pipe text after fixed metadata columns', () => {
  const source = /function splitColophonColumns\([^]*?(?=\nasync function previewColophonCapsule)/u.exec(html)?.[0];
  assert.ok(source, 'Colophon context parser source is absent');
  const values: Record<string, string> = {
    'colophon-minimal-context':
      'ctx-1 | creator_context | project_private | creative_constraint | keep A  |  B exactly',
    'colophon-excluded-context':
      'ctx-2 | sensitive | replacement  |  label',
  };
  const context: Record<string, unknown> = {
    el: (id: string) => ({ value: values[id] ?? '' }),
  };
  new Script(
    `${source}\n` +
      'globalThis.parseMinimal = parseColophonMinimalContext; ' +
      'globalThis.parseExcluded = parseColophonExcludedContext;',
  ).runInNewContext(context);
  const parseMinimal = context['parseMinimal'] as () => Array<Record<string, string>>;
  const parseExcluded = context['parseExcluded'] as () => Array<Record<string, string>>;
  assert.equal(parseMinimal()[0]?.text, 'keep A  |  B exactly');
  assert.equal(parseExcluded()[0]?.replacementLabel, 'replacement  |  label');
});

test('Colophon motion respects the operating-system reduced-motion preference', () => {
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/u);
});

test('the Minds task inbox exposes labelled landmarks and honest fixed captions', () => {
  assert.match(
    html,
    /<section id="sec-minds-inbox" aria-labelledby="minds-inbox-title">/u,
  );
  assert.match(html, /<h2 id="minds-inbox-title">Minds 任务收件箱<\/h2>/u);
  assert.match(
    html,
    /id="minds-inbox-status"[^>]+role="status"[^>]+aria-live="polite"/u,
  );
  assert.match(html, /<div id="minds-tasks" aria-live="polite" aria-atomic="false">/u);
  assert.match(html, /class="unread-dot" role="img" aria-label="有未读通知"/u);
  assert.match(html, /启用浏览器通知/u);
  // Honest boundary captions: pause scope, missing per-call cost, page-open-only
  // notifications, and the disabled-channel empty state.
  assert.match(html, /暂停只停止本机检查，不能撤回已发送请求/u);
  assert.match(html, /未提供单次费用明细/u);
  assert.match(html, /通知只在本页面打开时出现；关闭全部页面后，未读状态仍会保留在收件箱/u);
  assert.match(
    html,
    /Minds 任务通道尚未启用（付费上限为 0 或数据库尚未迁移）；收件箱将保持为空/u,
  );
  // The simulation lab names its execution identity explicitly and points at
  // the card-driven creator flow as the main path (W3.3 stub relocation).
  assert.match(
    html,
    /这里是离线模拟室，不是主路径：草稿由本地 stub 主体生成（simulation，零消耗、恒定标注）/u,
  );
  assert.match(html, /正式的创作延续从顶部「创作任务」卡片走出站气闸/u);
});

test('the Minds task inbox polls at the stated cadence with no push channel or client persistence', () => {
  assert.match(html, /const MINDS_TASK_POLL_VISIBLE_MS = 5000;/u);
  assert.match(html, /const MINDS_TASK_POLL_HIDDEN_MS = 30000;/u);
  assert.match(
    html,
    /document\.visibilityState === "visible"\s*\?\s*MINDS_TASK_POLL_VISIBLE_MS\s*:\s*MINDS_TASK_POLL_HIDDEN_MS/u,
  );
  // While the channel is gated the loop stays at the background rate.
  assert.match(html, /if \(MINDS_TASK_GATE !== null\) return MINDS_TASK_POLL_HIDDEN_MS;/u);
  assert.match(html, /document\.addEventListener\("visibilitychange"/u);
  assert.match(html, /window\.addEventListener\("focus", \(\) => \{ pollMindsTasks\(\); \}\);/u);
  assert.match(html, /await pollMindsTasks\(\);/u);
  // Unchanged revision vectors skip the DOM re-render entirely.
  // The revision key now also carries how many pages are loaded, so pulling
  // an earlier page re-renders instead of being suppressed as "unchanged".
  assert.match(html, /listing\.revisionVector \?\? null,\n\s*MINDS_TASK_PAGE_CURSORS\.length,/u);
  assert.match(html, /if \(revision === MINDS_TASK_REVISION\) return;/u);
  // Item 51 used to be unreachable: the client asked for one page of 50 and
  // the route rejected every cursor. Earlier pages are re-fetched on each
  // poll rather than kept as a stale snapshot.
  assert.match(html, /beforeCreatedAt=\$\{encodeURIComponent\(cursor\.createdAt\)\}/u);
  assert.match(html, /for \(const cursor of MINDS_TASK_PAGE_CURSORS\)/u);
  assert.match(html, /loadEarlierMindsTasks\(\)/u);
  assert.match(html, /MINDS_TASK_MIGRATION_REQUIRED/u);
  assert.match(html, /PAID_MINDS_DISABLED/u);
  assert.doesNotMatch(html, /EventSource|WebSocket/u);
  assert.doesNotMatch(html, /localStorage|sessionStorage|indexedDB|caches/u);

  const inboxSource = /\/\* MINDS_TASK_INBOX_START \*\/(?<source>[^]*?)\/\* MINDS_TASK_INBOX_END \*\//u
    .exec(html)?.groups?.['source'];
  assert.ok(inboxSource, 'minds task inbox source block is absent');
  // The inbox never touches the private provider payload of a projection.
  assert.doesNotMatch(inboxSource, /privateInput|canonicalProviderRequest/u);
  // Every control click sends a freshly generated request id.
  assert.match(inboxSource, /requestId: newId\("req"\)/u);
  assert.match(
    inboxSource,
    /\/minds-tasks\?view=\$\{MINDS_TASK_VIEW\}&limit=\$\{MINDS_TASK_PAGE_SIZE\}/u,
  );
  assert.match(
    inboxSource,
    /\/minds-tasks\/\$\{encodeURIComponent\(actionId\)\}\/\$\{operation\}/u,
  );
  assert.match(
    inboxSource,
    /\/minds-tasks\/\$\{encodeURIComponent\(actionId\)\}\/read-notifications/u,
  );
  // Buttons are gated on the server-projected control state.
  assert.match(inboxSource, /mindsTaskControl\('\$\{esc\(actionId\)\}','pause'\)/u);
  assert.match(inboxSource, /mindsTaskControl\('\$\{esc\(actionId\)\}','resume'\)/u);
  assert.match(inboxSource, /mindsTaskControl\('\$\{esc\(actionId\)\}','check-once'\)/u);
  assert.match(inboxSource, /pausable && !task\.paused/u);
  assert.match(inboxSource, /pausable && task\.paused/u);
  assert.match(inboxSource, /task\.recoveryAutomation === "exhausted"/u);
});

test('the Minds task state line follows the exact authority mapping', () => {
  const source = /function mindsTaskStateLine\([^]*?(?=\nfunction mindsTaskCard)/u.exec(html)?.[0];
  assert.ok(source, 'minds task state mapping source is absent');
  const context: Record<string, unknown> = {};
  new Script(`${source}\nglobalThis.stateLine = mindsTaskStateLine;`).runInNewContext(context);
  const stateLine = context['stateLine'] as (task: Record<string, unknown>) => string;
  const base = {
    paused: false,
    dispatchEligibility: 'not_applicable',
    recoveryAutomation: 'running',
    latestControlKind: null,
  };
  const rows: ReadonlyArray<readonly [Record<string, unknown>, string]> = [
    [{ ...base, actionState: 'requested', dispatchEligibility: 'eligible' }, '等待发送'],
    [{ ...base, actionState: 'authorized', dispatchEligibility: 'eligible', recoveryAutomation: 'not_started' }, '等待发送'],
    [{ ...base, actionState: 'authorized', dispatchEligibility: 'waiting', recoveryAutomation: 'not_started' }, '等待发送'],
    [
      { ...base, actionState: 'authorized', dispatchEligibility: 'waiting', latestControlKind: 'preflight_waiting', recoveryAutomation: 'not_started' },
      '等待发送前检查',
    ],
    [
      { ...base, actionState: 'authorized', dispatchEligibility: 'blocked', latestControlKind: 'dispatch_blocked', recoveryAutomation: 'not_started' },
      '未发送：需要重新准备',
    ],
    [
      { ...base, actionState: 'authorized', dispatchEligibility: 'expired', latestControlKind: 'dispatch_expired', recoveryAutomation: 'not_started' },
      '未发送：确认已过期',
    ],
    [{ ...base, actionState: 'started' }, 'Minds 可能正在处理'],
    [{ ...base, actionState: 'completion_unknown' }, '尚未确认结果'],
    [{ ...base, actionState: 'started', paused: true, recoveryAutomation: 'paused', latestControlKind: 'paused' }, '本机检查已暂停'],
    [
      { ...base, actionState: 'completion_unknown', paused: true, recoveryAutomation: 'paused', latestControlKind: 'paused' },
      '本机检查已暂停',
    ],
    [{ ...base, actionState: 'reconciling' }, '正在恢复结果'],
    // The mapping has no paused row for reconciling: it stays 正在恢复结果.
    [{ ...base, actionState: 'reconciling', paused: true, recoveryAutomation: 'paused' }, '正在恢复结果'],
    [
      { ...base, actionState: 'completion_unknown', recoveryAutomation: 'exhausted', latestControlKind: 'recovery_window_exhausted' },
      '自动检查已暂停',
    ],
    // A user pause is reported over the exhausted automation it co-exists with.
    [
      { ...base, actionState: 'completion_unknown', paused: true, recoveryAutomation: 'exhausted' },
      '本机检查已暂停',
    ],
    [{ ...base, actionState: 'settled_succeeded', recoveryAutomation: 'terminal' }, '已完成'],
    [{ ...base, actionState: 'settled_failed', recoveryAutomation: 'terminal' }, '未完成'],
    [{ ...base, actionState: 'cancelled', recoveryAutomation: 'terminal' }, '已取消且未发送'],
    // States outside the mapping fall back to the raw enum instead of a guess.
    [{ ...base, actionState: 'compensated', recoveryAutomation: 'terminal' }, 'compensated'],
  ];
  for (const [task, expected] of rows) {
    assert.equal(stateLine(task), expected, `state line for ${JSON.stringify(task)}`);
  }
});

test('the pre-task legacy partition renders read-only with its exact phase mapping', () => {
  const source = /function mindsLegacyPhaseLine\([^]*?(?=\nfunction updateMindsInboxNote)/u.exec(html)?.[0];
  assert.ok(source, 'legacy partition source is absent');
  const context: Record<string, unknown> = {
    MINDS_LEGACY_OPEN_DETAILS: new Set(),
    esc: (value: unknown) => String(value),
    timeCell: (iso: unknown) => String(iso),
  };
  new Script(
    `${source}\nglobalThis.phaseLine = mindsLegacyPhaseLine;\nglobalThis.legacyCard = mindsLegacyCard;`,
  ).runInNewContext(context);
  const phaseLine = context['phaseLine'] as (entry: Record<string, unknown>) => string;
  const legacyCard = context['legacyCard'] as (entry: Record<string, unknown>) => string;
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['COMPLETED', '已完成（任务协议建立之前）'],
    ['COMPLETION_UNKNOWN', '结果未确认：结算需要操作员命令行'],
    ['STARTED', '已开始，未见后续记录'],
    ['FAILED', '未完成'],
    ['REJECTED', '已拒绝发送'],
    // Phases outside the mapping fall back to the raw enum instead of a guess.
    ['SOMETHING_NEW', 'SOMETHING_NEW'],
  ];
  for (const [phase, expected] of rows) {
    assert.equal(phaseLine({ latestPhase: phase }), expected, `phase line for ${phase}`);
  }
  const dangling = legacyCard({
    interactionId: 'min_legacy',
    task: 'explanation',
    latestPhase: 'COMPLETION_UNKNOWN',
    phases: ['STARTED', 'COMPLETION_UNKNOWN'],
    firstAt: '2026-08-11T10:00:00.000Z',
    lastAt: '2026-08-11T10:05:00.000Z',
    replyFingerprint: null,
  });
  // Read-only partition: a legacy card renders no controls of any kind.
  assert.doesNotMatch(dangling, /<button|onclick="run\(/u);
  assert.match(dangling, /历史交互只读/u);
  assert.match(dangling, /replyFingerprint 无/u);
  assert.match(dangling, /未提供单次费用明细/u);
  const settled = legacyCard({
    interactionId: 'min_settled',
    task: 'explanation',
    latestPhase: 'COMPLETED',
    phases: ['STARTED', 'COMPLETED'],
    firstAt: '2026-08-11T10:00:00.000Z',
    lastAt: '2026-08-11T12:00:00.000Z',
    replyFingerprint: 'sha256:abc',
  });
  assert.match(settled, /<code>sha256:abc<\/code>/u);
  // The poll consumes the listing's legacy partition, clears it while the
  // channel is gated, and renders it after the task cards.
  assert.match(html, /MINDS_LEGACY = listing\.legacy \?\? \[\];/u);
  assert.match(html, /MINDS_LEGACY = \[\];/u);
  assert.match(html, /任务协议之前的历史交互（只读）/u);
  assert.match(html, /历史交互 \$\{MINDS_LEGACY\.length\} 条/u);
});

test('expanding an unread Minds task reads notifications server-side and re-renders the server projection', async () => {
  const source = /async function markMindsTaskRead\([^]*?(?=\nfunction mindsTaskDetailsToggled)/u.exec(html)?.[0];
  assert.ok(source, 'minds task read source is absent');
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const replaced: unknown[] = [];
  const committedTask = { preparation: { actionId: 'acn_read' }, unread: false };
  let openNotifications: Array<{ notificationEventId: string }> = [
    { notificationEventId: 'mtn_a' },
    { notificationEventId: 'mtn_b' },
  ];
  const context: Record<string, unknown> = {
    MINDS_TASK_READ_IN_FLIGHT: new Set(),
    wsPath: (path: string) => path,
    api: async (path: string) => {
      calls.push({ method: 'GET', path });
      return {
        task: { preparation: { actionId: 'acn_read' }, unread: openNotifications.length > 0 },
        openNotifications,
      };
    },
    post: async (path: string, body: unknown) => {
      calls.push({ method: 'POST', path, body });
      return { disposition: 'committed', task: committedTask };
    },
    replaceMindsTask: (task: unknown) => { replaced.push(task); },
  };
  new Script(`${source}\nglobalThis.markRead = markMindsTaskRead;`).runInNewContext(context);
  const markRead = context['markRead'] as (actionId: string) => Promise<void>;

  await markRead('acn_read');
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'GET /minds-tasks/acn_read',
    'POST /minds-tasks/acn_read/read-notifications',
  ]);
  assert.deepEqual(plain(calls[1]?.body), { notificationEventIds: ['mtn_a', 'mtn_b'] });
  // The card re-renders from the post-commit server object, not a local guess.
  assert.equal(replaced[0], committedTask);

  // Without open notifications the round-trip stays read-only.
  calls.length = 0;
  replaced.length = 0;
  openNotifications = [];
  await markRead('acn_read');
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'GET /minds-tasks/acn_read',
  ]);
  assert.equal(replaced.length, 1);
});

test('Minds task browser notifications carry only fixed text plus the task id', async () => {
  const source = /function observeMindsTaskTransitions\([^]*?(?=\nasync function pollMindsTasks)/u.exec(html)?.[0];
  assert.ok(source, 'minds task transition observer source is absent');
  class FakeNotification {
    static permission = 'granted';
    static created: Array<{ title: string; body: string; tag: string }> = [];
    constructor(title: string, options: { body: string; tag: string }) {
      FakeNotification.created.push({ title, body: options.body, tag: options.tag });
    }
  }
  const observed = new Map<string, { state: string; unread: boolean }>();
  const context: Record<string, unknown> = {
    MINDS_TASK_OBSERVED: observed,
    Notification: FakeNotification,
    window: { Notification: FakeNotification },
  };
  new Script(`${source}\nglobalThis.observe = observeMindsTaskTransitions;`).runInNewContext(context);
  const observe = context['observe'] as (tasks: Array<Record<string, unknown>>) => void;
  const task = (
    actionId: string,
    state: string,
    unread: boolean,
  ): Record<string, unknown> => ({
    preparation: { actionId, taskId: actionId },
    actionState: state,
    unread,
  });

  // A first observation is a baseline, not a transition — even when terminal.
  observe([task('acn_first', 'settled_succeeded', true)]);
  assert.equal(FakeNotification.created.length, 0);

  // Settling and gaining unread in the same poll produce exactly one bubble.
  observe([task('acn_done', 'started', false)]);
  observe([task('acn_done', 'settled_succeeded', true)]);
  assert.equal(FakeNotification.created.length, 1);
  assert.deepEqual(FakeNotification.created[0], {
    title: 'Continuum 任务',
    body: '任务已完成 · acn_done',
    tag: 'continuum-task-acn_done',
  });

  observe([task('acn_fail', 'started', false)]);
  observe([task('acn_fail', 'settled_failed', false)]);
  assert.equal(FakeNotification.created[1]?.body, '任务未完成 · acn_fail');

  observe([task('acn_attn', 'started', false)]);
  observe([task('acn_attn', 'started', true)]);
  assert.equal(FakeNotification.created[2]?.body, '任务需要关注 · acn_attn');

  for (const entry of FakeNotification.created) {
    assert.equal(entry.title, 'Continuum 任务');
    assert.match(entry.body, /^(?:任务已完成|任务未完成|任务需要关注) · acn_/u);
  }

  // Without permission nothing is constructed, but the baseline still advances.
  FakeNotification.permission = 'denied';
  observe([task('acn_denied', 'started', false)]);
  observe([task('acn_denied', 'settled_succeeded', true)]);
  assert.equal(FakeNotification.created.length, 3);
  assert.deepEqual(plain(observed.get('acn_denied')), {
    state: 'settled_succeeded',
    unread: true,
  });
});

test('the corner tools provide an accessible section navigator and an in-memory theme toggle', () => {
  // Navigator: disclosure semantics plus a link for every top-level section,
  // derived from the page itself so new sections cannot silently fall out.
  assert.match(
    html,
    /<button id="page-nav-button" type="button" aria-expanded="false" aria-controls="page-nav-panel"/u,
  );
  assert.match(html, /<nav id="page-nav-panel" aria-label="页面章节导航" hidden>/u);
  const sectionIds = [...html.matchAll(/<section id="(sec-[a-z-]+)"/gu)].map(
    (match) => match[1],
  );
  assert.ok(sectionIds.length >= 10, 'section inventory unexpectedly small');
  for (const sectionId of sectionIds) {
    assert.match(
      html,
      new RegExp(`<a href="#${sectionId}" onclick="closePageNav\\(\\)">`, 'u'),
      `${sectionId} is missing from the page navigator`,
    );
  }
  assert.match(
    html,
    /button\.setAttribute\("aria-expanded", open \? "true" : "false"\)/u,
  );
  // Theme: a full light token set, a toggle that reflects pressed state, an
  // OS-preference default — and no persistence API anywhere (the global
  // zero-browser-storage assertion above still covers the whole page).
  assert.match(html, /:root\[data-theme="light"\]/u);
  assert.match(html, /document\.documentElement\.dataset\.theme = PAGE_THEME/u);
  assert.match(
    html,
    /"aria-pressed", PAGE_THEME === "light" \? "true" : "false"/u,
  );
  assert.match(html, /prefers-color-scheme: light/u);
});

test('trust-shell and manifest text stays readable in both themes (computed WCAG contrast)', () => {
  // Parse the shipped token blocks — never restate the values here, or the
  // check agrees with the stylesheet by construction instead of testing it.
  const darkBlock = /:root \{(?<body>[\s\S]*?)\}/u.exec(html)?.groups?.['body'];
  const lightBlock = /:root\[data-theme="light"\] \{(?<body>[\s\S]*?)\}/u.exec(
    html,
  )?.groups?.['body'];
  assert.ok(darkBlock, 'dark :root token block is absent');
  assert.ok(lightBlock, 'light :root token block is absent');
  const parseVars = (block: string): Map<string, string> => {
    const vars = new Map<string, string>();
    for (const match of block.matchAll(/--([a-z-]+):\s*([^;}]+)/gu)) {
      vars.set(match[1] as string, (match[2] as string).trim());
    }
    return vars;
  };
  const dark = parseVars(darkBlock as string);
  const light = new Map([...dark, ...parseVars(lightBlock as string)]);

  type Rgba = { readonly r: number; readonly g: number; readonly b: number; readonly a: number };
  const parseColor = (raw: string): Rgba => {
    const hex = /^#(?<hex>[0-9a-f]{6})$/u.exec(raw)?.groups?.['hex'];
    if (hex !== undefined) {
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
    const fn = /^rgba?\((?<args>[^)]+)\)$/u.exec(raw)?.groups?.['args'];
    assert.ok(fn, `unsupported color literal: ${raw}`);
    const parts = (fn as string).split(',').map((part) => Number.parseFloat(part.trim()));
    assert.ok(parts.length === 3 || parts.length === 4, `bad color arity: ${raw}`);
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
  };
  const over = (fg: Rgba, bg: Rgba): Rgba => ({
    r: fg.a * fg.r + (1 - fg.a) * bg.r,
    g: fg.a * fg.g + (1 - fg.a) * bg.g,
    b: fg.a * fg.b + (1 - fg.a) * bg.b,
    a: 1,
  });
  const luminance = ({ r, g, b }: Rgba): number => {
    const lin = (channel: number): number => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const contrast = (text: Rgba, surface: Rgba): number => {
    const l1 = luminance(text);
    const l2 = luminance(surface);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  // The shell must actually consume the tokens — arithmetic on tokens proves
  // nothing if a hardcoded gradient bypasses them.
  assert.match(
    html,
    /\.trust-shell \{[^}]*border-color:var\(--trust-line\)/u,
  );
  assert.match(
    html,
    /background:linear-gradient\(145deg, var\(--trust-grad-a\), var\(--trust-grad-b\) 42%\)/u,
  );
  assert.match(html, /\.manifest \{[^}]*var\(--manifest-line\)/u);
  assert.match(html, /background:var\(--manifest-bg\)/u);
  // Nested evidence cards must consume a token as well. The hard-coded dark
  // literal that used to sit here survived into the light theme and rendered
  // conflict evidence at 1.06:1 — on the one screen where the owner has to
  // read both sides carefully before deciding.
  assert.match(html, /\.card\.nested \{[^}]*background:var\(--panel-nested\)/u);
  assert.match(html, /class="card nested conflict-evidence"/u);
  // And no card may reintroduce an inline colour the theme cannot reach.
  assert.doesNotMatch(html, /style="[^"]*background:#/u);

  for (const [themeName, vars] of [
    ['dark', dark],
    ['light', light],
  ] as const) {
    const resolve = (name: string): Rgba => {
      const value = vars.get(name);
      assert.ok(value, `${themeName} theme does not define --${name}`);
      return parseColor(value as string);
    };
    const page = resolve('bg');
    const text = resolve('text');
    const dim = resolve('dim');
    const gradEnds = [
      over(resolve('trust-grad-a'), page),
      over(resolve('trust-grad-b'), page),
    ];
    const manifest = over(resolve('manifest-bg'), gradEnds[1] as Rgba);
    const accent = resolve('accent');
    for (const [surfaceName, surface] of [
      ['trust-grad-a over bg', gradEnds[0] as Rgba],
      ['trust-grad-b over bg', gradEnds[1] as Rgba],
      ['manifest over shell', manifest],
      ['panel-nested', resolve('panel-nested')],
    ] as const) {
      for (const [inkName, ink] of [
        ['text', text],
        ['dim', dim],
        // Nested cards print ids in <code>, which is --accent.
        ...(surfaceName === 'panel-nested'
          ? ([['accent', accent]] as const)
          : ([] as const)),
      ] as const) {
        const ratio = contrast(ink, surface);
        assert.ok(
          ratio >= 4.5,
          `${themeName} --${inkName} on ${surfaceName} is ${ratio.toFixed(2)}:1 (< 4.5:1)`,
        );
      }
    }
  }
});
