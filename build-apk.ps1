# Synaptix: build the debug APK, and prove what went into it.
#
#   powershell -ExecutionPolicy Bypass -File "C:\Users\Tarun\Desktop\Synaptix\synaptix\build-apk.ps1"
#
# Extract the zip and build in one go:
#
#   powershell -ExecutionPolicy Bypass -File ".\build-apk.ps1" -FromZip "$env:USERPROFILE\Downloads\synaptix-v2.13.1.zip"
#
# Why this exists, in one paragraph. Three separate debugging sessions were spent
# on symptoms that all came from the same thing: the APK on the phone was not
# built from the tree we thought it was. Stale web assets left behind by
# `cap sync`, an extraction that did not overwrite, and a build stamp printed in
# UTC that read as "not updated". So this script does the build the way that
# works, clears the stale assets first, and then opens the APK it just produced
# and checks that the new code is actually inside it. If that check fails, the
# build is reported as failed rather than installed and puzzled over.

param(
  [string]$Project = 'C:\Users\Tarun\Desktop\Synaptix\synaptix',
  [string]$Jdk     = 'C:\Program Files\Android\Android Studio\jbr',
  [string]$FromZip = '',
  [string]$Sdk     = '',          # Android SDK; empty means detect it
  [string]$Device  = '',          # e.g. 'emulator-5554'; empty means skip install
  [switch]$SkipVerify,
  [switch]$KeepAssets             # do not delete android assets/public or dist first
)

$ErrorActionPreference = 'Stop'

function Step($n, $text) {
  Write-Host ''
  Write-Host "[$n] $text" -ForegroundColor Cyan
}
function Fail($text) {
  Write-Host ''
  Write-Host "FAILED: $text" -ForegroundColor Red
  exit 1
}
function Ok($text) { Write-Host "     ok    $text" -ForegroundColor Green }
function Warn($text) { Write-Host "     warn  $text" -ForegroundColor Yellow }

Write-Host ''
Write-Host '========================================' -ForegroundColor Cyan
Write-Host ' Synaptix APK build' -ForegroundColor Cyan
Write-Host '========================================' -ForegroundColor Cyan

# --- 0. Extract the source, if a zip was given -----------------
if ($FromZip) {
  Step 0 'Extracting the source zip'
  if (-not (Test-Path $FromZip)) { Fail "Zip not found: $FromZip" }
  if (-not (Test-Path $Project)) { New-Item -ItemType Directory -Path $Project -Force | Out-Null }
  # -Force overwrites the source tree and leaves node_modules, .env and
  # android\local.properties alone, so the next build stays quick.
  Expand-Archive -Path $FromZip -DestinationPath $Project -Force
  Ok "extracted to $Project"
}

if (-not (Test-Path $Project)) { Fail "Project not found at $Project" }
Set-Location $Project
Write-Host "     project: $Project"

# --- 1. Java 21, from Android Studio's own runtime -------------
# PATH usually resolves to Java 8 on a Windows machine with Android Studio,
# which is what makes Gradle fail with a wall of "Could not resolve" errors and
# one quiet mention of Java 8. JAVA_HOME is what Gradle actually reads.
Step 1 'Java runtime'
if (-not (Test-Path "$Jdk\bin\java.exe")) {
  Fail "No JDK at $Jdk. Open Android Studio once so it installs its runtime, then run this again."
}
$env:JAVA_HOME = $Jdk
$javaVersion = (& "$Jdk\bin\java.exe" -version 2>&1 | Select-Object -First 1)
Ok "JAVA_HOME = $Jdk"
Write-Host "     $javaVersion"

