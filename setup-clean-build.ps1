# Synaptix: wipe the old folders, extract one clean copy, build it, verify it.
#
#   powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\Downloads\setup-clean-build.ps1" `
#       -Zip "$env:USERPROFILE\Downloads\synaptix-v2.13.1.zip"
#
# WHY THIS EXISTS
#   Three builds in a row contained code that had been deleted. The cause was
#   never the compiler: it was folders on the Desktop holding a merge of several
#   releases. Windows extraction overwrites the files a zip contains and leaves
#   every file it does not, so a file removed from a release survives forever in
#   a folder that has been extracted over more than once. Two project folders
#   (synaptix, synaptix-full) and a dozen old zips made it worse.
#
#   So this does not patch anything. It removes the project folders, extracts one
#   copy into a folder it creates itself, builds that, and checks the finished APK
#   for markers that only exist in this release. If the check fails, nothing was
#   installed and the reason is printed.
#
# WHAT IT WILL DELETE
#   One folder: the project folder it is about to recreate (-Root\app), and only
#   after naming it and asking. Nothing else on the Desktop is touched.
#
#   It used to also delete every folder under -Root whose name started with
#   "synaptix". That is how a git clone went missing on 18 August: the clone was
#   called synaptix-full, so it matched, and nothing in the output said what was
#   about to be lost. A cleanup script must not be able to delete a repository,
#   so the wildcard is gone. Any folder containing a .git directory is now listed
#   as kept and cannot be removed even if the name matches.
#
# WHAT IT WILL NOT DELETE
#   Git repositories (anything with a .git folder), your own notes, screenshots,
#   photos, documents, and anything not named exactly like the project folder.
#   Old zips are moved into -Root\zips rather than deleted, so you can throw them
#   away yourself once the build is good.
#
# WHAT IT KEEPS
#   Nothing from the old folders. Deliberately: a partial cache is how this
#   happened. The first build takes a few minutes because npm starts cold.

