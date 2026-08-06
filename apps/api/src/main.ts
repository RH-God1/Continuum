import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createContinuumApiServer } from './server.js';

/**
 * Operator entry: `node apps/api/dist/src/main.js`. Reads the same
 * environment names the live CLI uses (minus any Minds key — this surface
 * cannot spend). Serves the demo page from apps/web/index.html.
 */
const databasePath = process.env['CONTINUUM_DB_PATH'];
const operatorUserId = process.env['CONTINUUM_OPERATOR_USER_ID'];
if (databasePath === undefined || operatorUserId === undefined) {
  console.error(
    JSON.stringify({
      outcome: 'not_configured',
      required: ['CONTINUUM_DB_PATH', 'CONTINUUM_OPERATOR_USER_ID'],
      optional: ['CONTINUUM_WORKSPACE_ID', 'CONTINUUM_MIND_ID', 'CONTINUUM_API_PORT'],
    }),
  );
  process.exit(2);
}

const webIndexPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../web/index.html',
);

const api = createContinuumApiServer({
  databasePath,
  operatorUserId,
  defaultWorkspaceId: process.env['CONTINUUM_WORKSPACE_ID'] ?? null,
  mindId: process.env['CONTINUUM_MIND_ID'] ?? null,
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
