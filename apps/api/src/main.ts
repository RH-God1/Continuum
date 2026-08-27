import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  UserIdSchema,
  WorkspaceIdSchema,
} from '@continuum/contracts';
import { resolveLiveEnvironment } from '@continuum/controller';
import {
  BrokerMindsClient,
  MindsApiError,
  createMindsBrokerInvoker,
} from '@continuum/minds-adapter';
import {
  DEFAULT_BROKER_SOCKET,
  callBroker,
} from '@continuum/secret-broker/channel';
import { z } from 'zod';

import { createContinuumApiServer } from './server.js';
import { scrubUnusedMindsCredentials } from './runtime-security.js';

/**
 * Operator entry: `node apps/api/dist/src/main.js`. Reads the same
 * environment names the local desk uses. The one spend-capable browser path
 * (Personal Trust Lens explanation) is wired only through the native
 * Keychain Broker and the server's consumed two-step confirmation. Inheriting
 * a credential from a parent shell must never widen this process.
 */
const databasePath = process.env['CONTINUUM_DB_PATH'];
const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
const operatorUserId = process.env['CONTINUUM_OPERATOR_USER_ID'];
const exportRoot = process.env['CONTINUUM_EXPORT_ROOT'];

// This entry never consumes a Builder credential. Remove inherited legacy
// values before validation, logging, child creation, or long-lived service
// startup so an exported parent-shell secret cannot remain readable through
// the API process environment.
scrubUnusedMindsCredentials();
if (
  databasePath === undefined ||
  journalAnchorPath === undefined ||
  operatorUserId === undefined
) {
  console.error(
    JSON.stringify({
      outcome: 'not_configured',
      required: [
        'CONTINUUM_DB_PATH',
        'CONTINUUM_JOURNAL_ANCHOR_PATH',
        'CONTINUUM_OPERATOR_USER_ID',
      ],
      optional: [
        'CONTINUUM_WORKSPACE_ID',
        'CONTINUUM_MIND_ID',
        'CONTINUUM_API_PORT',
        'CONTINUUM_DESKTOP_INSTANCE_TOKEN',
        'CONTINUUM_EXPORT_ROOT',
        'CONTINUUM_SECRET_BROKER_SOCKET',
        'CONTINUUM_MIN_COGNITION_FLOOR',
        'CONTINUUM_MAX_LIVE_CALLS_PER_DAY',
        'CONTINUUM_MINDS_PAID_ATTEMPT_CAP',
        'CONTINUUM_FOLLOWUP_SCAN_SCOPE',
        'CONTINUUM_CHALLENGE_JOURNAL_PATH',
        'CONTINUUM_CONTINUITY_STORE_PATH',
      ],
    }),
  );
  process.exit(2);
}

/**
 * Fail closed on a malformed workspace id rather than shipping it into every
 * route. Without this the surface starts, `/api/status` answers, and then all
 * ten workspace panels return 400 — a desk that looks broken rather than one
 * that says what is misconfigured. docs/DEMO.md shipped a `ws_` example that
 * did exactly this.
 */
const refuseConfigured = (
  error: string,
  expected: string,
  received?: string,
): never => {
  console.error(
    JSON.stringify({
      outcome: 'not_configured',
      error,
      expected,
      ...(received === undefined ? {} : { received }),
    }),
  );
  process.exit(2);
};

if (!isAbsolute(databasePath)) {
  refuseConfigured(
    'CONTINUUM_DB_PATH must be absolute',
    'an absolute path to the Continuum SQLite database',
    databasePath,
  );
}
if (!isAbsolute(journalAnchorPath)) {
  refuseConfigured(
    'CONTINUUM_JOURNAL_ANCHOR_PATH must be absolute',
    'an absolute path to the separately stored Journal Anchor database',
    journalAnchorPath,
  );
}
if (exportRoot !== undefined && !isAbsolute(exportRoot)) {
  refuseConfigured(
    'CONTINUUM_EXPORT_ROOT must be absolute when configured',
    'an absolute directory for explicitly enabled file exports',
    exportRoot,
  );
}
if (!UserIdSchema.safeParse(operatorUserId).success) {
  refuseConfigured(
    'CONTINUUM_OPERATOR_USER_ID is not a valid user identity',
    'usr_<uuid-v4>, for example usr_00000000-0000-4000-8000-000000000001',
    operatorUserId,
  );
}

