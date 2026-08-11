/** Credential aliases this Broker-backed API entry must never retain. */
export const UNUSED_MINDS_CREDENTIAL_ENVIRONMENT_NAMES = Object.freeze([
  'MINDS_BUILDER_API_KEY',
  'BUILDER_API_KEY',
] as const);

export const scrubUnusedMindsCredentials = (
  environment: NodeJS.ProcessEnv = process.env,
): readonly string[] => {
  const removed: string[] = [];
  for (const name of UNUSED_MINDS_CREDENTIAL_ENVIRONMENT_NAMES) {
    if (Object.hasOwn(environment, name)) removed.push(name);
    delete environment[name];
  }
  return Object.freeze(removed);
};
