<div align="center">

# portable soundstage

> A headphone soundstage and hearing-balance tool for Windows and Android.

**portable soundstage keeps EQ, hearing balance, virtual soundstage, HRTF, and system output in one reusable parameter model.**

[![Version](https://img.shields.io/badge/version-0.10-315fa8.svg)](https://github.com/Carmenangle/portable-soundstage)
[![Windows](https://img.shields.io/badge/platform-Windows-0078d4.svg)](#windows)
[![Android](https://img.shields.io/badge/platform-Android-3ddc84.svg)](#android)
[![Audio](https://img.shields.io/badge/audio-EQ%20%7C%20HRTF%20%7C%20balance-8a63d2.svg)](#audio-processing-chain)

</div>

---

## Languages

- [简体中文](README.md)
- English
- [日本語](README.ja.md)
- [한국어](README.ko.md)

## Project position

portable soundstage is built for people who listen through headphones and want the tuning to remain understandable and reusable. EQ, hearing balance, spatial parameters, and HRTF selection are stored as explicit settings instead of being hidden inside an opaque preset.

The current version is fixed at **0.10**. Windows and Android share the same profile model for EQ, hearing balance, spatial parameters, HRTF selection, and profile names.

## What it does

- Tune frequency response with a 12-band parametric EQ
- Save left/right hearing-balance curves
- Apply per-frequency channel compensation
- Adjust width, crossfeed, head-shadow cutoff, crossfeed delay, and early reflections
- Use SADIE II KU100, SADIE II KEMAR, or the bundled generic HRTF
- Import SOFA files and select directions
- Compare reference audio against ordinary audio
- Import multi-track comparison groups from ZIP, RAR, or 7Z archives
- Process Windows system output through Equalizer APO
- Attempt system-wide Android audio effects for other players

## Capability matrix

| Capability | Windows | Android |
|---|---:|---:|
| 12-band EQ | Yes | Yes |
| Left/right balance | Yes | Yes |
| Hearing compensation data | Yes | Yes |
| Virtual soundstage | Yes | Yes |
| Bundled KU100 / KEMAR / generic HRTF | Yes | Yes |
| Custom SOFA import | Yes | Yes |
| Reference audio comparison | Yes | Yes |
| ZIP / RAR / 7Z group import | Yes | Yes |
| Windows Equalizer APO | Yes | N/A |
| Android global audio effects | N/A | Device-dependent |
| Processing other players | Through APO | Verified on HONOR REP-AN00 |

On the tested HONOR REP-AN00 running Android 15, playing NetEase Cloud Music showed enabled Virtualizer and Dynamics Processing effects on global session 0 for the Bluetooth output path. Other vendors and system versions may reject or limit the same path.

## Quick start

### Windows

Requires Node.js and npm.

~~~powershell
npm install
npm start
npm run test:regression
~~~

Build the portable Windows package:

~~~powershell
npm run package:windows
~~~

Output:

~~~text
dist/0.10/portable soundstage-win32-x64/
~~~

After Windows system audio is enabled, Equalizer APO processes the selected output device. Players such as NetEase Cloud Music must use that same Windows output device. Exclusive mode can bypass Equalizer APO.

### Android

Requires Android SDK, JDK 17, and Android API 34. The build script defaults to:

- Android SDK: <code>D:\Android\android-sdk</code>
- JDK: <code>D:\Android\openjdk\jdk-17.0.8.101-hotspot</code>

Set <code>ANDROID_HOME</code> and <code>JAVA_HOME</code> to override those paths.

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
adb install -r dist/0.10/portable-soundstage-0.10-android.apk
~~~

The Android system-audio switch starts a foreground service and creates global audio effects. Whether other players are processed is controlled by the device audio stack.

## Audio processing chain

### EQ and hearing balance

- EQ uses 12 points from 30 Hz to 15 kHz
- Hearing balance uses 250, 500, 1000, 2000, 4000, and 8000 Hz
- Per-ear compensation is applied to the left and right channels separately
- The system-output comparison keeps the system hearing-balance curve in the final chain
- Reference comparison performs loudness matching and time alignment before aggregating spectral, correlation, side-energy, and spatial metrics

### Virtual soundstage

The spatial chain includes width, room direct and cross paths, crossfeed, head-shadow cutoff, crossfeed delay, early reflections, ITD, ILD, HRTF convolution, and a side-energy matrix.

The browser audition path and system-output path use the same processing order as far as each platform allows. Windows additionally generates convolution files for the active sample rate.

### HRTF

The bundled presets are:

- SADIE II KU100
- SADIE II KEMAR
- Bundled generic HRTF

Windows reads bilateral impulse responses from SOFA files and generates Equalizer APO convolution files. Android embeds the bundled HRTF data in the APK. A custom SOFA file is copied into the Android app-private directory and can be loaded again after restart.

### Reference comparison

Each group contains one reference track and one ordinary track. The analysis decodes both tracks, matches loudness, aligns the musical timeline, measures groups independently, excludes obvious mismatches, and aggregates EQ, width, room, crossfeed, and side-energy parameters.

ZIP, RAR, and 7Z imports create independent groups from archive file names. Tracks from different groups are not mixed.

## File formats

Audio and comparison files: WAV, FLAC, MP3, M4A, MP4, AAC, OGG, and OPUS.

HRTF files: SOFA.

Archives: ZIP, RAR, and 7Z.

## Repository layout

~~~text
portable soundstage/
├─ ui/                       # Shared UI and Web Audio chain
├─ main.cjs                  # Electron main process and desktop IPC
├─ preload.cjs               # Desktop bridge
├─ system-audio.cjs          # Equalizer APO configuration and convolution files
├─ hrtf.cjs                  # Windows SOFA parsing
├─ assets/                   # Windows HRTF assets
├─ android/                  # Android shell, global effects, and archive extraction
├─ scripts/                  # Regression tests and Android build script
└─ dist/0.10/                # Local build output, excluded from Git
~~~

## Build and verify

~~~powershell
npm run test:regression
~~~

The regression suite covers Equalizer APO configuration generation, room convolution files, stereo HRTF convolution files, SOFA impulse normalization, and profile-parameter migration.

The Android build script runs AAPT2 resource packaging, Java compilation, D8 dex conversion, APK alignment, signing, and verification.

## Data and permission boundaries

- Windows settings live in the Electron user-data directory
- Android settings live in WebView local storage
- Android custom SOFA files live in the app-private files directory
- The Android foreground service runs only after the user enables system audio
- The project has no telemetry service
- Test recordings, comparison audio, and build output are excluded from the source repository

Android global audio effects are constrained by the system audio stack. The app can create and configure an effect session, but it cannot guarantee that every vendor permits ordinary applications to process every output stream.

## Current boundaries

- Windows requires Equalizer APO and the correct output device
- Android global effects depend on the vendor audio implementation
- Comparison results depend on alignment, loudness, and the recording path
- HRTF direction selection uses the closest measurement available in the SOFA file

## License and third-party components

This repository does not currently declare a project license. HRTF files, JavaScript dependencies, and Android archive libraries retain their upstream copyrights and licenses. Check each third-party license before redistributing the project.

## Acknowledgements

Equalizer APO, jsfive, Apache Commons Compress, Junrar, Tukaani XZ, and the SADIE HRTF data and related SOFA resources.
