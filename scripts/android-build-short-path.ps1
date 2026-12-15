param(
  [string]$ShortGradleHome = 'D:\hg',
  [string]$CacheSource = (Join-Path $env:TEMP 'hira-mobile-mvp-gradle'),
  [string]$Architecture = 'arm64-v8a',
  [switch]$RefreshAppCmake
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$marker = Join-Path $ShortGradleHome '.hira-mobile-gradle-cache'
$oldGradleHome = $env:GRADLE_USER_HOME
$oldCmakeStaging = $env:HIRA_MOBILE_CMAKE_STAGING
if ($ShortGradleHome.Length -gt 16) { throw 'Use a short physical directory path for the Gradle cache.' }
if (!(Test-Path -LiteralPath $marker)) {
  if (Test-Path -LiteralPath $ShortGradleHome) { throw 'The target exists without the HIRA cache marker. Choose a new directory.' }
  foreach ($part in @('caches\modules-2', 'wrapper\dists')) {
    if (!(Test-Path -LiteralPath (Join-Path $CacheSource $part))) { throw "Missing existing Gradle cache: $part" }
  }
  New-Item -ItemType Directory -Path $ShortGradleHome | Out-Null
  foreach ($part in @('caches\modules-2', 'wrapper\dists')) {
    & robocopy.exe (Join-Path $CacheSource $part) (Join-Path $ShortGradleHome $part) /E /XJ /XF '*.lock' '*.lck' /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Gradle cache copy failed for $part. Preserve the partial directory for inspection." }
  }
  Set-Content -LiteralPath $marker -Value 'HIRA mobile Gradle cache'
}
try {
  $env:GRADLE_USER_HOME = $ShortGradleHome
  $env:HIRA_MOBILE_CMAKE_STAGING = Join-Path $ShortGradleHome 'cxx'
  if ($RefreshAppCmake) {
    # Preserve generated app-local CMake state when switching Gradle cache roots.
    # Dependency junctions can point at another checkout, so never move their state.
    $appDir = (Resolve-Path -LiteralPath (Join-Path $root 'android\app')).Path
    $oldCmake = Join-Path $appDir '.cxx'
    if (Test-Path -LiteralPath $oldCmake) {
      $item = Get-Item -LiteralPath $oldCmake -Force
      $buildDir = Join-Path $appDir 'build'
      if ($item.LinkType -or (Test-Path -LiteralPath $buildDir -PathType Leaf)) { throw 'Unexpected CMake or build path.' }
      if (!(Test-Path -LiteralPath $buildDir)) { New-Item -ItemType Directory -Path $buildDir | Out-Null }
      if ((Get-Item -LiteralPath $buildDir -Force).LinkType) { throw 'Build directory must be local.' }
      $backup = Join-Path $buildDir ('hira-cmake-backup-' + [guid]::NewGuid().ToString('N'))
      Move-Item -LiteralPath $oldCmake -Destination $backup
      Write-Output "Preserved previous app CMake state at $backup"
    }
  }
  Push-Location (Join-Path $root 'android')
  try {
    & .\gradlew.bat :app:assembleDebug "-PreactNativeArchitectures=$Architecture" --init-script (Join-Path $PSScriptRoot 'android-short-cmake.init.gradle') --console=plain
    $buildExit = $LASTEXITCODE
  } finally { Pop-Location }
} finally {
  if ($null -eq $oldGradleHome) { Remove-Item Env:GRADLE_USER_HOME -ErrorAction SilentlyContinue }
  else { $env:GRADLE_USER_HOME = $oldGradleHome }
  if ($null -eq $oldCmakeStaging) { Remove-Item Env:HIRA_MOBILE_CMAKE_STAGING -ErrorAction SilentlyContinue }
  else { $env:HIRA_MOBILE_CMAKE_STAGING = $oldCmakeStaging }
}
exit $buildExit