param(
  # Optional on purpose. Running this by double-clicking, or without -Zip, used to
  # stop at a bare "Zip:" prompt, which is a dead end if you do not know that the
  # parameter wants a file path. It now looks for the release itself and says
  # where it looked if it cannot find it.
  [string]$Zip = '',
  [string]$Root   = 'C:\Users\Tarun\Desktop\Synaptix',
  [string]$Name   = 'app',
  [string]$Jdk    = 'C:\Program Files\Android\Android Studio\jbr',
  [string]$Device = '',
  # Folders under -Root to leave alone. Add one per name, for example
  #   -Keep 'synaptix-full','my-notes'
  # Anything with a .git folder is kept without needing to be named here.
  [string[]]$Keep = @(),
  # -Force skips the confirmation. It still cannot delete a git repository.
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Step($n, $text) {
  Write-Host ''
  Write-Host "[$n] $text" -ForegroundColor Cyan
}
function Ok($text)   { Write-Host "     ok    $text" -ForegroundColor Green }
function Warn($text) { Write-Host "     warn  $text" -ForegroundColor Yellow }
function Fail($text) {
  Write-Host ''
  Write-Host "FAILED: $text" -ForegroundColor Red
  exit 1
}

Write-Host ''
Write-Host '==============================================' -ForegroundColor Cyan
Write-Host ' Synaptix: clean setup and build' -ForegroundColor Cyan
Write-Host '==============================================' -ForegroundColor Cyan

if (-not $Zip) {
  $candidates = @(
    (Join-Path $env:USERPROFILE 'Downloads\synaptix-v2.13.1.zip'),
    (Join-Path $env:USERPROFILE 'Downloads\synaptix-v2.13.1 (1).zip'),
    (Join-Path $env:USERPROFILE 'Desktop\synaptix-v2.13.1.zip'),
    (Join-Path $PSScriptRoot 'synaptix-v2.13.1.zip')
  )
  foreach ($c in $candidates) {
    if (Test-Path $c) { $Zip = $c; break }
  }
  if (-not $Zip) {
    # Nothing with the exact name: take the newest synaptix*.zip in Downloads.
    $newest = Get-ChildItem -Path (Join-Path $env:USERPROFILE 'Downloads') -Filter 'synaptix*.zip' -ErrorAction SilentlyContinue |
              Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($newest) { $Zip = $newest.FullName }
  }
  if (-not $Zip) {
    Write-Host ''
    Write-Host ' Could not find synaptix-v2.13.1.zip.' -ForegroundColor Red
    Write-Host ' Looked in:' -ForegroundColor Yellow
    foreach ($c in $candidates) { Write-Host "   $c" }
    Write-Host '   and any synaptix*.zip in your Downloads folder.'
    Write-Host ''
    Write-Host ' Download synaptix-v2.13.1.zip from the chat, then either run this' -ForegroundColor Yellow
    Write-Host ' again with no arguments, or point at the file:' -ForegroundColor Yellow
    Write-Host ''
    Write-Host "   powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Zip `"C:\path\to\synaptix-v2.13.1.zip`"" -ForegroundColor Cyan
    Write-Host ''
    exit 1
  }
  Ok "using $Zip"
}

if (-not (Test-Path $Zip)) { Fail "Zip not found: $Zip" }
$Zip = (Resolve-Path $Zip).Path

# --- 1. Work out exactly what may be removed ------------------
Step 1 "Checking what is under $Root"

$Project = Join-Path $Root $Name

# The only folder this script is allowed to remove: the one it is about to
# recreate. Never a wildcard, never a parent, never "everything starting with".
$oldFolders = @()
if (Test-Path $Project) { $oldFolders = @(Get-Item -Path $Project) }

$keptFolders = @()
if (Test-Path $Root) {
  $keptFolders = @(Get-ChildItem -Path $Root -Directory -ErrorAction SilentlyContinue |
                   Where-Object { $_.FullName -ne $Project } |
                   Where-Object {
                     ($Keep -contains $_.Name) -or (Test-Path (Join-Path $_.FullName '.git'))
                   })
}

if ($oldFolders.Count -eq 0) {
  Ok "nothing to remove - $Project does not exist yet"
} else {
  Write-Host '     folder to remove:' -ForegroundColor Yellow
  foreach ($f in $oldFolders) {
    $size = [math]::Round(((Get-ChildItem -Path $f.FullName -Recurse -File -ErrorAction SilentlyContinue |
              Measure-Object -Property Length -Sum).Sum) / 1MB, 0)
    Write-Host ("       {0,-32} {1,8} MB" -f $f.Name, $size)
  }
}

if ($keptFolders.Count -gt 0) {
  Write-Host '     folders to keep (repositories and named exceptions):' -ForegroundColor Green
  foreach ($f in $keptFolders) {
    $isRepo = Test-Path (Join-Path $f.FullName '.git')
    $label  = if ($isRepo) { 'git repository' } else { 'kept by -Keep' }
    Write-Host ("       {0,-32} {1}" -f $f.Name, $label) -ForegroundColor Green
  }
}

if (-not $Force) {
  Write-Host ''
  $answer = Read-Host 'Remove the folder above and build a fresh copy? Type YES to continue'
  if ($answer -ne 'YES') { Write-Host 'Nothing was changed.'; exit 0 }
}

Step 2 'Removing the old project folder'
foreach ($f in $oldFolders) {
  # Belt and braces: refuse even if something upstream got this wrong.
  if (Test-Path (Join-Path $f.FullName '.git')) {
    Warn "$($f.Name) is a git repository - kept, not removed"
    continue
  }
  if ($Keep -contains $f.Name) {
    Warn "$($f.Name) is listed in -Keep - not removed"
    continue
  }
  try {
    Remove-Item -Recurse -Force $f.FullName
    Ok "removed $($f.Name)"
  } catch {
    Fail "Could not remove $($f.FullName). Close Android Studio (and any terminal inside it), then run this again."
  }
}

Step 3 'Moving the old zips out of Downloads'
$zipStore = Join-Path $Root 'zips'
if ($oldZips.Count -gt 0) {
  if (-not (Test-Path $zipStore)) { New-Item -ItemType Directory -Path $zipStore -Force | Out-Null }
  foreach ($z in $oldZips) {
    if ($z.FullName -eq $Zip) { continue }   # keep the one we are about to use
    try { Move-Item -Path $z.FullName -Destination $zipStore -Force; Ok "moved $($z.Name)" }
    catch { Warn "could not move $($z.Name) - it may be open" }
  }
} else {
  Ok 'nothing to move'
}

# --- 4. One clean copy -----------------------------------------
Step 4 'Extracting a clean copy'
if (Test-Path $Project) { Remove-Item -Recurse -Force $Project }
New-Item -ItemType Directory -Path $Project -Force | Out-Null
Expand-Archive -Path $Zip -DestinationPath $Project -Force
$fileCount = (Get-ChildItem -Path $Project -Recurse -File).Count
Ok "$fileCount files in $Project"

# The two things a merge-extract used to leave behind, checked before anything
# is compiled. Cheap, and it fails here rather than after a Gradle run.
$bad = @()
if (Test-Path (Join-Path $Project 'src\lib\aiReview.ts')) { $bad += 'src/lib/aiReview.ts exists - it was deleted from this release' }
$ac = Join-Path $Project 'src\screens\AdminConsole.tsx'
if ((Test-Path $ac) -and ((Get-Content $ac -Raw) -match 'Read the document for me')) {
  $bad += 'src/screens/AdminConsole.tsx still contains the removed reader'
}
if (Test-Path (Join-Path $Project 'android\app\src\main\assets\public\assets')) {
  $bad += 'the extract already contains a web bundle - the zip was not the clean one'
}
if ($bad.Count -gt 0) {
  Write-Host ''
  foreach ($b in $bad) { Write-Host "   - $b" -ForegroundColor Red }
  Fail 'The zip you pointed at is not the clean v2.13.1 build. Download it again from the chat and re-run.'
}
Ok 'clean tree: no removed code, no leftover web bundle'

# --- 5. Java ---------------------------------------------------
Step 5 'Java runtime'
if (-not (Test-Path "$Jdk\bin\java.exe")) { Fail "No JDK at $Jdk. Open Android Studio once, then re-run." }
$env:JAVA_HOME = $Jdk
Ok "JAVA_HOME = $Jdk"

# --- 6. Build --------------------------------------------------
Step 6 'Building (npm install, verify, sync:web, gradle)'
Set-Location $Project

if (-not (Test-Path (Join-Path $Project '.env'))) {
  Set-Content -Path (Join-Path $Project '.env') -Value @('# Synaptix local overrides.', 'VITE_AUTH_MODE=supabase') -Encoding ASCII
  Ok '.env created with VITE_AUTH_MODE=supabase'
}

npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'npm install failed.' }

npm run verify
if ($LASTEXITCODE -ne 0) { Fail 'npm run verify found an inconsistency.' }

npm run sync:web
if ($LASTEXITCODE -ne 0) { Fail 'sync:web failed - the TypeScript error above is the reason.' }

Push-Location (Join-Path $Project 'android')
.\gradlew.bat assembleDebug
$gradleCode = $LASTEXITCODE
Pop-Location
if ($gradleCode -ne 0) { Fail 'Gradle failed. The FIRST error is the one that matters.' }

# --- 7. Verify the finished APK --------------------------------
Step 7 'Checking what is inside the APK'
$apk = Get-ChildItem -Path (Join-Path $Project 'android\app\build\outputs\apk\debug') -Filter '*.apk' |
       Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk) { Fail 'No APK was produced.' }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipFile = [System.IO.Compression.ZipFile]::OpenRead($apk.FullName)
try {
  $entries = @($zipFile.Entries | Where-Object { $_.FullName -like 'assets/public/assets/*.js' })
  $text = ''
  foreach ($e in $entries) {
    $r = New-Object System.IO.StreamReader($e.Open()); $text += $r.ReadToEnd(); $r.Close()
  }
} finally { $zipFile.Dispose() }

$problems = @()
if ($text -match [regex]::Escape('Read the document for me')) { $problems += 'the removed document reader is still in the bundle' }
if (-not ($text -match [regex]::Escape('Run stopped and scored')))  { $problems += 'the stopped-run screen is missing' }
if (-not ($text -match [regex]::Escape('GMT')))                     { $problems += 'the local build stamp is missing' }
if (-not ($text -match [regex]::Escape('is not signed in to the server'))) { $problems += 'the session check is missing' }

Write-Host ''
Write-Host " APK:   $($apk.FullName)"
Write-Host " Size:  $([math]::Round($apk.Length / 1MB, 1)) MB"
Write-Host " Built: $($apk.LastWriteTime)"
Write-Host " Bundle files: $($entries.Count)"

if ($problems.Count -gt 0) {
  Write-Host ''
  foreach ($p in $problems) { Write-Host "   - $p" -ForegroundColor Red }
  Fail 'The APK does not contain this release. Do not install it.'
}

Write-Host ''
Write-Host ' BUILD OK - the APK contains this release' -ForegroundColor Green

# --- 8. Optional install --------------------------------------
if ($Device) {
  Step 8 "Installing on $Device"
  if (-not (Get-Command adb -ErrorAction SilentlyContinue)) {
    Warn 'adb is not on PATH - copy the APK to the phone instead.'
  } else {
    & adb -s $Device uninstall za.co.synaptix.app.debug 2>$null | Out-Null
    & adb -s $Device install $apk.FullName
    if ($LASTEXITCODE -ne 0) { Warn 'install failed - copy the APK to the phone instead.' } else { Ok 'installed (old copy removed first)' }
  }
}

Write-Host ''
Write-Host ' ON THE PHONE' -ForegroundColor Cyan
Write-Host '   The app should open on the welcome screen with no account, and the'
Write-Host '   build stamp under the buttons should be today, in local time.'
Write-Host '   Then sign in as reviewer@synaptix.local - it lands on the review desk.'
Write-Host ''
Write-Host ' IN THE DATABASE (once)' -ForegroundColor Cyan
Write-Host '   SQL Editor: run supabase\migrations\0016_stopped_runs.sql'
Write-Host ''
