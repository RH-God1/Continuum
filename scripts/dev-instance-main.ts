/**
 * Dev-instance entry (W3.6, Erratum §2) — NEVER the RC or production entry.
 *
 * Starts the real API server (real HTTP surface, real dev-scoped SQLite
 * authority + Journal Anchor, real durable Runner) with one substitution: the
 * Minds transport is an IN-PROCESS simulated client, the same mocked-client
 * shape the W3.1 runner tests use. No Unix socket, no Broker, no credential,
 * no fake-broker daemon — every "send" terminates inside this process and
 * every reply is generated locally and labeled simulated. Zero Cognition can
 * be spent from here structurally: there is no paid transport in the process.
 *
 * The data directory must be dev-scoped (inside the worktree); refuses to
 * start if the resolved database path is a canonical live path.
 */
import { mkdirSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

import { classifyDevDataRoot } from './lib/dev-data-root.ts';

const projectRoot = realpathSync(
  fileURLToPath(new URL('..', import.meta.url)),
);

import { createContinuumApiServer } from '../apps/api/dist/src/server.js';
import { conversationAlias } from '../packages/minds-adapter/dist/src/index.js';
import { ContinuumSQLiteStore } from '../packages/storage-sqlite/dist/src/index.js';
import { extractForbiddenPhrases } from '../apps/api/dist/src/continuity/resolver.js';

const FORBIDDEN_PATH_FRAGMENTS = [
  '/Documents/ChatGPT/香港黑马/data/live',
  '/Backups/Continuum/journal-anchors',
];

const argument = (flag: string, fallback: string | null = null): string => {
  const index = process.argv.indexOf(flag);
  const value = index === -1 ? null : (process.argv[index + 1] ?? null);
  if (value === null) {
    if (fallback !== null) return fallback;
    console.error(
      JSON.stringify({ outcome: 'dev_instance_missing_argument', flag }),
    );
    process.exit(1);
  }
  return value;
};

const dataRootVerdict = classifyDevDataRoot({
  rawDataRoot: argument('--data'),
  projectRoot,
  osTempRoot: tmpdir(),
  cwd: process.cwd(),
});
if (!dataRootVerdict.ok) {
  // Fail closed on anything that is not an explicitly dev-scoped location —
  // the empty string once resolved to the repository root (2026-08-26).
  console.error(
    JSON.stringify({
      outcome: 'dev_instance_refused_data_root',
      reason: dataRootVerdict.reason,
      dataRoot: dataRootVerdict.dataRoot,
    }),
  );
  process.exit(1);
}
const dataRoot = dataRootVerdict.dataRoot;
const port = Number(argument('--port', '8788'));
// Follow-up preparer timing (R3 W4): grace after a dependency settles before
// the follow-up is due, and the poll interval while something is in flight.
// Dev default: due immediately, poll fast — the dry run asserts the beats.
const followUpGraceMs = Number(argument('--followup-grace-ms', '0'));
const followUpPollMs = Number(argument('--followup-poll-ms', '300'));
const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-00000000d001';
const OPERATOR_ID = 'usr_00000000-0000-4000-8000-00000000d002';
const MIND_ID = '00000000-0000-4000-8000-00000000d003';
const NOW = new Date().toISOString();

for (const fragment of FORBIDDEN_PATH_FRAGMENTS) {
  if (dataRoot.includes(fragment)) {
    console.error(
      JSON.stringify({
        outcome: 'dev_instance_refused_canonical_live_path',
        dataRoot,
      }),
    );
    process.exit(1);
  }
}
mkdirSync(join(dataRoot, 'db'), { recursive: true });
mkdirSync(join(dataRoot, 'anchor'), { recursive: true });
const canonicalRoot = realpathSync(dataRoot);
const databasePath = join(canonicalRoot, 'db', 'continuum.sqlite');
const journalAnchorPath = join(
  canonicalRoot,
  'anchor',
  'continuum-anchor.sqlite',
);

const TASKS = [
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
] as const;
const alias = (task: (typeof TASKS)[number]): string =>
  conversationAlias(WORKSPACE_ID, task);

// First boot: create the dev authority pair and seed the two bindings the
// prepare/confirm/Runner path requires (same seeding the smoke harness uses).
if (!existsSync(databasePath)) {
  const seed = ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath,
    allowJournalAnchorBootstrap: true,
  });
  seed.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: 'wob_00000000-0000-4000-8000-00000000d004',
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OPERATOR_ID,
    supersedesBindingId: null,
    boundAt: NOW,
    reason: 'creator-demo dev instance operator (dev fixture, zero spend)',
  });
  seed.recordMindsPrincipalBinding({
    protocol: 'continuum.minds-principal-binding.v1',
    bindingId: 'mpb_00000000-0000-4000-8000-00000000d005',
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    mindId: MIND_ID,
    operatorUserId: OPERATOR_ID,
    taskAliases: Object.fromEntries(TASKS.map((task) => [task, alias(task)])),
    permittedOutboundTasks: [...TASKS],
    introduceAuthorization: {
      evidenceClass: 'operator_attested',
      interactionId: null,
      acknowledgedAt: NOW,
      tenetSha256: `sha256:${'d'.repeat(64)}`,
      tenetSummary: 'dev-instance simulated seat; every reply is simulated',
    },
    protocolVersion: 'continuum.protocol.v1',
    policyVersion: 'continuum.policy.v1',
    capabilityManifestVersion: 'continuum.capabilities.v1',
    supersedesBindingId: null,
    boundAt: NOW,
  });
  seed.close();
}

