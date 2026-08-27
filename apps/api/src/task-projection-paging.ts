/**
 * Walk a cursor-paged task projection to completion (Phase E1.3, 2026-08-27).
 *
 * `listMindsTaskProjections` returns at most 100 tasks per call and a
 * `nextBefore` cursor. Derivations that must see EVERY task of a workspace
 * — creator cards, follow-up eligibility, the last settlement — used to read
 * a single page, so a workspace with more than 100 durable tasks silently
 * lost its oldest ones. This helper follows the cursor the store already
 * exposes; it adds no storage, no schema and no new query shape.
 *
 * Fail-closed: a cursor that does not advance, or more pages than
 * `maxPages`, throws instead of looping or truncating silently.
 */
export interface ProjectionCursor {
  readonly createdAt: string;
  readonly actionId: string;
}

export interface ProjectionPage<T> {
  readonly tasks: readonly T[];
  readonly nextBefore: ProjectionCursor | null;
}

export const TASK_PROJECTION_PAGE_LIMIT = 100;
export const TASK_PROJECTION_MAX_PAGES = 200;

export const collectAllTaskProjections = <T>(
  listPage: (before: ProjectionCursor | null) => ProjectionPage<T>,
  options: { readonly maxPages?: number } = {},
): { readonly tasks: readonly T[]; readonly pages: number } => {
  const maxPages = options.maxPages ?? TASK_PROJECTION_MAX_PAGES;
  const tasks: T[] = [];
  let before: ProjectionCursor | null = null;
  let pages = 0;
  for (;;) {
    if (pages >= maxPages) {
      throw new Error(
        `task projection paging exceeded ${String(maxPages)} pages; refusing to truncate silently`,
      );
    }
    const page = listPage(before);
    pages += 1;
    tasks.push(...page.tasks);
    const next = page.nextBefore;
    if (next === null) return { tasks, pages };
    if (
      before !== null &&
      next.createdAt === before.createdAt &&
      next.actionId === before.actionId
    ) {
      throw new Error('task projection cursor did not advance');
    }
    before = next;
  }
};
