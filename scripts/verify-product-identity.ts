#!/usr/bin/env node

/**
 * Read-only product identity gate. It classifies a trusted Authoritative Root
 * and, when requested, verifies one exact registered Bundle role. The command
 * has no force/skip path and never writes a projection or mutates a Bundle.
 */

import { isAbsolute, resolve } from 'node:path';
import {
  classifyProductFilesystem,
  evaluateClassificationOperation,
  ProductIdentityError,
  renderProductClassificationProjection,
  verifyBundleIdentity,
} from './lib/product-identity.ts';
import type {
  BundleRole,
  ProductClassificationOperation,
} from './lib/product-identity.ts';

const CLI_OPERATIONS = [
  'audit',
  'test',
  'develop',
  'build',
  'install',
  'release',
  'authority-decision',
] as const;

type CliOperation = (typeof CLI_OPERATIONS)[number];

interface CliArguments {
  readonly operation: CliOperation;
  readonly root: string;
  readonly bundlePath?: string;
  readonly bundleRole?: BundleRole;
  readonly classificationProjection: boolean;
  readonly check: boolean;
}

const argumentValue = (
  argv: readonly string[],
  index: number,
  flag: string,
): string => {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${flag} requires one value`);
  }
  return value;
};

const parseArguments = (argv: readonly string[]): CliArguments => {
  let operation: CliOperation = 'audit';
  let root = resolve(import.meta.dirname, '..');
  let bundlePath: string | undefined;
  let bundleRole: BundleRole | undefined;
  let classificationProjection = false;
  let check = false;
  const seen = new Set<string>();

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) continue;
    if (seen.has(argument)) throw new Error(`duplicate argument ${argument}`);
    switch (argument) {
      case '--operation': {
        seen.add(argument);
        const value = argumentValue(argv, index, argument);
        if (!CLI_OPERATIONS.includes(value as CliOperation)) {
          throw new Error('invalid --operation value');
        }
        operation = value as CliOperation;
        index += 1;
        break;
      }
      case '--root': {
        seen.add(argument);
        root = argumentValue(argv, index, argument);
        if (!isAbsolute(root)) throw new Error('--root must be absolute');
        index += 1;
        break;
      }
      case '--bundle': {
        seen.add(argument);
        bundlePath = argumentValue(argv, index, argument);
        if (!isAbsolute(bundlePath)) throw new Error('--bundle must be absolute');
        index += 1;
        break;
      }
      case '--role': {
        seen.add(argument);
        const value = argumentValue(argv, index, argument);
        if (value !== 'build_evidence' && value !== 'installed_launcher') {
          throw new Error('invalid --role value');
        }
        bundleRole = value;
        index += 1;
        break;
      }
      case '--classification-projection':
        seen.add(argument);
        classificationProjection = true;
        break;
      case '--check':
        seen.add(argument);
        check = true;
        break;
      default:
        throw new Error('unknown argument');
    }
  }

  if ((bundlePath === undefined) !== (bundleRole === undefined)) {
    throw new Error('--bundle and --role must be provided together');
  }
  if (classificationProjection && bundlePath !== undefined) {
    throw new Error('--classification-projection cannot include an external Bundle receipt');
  }
  return Object.freeze({
    operation,
    root,
    ...(bundlePath === undefined ? {} : { bundlePath }),
    ...(bundleRole === undefined ? {} : { bundleRole }),
    classificationProjection,
    check,
  });
};

const toLibraryOperation = (
  operation: CliOperation,
): ProductClassificationOperation =>
  operation === 'authority-decision' ? 'authority_decision' : operation;

const bundleFailureBlocks = (
  operation: ProductClassificationOperation,
  role: BundleRole,
): boolean => {
  if (operation === 'audit' || operation === 'review' || operation === 'test' || operation === 'develop') {
    return false;
  }
  if (operation === 'build') return role === 'build_evidence';
  return true;
};

try {
  const args = parseArguments(process.argv.slice(2));
  const operation = toLibraryOperation(args.operation);
  const projection = classifyProductFilesystem({
    authoritativeRoot: args.root,
  });
  const operationEvaluation = evaluateClassificationOperation(
    projection,
    operation,
  );

  if (args.classificationProjection) {
    process.stdout.write(renderProductClassificationProjection(projection));
    if (operationEvaluation.blocked) process.exitCode = 2;
  } else {
    let bundle:
      | {
          readonly role: BundleRole;
          readonly status: 'conforming' | 'nonconforming';
          readonly errorCode?: string;
        }
      | undefined;
    let blocked = operationEvaluation.blocked;
    if (args.bundlePath !== undefined && args.bundleRole !== undefined) {
      try {
        verifyBundleIdentity({
          authoritativeRoot: args.root,
          bundlePath: args.bundlePath,
          bundleRole: args.bundleRole,
        });
        bundle = Object.freeze({
          role: args.bundleRole,
          status: 'conforming',
        });
      } catch (error) {
        bundle = Object.freeze({
          role: args.bundleRole,
          status: 'nonconforming',
          errorCode:
            error instanceof ProductIdentityError
              ? error.code
              : 'BUILD_IDENTITY_SCHEMA_INVALID',
        });
        if (bundleFailureBlocks(operation, args.bundleRole)) blocked = true;
      }
    }

    const quarantineCount = projection.findings.filter(
      (finding) => finding.category === 'QUARANTINE',
    ).length;
    const hasFindings =
      quarantineCount > 0 || bundle?.status === 'nonconforming';

    const receipt = {
      protocol: 'continuum.product-identity-gate-receipt.v1',
      mode: 'check',
      operation: args.operation,
      status: blocked
        ? 'blocked'
        : hasFindings
          ? 'allowed_with_findings'
          : 'allowed',
      classification: {
        findingCount: projection.findings.length,
        quarantineCount,
        findings: projection.findings,
        blockers: operationEvaluation.blockers.map((finding) => ({
          path: finding.path,
          reason: finding.reason,
        })),
      },
      ...(bundle === undefined ? {} : { bundle }),
    };
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    if (blocked) process.exitCode = 2;
  }
} catch (error) {
  const code =
    error instanceof ProductIdentityError ? error.code : 'CLI_ARGUMENT_INVALID';
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    `${JSON.stringify(
      {
        protocol: 'continuum.product-identity-gate-error.v1',
        error: { code, message },
      },
      null,
      2,
    )}\n`,
  );
  process.exitCode = 1;
}
