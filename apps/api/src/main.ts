import { lstatSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  UserIdSchema,
  WorkspaceIdSchema,
} from '@continuum/contracts';
import { z } from 'zod';

import { createContinuumApiServer } from './server.js';

/**
 * Operator entry: `node apps/api/dist/src/main.js`. Reads the same
 * environment names the local desk uses. This entry point deliberately never
 * constructs a spend-capable Minds transport: inheriting a credential from a
 * parent shell must not silently widen a loopback UI into a paid surface.
 */
const databasePath = process.env['CONTINUUM_DB_PATH'];
const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
const operatorUserId = process.env['CONTINUUM_OPERATOR_USER_ID'];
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

const webIndexPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../web/index.html',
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

const api = createContinuumApiServer({
  databasePath,
  journalAnchorPath,
  operatorUserId,
  defaultWorkspaceId: workspaceId,
  mindId,
  webIndexPath,
  ...(desktopInstanceToken === null ? {} : { desktopInstanceToken }),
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
          'loopback-only; public Bazaar inspection is available; Cognition-spending entry points remain outside the API',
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
