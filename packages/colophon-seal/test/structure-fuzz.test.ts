import { describe, expect, it } from 'vitest';

import {
  MAX_BUNDLE_BYTES,
  parseCanonicalJsonBytes,
  verifySealBundle,
  type SealBundle,
  type TrustStore,
  type VerificationContext,
} from '../src/index.js';
import { createCompleteFixture } from './fixture.js';

interface FuzzCase {
  readonly name: string;
  readonly mutate: (input: {
    bundle: SealBundle;
    trustStore: TrustStore;
    context: VerificationContext;
  }) => void;
}

const firstCharacterChanged = (value: string): string =>
  `${value.startsWith('A') ? 'B' : 'A'}${value.slice(1)}`;

const cases: readonly FuzzCase[] = [
  {
    name: 'unknown top-level member',
    mutate: ({ bundle }) => {
      (bundle as unknown as Record<string, unknown>)['unexpected'] = true;
    },
  },
  {
    name: 'missing protocol',
    mutate: ({ bundle }) => {
      delete (bundle as unknown as Record<string, unknown>)['protocol'];
    },
  },
  {
    name: 'unknown profile',
    mutate: ({ bundle }) => {
      (bundle as unknown as Record<string, unknown>)['protocol'] =
        'continuum.colophon-seal.experimental-json.v999';
    },
  },
  {
    name: 'manifest count mismatch',
    mutate: ({ bundle }) => {
      bundle.manifest.object_count += 1;
    },
  },
  {
    name: 'manifest descriptor order reversal',
    mutate: ({ bundle }) => {
      bundle.manifest.objects.reverse();
    },
  },
  {
    name: 'empty claim set',
    mutate: ({ bundle }) => {
      bundle.payload.claims = [];
    },
  },
  {
    name: 'duplicate claim record',
    mutate: ({ bundle }) => {
      bundle.payload.claims = [bundle.payload.claims[0]!, bundle.payload.claims[0]!];
    },
  },
  {
    name: 'unsafe checkpoint integer',
    mutate: ({ bundle }) => {
      bundle.payload.checkpoint.checkpoint.tree_size = Number.MAX_SAFE_INTEGER + 1;
    },
  },
  {
    name: 'negative inclusion index',
    mutate: ({ bundle }) => {
      bundle.payload.inclusion_proof.leaf_index = -1;
    },
  },
  {
    name: 'malformed proof digest',
    mutate: ({ bundle }) => {
      bundle.payload.inclusion_proof.audit_path = ['sha256:not-a-digest'];
    },
  },
  {
    name: 'unknown signature algorithm',
    mutate: ({ bundle }) => {
      (bundle.payload.checkpoint.checkpoint as unknown as Record<string, unknown>)[
        'crypto_suite_id'
      ] = 'unknown-suite';
    },
  },
  {
    name: 'signature bit flip',
    mutate: ({ bundle }) => {
      const signature = bundle.payload.signatures[0]!;
      signature.signature_base64url = firstCharacterChanged(
        signature.signature_base64url,
      );
    },
  },
  {
    name: 'duplicate trust key',
    mutate: ({ trustStore }) => {
      trustStore.keys = [trustStore.keys[0]!, trustStore.keys[0]!];
    },
  },
  {
    name: 'trust-store key identifier corruption',
    mutate: ({ trustStore }) => {
      trustStore.keys[0]!.key_id = 'key-corrupted';
    },
  },
  {
    name: 'unpaired Unicode surrogate',
    mutate: ({ bundle }) => {
      bundle.payload.bundle_id = 'bundle-\uD800';
    },
  },
  {
    name: 'oversized purpose',
    mutate: ({ bundle }) => {
      bundle.payload.audience_binding.purpose = 'x'.repeat(513);
    },
  },
  {
    name: 'wrong audience context',
    mutate: ({ context }) => {
      (context as unknown as Record<string, unknown>)['expectedAudience'] =
        'fuzzed.example';
    },
  },
  {
    name: 'invalid verification time',
    mutate: ({ context }) => {
      (context as unknown as Record<string, unknown>)['verifiedAt'] =
        'not-a-time';
    },
  },
];

describe('structure-aware verifier fuzz gate', () => {
  it('fails closed for deterministic structure mutations without throwing', () => {
    const fixture = createCompleteFixture();
    for (let iteration = 0; iteration < 512; iteration += 1) {
      const selected = cases[(iteration * 13 + 7) % cases.length]!;
      const input = {
        bundle: structuredClone(fixture.bundle),
        trustStore: structuredClone(fixture.trustStore),
        context: structuredClone(fixture.context),
      };
      selected.mutate(input);
      let report: ReturnType<typeof verifySealBundle> | undefined;
      expect(
        () => {
          report = verifySealBundle(input.bundle, input.trustStore, input.context);
        },
        `${String(iteration)} ${selected.name}`,
      ).not.toThrow();
      expect(report?.overall_result, selected.name).toBe('FAIL');
      expect(
        report?.checks.some(
          (entry) => entry.result === 'FAIL' && entry.error_code !== null,
        ),
        `${selected.name} emits a structured failure`,
      ).toBe(true);
    }
  });

  it('rejects empty, huge, invalid UTF-8, BOM, duplicate-key, and noncanonical bytes', () => {
    const malformed = [
      Buffer.alloc(0),
      Buffer.alloc(MAX_BUNDLE_BYTES + 1, 0x20),
      Buffer.from([0xff, 0xfe, 0xfd]),
      Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]),
      Buffer.from('{"a":1,"a":2}', 'utf8'),
      Buffer.from('{"b":1,"a":2}', 'utf8'),
      Buffer.from('{"fraction":1.5}', 'utf8'),
      Buffer.from('{"unsafe":9007199254740992}', 'utf8'),
      Buffer.from('{}\n', 'utf8'),
    ];
    for (const bytes of malformed) {
      expect(() => parseCanonicalJsonBytes(bytes, MAX_BUNDLE_BYTES)).toThrow();
    }
  });
});