interface SentMessage {
  readonly messageText: string;
  readonly fingerprint: string;
}
const sentByAlias = new Map<string, SentMessage[]>();
let fingerprintCounter = 0;

const simulatedReplyFor = (messageText: string): string => {
  const envelope = JSON.parse(messageText) as {
    readonly taskVariant: string;
    readonly responseNonce: string;
    readonly allowedMemoryIds: readonly string[];
    readonly privateInput: Record<string, unknown>;
  };
  if (envelope.taskVariant !== 'creation.continue_work') {
    throw new Error(
      `dev transport only simulates creation.continue_work, got ${envelope.taskVariant}`,
    );
  }
  const context = envelope.privateInput;
  const platform = String(context['platform'] ?? 'unspecified');
  const brief = String(context['brief'] ?? '').slice(0, 160);
  const facts = (context['projectFacts'] as readonly { claim?: string }[]) ?? [];
  const factLine = String(facts[0]?.claim ?? brief).slice(0, 200);
  const respects = [...envelope.allowedMemoryIds];
  // Phase G2 · D3: generation honours the governing set. Soft constraints
  // (voiceAndStyle) become visible "Applied remembered guidance" lines, so one correction changes the
  // next related output; hard constraints and prohibited patterns carry
  // machine-checkable forbidden phrases (INV-5) — the stub regenerates ONCE
  // without the brief when its own draft violates one, then gives up and
  // lets the Outcome pass refuse the output.
  const styleRules = ((context['voiceAndStyle'] as readonly { claim?: string; memoryId?: string }[]) ?? [])
    .map((entry) => String(entry.claim ?? '').slice(0, 120))
    .filter((claim) => claim.length > 0);
  const hardEntries = [
    ...(((context['hardConstraints'] as { entries?: readonly { claim?: string }[] })?.entries) ?? []).map((e) => ({ type: 'constraint', canonicalClaim: String(e.claim ?? '') })),
    ...(((context['prohibitedPatterns'] as { entries?: readonly { claim?: string }[] })?.entries) ?? []).map((e) => ({ type: 'mistake', canonicalClaim: String(e.claim ?? '') })),
  ];
  const forbidden = hardEntries.flatMap((entry) => [...extractForbiddenPhrases(entry)]);
  const violates = (text: string): boolean => forbidden.some((phrase) => text.includes(phrase));
  const shape = (title: string, description: string, warnings: readonly string[]): unknown => ({
    protocol: 'continuum.simulation-proposal.v1',
    title,
    description,
    respectsMemoryIds: respects,
    challengesMemoryIds: [],
    constraintWarnings: [...warnings],
    simulation: true,
  });
  const followLines = styleRules.map((rule, index) => `${platform === 'x_thread' ? String(4 + index) + '/ ' : ''}Applied remembered guidance: ${rule}`);
  const build = (attempt: number): readonly unknown[] => {
    const lead = attempt === 0 ? brief : '(Regenerated under the hard constraints: the original excerpt line was omitted.)';
    const warnings = attempt === 0 ? [] : ['regenerated:1'];
    if (platform === 'newsletter_post') {
      const closing = `Verifiable fact: ${factLine}`;
      return [
        shape('SAMPLE · Newsletter paragraph A (fact-led close)', [lead, ...followLines, closing, '(simulated reply)'].join(' '), warnings),
        shape('SAMPLE · Newsletter paragraph B (mechanism first)', ['Memory is the authority; the model can only propose.', ...followLines, closing, '(simulated reply)'].join(' '), warnings),
        shape('SAMPLE · Newsletter paragraph C (shortest)', [lead, closing, '(simulated reply)'].join(' '), warnings),
      ];
    }
    return platform === 'x_thread'
      ? [
          shape('SAMPLE · X thread draft A (six posts)', [`1/ ${lead}`, `2/ ${factLine}`, `3/ Mechanism: every output comes only from memories that were explicitly allowed.`, ...followLines, `${String(4 + followLines.length)}/ This is not a promise; it is a verifiable record. (simulated reply)`].join('\n'), warnings),
          shape('SAMPLE · X thread draft B (mechanism first)', [`1/ Memory is the authority; the model can only propose.`, `2/ ${factLine}`, ...followLines, `${String(3 + followLines.length)}/ The close returns to the long-form piece. (simulated reply)`].join('\n'), warnings),
          shape('SAMPLE · X thread draft C (minimal, three posts)', [`1/ ${lead}`, `2/ ${factLine}`, `3/ Full text and verification entry points are at the original link. (simulated reply)`].join('\n'), warnings),
        ]
      : [
          shape('SAMPLE · LinkedIn post draft A (direct)', [`I compressed a long-form piece into a process that can be reproduced.`, ``, factLine, ``, ...followLines, `First what holds, then why it holds, and finally what it means for creators. (simulated reply)`].join('\n'), warnings),
          shape('SAMPLE · LinkedIn post draft B (question opener)', [`If you close the page, does your creative assistant still remember what you rejected?`, ``, factLine, ``, ...followLines, `Two paragraphs explain the mechanism; the close lands on one verifiable conclusion. (simulated reply)`].join('\n'), warnings),
          shape('SAMPLE · LinkedIn post draft C (minimal)', [`One-sentence version: ${lead}`, ``, factLine, ``, ...followLines, `Keep only the strongest fact and one conclusion. (simulated reply)`].join('\n'), warnings),
        ];
  };
  let drafts = build(0);
  const draftText = (list: readonly unknown[]): string => JSON.stringify(list);
  if (forbidden.length > 0 && violates(draftText(drafts))) drafts = build(1);
  return JSON.stringify({
    protocol: 'continuum.minds-task-reply.v2',
    taskVariant: envelope.taskVariant,
    responseNonce: envelope.responseNonce,
    result: { protocol: 'continuum.simulation-list.v1', concepts: drafts },
  });
};

