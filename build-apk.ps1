$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The Android UI is already committed. Prepare only when the required
# bundled files are genuinely absent (normally this should not be needed).
if (-not (Test-Path 'app/src/main/assets/ui/app.js')) {
    & "$PSScriptRoot/prepare.ps1"
}

# Prefer an explicitly configured JDK 17. Android Studio's bundled JBR
# is used only when JAVA_HOME has not been supplied; it must also be JDK 17.
if (-not $env:JAVA_HOME) {
    $jbr = Join-Path $env:ProgramFiles 'Android/Android Studio/jbr'
    if (Test-Path "$jbr/bin/java.exe") {
        $env:JAVA_HOME = $jbr
    }
}

$java = if ($env:JAVA_HOME) {
    Join-Path $env:JAVA_HOME 'bin/java.exe'
} else {
    $null
}

if (-not $java -or -not (Test-Path $java)) {
    throw 'Install JDK 17 and set JAVA_HOME. See README.md.'
}

$javaVersion = (& $java -version 2>&1 | Out-String)
if ($javaVersion -notmatch 'version "17(?:\.|")') {
    throw "JDK 17 is required for this build. Detected: $javaVersion Set JAVA_HOME to a JDK 17 installation."
}

if (-not $env:ANDROID_HOME) {
    $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android/Sdk'
}

$platformJar = Join-Path $env:ANDROID_HOME 'platforms/android-35/android.jar'
$buildTools = Join-Path $env:ANDROID_HOME 'build-tools/35.0.0'

if (-not (Test-Path $platformJar)) {
    throw 'Install Android SDK Platform 35 in Android Studio > SDK Manager, then rerun this helper.'
}

if (-not (Test-Path $buildTools)) {
    throw 'Install Android SDK Build-Tools 35.0.0 in Android Studio > SDK Manager, then rerun this helper.'
}

# Use the repository wrapper as the single Gradle version source.
# gradle-wrapper.properties pins Gradle 8.11.1 and its SHA-256.
$gradlew = Join-Path $PSScriptRoot 'gradlew.bat'
if (-not (Test-Path $gradlew)) {
    throw 'Gradle wrapper is missing. Restore gradlew.bat and gradle/wrapper files.'
}

& $gradlew --no-daemon --console=plain assembleDebug
if ($LASTEXITCODE -ne 0) {
    throw 'Android debug compilation failed. Keep the complete build log.'
}

$apk = Join-Path $PSScriptRoot 'app/build/outputs/apk/debug/app-debug.apk'
if (-not (Test-Path $apk)) {
    throw 'Build returned without the expected debug APK.'
}

New-Item -ItemType Directory -Force -Path 'dist' | Out-Null
Copy-Item $apk 'dist/Ryus-Ledger-Mobile-Preview.apk' -Force

Write-Host 'Debug preview APK generated: dist/Ryus-Ledger-Mobile-Preview.apk'
Write-Host 'This is a debug build for testing, not a production or Play Store release.'
