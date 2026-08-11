/** Pure desktop-launcher rendering shared by the builder and the root drift gate. */
export const DESKTOP_PROJECT_ROOT_PLACEHOLDER =
  '__CONTINUUM_PROJECT_ROOT__';

/** Return one shell word; no byte in the canonical path becomes shell syntax. */
export const shellSingleQuote = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

export const renderDesktopLauncher = (
  template: string,
  projectRoot: string,
): string => {
  const placeholderCount =
    template.split(DESKTOP_PROJECT_ROOT_PLACEHOLDER).length - 1;
  if (placeholderCount !== 1) {
    throw new Error(
      `desktop launcher template must contain the project-root placeholder exactly once; found ${String(placeholderCount)}`,
    );
  }
  return template
    .split(DESKTOP_PROJECT_ROOT_PLACEHOLDER)
    .join(shellSingleQuote(projectRoot));
};
