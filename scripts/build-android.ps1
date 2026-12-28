$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$sdkCandidate = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { '' }
$sdk = if ($sdkCandidate -and (Test-Path (Join-Path $sdkCandidate 'platforms\android-34\android.jar'))) { $sdkCandidate } else { 'D:\Android\android-sdk' }
$jdkCandidate = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { '' }
$jdk = if ($jdkCandidate -and (Test-Path (Join-Path $jdkCandidate 'bin\javac.exe'))) { $jdkCandidate } else { 'D:\Android\openjdk\jdk-17.0.8.101-hotspot' }
$buildTools = Join-Path $sdk 'build-tools\34.0.0'
$platform = Join-Path $sdk 'platforms\android-34\android.jar'
$androidRoot = Join-Path $root 'android\app\src\main'
$build = Join-Path $root 'android\build'
$assets = Join-Path $androidRoot 'assets'
$classes = Join-Path $build 'classes'
$dex = Join-Path $build 'dex'
$gen = Join-Path $build 'gen'
$assetPack = Join-Path $build 'assetpack'
$unsigned = Join-Path $build 'unsigned.apk'
$aligned = Join-Path $build 'aligned.apk'
$output = Join-Path $root 'dist\0.10\portable-soundstage-0.10-android.apk'

function Invoke-Native([string]$file, [object[]]$arguments) {
  & $file @arguments
  if ($LASTEXITCODE -ne 0) { throw "Native command failed: $file (exit code $LASTEXITCODE)" }
}

Remove-Item -LiteralPath $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $build, $classes, $dex, $gen, $assets, $assetPack -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'ui') -Destination $assets -Recurse -Force
New-Item -ItemType Directory -Path (Join-Path $assetPack 'assets') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'ui') -Destination (Join-Path $assetPack 'assets') -Recurse -Force

$aapt2 = Join-Path $buildTools 'aapt2.exe'
$d8 = Join-Path $buildTools 'd8.bat'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$apksigner = Join-Path $buildTools 'apksigner.bat'
$javac = Join-Path $jdk 'bin\javac.exe'
$jar = Join-Path $jdk 'bin\jar.exe'
$keytool = Join-Path $jdk 'bin\keytool.exe'
$libraries = Get-ChildItem -LiteralPath (Join-Path $root 'android\libs') -Filter '*.jar'
$libraries = $libraries | Where-Object { $_.Name -notin @('commons-compress-1.28.0.jar', 'commons-io-2.22.0.jar', 'junrar-8.0.0.jar', 'slf4j-api-2.0.17.jar', 'xz-1.12.jar') } | Select-Object -ExpandProperty FullName

Invoke-Native $aapt2 @('compile', '--dir', (Join-Path $androidRoot 'res'), '-o', (Join-Path $build 'resources.zip'))
Invoke-Native $aapt2 @('link', '-o', $unsigned, '-I', $platform, '--manifest', (Join-Path $androidRoot 'AndroidManifest.xml'), '--java', $gen, '--min-sdk-version', '23', '--target-sdk-version', '34', '--version-code', '10', '--version-name', '0.10.0', (Join-Path $build 'resources.zip'))

$javaFiles = Get-ChildItem -LiteralPath (Join-Path $androidRoot 'java') -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName
$javacClasspath = $platform + ';' + ($libraries -join ';')
$javacArguments = @('-source', '8', '-target', '8', '-Xlint:-options', '-classpath', $javacClasspath, '-d', $classes) + $javaFiles
Invoke-Native $javac $javacArguments
$classFiles = Get-ChildItem -LiteralPath $classes -Filter '*.class' -Recurse | Select-Object -ExpandProperty FullName
$d8Arguments = @('--release', '--lib', $platform, '--min-api', '23', '--output', $dex) + $classFiles + $libraries
Invoke-Native $d8 $d8Arguments
Invoke-Native $jar @('uf', $unsigned, '-C', $assetPack, 'assets')
Invoke-Native $jar @('uf', $unsigned, '-C', $dex, 'classes.dex')
Invoke-Native $zipalign @('-f', '4', $unsigned, $aligned)

$keystore = Join-Path $root 'android\debug.keystore'
if (-not (Test-Path -LiteralPath $keystore)) {
  Invoke-Native $keytool @('-genkeypair', '-keystore', $keystore, '-storepass', 'android', '-alias', 'androiddebugkey', '-keypass', 'android', '-dname', 'CN=Android Debug,O=Android,C=US', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000')
}
New-Item -ItemType Directory -Path (Split-Path -Parent $output) -Force | Out-Null
Invoke-Native $apksigner @('sign', '--ks', $keystore, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--out', $output, $aligned)
Invoke-Native $apksigner @('verify', '--verbose', $output)
Get-Item -LiteralPath $output | Select-Object FullName, Length, LastWriteTime