# --- Android SDK location --------------------------------------
# Gradle refuses to configure without one: "SDK location not found. Define a
# valid SDK location with an ANDROID_HOME environment variable or by setting the
# sdk.dir path in your project's local.properties". Android Studio writes that
# file itself when you open a project, which is why a folder that has only ever
# been built from the command line does not have one - and why deleting an old
# folder takes its local.properties with it.
Step 1b 'Android SDK location'
$sdkCandidates = @(
  $(if ($Sdk) { $Sdk } else { $null }),
  (Join-Path $env:LOCALAPPDATA 'Android\Sdk'),
  (Join-Path $env:USERPROFILE 'AppData\Local\Android\Sdk'),
  $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $null }),
  $(if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { $null }),
  'C:\Android\Sdk'
) | Where-Object { $_ -and (Test-Path $_) }
$sdk = $null
foreach ($c in $sdkCandidates) {
  if (Test-Path (Join-Path $c 'platforms')) { $sdk = $c; break }
}
if (-not $sdk) {
  Fail ("Android SDK not found. Open Android Studio -> Settings -> Languages and Frameworks -> Android SDK, " +
        "note the 'Android SDK Location', then run this again with -Sdk that path.")
}
# Forward slashes: a Java .properties file treats a single backslash as an escape,
# so the usual C:\Users\... form needs doubling and is easy to get wrong. Gradle
# accepts forward slashes on Windows, so use those and stop thinking about it.
$lp = Join-Path $Project 'android\local.properties'
"sdk.dir=" + ($sdk -replace '\\', '/') | Set-Content -Path $lp -Encoding ASCII
Ok "sdk.dir=$($sdk -replace '\\', '/')"

# --- 2. Auth mode ----------------------------------------------
# Vite substitutes this at build time. Without it the app runs the prototype
# path and every sign-in looks like a database failure.
Step 2 'Auth mode'
$envFile = Join-Path $Project '.env'
$want = 'VITE_AUTH_MODE=supabase'
if (-not (Test-Path $envFile)) {
  Set-Content -Path $envFile -Value @('# Synaptix local overrides.', $want) -Encoding ASCII
  Ok "created .env with $want"
} else {
  $lines = @(Get-Content $envFile)
  $found = $lines | Where-Object { $_ -match '^\s*VITE_AUTH_MODE\s*=' }
  if (-not $found) {
    Add-Content -Path $envFile -Value $want -Encoding ASCII
    Ok "appended $want"
  } elseif ($found[0] -notmatch 'supabase') {
    $lines = $lines -replace '^\s*VITE_AUTH_MODE\s*=.*$', $want
    Set-Content -Path $envFile -Value $lines -Encoding ASCII
    Warn "corrected to $want (was $($found[0].Trim()))"
  } else {
    Ok $found[0].Trim()
  }
}

# --- 2b. Is this source tree the one you think it is? ----------
# The expensive version of this check runs at step 9, against the finished APK.
# This is the ten-second version: look for markers that a half-overwritten tree
# would keep. Extraction over an existing folder is the usual culprit - Windows
# merges directories and leaves files that the new zip does not contain, and a
# deleted file is exactly the kind of thing that survives that.
Step 2 'Source tree check'
$removedMarkers = @(
  @{ File = 'src\screens\AdminConsole.tsx'; Text = 'Read the document for me' },
  @{ File = 'src\lib\aiReview.ts';          Exists = $false }
)
$sourceProblems = @()
foreach ($m in $removedMarkers) {
  $full = Join-Path $Project $m.File
  if ($m.ContainsKey('Exists') -and -not $m.Exists) {
    if (Test-Path $full) { $sourceProblems += "$($m.File) should not exist - it was deleted" }
    continue
  }
  if (-not (Test-Path $full)) { $sourceProblems += "$($m.File) is missing - the zip did not extract properly"; continue }
  if ((Get-Content $full -Raw) -match [regex]::Escape($m.Text)) {
    $sourceProblems += "$($m.File) still contains '$($m.Text)'"
  }
}
# Capacitor's copy of the web bundle lives in the repo, so a stale one survives
# a merge extraction too.
$staleAssets = Join-Path $Project 'android\app\src\main\assets\public\assets'
if (Test-Path $staleAssets) {
  $jsFiles = @(Get-ChildItem -Path $staleAssets -Filter '*.js' -ErrorAction SilentlyContinue)
  if ($jsFiles.Count -gt 0) {
    $hit = $jsFiles | Where-Object { (Get-Content $_.FullName -Raw) -match [regex]::Escape('Read the document for me') }
    if ($hit) { $sourceProblems += "stale bundle already in android assets: $($hit[0].Name)" }
  }
}

