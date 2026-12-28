<div align="center">

# portable soundstage

> Windows と Android 向けのヘッドホンサウンドステージ・聴力バランスツール。

**EQ、左右バランス、仮想音場、HRTF、システム出力を再利用できる一つのパラメータモデルで管理します。**

[![Version](https://img.shields.io/badge/version-0.10-315fa8.svg)](https://github.com/Carmenangle/portable-soundstage)

</div>

---

## 言語

- [简体中文](README.md)
- [English](README.en.md)
- 日本語
- [한국어](README.ko.md)

## 概要

portable soundstage は、ヘッドホンで音楽を聴くユーザー向けの音声調整ツールです。EQ、左右の聴力バランス、空間パラメータ、HRTF を明示的な設定として保存し、同じ設定を再利用できます。

現在のバージョンは **0.10** に固定されています。Windows と Android は共通のプロファイル構造を使用します。

## 主な機能

- 12 バンドのパラメトリック EQ
- 左右の聴力バランス曲線
- 周波数ごとの左右チャンネル補正
- 音場幅、クロスフィード、頭部影のカットオフ、遅延、初期反射
- SADIE II KU100、SADIE II KEMAR、内蔵汎用 HRTF
- SOFA の読み込みと方向選択
- 参照音源の比較分析
- ZIP、RAR、7Z からの音源グループ読み込み
- Windows Equalizer APO
- Android グローバル音声エフェクト

## 機能マトリクス

| 機能 | Windows | Android |
|---|---:|---:|
| 12 バンド EQ | 対応 | 対応 |
| 左右バランス | 対応 | 対応 |
| HRTF と仮想音場 | 対応 | 対応 |
| カスタム SOFA | 対応 | 対応 |
| 参照音源比較 | 対応 | 対応 |
| ZIP / RAR / 7Z | 対応 | 対応 |
| Windows Equalizer APO | 対応 | 対象外 |
| Android グローバルエフェクト | 対象外 | 端末依存 |

HONOR REP-AN00、Android 15 では、Bluetooth 出力中に NetEase Cloud Music を再生した際、グローバル session 0 の Virtualizer と Dynamics Processing が有効になることを確認しました。

## クイックスタート

### Windows

Node.js と npm が必要です。

~~~powershell
npm install
npm start
npm run test:regression
npm run package:windows
~~~

システム音声を有効にすると、選択した出力デバイスを Equalizer APO が処理します。プレイヤーは同じ出力デバイスを使用してください。

### Android

Android SDK、JDK 17、Android API 34 が必要です。

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
adb install -r dist/0.10/portable-soundstage-0.10-android.apk
~~~

## 音声処理

EQ は 30 Hz から 15 kHz までの 12 点、左右バランスは 250、500、1000、2000、4000、8000 Hz の 6 点を使用します。左右チャンネルを個別に補正し、参照比較では音量と音楽の時間軸を合わせてから集計します。

空間チェーンには音場幅、ルーム直達音、クロスフィード、頭部影、遅延、初期反射、ITD、ILD、HRTF 畳み込み、側方エネルギーマトリクスが含まれます。

ZIP、RAR、7Z はファイル名を基準に独立した分析グループを作成します。異なるグループの音源は混ぜません。

## 対応形式

音声は WAV、FLAC、MP3、M4A、MP4、AAC、OGG、OPUS に対応します。HRTF は SOFA、圧縮ファイルは ZIP、RAR、7Z に対応します。

## ビルドと検証

~~~powershell
npm run test:regression
~~~

回帰テストは Equalizer APO 設定、ルーム畳み込み、ステレオ HRTF、SOFA 正規化、プロファイル移行を確認します。

## データと制約

- Windows 設定は Electron のユーザーデータディレクトリに保存
- Android 設定は WebView ローカルストレージに保存
- Android のカスタム SOFA はアプリ専用ディレクトリに保存
- 前台サービスはユーザーがシステム音声を有効にした後だけ動作
- テレメトリなし
- Android のグローバルエフェクトは端末の音声スタックに依存

## ライセンス

このリポジトリでは、現時点でプロジェクトライセンスを個別に宣言していません。HRTF、依存ライブラリ、Android 解凍ライブラリは各上流プロジェクトのライセンスに従います。再配布前に確認してください。