const scopedClient = {
  async getMind(mindId: string) {
    return { mindId, isEnabled: true };
  },
  async getCognitionBalance(mindId: string) {
    return { mindId, cognition: 999 };
  },
  async ensureConversation(conversationAlias: string, mindId: string) {
    return { conversationId: `cnv-dev-${conversationAlias}`, alias: conversationAlias, mindId };
  },
  async getLatestHistoryFingerprint() {
    return undefined;
  },
  async sendMessage(input: { readonly alias: string; readonly messageText: string }) {
    fingerprintCounter += 1;
    const rows = sentByAlias.get(input.alias) ?? [];
    rows.push({
      messageText: input.messageText,
      fingerprint: `fp-dev-sent-${String(fingerprintCounter).padStart(4, '0')}`,
    });
    sentByAlias.set(input.alias, rows);
    return {};
  },
  async waitForReply(): Promise<never> {
    throw new Error('Runner must not use the synchronous wait surface');
  },
  async getHistory(conversationAlias: string) {
    const rows = sentByAlias.get(conversationAlias) ?? [];
    return rows.flatMap((row, index) => [
      {
        alias: conversationAlias,
        senderType: 1,
        senderId: OPERATOR_ID,
        fingerprint: row.fingerprint,
        messageText: row.messageText,
      },
      {
        alias: conversationAlias,
        senderType: 0,
        senderId: MIND_ID,
        fingerprint: `fp-dev-reply-${String(index + 1).padStart(4, '0')}`,
        messageText: simulatedReplyFor(row.messageText),
      },
    ]);
  },
};

const transport = {
  ...scopedClient,
  forInvocation: () => scopedClient,
};

const api = createContinuumApiServer({
  databasePath,
  journalAnchorPath,
  operatorUserId: OPERATOR_ID,
  defaultWorkspaceId: WORKSPACE_ID,
  mindId: MIND_ID,
  webIndexPath: join(projectRoot, 'apps/web/index.html'),
  studioRootPath: join(projectRoot, 'apps/web/studio'),
  studioMode: 'demo',
  mindsTaskRunnerTransport: transport,
  mindsTaskPaidAttemptCap: 8,
  followUpGraceMs,
  followUpPollMs,
  // E2.3: the dev lane journals pending confirmations too, so the restart
  // proof runs on the same lane the scenes use.
  confirmationChallengeJournalPath: join(canonicalRoot, 'db', 'continuum-challenges.sqlite'),
  continuityStorePath: join(canonicalRoot, 'db', 'continuum-continuity.sqlite'),
  // Phase G2 · A1: the dev lane's fixture workspace is labelled SAMPLE in UI and data.
  workspaceLabel: 'Sample',
  onRuntimeError: (error: Error) => {
    console.error(JSON.stringify({ outcome: 'runtime_error', message: error.message }));
  },
});

api
  .start(port)
  .then((boundPort: number) => {
    console.log(
      JSON.stringify({
        outcome: 'listening',
        mode: 'dev_instance_simulated_transport',
        port: boundPort,
        workspaceId: WORKSPACE_ID,
        databasePath,
        zeroSpend: true,
      }),
    );
  })
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        outcome: 'failed_to_start',
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    process.exit(1);
  });

const stop = (): void => {
  api
    .stop()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
