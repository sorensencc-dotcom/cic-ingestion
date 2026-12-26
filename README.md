# cic-ingestion

**Status: parked (2026-12-26).** The repo is kept, but it gets no new feature work.

- Do not run `npm run fs:apply` or `apply-op1.ts`. The FamilySearch write ledger is missing, so a run can post duplicate records. Check what FamilySearch beta actually holds before any write.
- Patch the `npm audit` findings before running the server anywhere others can reach it.
- The Dockerfiles are out of date and do not produce a working container.
- The Nightly Validator and Dashboard Summary workflows run only when started by hand. Typecheck, tests and the secret scan still run.

To revive: fix the items above first.
