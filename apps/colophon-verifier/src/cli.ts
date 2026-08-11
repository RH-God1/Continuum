#!/usr/bin/env node

import { constants as fsConstants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  MAX_BUNDLE_BYTES,
  assertTrustStoreIntegrity,
  parseCanonicalJsonBytes,
  parseSealBundleBytes,
  verifySealBundle,
} from '@continuum/colophon-seal';

const MAX_TRUST_STORE_BYTES = 1024 * 1024;

interface Arguments {
  readonly bundle: string;
  readonly trustStore: string;
  readonly audience: string;
  readonly purpose: string;
  readonly nonce: string;
  readonly at: string;
  readonly nonEquivocationInput?: string;
}

const usage = (): string =>
  [
    'Usage: continuum-colophon-verify',
    '  --bundle <pure-data.colophon-seal>',
    '  --trust-store <separate-trust-store.json>',
    '  --audience <expected-audience>',
    '  --purpose <expected-purpose>',
    '  --nonce <expected-challenge-nonce>',
    '  [--non-equivocation-input <separate-policy-and-receipts.json>]',
    '  [--at <canonical-UTC-time>]',
  ].join('\n');

const fail = (message: string): never => {
  throw new Error(message);
};

const parseArguments = (argv: readonly string[]): Arguments => {
  if (argv.includes('--help')) {
    process.stdout.write(`${usage()}\n`);
    process.exit(0);
  }
  const allowed = new Set([
    '--bundle',
    '--trust-store',
    '--audience',
    '--purpose',
    '--nonce',
    '--non-equivocation-input',
    '--at',
  ]);
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === undefined || value === undefined || !allowed.has(flag)) {
      return fail(`invalid arguments\n${usage()}`);
    }
    if (values.has(flag)) fail(`duplicate argument ${flag}`);
    values.set(flag, value);
  }
  const required = [
    '--bundle',
    '--trust-store',
    '--audience',
    '--purpose',
    '--nonce',
  ] as const;
  for (const flag of required) {
    if ((values.get(flag) ?? '').length === 0) {
      fail(`missing ${flag}\n${usage()}`);
    }
  }
  const nonEquivocationInput = values.get('--non-equivocation-input');
  return {
    bundle: values.get('--bundle')!,
    trustStore: values.get('--trust-store')!,
    audience: values.get('--audience')!,
    purpose: values.get('--purpose')!,
    nonce: values.get('--nonce')!,
    at: values.get('--at') ?? new Date().toISOString(),
    ...(nonEquivocationInput === undefined
      ? {}
      : { nonEquivocationInput }),
  };
};

const readStableRegularFile = async (
  rawPath: string,
  maximumBytes: number,
  label: string,
): Promise<Buffer> => {
  const filePath = resolve(rawPath);
  const pathStatus = await lstat(filePath, { bigint: true });
  if (pathStatus.isSymbolicLink()) fail(`${label} must not be a symbolic link`);
  if (!pathStatus.isFile()) fail(`${label} must be a regular file`);
  const handle = await open(
    filePath,
    // O_NONBLOCK is inert for regular files but prevents an attacker racing
    // the lstat/open window from replacing the path with a FIFO that would
    // otherwise hang the offline verifier before handle.stat() can reject it.
    fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
  );
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) fail(`${label} must be a regular file`);
    if (pathStatus.dev !== before.dev || pathStatus.ino !== before.ino) {
      fail(`${label} changed between path inspection and open`);
    }
    if (before.size <= 0n || before.size > BigInt(maximumBytes)) {
      fail(`${label} byte length must be within 1..${String(maximumBytes)}`);
    }
    // Read exactly the size we inspected. `FileHandle.readFile()` follows a
    // growing EOF and can be turned into an unbounded allocation by a racing
    // writer even though the pre-open stat was within the limit.
    const expectedLength = Number(before.size);
    const bytes = Buffer.allocUnsafe(expectedLength);
    let offset = 0;
    while (offset < expectedLength) {
      const { bytesRead } = await handle.read(
        bytes,
        offset,
        expectedLength - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    if (
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs ||
      offset !== expectedLength ||
      BigInt(bytes.byteLength) !== after.size
    ) {
      fail(`${label} changed while it was being read`);
    }
    return bytes;
  } finally {
    await handle.close();
  }
};

const main = async (): Promise<number> => {
  const args = parseArguments(process.argv.slice(2));
  const [bundleBytes, trustStoreBytes] = await Promise.all([
    readStableRegularFile(args.bundle, MAX_BUNDLE_BYTES, 'bundle'),
    readStableRegularFile(
      args.trustStore,
      MAX_TRUST_STORE_BYTES,
      'trust store',
    ),
  ]);
  const bundle = parseSealBundleBytes(bundleBytes);
  const trustStore = assertTrustStoreIntegrity(
    parseCanonicalJsonBytes(trustStoreBytes, MAX_TRUST_STORE_BYTES),
  );
  const nonEquivocationInput =
    args.nonEquivocationInput === undefined
      ? undefined
      : parseCanonicalJsonBytes(
          await readStableRegularFile(
            args.nonEquivocationInput,
            MAX_TRUST_STORE_BYTES,
            'non-equivocation input',
          ),
          MAX_TRUST_STORE_BYTES,
        );
  const result = verifySealBundle(bundle, trustStore, {
    expectedAudience: args.audience,
    expectedPurpose: args.purpose,
    expectedNonce: args.nonce,
    verifiedAt: args.at,
    ...(nonEquivocationInput === undefined
      ? {}
      : { nonEquivocationInput }),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.overall_result === 'PASS'
    ? 0
    : result.overall_result === 'FAIL'
      ? 1
      : 2;
};

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({
      error: 'colophon_verification_failed_closed',
      detail: error instanceof Error ? error.message : String(error),
      profile_status: 'experimental_not_for_production',
    })}\n`,
  );
  process.exitCode = 1;
}
