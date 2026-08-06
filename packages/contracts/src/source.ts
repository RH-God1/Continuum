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
export type SourceEvent = z.infer<typeof SourceEventSchema>;