if ($sourceProblems.Count -gt 0) {
  Write-Host ''
  Write-Host ' This source tree is not a clean copy of the release.' -ForegroundColor Red
  foreach ($p in $sourceProblems) { Write-Host "   - $p" -ForegroundColor Red }
  Write-Host ''
  Write-Host ' Do not build on top of it. Extracting a zip over an existing folder' -ForegroundColor Yellow
  Write-Host ' merges rather than replaces, so files deleted from the release come back.' -ForegroundColor Yellow
  Write-Host ' Build into a NEW folder instead, which this script creates:' -ForegroundColor Yellow
  Write-Host ''
  Write-Host "   powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Project `"$Project-new`" -FromZip `"<zip path>`"" -ForegroundColor Cyan
  Write-Host ''
  exit 1
}
Ok 'source tree matches this release'

# --- 3. Clear the previous build's assets ----------------------
# This is the step that was missing while three builds looked identical. cap
# sync copies the new bundle over the old one but does not remove files that no
# longer exist, and a WebView can serve a cached chunk from the previous bundle.
# Deleting both trees first makes a stale bundle impossible.
if (-not $KeepAssets) {
  Step 3 'Clearing the previous web assets'
  foreach ($dir in @('dist', 'android\app\src\main\assets\public')) {
    $p = Join-Path $Project $dir
    if (Test-Path $p) {
      Remove-Item -Recurse -Force $p
      Ok "removed $dir"
    } else {
      Write-Host "     $dir was already absent"
    }
  }
} else {
  Step 3 'Clearing the previous web assets (skipped)'
}

# --- 4. Dependencies -------------------------------------------
Step 4 'Dependencies'
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Fail 'npm is not on PATH. Install Node.js 20 or newer, then run this again.'
}
Write-Host "     node $(node -v), npm $(npm -v)"
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Fail 'npm install did not complete. The error above is the reason.' }

# --- 5. Release consistency ------------------------------------
# Not cosmetic: this catches a version, a README migration table or a promised
# file that has drifted from the code.
if (-not $SkipVerify) {
  Step 5 'Release consistency'
  npm run verify
  if ($LASTEXITCODE -ne 0) { Fail 'npm run verify reported a problem. Fix it, or pass -SkipVerify.' }
} else {
  Step 5 'Release consistency (skipped)'
}

# --- 6. Compile and copy into android --------------------------
# Deliberately sync:web rather than `npm run apk`: that script runs `npm run
# sync`, which rebuilds the vendored Capacitor modules mid-Gradle and fails the
# build halfway with "aar-metadata.properties ... cannot find the path".
Step 6 'Compiling the web bundle and copying it into android'
npm run sync:web
if ($LASTEXITCODE -ne 0) { Fail 'sync:web failed. The TypeScript error above is the reason.' }

# --- 7. Gradle -------------------------------------------------
Step 7 'Building the APK (the first run takes a few minutes)'
Push-Location (Join-Path $Project 'android')
.\gradlew.bat assembleDebug
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail 'Gradle failed. Scroll up for the FIRST error, not the last.' }

# --- 8. Find the APK ------------------------------------------
Step 8 'Result'
$outDir = Join-Path $Project 'android\app\build\outputs\apk\debug'
$apk = Get-ChildItem -Path $outDir -Filter '*.apk' -ErrorAction SilentlyContinue |
       Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk) { Fail "Gradle said it succeeded but there is no .apk in $outDir" }

Write-Host ''
Write-Host ' BUILD OK' -ForegroundColor Green
Write-Host " APK:   $($apk.FullName)"
Write-Host " Size:  $([math]::Round($apk.Length / 1MB, 1)) MB"
Write-Host " Built: $($apk.LastWriteTime)"

