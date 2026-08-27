# Phase H — AUTHORITATIVE TIMELINE (three separated layers)

> Time source for this document: `docs/phase-h/time-source-capture.txt` (`date -u` = 2026-08-27T18:00:34Z ⇔ `date` = 2026-08-28 02:00:34 CST/HKT, captured by the executor; NTP query to `pool.ntp.org` timed out on this machine, so the local clock is **not externally verified** — git timestamps below come from the same clock).

## OBSERVED

- `docs/phase-h/EXECUTION_REPORT.md` header reads **"2026-08-28, 00:40 UTC / 08:40 HKT"**. The contemporaneous local time was **≈00:40 HKT** (the owner's screenshots show ≈00:46 HKT); i.e. the header is **+08:00 ahead** of the observed local time.
- The `INTERIM_CHECKPOINT.md` header "2026-08-28, 00:20 CST" is consistent with local time (no error).

## AUTHORITATIVE (git / bundle / capture)

| object | timestamp (committer/tagger clock, +08:00) |
|---|---|
| `852c4df` fix(h0) | 2026-08-28T00:23:34+08:00 |
| `140dc85` feat(phase-h) = `rc7-elevation` commit | 2026-08-28T00:32:37+08:00 |
| tag object `fa07efdc…` (`rc7-elevation`) | 2026-08-28T00:34:16+08:00 |
| bundle `…__20260827-163714__RC7-ELEVATION-20260828__1a7371a1.bundle` | file name stamp 2026-08-27 16:37:14 **UTC** (= 00:37:14 HKT); file mtime Aug 28 00:37:16 local |
| `bbd87c0` docs(phase-h) execution report | 2026-08-28T00:40:19+08:00 |
| this capture | `date -u` 2026-08-27T18:00:34Z / local 2026-08-28 02:00:34 |

The bundle file name uses a UTC stamp (`date -u` in the bundle command) while its label says `20260828` (the local date) — both are correct for their clocks; the sha256 `1a7371a1…` is the identity, not the name.

## MECHANISM

- **CONFIRMED:** the report header was **hand-written by the executor**; no generator exists (`grep -rn "UTC / \|08:40 HKT\|00:40 UTC" scripts apps/api/src` → no match). The authoritative timestamps are the git ones above.
- **LIKELY (not proven by an artifact):** the local wall-clock (00:40 HKT) was read as UTC and "converted" to HKT by adding eight hours — consistent with local time read as UTC and reconverted. Classified `LIKELY/UNDETERMINED` per the C2.3 rule; no code path proves the arithmetic.

## Consequences

- `rc7-elevation` is unmodified; this correction is append-only (report addendum + this file).
- `H0_TIMEBOX` (2026-08-28T17:59:00+08:00) is unaffected: it derives from the jam page's deadline, not from the report clock.
- **Standing rule:** every subsequent report/evidence header states its time source.
