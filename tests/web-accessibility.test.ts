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

test('dynamic status and checkbox groups expose valid accessibility semantics', () => {
  assert.match(
    html,
    /id="trust-memory-picker"[^>]+role="group"[^>]+aria-labelledby="trust-memory-label"/u,
  );
  assert.doesNotMatch(
    html,
    /<label class="field">[^<]*Active[^]*id="trust-memory-picker"/u,
  );
  assert.match(
    html,
    /<div id="toast" role="status" aria-live="polite" aria-atomic="true"><\/div>/u,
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
  ]) {
    assert.match(html, new RegExp(`let ${generation} = 0`, 'u'));
  }
  assert.match(html, /new AbortController\(\)/u);
  assert.match(html, /API_READ_TIMEOUT_MS/u);
  assert.match(html, /API_MUTATION_TIMEOUT_MS/u);
  assert.match(html, /\u516c\u5f00\u76ee\u5f55\u8bfb\u53d6\u5931\u8d25/u);
});

test('Trust Lens binds one in-memory confirmation token to exactly one explain attempt', () => {
  assert.match(
    html,
    /typeof prepared\.confirmationToken !== "string"/u,
  );
  assert.match(
    html,
    /confirmationToken: TRUST_PREPARED\.confirmationToken/u,
  );
  assert.match(
    html,
    /error\.status === 409 \|\| error\.status === 410/u,
  );
  assert.match(
    html,
    /clearTrustPreparationForRetry\([^)]*\)/u,
  );
  assert.match(html, /必须重新准备精确披露/u);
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

test('attention actions use a read-only presentation before the dialog can mutate', () => {
  assert.match(html, /async function prepareAttentionAction\(cardId, action, snoozedUntil\)/u);
  assert.match(
    html,
    /post\(wsPath\(`\/attention\/\$\{cardId\}\/presentation`\), \{ action, snoozedUntil \}\)/u,
  );
  assert.match(
    html,
    /requireServerPresentation\(published, `\/attention\/\$\{cardId\}\/presentation`\)/u,
  );
  assert.match(html, /mutationPath: `\/attention\/\$\{cardId\}`/u);
  assert.match(html, /action: exact\.presentation\.action/u);
  assert.match(html, /snoozedUntil: exact\.presentation\.snoozedUntil/u);
  assert.match(html, /onSuccess: \(result\) => \{[^]*showReceipt\(cardId,/u);
  assert.doesNotMatch(
    html,
    /async function actCard\([^]*post\(wsPath\(`\/attention\/\$\{cardId\}`\)/u,
  );
  assert.doesNotMatch(
    html,
    /async function snoozeCard\([^]*post\(wsPath\(`\/attention\/\$\{cardId\}`\)/u,
  );
});

test('attention preparation performs zero writes until the separate execute step', async () => {
  const prepareSource = /async function prepareAttentionAction\([^]*?(?=\nasync function prepareSnoozeCard)/u.exec(html)?.[0];
  const executeSource = /async function executeDeskConfirmation\(\)[^]*?(?=\nasync function executeColophonPrepared)/u.exec(html)?.[0];
  assert.ok(prepareSource, 'attention preparation source is absent');
  assert.ok(executeSource, 'desk confirmation execution source is absent');

  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const shownReceipts: Array<{ anchorId: string; html: string }> = [];
  const presentation = {
    protocol: 'continuum.attention-action-presentation.v1',
    card: { cardId: 'atc_00000000-0000-4000-8000-000000000000', title: 'Follow up' },
    action: 'dismissed',
    snoozedUntil: null,
  };
  const context: Record<string, unknown> = {
    DESK_CONFIRMATION: null,
    ApiError: class ApiError extends Error { status = 0; },
    clearColophonDialogError() {},
    closeColophonConfirmation() { context['DESK_CONFIRMATION'] = null; },
    outcomeLabel: (value: unknown) => String(value),
    receiptText: () => 'receipt',
    esc: (value: unknown) => String(value),
    showReceipt: (anchorId: string, receiptHtml: string) => {
      shownReceipts.push({ anchorId, html: receiptHtml });
    },
    refresh: async () => {},
    toast: () => {},
    wsPath: (path: string) => path,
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
    openDeskConfirmation: (prepared: Record<string, unknown>) => {
      context['DESK_CONFIRMATION'] = prepared;
    },
    post: async (path: string, body: Record<string, unknown>) => {
      calls.push({ path, body });
      if (path.endsWith('/presentation')) {
        return { presentation, renderedContextSha256: `sha256:${'a'.repeat(64)}` };
      }
      return { outcome: 'confirmed_executed', receipt: { outcome: 'confirmed_executed' } };
    },
  };
  new Script(
    `${prepareSource}\n${executeSource}\n` +
    'globalThis.prepare = prepareAttentionAction; globalThis.execute = executeDeskConfirmation;',
  ).runInNewContext(context);

  const prepare = context['prepare'] as (
    cardId: string,
    action: string,
    snoozedUntil: string | null,
  ) => Promise<void>;
  const execute = context['execute'] as () => Promise<void>;
  await prepare(presentation.card.cardId, 'dismissed', null);
  assert.deepEqual(calls.map(({ path }) => path), [
    `/attention/${presentation.card.cardId}/presentation`,
  ]);
  assert.ok(context['DESK_CONFIRMATION'], 'the exact presentation was not staged');

  await execute();
  assert.deepEqual(calls.map(({ path }) => path), [
    `/attention/${presentation.card.cardId}/presentation`,
    `/attention/${presentation.card.cardId}`,
  ]);
  assert.equal(context['DESK_CONFIRMATION'], null);
  assert.equal(shownReceipts.length, 1);
  assert.equal(shownReceipts[0]?.anchorId, presentation.card.cardId);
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
  // The simulation Continue Work panel names its execution identity explicitly.
  assert.match(
    html,
    /此处的草稿由本地模拟生成（simulation），不是付费 Minds 任务；付费延续将来会以任务卡出现在收件箱/u,
  );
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
  assert.match(html, /JSON\.stringify\(listing\.revisionVector \?\? null\)/u);
  assert.match(html, /if \(revision === MINDS_TASK_REVISION\) return;/u);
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
    /\/minds-tasks\?view=\$\{MINDS_TASK_VIEW\}&limit=50/u,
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
