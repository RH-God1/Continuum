/**
 * Stable local service identity used by the API-owned controllers and the
 * durable Minds Task runtime. It is a product identity, not caller input and
 * not an authorization secret.
 */
export const CONTINUUM_API_CONTROLLER_SERVICE_ID =
  'svc_00000000-0000-4000-8000-000000000101';

/** Compatibility alias retained for existing note-capture call sites. */
export const NOTE_CAPTURE_CONTROLLER_SERVICE_ID =
  CONTINUUM_API_CONTROLLER_SERVICE_ID;

/**
 * The follow-up preparer: the internal service principal that, under a
 * human-declared delegation grant, autonomously prepares a due follow-up
 * task up to the spend line (R3 W4, A11). It can never confirm a paid
 * invocation — only a human can (Invariant 22).
 */
export const CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID =
  'svc_00000000-0000-4000-8000-000000000102';

