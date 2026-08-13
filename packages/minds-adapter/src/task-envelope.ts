import {
  CanonicalJsonObjectSchema,
  MindsTaskProviderRequestV2Schema,
  transportTaskForVariant,
  type CanonicalJsonObject,
  type MindsTaskProviderRequestV2,
  type MindsTaskVariant,
  type MindsTransportTask,
} from '@continuum/contracts';
import {
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type Sha256Digest,
} from '@continuum/memory-kernel';
import { z } from 'zod';

const MAX_PROMPT_UTF8_BYTES = 1_048_576;

export type MindsTaskEnvelopeV2 = MindsTaskProviderRequestV2;

export interface BuildMindsTaskEnvelopeInput<Output extends z.ZodType> {
  readonly task: MindsTransportTask;
  readonly taskVariant: MindsTaskVariant;
  readonly responseNonce: string;
  readonly allowedMemoryIds: readonly string[];
  readonly privateInput: CanonicalJsonObject;
  readonly resultSchema: Output;
}

const materializeJsonSchema = (schema: z.ZodType): CanonicalJsonObject => {
  const encoded = JSON.stringify(z.toJSONSchema(schema));
  if (encoded === undefined) {
    throw new Error('Zod produced no JSON Schema document');
  }
  const parsed = JSON.parse(encoded) as unknown;
  assertPlainJsonData(parsed, '$outputSchema');
  return cloneAndFreezeJson(CanonicalJsonObjectSchema.parse(parsed));
};

export const buildMindsTaskReplyEnvelopeSchema = <Output extends z.ZodType>(
  taskVariant: MindsTaskVariant,
  responseNonce: string,
  outputSchema: Output,
) =>
  z
    .object({
      protocol: z.literal('continuum.minds-task-reply.v2'),
      taskVariant: z.literal(taskVariant),
      responseNonce: z.literal(responseNonce),
      result: outputSchema,
    })
    .strict();

export const buildMindsTaskEnvelopeV2 = <Output extends z.ZodType>(
  input: BuildMindsTaskEnvelopeInput<Output>,
): {
  readonly envelope: MindsTaskEnvelopeV2;
  readonly prompt: string;
  readonly requestSha256: Sha256Digest;
  readonly responseNonceSha256: Sha256Digest;
} => {
  assertPlainJsonData(input.privateInput, '$privateInput');
  if (transportTaskForVariant(input.taskVariant) !== input.task) {
    throw new Error('Minds transport task does not match task variant');
  }
  const replySchema = buildMindsTaskReplyEnvelopeSchema(
    input.taskVariant,
    input.responseNonce,
    input.resultSchema,
  );
  const envelope = MindsTaskProviderRequestV2Schema.parse({
    protocol: 'continuum.minds-task.v2',
    task: input.task,
    taskVariant: input.taskVariant,
    responseNonce: input.responseNonce,
    instruction:
      'Return exactly one JSON object. Echo responseNonce exactly. Do not add prose.',
    allowedMemoryIds: [...new Set(input.allowedMemoryIds)].sort(),
    privateInput: input.privateInput,
    outputSchema: materializeJsonSchema(replySchema),
    responseFormatExample: {
      exampleOnly: true,
      instruction:
        'Do not return this wrapper. Replace every placeholder with the requested result.',
      reply: {
        protocol: 'continuum.minds-task-reply.v2',
        taskVariant: input.taskVariant,
        responseNonce: '<copy request.responseNonce exactly>',
        result: '<object conforming to request.outputSchema>',
      },
    },
  });
  const prompt = canonicalJson(envelope);
  if (new TextEncoder().encode(prompt).byteLength > MAX_PROMPT_UTF8_BYTES) {
    throw new Error('Minds task prompt exceeds the 1048576-byte local limit');
  }
  return Object.freeze({
    envelope: cloneAndFreezeJson(envelope),
    prompt,
    requestSha256: sha256CanonicalJson(envelope),
    responseNonceSha256: `sha256:${sha256Utf8(envelope.responseNonce)}`,
  });
};
