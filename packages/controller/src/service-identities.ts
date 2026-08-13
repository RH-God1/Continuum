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
