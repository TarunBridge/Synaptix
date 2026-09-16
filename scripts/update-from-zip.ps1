<#
  update-from-zip.ps1 - bring a new Synaptix zip into your Git working copy
  without touching .git, node_modules, or your local build output.

  WHY THIS EXISTS
    Replacing the whole project folder destroys .git, taking your history and
    your 'origin' remote with it. That has already happened once. This copies
    only the source files in, on top of your existing repository, so Git can
    then show you precisely what changed.

  USAGE
    1. Unzip the new zip ANYWHERE except inside your repo, e.g.
         C:\Users\Tarun\Downloads\synaptix-v2.4.0\synaptix
    2. From your repo, run:
         cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"
         powershell -ExecutionPolicy Bypass -File scripts\update-from-zip.ps1 -Source "<path to the folder containing package.json>"
    3. Read what it reports, then commit.

  It never deletes files, and never touches .git.

  NOTE: this file is deliberately plain ASCII. Windows PowerShell 5.1 reads
  UTF-8 without a BOM as ANSI, so smart quotes or em-dashes here corrupt the
  parse and produce confusing "missing terminator" errors.
#>

param(
  [Parameter(Mandatory = $true)]
  [string]$Source
)

$ErrorActionPreference = 'Stop'

# --- sanity checks ---------------------------------------------------------
if (-not (Test-Path (Join-Path $PWD '.git'))) {
  Write-Host 'ERROR: no .git folder here.' -ForegroundColor Red
  Write-Host 'Run this from inside your repository:' -ForegroundColor Yellow
  Write-Host '  cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"' -ForegroundColor Cyan
  exit 1
}

if (-not (Test-Path (Join-Path $Source 'package.json'))) {
  Write-Host 'ERROR: that Source folder has no package.json in it.' -ForegroundColor Red
  Write-Host 'Point -Source at the inner folder that CONTAINS package.json,' -ForegroundColor Yellow
  Write-Host 'src, android and supabase side by side.' -ForegroundColor Yellow
  exit 1
}

$srcFull = (Resolve-Path $Source).Path
$dstFull = (Resolve-Path $PWD).Path

if ($srcFull -eq $dstFull) {
  Write-Host 'ERROR: source and destination are the same folder.' -ForegroundColor Red
  exit 1
}

# Refuse to run with uncommitted work. After the copy there would be no way
# to tell your edits apart from the incoming ones.
$dirty = git status --porcelain
if ($dirty) {
  Write-Host 'You have uncommitted changes:' -ForegroundColor Yellow
  git status --short
  Write-Host ''
  Write-Host 'Commit or stash them first:' -ForegroundColor Yellow
  Write-Host '  git add -A' -ForegroundColor Cyan
  Write-Host '  git commit -m "wip"' -ForegroundColor Cyan
  Write-Host '  (or)  git stash' -ForegroundColor Cyan
  exit 1
}

# --- copy ------------------------------------------------------------------
# No /MIR: mirroring would DELETE. Excluded dirs are generated or belong to Git.
$exclDirs = @(
  (Join-Path $srcFull '.git'),
  (Join-Path $srcFull 'node_modules'),
  (Join-Path $srcFull 'dist'),
  (Join-Path $srcFull '.vite'),
  (Join-Path $srcFull 'android\.gradle'),
  (Join-Path $srcFull 'android\build'),
  (Join-Path $srcFull 'android\app\build')
)
$exclFiles = @('local.properties', '*.keystore', '*.jks', '.env')

Write-Host 'Copying source from:' -ForegroundColor Cyan
Write-Host "  $srcFull"
Write-Host 'into:' -ForegroundColor Cyan
Write-Host "  $dstFull"
Write-Host ''

robocopy $srcFull $dstFull /E /NFL /NDL /NJH /NJS /NP /XD $exclDirs /XF $exclFiles | Out-Null

# robocopy: exit codes under 8 are success or informational.
if ($LASTEXITCODE -ge 8) {
  Write-Host "robocopy failed with code $LASTEXITCODE" -ForegroundColor Red
  exit 1
}

# --- report ----------------------------------------------------------------
Write-Host '=== What changed ===' -ForegroundColor Green
git status --short

$changed = git status --porcelain
if (-not $changed) {
  Write-Host 'Nothing changed. You already had this version.' -ForegroundColor Green
  exit 0
}

Write-Host ''
Write-Host '=== Migrations present. Run any new ones in the Supabase SQL Editor ===' -ForegroundColor Green
Get-ChildItem supabase\migrations\*.sql | Select-Object -ExpandProperty Name

Write-Host ''
Write-Host '=== Next steps ===' -ForegroundColor Green
Write-Host '  1. Review:   git diff' -ForegroundColor Cyan
Write-Host '  2. Commit:' -ForegroundColor Cyan
Write-Host '       git add -A' -ForegroundColor Cyan
Write-Host '       git commit -m "update to vX.Y.Z"' -ForegroundColor Cyan
Write-Host '       git push' -ForegroundColor Cyan
Write-Host '  3. Rebuild:  npm install' -ForegroundColor Cyan
Write-Host '               npm run sync-web' -ForegroundColor Cyan
Write-Host ''
Write-Host 'NOTE: the rebuild script name uses a colon - npm run sync then colon then web' -ForegroundColor DarkGray
