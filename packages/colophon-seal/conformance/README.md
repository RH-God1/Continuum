# Colophon Seal Conformance Corpus

This directory contains the machine-readable local profile-0.2 corpus.

- `vector-manifest.json` records each vector's exact provenance. Only
  `normative_spec_vector`, `independent_oracle_vector`, and
  `adversarial_reject_vector` define conformance. Regression and fuzz findings
  may be added, but never silently promoted into normative meaning.
- `reject-coverage-matrix.json` closes an explicit required rule set by exact
  vector and executable-test references. It intentionally reports no negative
  test percentage.

The corpus and the Oracle implementation are maintained in this repository.
Passing them establishes only the local D2 gate; it is not independent review,
publication, an independently buildable verifier, or production approval.
