<#
  update-from-zip.ps1 — bring a new Synaptix zip into your Git working copy
  without touching .git, node_modules, or your local build output.

  WHY THIS EXISTS
    Replacing the whole folder destroys .git (your history and your 'origin'
    remote) — which is exactly what happened once already. This copies only
    the source files in, on top of your existing repository, so Git can then
    show you precisely what changed.

  USAGE
    1. Unzip the new zip ANYWHERE except inside your repo. e.g.
         C:\Users\Tarun\Downloads\synaptix-v2.4.0\synaptix
    2. Run, from your repo:
         cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
         powershell -ExecutionPolicy Bypass -File scripts\update-from-zip.ps1 -Source "C:\Users\Tarun\Downloads\synaptix-v2.4.0\synaptix"
    3. Read what it reports, then commit.

  It never deletes files you have, and never touches .git.
#>

param(
  [Parameter(Mandatory = $true)]
  [string]$Source
)

$ErrorActionPreference = 'Stop'

# --- sanity checks ---------------------------------------------------------
if (-not (Test-Path (Join-Path $PWD '.git'))) {
  Write-Host "ERROR: no .git here. Run this from inside your repository:" -ForegroundColor Red
  Write-Host '  cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"' -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Path (Join-Path $Source 'package.json'))) {
  Write-Host "ERROR: '$Source' does not look like a Synaptix folder (no package.json)." -ForegroundColor Red
  Write-Host "Point -Source at the inner folder that CONTAINS package.json." -ForegroundColor Yellow
  exit 1
}

$srcFull = (Resolve-Path $Source).Path
$dstFull = (Resolve-Path $PWD).Path
if ($srcFull -eq $dstFull) {
  Write-Host "ERROR: source and destination are the same folder." -ForegroundColor Red
  exit 1
}

# Refuse to run with uncommitted work — it would be impossible to tell your
# edits apart from the incoming ones.
$dirty = git status --porcelain
if ($dirty) {
  Write-Host "You have uncommitted changes:" -ForegroundColor Yellow
  git status --short
  Write-Host ""
  Write-Host "Commit or stash them first, so the incoming changes stay distinguishable:" -ForegroundColor Yellow
  Write-Host "  git add -A; git commit -m 'wip: my changes'" -ForegroundColor Cyan
  Write-Host "  (or)  git stash" -ForegroundColor Cyan
  exit 1
}

# --- copy ------------------------------------------------------------------
# /MIR would delete; we deliberately do NOT mirror. /XD excludes directories
# that are generated or belong to Git.
$exclDirs = @(
  (Join-Path $srcFull '.git'),
  (Join-Path $srcFull 'node_modules'),
  (Join-Path $srcFull 'dist'),
  (Join-Path $srcFull 'android\.gradle'),
  (Join-Path $srcFull 'android\build'),
  (Join-Path $srcFull 'android\app\build'),
  (Join-Path $srcFull '.vite')
)
$exclFiles = @('local.properties', '*.keystore', '*.jks', '.env')

Write-Host "Copying source from:" -ForegroundColor Cyan
Write-Host "  $srcFull"
Write-Host "into:" -ForegroundColor Cyan
Write-Host "  $dstFull"
Write-Host ""

robocopy $srcFull $dstFull /E /NFL /NDL /NJH /NJS /NP /XD $exclDirs /XF $exclFiles | Out-Null

# robocopy exit codes below 8 are success//informational.
if ($LASTEXITCODE -ge 8) {
  Write-Host "robocopy failed with code $LASTEXITCODE" -ForegroundColor Red
  exit 1
}

# --- report ----------------------------------------------------------------
Write-Host "=== What changed ===" -ForegroundColor Green
git status --short

$changed = git status --porcelain
if (-not $changed) {
  Write-Host "Nothing changed — you already had this version." -ForegroundColor Green
  exit 0
}

Write-Host ""
Write-Host "=== Migrations present (run any new ones in Supabase SQL Editor) ===" -ForegroundColor Green
Get-ChildItem supabase\migrations\*.sql | Select-Object -ExpandProperty Name

Write-Host ""
Write-Host "=== Next steps ===" -ForegroundColor Green
Write-Host "  1. Review the diff:      git diff" -ForegroundColor Cyan
Write-Host "  2. Branch and commit:" -ForegroundColor Cyan
Write-Host "       git checkout develop" -ForegroundColor Cyan
Write-Host "       git checkout -b feature/<name-it-after-the-change>" -ForegroundColor Cyan
Write-Host "       git add -A" -ForegroundColor Cyan
Write-Host "       git commit -m 'subject line'" -ForegroundColor Cyan
Write-Host "       git push -u origin feature/<name>" -ForegroundColor Cyan
Write-Host "  3. Rebuild:              npm install; npm run sync:web" -ForegroundColor Cyan
