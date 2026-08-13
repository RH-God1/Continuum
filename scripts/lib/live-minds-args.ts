/**
 * Strict long-option parsing shared by the operator-only Minds CLI and its
 * remediation contract tests. Both `--flag value` and the historical
 * `--flag=value` form are accepted; ambiguity and missing values fail closed.
 */
export const argumentValue = (
  argv: readonly string[],
  flag: string,
): string | undefined => {
  if (!/^--[a-z0-9][a-z0-9-]*$/u.test(flag)) {
    throw new Error(`invalid long option name: ${flag}`);
  }
  const values: string[] = [];
  let occurrences = 0;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === flag) {
      occurrences += 1;
      const next = argv[index + 1];
      if (next === undefined || next.length === 0 || next.startsWith('--')) {
        throw new Error(`${flag} requires a value`);
      }
      values.push(next);
      index += 1;
      continue;
    }
    if (argument?.startsWith(`${flag}=`) === true) {
      occurrences += 1;
      const inline = argument.slice(flag.length + 1);
      if (inline.length === 0) {
        throw new Error(`${flag} requires a value`);
      }
      values.push(inline);
    }
  }
  if (occurrences > 1) {
    throw new Error(`${flag} must appear exactly once`);
  }
  return values[0];
};

export const commaSeparatedArgument = (
  argv: readonly string[],
  flag: string,
): readonly string[] =>
  Object.freeze(
    (argumentValue(argv, flag) ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );

const MINDS_INTERACTION_ID =
  /^min_[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export const renderDanglingAcknowledgement = (
  interactionIds: readonly string[],
): string => {
  if (interactionIds.length === 0) {
    throw new Error('dangling acknowledgement needs at least one interaction id');
  }
  for (const interactionId of interactionIds) {
    if (!MINDS_INTERACTION_ID.test(interactionId)) {
      throw new Error(`invalid interaction id: ${interactionId}`);
    }
  }
  return `--acknowledge-dangling ${interactionIds.join(',')}`;
};
