---
title: "This repo was parked rather than archived, and its commit gate wrongly blocks files that mention phase twenty-seven"
author: Soren
date: 2026-12-26
branch: t3/cic-ingestion-revive-audit
cost: { minutes: 1, tokens: 1563 }
id: l-1a4431d1
scope: repo
status: active
src: agent
touches:
  - ".githooks/pre-commit.ps1"
  - ".github/phase-1-keywords.txt"
---

## Decided
Park, not archive: other workspace tooling still checks the repo out and lists it, so archiving would break it. It does not read the Cast Iron Charlie research folder; the shared "CIC ingestion" name also belongs to an older, separate pipeline in another repo, which is easy to mistake for this one.

## Watch out
The commit gate matches its blocked keywords ignoring case and as substrings. The keyword for phase two therefore also matches anything containing the phase twenty-seven document names, so editing those docs is blocked.

In the code: `.githooks/pre-commit.ps1` uses `-match` against `.github/phase-1-keywords.txt`.
