<div align="center">

# portable soundstage

> Windows와 Android를 위한 헤드폰 사운드스테이지 및 청취 밸런스 도구입니다.

**EQ, 좌우 밸런스, 가상 음장, HRTF, 시스템 출력을 하나의 재사용 가능한 파라미터 모델로 관리합니다.**

[![Version](https://img.shields.io/badge/version-0.10-315fa8.svg)](https://github.com/Carmenangle/portable-soundstage)

</div>

---

## 언어

- [简体中文](README.md)
- [English](README.en.md)
- [日本語](README.ja.md)
- 한국어

## 프로젝트 개요

portable soundstage는 헤드폰으로 음악을 듣는 사용자를 위한 오디오 조정 도구입니다. EQ, 좌우 청력 밸런스, 공간 파라미터, HRTF를 명시적인 설정으로 저장해 다시 사용할 수 있습니다.

현재 버전은 **0.10**으로 고정되어 있습니다. Windows와 Android는 공통 프로필 구조를 사용합니다.

## 주요 기능

- 12밴드 파라메트릭 EQ
- 좌우 청력 밸런스 곡선
- 주파수별 좌우 채널 보정
- 음장 폭, 크로스피드, 머리 그림자 컷오프, 지연, 초기 반사
- SADIE II KU100, SADIE II KEMAR, 내장 범용 HRTF
- SOFA 가져오기와 방향 선택
- 참조 음원 비교 분석
- ZIP, RAR, 7Z 음원 그룹 가져오기
- Windows Equalizer APO
- Android 전역 오디오 효과

## 기능 매트릭스

| 기능 | Windows | Android |
|---|---:|---:|
| 12밴드 EQ | 지원 | 지원 |
| 좌우 밸런스 | 지원 | 지원 |
| HRTF와 가상 음장 | 지원 | 지원 |
| 사용자 SOFA | 지원 | 지원 |
| 참조 음원 비교 | 지원 | 지원 |
| ZIP / RAR / 7Z | 지원 | 지원 |
| Windows Equalizer APO | 지원 | 해당 없음 |
| Android 전역 효과 | 해당 없음 | 기기 의존 |

HONOR REP-AN00, Android 15에서 Bluetooth 출력으로 NetEase Cloud Music을 재생했을 때 전역 session 0의 Virtualizer와 Dynamics Processing이 활성화되는 것을 확인했습니다.

## 빠른 시작

### Windows

Node.js와 npm이 필요합니다.

~~~powershell
npm install
npm start
npm run test:regression
npm run package:windows
~~~

시스템 오디오를 켜면 선택한 출력 장치를 Equalizer APO가 처리합니다. 플레이어는 같은 출력 장치를 사용해야 합니다.

### Android

Android SDK, JDK 17, Android API 34가 필요합니다.

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
adb install -r dist/0.10/portable-soundstage-0.10-android.apk
~~~

## 오디오 처리

EQ는 30 Hz부터 15 kHz까지 12개 지점을 사용하고, 좌우 밸런스는 250, 500, 1000, 2000, 4000, 8000 Hz의 6개 지점을 사용합니다. 좌우 채널을 개별적으로 보정하며 참조 비교 전에 음량과 음악 시간축을 맞춥니다.

공간 체인에는 음장 폭, 룸 직음, 크로스피드, 머리 그림자, 지연, 초기 반사, ITD, ILD, HRTF 컨볼루션, 측면 에너지 매트릭스가 포함됩니다.

ZIP, RAR, 7Z는 파일 이름을 기준으로 독립된 분석 그룹을 만듭니다. 서로 다른 그룹의 음원은 섞지 않습니다.

## 지원 형식

오디오는 WAV, FLAC, MP3, M4A, MP4, AAC, OGG, OPUS를 지원합니다. HRTF는 SOFA, 압축 파일은 ZIP, RAR, 7Z를 지원합니다.

## 빌드와 검증

~~~powershell
npm run test:regression
~~~

회귀 테스트는 Equalizer APO 설정, 룸 컨볼루션, 스테레오 HRTF, SOFA 정규화, 프로필 마이그레이션을 확인합니다.

## 데이터와 제한

- Windows 설정은 Electron 사용자 데이터 디렉터리에 저장
- Android 설정은 WebView 로컬 스토리지에 저장
- Android 사용자 SOFA는 앱 전용 디렉터리에 저장
- 전경 서비스는 사용자가 시스템 오디오를 켠 뒤에만 실행
- 텔레메트리 없음
- Android 전역 효과는 제조사 오디오 구현에 의존

## 라이선스

이 저장소는 현재 별도의 프로젝트 라이선스를 선언하지 않습니다. HRTF, 의존 라이브러리, Android 압축 해제 라이브러리는 각 상위 프로젝트의 라이선스를 따릅니다. 재배포 전에 확인하세요.
