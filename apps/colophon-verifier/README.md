# Colophon Verifier

This app is an offline, process-separated verifier for the experimental
JSON/Ed25519 Colophon Seal profile. It reuses the same
`@continuum/colophon-seal` implementation as the API, so it is not an
independent implementation or independent review. It is real executable code, but remains
`experimental_not_for_production` until named independent cryptographic review
and implementation review are complete.

It accepts a pure-data bundle and a separately supplied trust store. It never
loads trust anchors from the bundle, executes bundle content, accesses a
network, contacts Minds, or reads signing private keys.

Both paths must be regular, non-symlink files. The CLI opens them with
`O_NOFOLLOW`, compares device/inode/size/mtime/ctime before and after the read,
enforces bounded exact UTF-8 canonical JSON, and refuses an unstable file rather
than verifying bytes from a path that changed during inspection.

An optional third pure-data file supplies a separately pinned
non-equivocation policy plus witness/anchor/monitor receipts. It is subjected
to the same canonical-byte, size, regular-file, no-symlink, and stable-file
checks. A receipt cannot select its own policy or supply protected checkpoint
fields to the safe producer path.

```bash
continuum-colophon-verify \
  --bundle /absolute/path/example.colophon-seal \
  --trust-store /absolute/path/trust-store.json \
  --non-equivocation-input /absolute/path/non-equivocation-input.json \
  --audience auditor.example \
  --purpose "verify exact revenue split before negotiation" \
  --nonce nonce-001 \
  --at 2026-08-10T12:20:00.000Z
```

Exit codes are `0` for `PASS`, `1` for `FAIL` or invalid input, and `2` for
`PARTIAL`, `STALE`, or `NOT_PROVEN`. The JSON report always repeats mandatory
non-claims and the experimental-review limitation.

The v0.2 report shows A/N/D/T independently and lists blockers for
`A3_external`, `A4_external`, and `cross_org_untrusted`. This CLI is D2/T0,
not an independently built T2 verifier, and no external publication is
performed by running it.