const workspaceId = process.env['CONTINUUM_WORKSPACE_ID'] ?? null;
if (workspaceId !== null && !WorkspaceIdSchema.safeParse(workspaceId).success) {
  refuseConfigured(
    'CONTINUUM_WORKSPACE_ID is not a valid workspace identity',
    'wsp_<uuid-v4>, for example wsp_00000000-0000-4000-8000-000000000001',
    workspaceId,
  );
}

// A Mind id is a bare UUID, not a prefixed identifier. Unvalidated, a wrong
// one starts a healthy-looking surface where only Continue Work fails, with a
// Zod message about principal.mindId that names neither the variable nor the
// shape it wanted.
const mindId = process.env['CONTINUUM_MIND_ID'] ?? null;
if (mindId !== null && !z.string().uuid().safeParse(mindId).success) {
  refuseConfigured(
    'CONTINUUM_MIND_ID is not a valid Mind identity',
    'a bare UUID (no prefix), for example 11111111-1111-4111-8111-111111111111',
    mindId,
  );
}

const brokerSocketPath = process.env['CONTINUUM_SECRET_BROKER_SOCKET'];
if (brokerSocketPath !== undefined && !isAbsolute(brokerSocketPath)) {
  refuseConfigured(
    'CONTINUUM_SECRET_BROKER_SOCKET must be absolute when configured',
    'an absolute path to the installed native Broker Unix Socket',
    brokerSocketPath,
  );
}

// Trusted local rollout value for paid dispatch attempts. Absent means 0
// (PAID_MINDS_DISABLED): confirmed-task recovery still runs, new paid
// Confirms are refused. The bound is the fake-Provider test ceiling from the
// recovery design; the authorized live canary uses exactly 1, set here by
// the owner for that run only. Every Preparation records the active policy,
// so the value in force is visible in each task's receipt, and HTTP/Web/CLI
// input can never override it.
const paidAttemptCapRaw = process.env['CONTINUUM_MINDS_PAID_ATTEMPT_CAP'];
let paidAttemptCap = 0;
if (paidAttemptCapRaw !== undefined) {
  if (!/^[0-8]$/.test(paidAttemptCapRaw)) {
    refuseConfigured(
      'CONTINUUM_MINDS_PAID_ATTEMPT_CAP is outside the supported range',
      'an integer from 0 through 8 (0 keeps paid Minds disabled)',
      paidAttemptCapRaw,
    );
  }
  paidAttemptCap = Number(paidAttemptCapRaw);
}

// E1.3.2 feature flag: the follow-up pass scans only the default workspace
// unless the owner explicitly widens it to every operator-bound workspace.
const followUpScanScopeRaw = process.env['CONTINUUM_FOLLOWUP_SCAN_SCOPE'];
if (
  followUpScanScopeRaw !== undefined &&
  followUpScanScopeRaw !== 'default_workspace' &&
  followUpScanScopeRaw !== 'all_bound_workspaces'
) {
  refuseConfigured(
    'CONTINUUM_FOLLOWUP_SCAN_SCOPE is not a supported scope',
    'default_workspace (default) or all_bound_workspaces',
    followUpScanScopeRaw,
  );
}
const followUpScanScope: 'default_workspace' | 'all_bound_workspaces' =
  followUpScanScopeRaw === 'all_bound_workspaces'
    ? 'all_bound_workspaces'
    : 'default_workspace';

