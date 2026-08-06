// Continuum-facing export seam. Exact Diel source bytes remain below vendor/
// and are never edited to fit Continuum domain names.
export { sha256Utf8 } from '../vendor/platform-crypto/src/index.js';
export {
  GENESIS_DIGEST,
  assertPlainJsonData,
  canonicalJson,
  cloneAndFreezeJson,
  cloneJson,
  deepFreeze,
  sha256CanonicalJson,
} from './digest.js';
export type { JsonValue, Sha256Digest } from './digest.js';
export {
  AppendOnlyEventJournal,
  EVENT_SCHEMA_VERSION,
  MAX_EVENT_PAYLOAD_UTF8_BYTES,
  SNAPSHOT_SCHEMA_VERSION,
  createJournalEvent,
} from './event-journal.js';
export type {
  AppendResult,
  EventAppendRequest,
  JournalEvent,
  JournalSnapshot,
} from './event-journal.js';
