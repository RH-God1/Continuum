/** Pure desktop-launcher rendering shared by the builder and the root drift gate. */
export const DESKTOP_PROJECT_ROOT_PLACEHOLDER =
  '__CONTINUUM_PROJECT_ROOT__';
export const DESKTOP_ROOT_BINDING_PLACEHOLDER =
  '__CONTINUUM_AUTHORITATIVE_ROOT_BINDING__';

/** Return one shell word; no byte in the canonical path becomes shell syntax. */
export const shellSingleQuote = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

export const renderDesktopLauncher = (
  template: string,
  projectRoot: string,
  rootBindingSha256: string,
): string => {
  const placeholderCount =
    template.split(DESKTOP_PROJECT_ROOT_PLACEHOLDER).length - 1;
  if (placeholderCount !== 1) {
    throw new Error(
      `desktop launcher template must contain the project-root placeholder exactly once; found ${String(placeholderCount)}`,
    );
  }
  const rootBindingPlaceholderCount =
    template.split(DESKTOP_ROOT_BINDING_PLACEHOLDER).length - 1;
  if (rootBindingPlaceholderCount !== 1) {
    throw new Error(
      `desktop launcher template must contain the root-binding placeholder exactly once; found ${String(rootBindingPlaceholderCount)}`,
    );
  }
  if (!/^sha256:[0-9a-f]{64}$/u.test(rootBindingSha256)) {
    throw new Error('desktop launcher root binding must be a canonical SHA-256 digest');
  }
  return template
    .split(DESKTOP_PROJECT_ROOT_PLACEHOLDER)
    .join(shellSingleQuote(projectRoot))
    .split(DESKTOP_ROOT_BINDING_PLACEHOLDER)
    .join(shellSingleQuote(rootBindingSha256));
};
