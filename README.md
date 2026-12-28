<div align="center">

# portable soundstage

> 面向耳机听感校正的 Windows 与 Android 音效工具。

**portable soundstage 用一套可保存的参数模型，处理 EQ、左右耳平衡、虚拟声道、HRTF 与系统输出。**

[![Version](https://img.shields.io/badge/version-0.10-315fa8.svg)](https://github.com/Carmenangle/portable-soundstage)
[![Windows](https://img.shields.io/badge/platform-Windows-0078d4.svg)](#windows)
[![Android](https://img.shields.io/badge/platform-Android-3ddc84.svg)](#android)
[![Audio](https://img.shields.io/badge/audio-EQ%20%7C%20HRTF%20%7C%20balance-8a63d2.svg)](#音频处理链)

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#能力矩阵">能力矩阵</a> ·
  <a href="#音频处理链">音频处理链</a> ·
  <a href="#构建与验证">构建与验证</a> ·
  <a href="#数据与权限边界">数据边界</a>
</p>

</div>

---

## 语言

- 简体中文
- [English](README.en.md)
- [日本語](README.ja.md)
- [한국어](README.ko.md)

## 项目定位

portable soundstage 面向使用耳机听音乐的用户。它把听感调整拆成可以保存、复用和对比的参数，而不是把处理逻辑藏在一个不可解释的预设里。

当前版本固定为 **0.10**。Windows 与 Android 使用同一套方案数据结构，包含 EQ、左右耳平衡、空间参数、HRTF 选择和方案名称。

## 你可以用它做什么

- 用 12 段参数均衡器调整频响
- 根据听感测试结果保存左右耳平衡曲线
- 处理左右耳听力差异，并保留每个频点的补偿数据
- 调整声场宽度、交叉馈送、头影截止频率、交叉馈送延迟和早期反射
- 使用 SADIE II KU100、SADIE II KEMAR 或内置通用 HRTF
- 导入 SOFA 文件并选择方向
- 通过参考音源对比分析 EQ 和空间参数
- 使用 ZIP、RAR、7Z 压缩包导入多首参考音源
- 在 Windows 上通过 Equalizer APO 处理系统输出
- 在 Android 上尝试接入全局音频效果，处理其他播放器的输出

## 能力矩阵

| 能力 | Windows | Android |
|---|---:|---:|
| 12 段 EQ | 支持 | 支持 |
| 左右耳平衡 | 支持 | 支持 |
| 听力补偿数据 | 支持 | 支持 |
| 虚拟声道 | 支持 | 支持 |
| 内置 KU100 / KEMAR / 通用 HRTF | 支持 | 支持 |
| 自定义 SOFA 导入 | 支持 | 支持 |
| 参考音源对比 | 支持 | 支持 |
| ZIP / RAR / 7Z 分组导入 | 支持 | 支持 |
| Windows Equalizer APO | 支持 | 不适用 |
| Android 全局音频效果 | 不适用 | 取决于设备系统 |
| 系统级处理其他播放器 | 通过 APO | 已在 HONOR REP-AN00 上验证 |

Android 全局音频效果依赖设备的 AudioEffect 实现。在 HONOR REP-AN00、Android 15 上，网易云音乐播放时可以看到全局 session 0 的 Virtualizer 和 Dynamics Processing 均处于启用状态。其他品牌和系统版本可能拒绝或限制这条链路。

## 快速开始

### Windows

需要 Node.js 和 npm。

~~~powershell
npm install
npm start
~~~

打包 Windows 便携版：

~~~powershell
npm run package:windows
~~~

生成目录：

~~~text
dist/0.10/portable soundstage-win32-x64/
~~~

启用 Windows 系统音效后，程序会通过 Equalizer APO 处理所选输出设备。网易云等播放器需要使用同一个 Windows 输出设备，独占模式可能绕过 Equalizer APO。

### Android

需要 Android SDK、JDK 17 和 Android API 34。默认构建脚本使用：

- Android SDK：<code>D:\Android\android-sdk</code>
- JDK：<code>D:\Android\openjdk\jdk-17.0.8.101-hotspot</code>

也可以设置 <code>ANDROID_HOME</code> 和 <code>JAVA_HOME</code> 覆盖默认路径。

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
~~~

APK 输出到：

~~~text
dist/0.10/portable-soundstage-0.10-android.apk
~~~

通过 ADB 安装：

~~~powershell
adb install -r dist/0.10/portable-soundstage-0.10-android.apk
~~~

手机端的“手机系统音效”开关会启动前台服务，并创建全局音频效果。是否真正作用于其他播放器，由设备系统决定。

## 音频处理链

### EQ 与左右耳平衡

- EQ 使用 12 个频点，覆盖 30 Hz 到 15 kHz
- 左右耳平衡使用 250、500、1000、2000、4000、8000 Hz 六个频点
- 左右耳补偿在左右声道分别处理
- 系统音效链中的左右耳平衡会保留在最终对比中
- 参考对比会先做响度匹配和音乐轴对齐，再汇总频谱、相关性、侧向能量和空间参数

### 虚拟声道

当前空间链包含：

- 声场宽度
- 房间直达声和交叉声
- 交叉馈送
- 头影截止频率
- 交叉馈送延迟
- 早期反射
- ITD 与 ILD
- HRTF 双通道卷积
- 侧向能量矩阵

系统输出和浏览器试听会尽量使用相同的处理顺序。Windows 链路还会根据采样率生成对应的卷积文件。

### HRTF

支持三种内置 HRTF：

- SADIE II KU100
- SADIE II KEMAR
- 内置通用 HRTF

Windows 端从 SOFA 文件读取双耳脉冲响应并生成 Equalizer APO 卷积文件。Android 端内置 HRTF 会随 APK 运行。自定义 SOFA 会保存到 Android 应用私有目录，重启后可以重新读取。

### 参考音源对比

每组由一份参考音源和一份普通音源组成。分析流程包括：

1. 读取音频并解码
2. 响度匹配
3. 自动对齐音乐轴
4. 对多个分组分别计算指标
5. 排除明显失配的组
6. 汇总 EQ、空间宽度、房间比例、交叉馈送和侧向能量参数

ZIP、RAR、7Z 导入后会按压缩包内文件名建立独立组，不会把不同组的音频混在一起。

## 文件格式

试听和参考对比支持 WAV、FLAC、MP3、M4A、MP4、AAC、OGG、OPUS。

HRTF 文件支持 SOFA。压缩包支持 ZIP、RAR、7Z。

## 项目结构

~~~text
portable soundstage/
├─ ui/                       # Windows 与 Android 共用的界面和 Web Audio 链
├─ main.cjs                  # Electron 主进程与桌面 IPC
├─ preload.cjs               # 桌面端安全桥接
├─ system-audio.cjs          # Equalizer APO 配置与系统卷积文件
├─ hrtf.cjs                  # Windows SOFA 解析
├─ assets/                   # Windows 端 HRTF 资源
├─ android/                  # Android 壳、全局音频效果与压缩包解压
├─ scripts/                  # 回归测试与 Android 构建脚本
└─ dist/0.10/                # 本地构建输出，不提交到仓库
~~~

## 构建与验证

运行 JavaScript 语法检查和 DSP 回归：

~~~powershell
npm run test:regression
~~~

回归检查覆盖 Equalizer APO 配置生成、房间卷积文件、双通道 HRTF 卷积文件、SOFA 脉冲响应归一化和方案参数迁移。

Android 构建脚本会执行 AAPT2 资源打包、Java 编译、D8 dex 转换、APK 对齐、APK 签名和校验。

## 数据与权限边界

- Windows 设置保存在 Electron 用户数据目录
- Android 设置保存在 WebView 的本地存储
- Android 自定义 SOFA 保存在应用私有文件目录
- Android 音效前台服务只在用户主动启用后运行
- 项目不包含遥测服务
- 参考音频、测试录音和构建产物不属于源代码仓库

Android 全局音频效果属于系统能力边界。应用可以创建和配置效果会话，但无法保证每个厂商都允许普通应用处理所有输出流。

## 当前边界

- Windows 依赖 Equalizer APO 和正确的输出设备选择
- Android 全局音频效果依赖系统实现
- Android 端的自定义 SOFA 保存在应用私有目录中
- 参考对比结果受参考音源对齐、响度和录音链路影响
- HRTF 方向选择使用 SOFA 中最接近的测量方向

## 许可证与第三方组件

本仓库当前没有单独声明项目许可证。仓库内的 HRTF 文件、JavaScript 依赖和 Android 解压库保留各自上游项目的版权与许可证信息。将项目用于再发布前，请逐项核对第三方资源的许可条件。

## 致谢

- Equalizer APO
- jsfive
- Apache Commons Compress
- Junrar
- Tukaani XZ
- SADIE HRTF 数据集与相关 SOFA 资源