// E2.3: pending confirmations are journaled in their own file next to the
// authority database so a restart never silently drops them. `off` keeps the
// pre-E2.3 in-process behaviour; any other value is an explicit path.
const challengeJournalRaw = process.env['CONTINUUM_CHALLENGE_JOURNAL_PATH'];
const confirmationChallengeJournalPath: string | null =
  challengeJournalRaw === 'off'
    ? null
    : challengeJournalRaw !== undefined && challengeJournalRaw.length > 0
      ? challengeJournalRaw
      : join(dirname(databasePath), 'continuum-challenges.sqlite');

// Phase G2: the continuity store (Constraint metadata, Proposal,
// Authorization, Outcome, Abstention) — its own append-only SQLite file next
// to the authority database; `off` disables the continuity layer.
const continuityRaw = process.env['CONTINUUM_CONTINUITY_STORE_PATH'];
const continuityStorePath: string | null =
  continuityRaw === 'off'
    ? null
    : continuityRaw !== undefined && continuityRaw.length > 0
      ? continuityRaw
      : join(dirname(databasePath), 'continuum-continuity.sqlite');

const liveEnvironment =
  mindId === null ? null : resolveLiveEnvironment(process.env);
if (liveEnvironment !== null && !liveEnvironment.ok) {
  console.error(
    JSON.stringify({
      outcome: 'not_configured',
      error: 'live Minds environment is invalid',
      problems: liveEnvironment.problems,
    }),
  );
  process.exit(2);
}

const webIndexPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../web/index.html',
);
const studioRootPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../web/studio',
);

let webIndexIsUsable = false;
try {
  const webIndexState = lstatSync(webIndexPath);
  webIndexIsUsable = webIndexState.isFile() && !webIndexState.isSymbolicLink();
} catch {
  webIndexIsUsable = false;
}
if (!webIndexIsUsable) {
  refuseConfigured(
    'Continuum Web entry is missing or unsafe',
    'a regular, non-symbolic-link apps/web/index.html built with this checkout',
    webIndexPath,
  );
}
let studioRootIsUsable = false;
try {
  const studioRootState = lstatSync(studioRootPath);
  studioRootIsUsable =
    studioRootState.isDirectory() && !studioRootState.isSymbolicLink();
} catch {
  studioRootIsUsable = false;
}
if (!studioRootIsUsable) {
  refuseConfigured(
    'Continuum Studio entry is missing or unsafe',
    'a regular, non-symbolic-link apps/web/studio directory built with this checkout',
    studioRootPath,
  );
}

const desktopInstanceToken =
  process.env['CONTINUUM_DESKTOP_INSTANCE_TOKEN'] ?? null;
if (
  desktopInstanceToken !== null &&
  !z.string().uuid().safeParse(desktopInstanceToken).success
) {
  refuseConfigured(
    'CONTINUUM_DESKTOP_INSTANCE_TOKEN is malformed',
    'a UUID generated independently for this launcher-owned process',
  );
}

const portRaw = process.env['CONTINUUM_API_PORT'] ?? '8787';
if (!/^[0-9]+$/.test(portRaw)) {
  refuseConfigured(
    'CONTINUUM_API_PORT is malformed',
    'an integer from 1 through 65535',
    portRaw,
  );
}
const port = Number(portRaw);
if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
  refuseConfigured(
    'CONTINUUM_API_PORT is outside the supported range',
    'an integer from 1 through 65535',
    portRaw,
  );
}

// The one production Minds transport: Keychain-backed native Broker over a
// local Unix socket. The API process never holds a credential; the durable
// Runner performs at most one send per confirmed task through this client,
// and with no configured Mind there is no transport and no Runner at all.
const mindsTaskRunnerTransport =
  mindId === null
    ? null
    : new BrokerMindsClient({
        invoke: createMindsBrokerInvoker({
          callBroker: (action, parameters, brokerOptions) =>
            callBroker(action, parameters, brokerOptions),
          socketPath: brokerSocketPath ?? DEFAULT_BROKER_SOCKET,
          createError: (input) => new MindsApiError(input),
        }),
      });