# --- 9. Open the APK and check the code inside it -------------
# The check that does not depend on the UI. If a marker from this release is
# missing, or a marker from something deliberately removed is present, then the
# APK was built from the wrong tree and installing it will waste an hour.
Step 9 'Checking the bundle inside the APK'
$mustHave = @(
  @{ Name = 'stopped runs are scored';    Text = 'Run stopped and scored' },
  @{ Name = 'local build stamp';          Text = 'GMT' },
  @{ Name = 'session check at launch';    Text = 'is not signed in to the server' }
)
$mustNotHave = @(
  @{ Name = 'the removed document reader'; Text = 'Read the document for me' },
  @{ Name = 'the non-functional recovery codes'; Text = 'unused recovery codes' }
)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($apk.FullName)
try {
  $entries = $zip.Entries | Where-Object { $_.FullName -like 'assets/public/assets/*.js' }
  if (-not $entries) { Fail 'No JavaScript bundle found inside the APK. The web assets were never copied in.' }
  $text = ''
  foreach ($e in $entries) {
    $reader = New-Object System.IO.StreamReader($e.Open())
    $text += $reader.ReadToEnd()
    $reader.Close()
  }
} finally {
  $zip.Dispose()
}

$bundleFails = @()
foreach ($m in $mustHave) {
  if ($text.Contains($m.Text)) { Ok "contains: $($m.Name)" }
  else { Write-Host "     FAIL  missing: $($m.Name)" -ForegroundColor Red; $bundleFails += $m.Name }
}
foreach ($m in $mustNotHave) {
  if ($text.Contains($m.Text)) {
    Write-Host "     FAIL  still contains: $($m.Name)" -ForegroundColor Red
    $bundleFails += $m.Name
  } else {
    Ok "absent: $($m.Name)"
  }
}

if ($bundleFails.Count -gt 0) {
  Write-Host ''
  Write-Host ' Which file inside the APK:' -ForegroundColor Yellow
  foreach ($e in $entries) {
    $t = ''
    $zip2 = [System.IO.Compression.ZipFile]::OpenRead($apk.FullName)
    try {
      $one = $zip2.Entries | Where-Object { $_.FullName -eq $e.FullName }
      $r = New-Object System.IO.StreamReader($one.Open()); $t = $r.ReadToEnd(); $r.Close()
    } finally { $zip2.Dispose() }
    $flag = if ($t.Contains('Read the document for me')) { 'CONTAINS the removed reader' } else { 'clean' }
    Write-Host ("   {0,-40} {1,10:N0} bytes   {2}" -f $e.FullName, $e.Length, $flag)
  }
  Write-Host ''
  Write-Host ' The APK does not contain the code from this source tree.' -ForegroundColor Red
  Write-Host ' Do NOT install it. Most likely the extraction did not overwrite an' -ForegroundColor Red
  Write-Host ' existing folder. Delete the project folder and run this script again' -ForegroundColor Red
  Write-Host ' with -FromZip, which extracts into a folder it creates.' -ForegroundColor Red
  exit 1
}

# --- 10. Optional install -------------------------------------
if ($Device) {
  Step 10 "Installing on $Device"
  $adb = Get-Command adb -ErrorAction SilentlyContinue
  if (-not $adb) { Warn 'adb is not on PATH. Copy the APK to the phone instead.' }
  else {
    & adb -s $Device install -r $apk.FullName
    if ($LASTEXITCODE -ne 0) { Warn 'adb install failed. Uninstall the old app first: adb uninstall za.co.synaptix.app.debug' }
    else { Ok 'installed' }
  }
} else {
  Step 10 'Install (skipped - pass -Device emulator-5554 or a serial to do it here)'
}

Write-Host ''
Write-Host ' NEXT, ON THE PHONE' -ForegroundColor Cyan
Write-Host '   1. If this is the first build after a reinstall, clear the old data once:'
Write-Host '        adb shell pm clear za.co.synaptix.app.debug'
Write-Host '      or Settings -> Apps -> Synaptix -> Storage -> Clear storage.'
Write-Host '   2. Open the app. The welcome screen shows the build stamp in local time.'
Write-Host '   3. SQL Editor: run supabase\migrations\0016_stopped_runs.sql if you have not.'
Write-Host '   4. Sign in as reviewer@synaptix.local - it should land on the review desk.'
Write-Host ''
