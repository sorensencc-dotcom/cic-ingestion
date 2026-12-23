#!/usr/bin/env pwsh
$ErrorActionPreference = "Stop"

Write-Host "Running Phase 1 Contract Gate..."

# Read shared keyword list
$keywords = @(Get-Content .github/phase-1-keywords.txt | Where-Object { $_ -notmatch "^#" })

# Reject SPL keywords
# ACMR: skip staged deletions (D); their paths no longer exist on disk to read.
$stagedFiles = git diff --cached --name-only --diff-filter=ACMR
foreach ($file in $stagedFiles) {
  $content = Get-Content $file -Raw
  foreach ($keyword in $keywords) {
    if ($content -match $keyword) {
      Write-Host "❌ Commit blocked: SPL/Phase 2/3 keyword '$keyword' detected in $file"
      exit 1
    }
  }
}

# Reject undeclared files
$allowedPatterns = @(
  "^cic-os/src/core/(ledger|maal)/",
  "^cic-ingestion/src/orchestrator/",
  "^postgres/ledgers/",
  "^postgres/phase4/",
  "^\.githooks/pre-commit(\.ps1)?$",
  "^scripts/agent-worktree\.ps1$",
  "^scripts/test-agent-worktree\.ps1$"
)

foreach ($file in $stagedFiles) {
  if ($file -match "^(cic-os|cic-ingestion|postgres)") {
    $isAllowed = $false
    foreach ($pattern in $allowedPatterns) {
      if ($file -match $pattern) {
        $isAllowed = $true
        break
      }
    }
    if (-not $isAllowed) {
      Write-Host "❌ Commit blocked: File not in Phase 1 contract: $file"
      exit 1
    }
  }
}

# Runtime-state guard (allow D deletions so git rm --cached untracking commits pass)
$runtimePatterns = @(
  '(^|/)\.ijfw/',
  '(^|/)\.kb_cache/',
  '(^|/)_kb-sync-staging/',
  '(^|/)_status-feed/',
  '(^|/)\.runtime/',
  '(^|/)\.sync-status\.json$',
  '(^|/)\.wiki-sync-status\.json$',
  '(^|/)\.wiki-sync-receipt\.json$',
  '(^|/)\.autoheal-receipt\.json$',
  '(^|/)\.repair-manifest\.json$',
  '(^|/)\.autoheal-report\.json$',
  '(^|/)\.drift-report\.json$',
  '(^|/)\.validation-report\.json$',
  '(^|/)\.pipeline-state\.json$',
  '(^|/)\.nightly-dag-state\.json$',
  '(^|/)drift-triage-report\.json$',
  '(^|/)cic-usage-ledger\.json$',
  '(^|/)ingestionManifest\.backup\.jsonl$',
  '(^|/)docs_manager_state\.json$',
  '\.(log|bak|lock)$',
  '(^|/)test-output\.txt$',
  '(^|/)verify/[^/]+/states/'
)
foreach ($file in $stagedFiles) {
  foreach ($rx in $runtimePatterns) {
    if ($file -match $rx) {
      Write-Host "❌ Commit blocked: runtime/generated artifact staged ($file matches $rx). Untrack or move to .gitignore."
      exit 1
    }
  }
}

# Secret-scan gate
# Use Git for Windows bash (sibling of git.exe), not whatever `bash` is first on
# PATH: on this machine that is WSL bash, which cannot resolve a Windows
# worktree's gitdir and made the scan a silent no-op.
$gitCmd = (Get-Command git -ErrorAction Stop).Source
$bash = Join-Path (Split-Path (Split-Path $gitCmd)) "bin\bash.exe"
if (-not (Test-Path $bash)) { $bash = "bash" }
& $bash scripts/secret-scan-hook.sh
if ($LASTEXITCODE -ne 0) {
  Write-Host "❌ Commit blocked: secret scan failed"
  exit 1
}

Write-Host "✓ Phase 1 gate passed. Committing..."
