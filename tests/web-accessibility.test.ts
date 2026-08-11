import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';

import { CAPABILITY_REGISTRY } from '../packages/controller/src/capabilities.ts';

const html = readFileSync(resolve('apps/web/index.html'), 'utf8');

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
