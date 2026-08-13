/**
 * Production wiring for the Minds task CLI core: a loopback HTTP client for
 * the local Continuum API and a real `/dev/tty` confirmation terminal.
 *
 * Boundaries this file owns:
 * - The paid private request travels only stdin → HTTP body; it is never
 *   echoed to stdout, argv, or the environment.
 * - The full private preview and the SEND phrase prompt use the controlling
 *   terminal directly, so piped stdout can never capture or answer them.
 * - Transport failures become stable SCREAMING_SNAKE codes; response bodies
 *   and causes are dropped before they can reach a log line.
 */
import { createReadStream, openSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { WriteStream } from 'node:tty';

import type {
  ConfirmationTerminal,
  JsonObject,
  JsonValue,
  MindsTaskApi,
  MindsTaskConfirmationResult,
  MindsTaskPreparationHttpPreview,
} from './minds-task-cli.ts';

export interface LoopbackMindsTaskApiOptions {
  readonly port: number;
  readonly workspaceId: string;
}

const stableCode = (code: string): Error => new Error(code);

const postJson = async (
  port: number,
  path: string,
  body: JsonValue,
): Promise<{ readonly status: number; readonly payload: unknown }> => {
  const base = `http://127.0.0.1:${String(port)}`;
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify(body),
    });
  } catch {
    throw stableCode('MINDS_TASK_API_UNREACHABLE');
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    throw stableCode('MINDS_TASK_API_PROTOCOL_INVALID');
  }
  return { status: response.status, payload };
};

const errorCodeOf = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null) return null;
  const code = (payload as { readonly error?: unknown }).error;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/u.test(code)
    ? code
    : null;
};

/** Loopback-only client for the workspace-scoped Minds task routes. */
export const loopbackMindsTaskApi = (
  options: LoopbackMindsTaskApiOptions,
): MindsTaskApi => {
  const prefix = `/api/workspaces/${encodeURIComponent(options.workspaceId)}`;
  return {
    async prepare(request: JsonObject) {
      const { status, payload } = await postJson(
        options.port,
        `${prefix}/minds-tasks/prepare`,
        request,
      );
      if (status !== 200) {
        throw stableCode(errorCodeOf(payload) ?? 'MINDS_TASK_PREPARE_FAILED');
      }
      return payload as MindsTaskPreparationHttpPreview;
    },
    async confirm(request) {
      const { status, payload } = await postJson(
        options.port,
        `${prefix}/minds-tasks/confirm`,
        request as unknown as JsonValue,
      );
      if (status !== 202) {
        throw stableCode(errorCodeOf(payload) ?? 'MINDS_TASK_CONFIRM_FAILED');
      }
      return payload as MindsTaskConfirmationResult;
    },
  };
};

/**
 * Controlling-terminal confirmation surface. `available` is false whenever
 * `/dev/tty` cannot be opened — a pipeline, a service, or a pty-less run —
 * and the caller then refuses the paid confirmation entirely.
 */
export const devTtyConfirmationTerminal = (): ConfirmationTerminal => {
  let writeDescriptor: number | null = null;
  try {
    writeDescriptor = openSync('/dev/tty', 'w');
  } catch {
    writeDescriptor = null;
  }
  const available = writeDescriptor !== null;
  return {
    available,
    async showPrivatePreview(preview: JsonValue): Promise<void> {
      if (writeDescriptor === null) {
        throw stableCode('CONFIRMATION_REQUIRES_TTY');
      }
      const tty = new WriteStream(writeDescriptor);
      tty.write(
        '\n=== Continuum Minds task confirmation (private preview; shown only on this terminal) ===\n',
      );
      tty.write(`${JSON.stringify(preview, null, 2)}\n`);
      tty.write(
        '=== End of preview. The full presentation digest above is what you authorize. ===\n',
      );
    },
    async readLine(prompt: string): Promise<string | null> {
      let readDescriptor: number;
      try {
        readDescriptor = openSync('/dev/tty', 'r');
      } catch {
        return null;
      }
      const input = createReadStream('', { fd: readDescriptor });
      const output =
        writeDescriptor === null ? undefined : new WriteStream(writeDescriptor);
      const lines = createInterface({
        input,
        ...(output === undefined ? {} : { output }),
        terminal: true,
      });
      try {
        return await new Promise<string | null>((resolveLine) => {
          lines.question(prompt, (answer) => resolveLine(answer));
          lines.once('close', () => resolveLine(null));
        });
      } finally {
        lines.close();
        input.close();
      }
    },
  };
};

/** Read stdin fully to EOF; the paid request must never arrive via argv. */
export const readStdinToEof = async (
  limitBytes: number,
): Promise<Uint8Array> => {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buffer.byteLength;
    if (total > limitBytes) throw stableCode('MINDS_TASK_STDIN_TOO_LARGE');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
};
