# portable soundstage

portable soundstage 是一个 Windows 与 Android 双端的耳机音效工具，当前版本固定为 `0.10`。

功能包括：

- 12 段参数均衡器
- 左右耳平衡与听力补偿
- 虚拟声道、交叉馈送、早期反射
- SADIE II KU100、SADIE II KEMAR、通用 HRTF
- Windows Equalizer APO 系统音效
- Android 全局音频效果链
- 参考音源对比、ZIP/RAR/7Z 音频组导入
- Android 自定义 SOFA 导入与持久化

## Windows

```powershell
npm install
npm start
npm run test:regression
npm run package:windows
```

## Android

需要 Android SDK、JDK 17 和 `D:\Android\android-sdk`，或设置 `ANDROID_HOME`、`JAVA_HOME`。

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
```

APK 会生成到 `dist/0.10/portable-soundstage-0.10-android.apk`。

Android 全局音频效果是否可用取决于设备系统实现。支持时会处理其他播放器的系统输出。
