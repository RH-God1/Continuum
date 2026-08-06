import { z } from 'zod';

import {
  CanonicalTimestampSchema,
  PrincipalIdSchema,
  Sha256DigestSchema,
  SourceEventIdSchema,
  WorkspaceIdSchema,
} from './primitives.js';

export const SourceTypeSchema = z.enum([
  'chat',
  'note',
  'meeting',
  'document',
  'manual',
  'system',
  'external',
]);

/**
 * Provenance taint labels (ADR-002). In v1 the label is derived
 * deterministically from sourceType by the domain layer; the enum lives in
 * contracts because proposals and policy decisions carry it on the wire.
 */
export const ProvenanceLabelSchema = z.enum([
  'user_authored',
  'system_derived',
  'external_untrusted',
]);

export const SourceEventSchema = z
  .object({
    protocol: z.literal('continuum.source-event.v1'),
    sourceEventId: SourceEventIdSchema,
    workspaceId: WorkspaceIdSchema,
    sourceType: SourceTypeSchema,
    authorId: PrincipalIdSchema,
    rawText: z.string().min(1).max(100_000),
    rawTextSha256: Sha256DigestSchema,
    occurredAt: CanonicalTimestampSchema,
    createdAt: CanonicalTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.createdAt < value.occurredAt) {
      context.addIssue({
        code: 'custom',
        path: ['createdAt'],
        message: 'createdAt cannot precede occurredAt',
      });
    }
  });

export type SourceType = z.infer<typeof SourceTypeSchema>;
export type ProvenanceLabel = z.infer<typeof ProvenanceLabelSchema>;
export type SourceEvent = z.infer<typeof SourceEventSchema>;