// W4.1 — non-secret build/runtime identity for /api/status. The build view
// reads the build-evidence record (never trusting it beyond display: strict
// verification belongs to the install/restart procedures and the gate); the
// runtime view hashes this process's own entrypoint bytes. No filesystem
// paths enter the payload.
const identityProjectRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../..',
);
const buildIdentityRecordPath = resolve(
  identityProjectRoot,
  'apps/desktop/dist/Continuum.app/Contents/Resources/ContinuumBuildIdentity.json',
);
const readBuildIdentityView = (): Record<string, unknown> | null => {
  try {
    const bytes = readFileSync(buildIdentityRecordPath);
    const parsed = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    const manifest = parsed['buildInputManifest'] as
      | Record<string, unknown>
      | undefined;
    const worktree = parsed['sourceWorktreeState'] as
      | Record<string, unknown>
      | undefined;
    return {
      protocol: parsed['protocol'] ?? null,
      buildId: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
      artifactRole: parsed['bundleRole'] ?? null,
      sourceCommit: parsed['sourceCommit'] ?? null,
      sourceTree: manifest?.['sha256'] ?? null,
      sourceState: worktree?.['disposition'] ?? null,
      bundleManifestSha256: manifest?.['sha256'] ?? null,
      builtAt: statSync(buildIdentityRecordPath).mtime.toISOString(),
      verification:
        'display_only_here; byte-level verification is performed by the install and gate procedures',
    };
  } catch {
    return null;
  }
};
const entrypointPath = process.argv[1] ?? fileURLToPath(import.meta.url);
const entrypointSha256 = ((): string | null => {
  try {
    return `sha256:${createHash('sha256').update(readFileSync(entrypointPath)).digest('hex')}`;
  } catch {
    return null;
  }
})();
const buildIdentityView = readBuildIdentityView();
const runtimeIdentityView = {
  protocol: 'continuum.runtime-identity.v1',
  buildId: (buildIdentityView?.['buildId'] as string | undefined) ?? null,
  sourceCommit:
    (buildIdentityView?.['sourceCommit'] as string | undefined) ?? null,
  sourceTree:
    (buildIdentityView?.['sourceTree'] as string | undefined) ?? null,
  entrypointSha256,
  processStartedAt: new Date().toISOString(),
  pid: process.pid,
  platform: process.platform,
  architecture: process.arch,
};

const api = createContinuumApiServer({
  databasePath,
  journalAnchorPath,
  operatorUserId,
  defaultWorkspaceId: workspaceId,
  mindId,
  webIndexPath,
  studioRootPath,
  studioMode: mindId === null ? 'demo' : 'live',
  identity: { build: buildIdentityView, runtime: runtimeIdentityView },
  ...(exportRoot === undefined ? {} : { exportRoot }),
  ...(desktopInstanceToken === null ? {} : { desktopInstanceToken }),
  ...(mindsTaskRunnerTransport === null
    ? {}
    : { mindsTaskRunnerTransport }),
  ...(paidAttemptCap > 0 ? { mindsTaskPaidAttemptCap: paidAttemptCap } : {}),
  followUpScanScope,
  confirmationChallengeJournalPath,
  continuityStorePath,
  onRuntimeError: () => {
    console.error(JSON.stringify({ outcome: 'runtime_error' }));
  },
});

api
  .start(port)
  .then((boundPort) => {
    console.log(
      JSON.stringify({
        outcome: 'listening',
        url: `http://127.0.0.1:${String(boundPort)}/`,
        note:
          'loopback-only; public Bazaar inspection is available; only the confirmed Personal Trust Lens path can request Cognition through the native Broker',
      }),
    );
    // The desktop launcher (and Ctrl-C) stop this surface with a signal; the
    // SQLite pair must be released through Store.close, not process death.
    // A second signal — or a stop that stalls past 10s — force-exits; SQLite's
    // rollback journal keeps that path safe, it is just not the clean one.
    let stopping = false;
    const shutdown = (signal: NodeJS.Signals): void => {
      if (stopping) {
        process.exit(130);
      }
      stopping = true;
      console.log(JSON.stringify({ outcome: 'stopping', signal }));
      setTimeout(() => process.exit(0), 10_000).unref();
      api
        .stop()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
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
