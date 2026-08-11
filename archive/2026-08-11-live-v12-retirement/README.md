# Live v12 retirement archive

This directory preserves the former Continuum live SQLite authority database exactly as it existed before the schema-v13 clean cutover performed by task `CONTINUUM-MINDS-FULL-LANDING-20260811`.

- The database is retained for owner audit and recovery only. It is not an active runtime input and must not be opened for writing.
- Its matching journal Anchor is retained outside the repository at `/Users/r/Backups/Continuum/journal-anchors/archive/2026-08-11-live-v12-retirement/continuum-live-anchor.sqlite`.
- The pair was moved without content rewriting. Post-move SHA-256 values and SQLite integrity checks match the pre-move evidence recorded in `ARCHIVE_MANIFEST.md`.
- The active paths remain `data/live/continuum.sqlite` and `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`; they are repopulated only with the clean schema-v13 authority pair.

## Restore

1. Stop all Continuum API, worker, desktop, migration, and journal-Anchor writers.
2. Preserve the current active database and Anchor as a separate verified recovery pair; do not overwrite the only copy.
3. Verify the archived hashes against `ARCHIVE_MANIFEST.md`.
4. Copy the archived database and matching external Anchor back to the two active paths as a pair.
5. Re-run SQLite integrity checks and the repository journal-Anchor verifier before starting any writer.

Restoring this pair intentionally restores schema v12 and its frozen historical content. It does not make that historical content part of the current formal product tree.
