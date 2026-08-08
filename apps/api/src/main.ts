import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WorkspaceIdSchema } from '@continuum/contracts';
import { z } from 'zod';

import { createContinuumApiServer } from './server.js';

/**
 * Operator entry: `node apps/api/dist/src/main.js`. Reads the same
 * environment names the live CLI uses (minus any Minds key — this surface
 * cannot spend). Serves the demo page from apps/web/index.html.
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
      optional: ['CONTINUUM_WORKSPACE_ID', 'CONTINUUM_MIND_ID', 'CONTINUUM_API_PORT'],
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
  received: string,
): never => {
  console.error(
    JSON.stringify({ outcome: 'not_configured', error, expected, received }),
  );
  process.exit(2);
};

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

const api = createContinuumApiServer({
  databasePath,
  journalAnchorPath,
  operatorUserId,
  defaultWorkspaceId: workspaceId,
  mindId,
  webIndexPath: existsSync(webIndexPath) ? webIndexPath : null,
});

const port = Number(process.env['CONTINUUM_API_PORT'] ?? '8787');
api
  .start(port)
  .then((boundPort) => {
    console.log(
      JSON.stringify({
        outcome: 'listening',
        url: `http://127.0.0.1:${String(boundPort)}/`,
        note: 'loopback-only; Cognition-spending entry points remain CLI-only',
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
