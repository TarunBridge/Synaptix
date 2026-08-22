# Synaptix — where is everything?
#
# npm resolves package.json by walking UP from the current directory. If the
# real project root is above the folder you think it is, "npm install" and
# "npm run sync:web" both succeed while writing to somewhere you are not
# looking — and the Android build packages stale assets.
#
# Run this from anywhere:
#     powershell -ExecutionPolicy Bypass -File where-is-everything.ps1
#
# Or paste the whole file into a PowerShell window.

$base = "C:\Users\Tarun\Desktop\Synaptix"

function Line($t) { Write-Host ""; Write-Host $t -ForegroundColor Cyan; Write-Host ("-" * 64) }

Line "1. What npm thinks the project is"
foreach ($d in @("$base", "$base\synaptix", "$base\synaptix\android")) {
  if (Test-Path $d) {
    Push-Location $d
    $prefix = (& npm prefix 2>$null)
    $root   = (& npm root   2>$null)
    Write-Host ("  from {0}" -f $d)
    Write-Host ("      npm prefix -> {0}" -f $prefix)
    Write-Host ("      npm root   -> {0}" -f $root)
    Pop-Location
  }
}

Line "2. Every package.json under $base (depth 3)"
Get-ChildItem $base -Recurse -Depth 3 -Filter package.json -File -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  ForEach-Object {
    $v = (Get-Content $_.FullName -Raw | ConvertFrom-Json).version
    Write-Host ("  {0}   (version {1})" -f $_.FullName, $v)
  }

Line "3. Every node_modules under $base (depth 3)"
Get-ChildItem $base -Recurse -Depth 3 -Directory -Filter node_modules -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\node_modules\\.+\\node_modules' } |
  ForEach-Object { Write-Host ("  {0}" -f $_.FullName) }

Line "4. Every android folder under $base (depth 3)"
Get-ChildItem $base -Recurse -Depth 3 -Directory -Filter android -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  ForEach-Object { Write-Host ("  {0}" -f $_.FullName) }

Line "5. Every built bundle (assets/public/index.html) and its age"
Get-ChildItem $base -Recurse -Depth 8 -Filter index.html -File -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'assets\\public\\index.html$' } |
  ForEach-Object { Write-Host ("  {0}`n      modified {1}" -f $_.FullName, $_.LastWriteTime) }

Line "6. Every dist folder (vite output)"
Get-ChildItem $base -Recurse -Depth 3 -Directory -Filter dist -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  ForEach-Object {
    $idx = Join-Path $_.FullName "index.html"
    $when = if (Test-Path $idx) { (Get-Item $idx).LastWriteTime } else { "no index.html" }
    Write-Host ("  {0}`n      {1}" -f $_.FullName, $when)
  }

Line "7. Which CSS bundle is in each android project"
Get-ChildItem $base -Recurse -Depth 8 -Filter "index-*.css" -File -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'assets\\public\\assets\\' } |
  ForEach-Object { Write-Host ("  {0}" -f $_.FullName) }

Write-Host ""
Write-Host "Reading this:" -ForegroundColor Yellow
Write-Host "  'npm prefix' is the folder npm treats as the project. If it is not"
Write-Host "  the same folder as the android/ you have open in Android Studio's"
Write-Host "  parent, the web build is landing in the wrong place."
Write-Host ""
Write-Host "  index-DJ5Ve2hQ.css = v2.0.1 (the fixes)"
Write-Host "  index-DCMyWtM0.css = v2.0.0 (before the fixes)"
Write-Host ""
