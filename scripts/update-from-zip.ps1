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
  [string]$Source,

  # Delete the files this script reports as removed upstream. Off by default:
  # the script's whole purpose is that it never destroys anything you have not
  # asked it to. Run once without it, read the list, then run again with it.
  [switch]$PruneOrphans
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

# The destination is always the current directory. Running this from a
# SUBFOLDER of the repo (android\, for example) still finds .git by way of
# the parent check above on some layouts, and robocopy then mirrors the whole
# project into that subfolder - which is how android\src and android\package.json
# appeared once. Require the current directory to look like the project root.
if (-not (Test-Path (Join-Path $PWD 'package.json')) -or -not (Test-Path (Join-Path $PWD 'src'))) {
  Write-Host 'ERROR: this is not the project root.' -ForegroundColor Red
  Write-Host 'Current directory:' -ForegroundColor Yellow
  Write-Host "  $PWD"
  Write-Host 'Run it from the folder that holds package.json and src:' -ForegroundColor Yellow
  Write-Host '  cd "C:\Users\Tarun\Desktop\Synaptix\synaptix"' -ForegroundColor Cyan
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

# --- orphans ---------------------------------------------------------------
# Files that exist here but NOT in the incoming source.
#
# This script deliberately never deletes, which is safe but leaves files
# behind when something is removed upstream. That has now broken the build
# four times: src/screens/Admin.tsx, the vendored biometric module,
# src/lib/auth/deviceLock.ts, and the splash.png set that v2.10.8 replaced
# with splash.jpg - Android refuses two files that resolve to the same
# resource name and mergeDebugResources failed with "Duplicate resources"
# on all eleven density folders.
#
# android/app/src/main/res is scanned as well for exactly that reason: a
# leftover there is not a stale import, it is a hard build failure, and the
# error message names the merger rather than the file you have to delete.
$orphans = @()
$skip = '\\(\.git|node_modules|dist|build|\.gradle|\.vite)\\'
$scan = @(
  (Join-Path $dstFull 'src'),
  (Join-Path $dstFull 'scripts'),
  (Join-Path $dstFull 'public'),
  (Join-Path $dstFull 'android\app\src\main\res'),
  (Join-Path $dstFull 'android\capacitor-modules')
) | Where-Object { Test-Path $_ }

Get-ChildItem -Path $scan -Recurse -File -ErrorAction SilentlyContinue |
  ForEach-Object {
    $rel = $_.FullName.Substring($dstFull.Length + 1)
    if ($rel -match $skip) { return }
    if (-not (Test-Path (Join-Path $srcFull $rel))) { $orphans += $rel }
  }

if ($orphans.Count -gt 0) {
  Write-Host ''
  Write-Host '=== Removed upstream, still on disk ===' -ForegroundColor Yellow
  $orphans | ForEach-Object { Write-Host "  $_" }
  Write-Host ''
  Write-Host '  These will still be compiled or merged, and usually fail the build.' -ForegroundColor Yellow
  Write-Host ''
  Write-Host '  Delete all of them in one go:' -ForegroundColor Yellow
  Write-Host '    powershell -ExecutionPolicy Bypass -File scripts\update-from-zip.ps1 -Source "<same path>" -PruneOrphans' -ForegroundColor Cyan
  Write-Host ''
  Write-Host '  Or one at a time:' -ForegroundColor Yellow
  foreach ($o in $orphans) {
    Write-Host ("    Remove-Item '{0}'" -f $o) -ForegroundColor Cyan
  }

  if ($PruneOrphans) {
    Write-Host ''
    Write-Host '  -PruneOrphans given: deleting them now.' -ForegroundColor Yellow
    foreach ($o in $orphans) {
      Remove-Item (Join-Path $dstFull $o) -Force -ErrorAction SilentlyContinue
      Write-Host ("    deleted {0}" -f $o)
    }
  }
}

# --- report ----------------------------------------------------------------
Write-Host ''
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
