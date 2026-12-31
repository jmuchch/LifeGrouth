# 生命长进 · LifeGrouth

> 愿更多人认识真理，更深刻地理解圣经，并在每日的阅读与聆听中得着生命的供应，在属灵上不断长进。

**LifeGrouth（生命长进）** 是一个离线阅读 + 离线语音朗读的桌面/移动应用，让阅读成为一件安静而专注的事。书架上收录《生命读经》——一部逐卷逐篇打开整本圣经的经典著作。
技术栈：**Tauri 2 + Rust（rusqlite / sherpa-onnx）+ TypeScript + Vite（无前端框架）**。

- 书架内容：《生命读经》新旧约 63 卷 · 1,984 篇 · 简体 / 繁体全文 · 47,546 条纲目 · 17 张研读图表（一切内容和资源均来自网络公开资料，经整理后使用）
- 功能：书库 / 阅读（内嵌纲目、读经、诗歌、内嵌图表）/ 全文搜索（简繁互通）/ 书签 / 阅读进度 / 图表灯箱 / 主题与字号 / **离线朗读**（Piper 超文 / MeloTTS / 高保真 ZipVoice 克隆）/ 自动更新
- 目标平台：Linux（已跑通）、Windows、Android
- 项目文档（HTML）：[`docs/index.html`](docs/index.html)（可直接用浏览器打开，或在 GitHub 仓库设置 GitHub Pages 指向 `/docs` 目录）

## 界面预览

<table>
<tr>
<td align="center"><img src="docs/screenshots/mobile/01-mobile-home.jpg" width="200" alt="书库首页"><br><b>书库首页</b><br><sub>继续阅读 · 研读图表 · 书卷书架</sub></td>
<td align="center"><img src="docs/screenshots/mobile/02-mobile-search.jpg" width="200" alt="全文搜索"><br><b>全文搜索</b><br><sub>简繁互通 · 上下文高亮</sub></td>
<td align="center"><img src="docs/screenshots/mobile/03-mobile-books.jpg" width="200" alt="书卷书架"><br><b>书卷书架</b><br><sub>旧约 36 卷 · 新约 27 卷</sub></td>
<td align="center"><img src="docs/screenshots/mobile/04-mobile-settings.jpg" width="200" alt="设置"><br><b>设置</b><br><sub>纸白 / 米黄 / 夜间主题 · 字号 · 简繁</sub></td>
</tr>
</table>

> 以上为 Android 真机（vivo X60）实拍截图；更多桌面端与原型截图见 [`docs/index.html`](docs/index.html) 的「界面预览」。

## 目录

```
├── src/                     前端（TypeScript + Vite）
│   ├── main.ts              入口
│   ├── app.ts               应用主逻辑（路由、页面渲染、朗读播放器）
│   ├── api.ts               数据/朗读接口：Tauri invoke；浏览器预览回退到 dev-data
│   └── styles.css           视觉样式（设计变量）
├── public/
│   └── charts/              17 张研读图表
├── src-tauri/               Rust 后端（Tauri 2）
│   ├── src/db.rs            内容库查询（书卷、篇章、搜索）
│   ├── src/tts.rs           朗读：Matcha / ZipVoice 双引擎、模型下载/删除
│   ├── src/download.rs      多源下载：镜像优先 + 测速排序 + 自动回退
│   ├── src/update.rs        自动更新：检查 update.json、下载校验安装包
│   ├── resources/           内容库 lifestudy.db + 参考音色 voices/mat020-ref-clip.*
│   ├── icons/               应用图标
│   └── tauri.conf.json      应用配置（产品名 LifeGrouth，标识 org.lifegrouth.app）
├── docs/
│   ├── index.html           项目文档（HTML：意义 · 功能 · 体验设计 · 朗读 · 内容来源 · 架构 · 构建 · 截图）
│   ├── screenshots/design/  界面原型截图（桌面 + 移动）
│   ├── screenshots/app/     桌面应用实机截图
│   ├── screenshots/mobile/  Android 真机截图（README 界面预览）
│   └── tts-samples/         朗读听感对照样例（MP3）
├── release/                 构建产物
│   └── LifeGrouth_0.1.0_amd64.deb
├── index.html / vite.config.ts / tsconfig.json / package.json
└── README.md / .gitignore
```

> 内容库 `src-tauri/resources/lifestudy.db` 与图表 `public/charts/` 随仓库提供，克隆后即可直接构建。
> 以下文件不纳入版本库（见 `.gitignore`）：`node_modules/`、`dist/`、`src-tauri/target/`、`src-tauri/gen/`、`dev-data/`、`release/`。
> 其中 `dev-data/` 仅供纯浏览器预览 `npm run dev` 使用（本地保留即可，缺失时 Tauri 开发与打包不受影响）；`release/` 中的安装包通过 GitHub Releases 发布。

## 开发

```bash
# 1. 安装依赖
npm install

# 2a. 浏览器预览（不需要 Tauri / 显示环境；需要本地 dev-data/ 目录，仓库未收录）
npm run dev            # http://127.0.0.1:1420；无 dev-data 时请直接用 2b

# 2b. 桌面应用（Linux 需先安装 Tauri 系统依赖）
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
npx tauri dev          # 或 npx tauri build --bundles deb 打包（产物在 src-tauri/target/release/bundle/deb/）
```

首次运行桌面版时，会把 `src-tauri/resources/lifestudy.db`（约 81MB）复制到应用数据目录
（Linux：`~/.local/share/org.lifegrouth.app/`）。

### 朗读模型

语音模型不随安装包分发，在「设置 → 朗读 → 朗读引擎」中三选一，首次点击「朗读」时按需下载：
- **超文（全平台默认，约 14MB）**：Piper 中文男声「超文」int8 模型（`vits-piper-zh_CN-chaowen-medium-int8`），体积最小、合成快（桌面 4 线程 RTF≈0.13），语速正常、语气柔和
- **MeloTTS（约 160MB）**：MeloTTS 中英文 VITS 女声（`vits-melo-tts-zh_en`，MIT 许可），音质清晰、合成较快（桌面 4 线程 RTF≈0.19），普通手机可较流畅听读（首次合成需加载模型，稍慢，之后流畅）
- **高保真克隆（约 163MB）**：ZipVoice 零样本克隆 Mat-020 音色（模型 109MB + 声码器 54MB），音质最好、最接近真人朗读，但合成较慢（桌面 4 线程 RTF≈0.8，手机每句约十几秒，没有高性能 CPU 的笔记本也会卡顿）；三端均为可选，日常推荐「超文」
- **女声（约 76MB）**：Matcha 中文女声（`matcha-icefall-zh-baker` + `hifigan_v2.onnx`），合成快（桌面 4 线程 RTF≈0.04）；模型训练数据（Baker）仅限非商业使用

模型下载到应用数据目录 `models/piper/`、`models/melo/` 或 `models/zipvoice/`（Linux：`~/.local/share/org.lifegrouth.app/`）。

- **多源测速 + 多连接下载**（模型与自动更新共用）：同一 GitHub 地址会生成 自定义镜像（`LIFEGROUTH_TTS_MIRROR` / `LIFEGROUTH_UPDATE_MIRROR`）→ `gh-proxy.com` → `ghproxy.net` → `ghfast.top` → 官方 GitHub 候选，先并发小流量测速，按速度从快到慢依次尝试；对选中的源用 4 条 HTTP Range 连接分段并行下载（4MB 分段，单段失败自动重试 3 次，停滞超 15 秒或均速低于 60KB/s 放弃并切换下一个源；不支持 Range 的源退回单连接）；下载完成后再做大小 / SHA-256 校验。
- `LIFEGROUTH_TTS_MODEL_DIR` 可把 ZipVoice 克隆引擎指向已解压的模型目录（含 `encoder.int8.onnx`、`decoder.int8.onnx`、`tokens.txt`、`lexicon.txt`、`vocos_24khz.onnx`）；`LIFEGROUTH_DB` 可指定内容数据库路径。

### 自动更新

应用启动约 2 秒后自动检查更新，也可以在「设置 → 更新 → 检查更新」手动检查（可跳过指定版本）。更新清单为 Release 附件 `update.json`：

```json
{
  "version": "0.2",
  "notes": ["新增 ...", "修复 ..."],
  "android": { "file": "LifeGrouth-0.2.2-arm64-release.apk", "size": 154704712, "sha256": "<hex>" },
  "linux":   { "file": "LifeGrouth_0.2.2_amd64.deb", "size": 43884804, "sha256": "<hex>" }
}
```

- 清单地址：`https://github.com/jmuchch/LifeGrouth/releases/latest/download/update.json`，读取时同样走镜像回退
- 安装包地址：`https://github.com/jmuchch/LifeGrouth/releases/download/v{version}/{file}`，下载时测速选源，完成后校验 SHA-256
- Android：下载后通过 FileProvider 调起系统安装界面（需允许「安装未知应用」）；桌面：下载到缓存目录后提示路径手动安装
- 发布新版本时把 `update.json` 作为 Release 附件上传即可

### Android 构建（Linux 命令行，无需 Android Studio）

需要：JDK 17、Android SDK（platform-tools、platforms;android-37、build-tools;36.0.0）、NDK 28.2、Rust 的 Android 目标。

```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME=$HOME/Android/Sdk
export NDK_HOME=$ANDROID_HOME/ndk/28.2.13676358
export PATH=$HOME/.cargo/bin:$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH
rustup target add aarch64-linux-android

# src-tauri/gen/android 是 Tauri 生成并已纳入版本库的 Android 工程（含边到边安全区处理），无需再次 init
# sherpa-onnx 的 Android 原生库会自动下载；若网络失败可预置归档：
#   https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-android.tar.bz2
CARGO_BUILD_JOBS=3 SHERPA_ONNX_ARCHIVE_DIR=/tmp/sherpa_archives \
  npx tauri android build --apk --target aarch64   # 加 --debug 构建调试版
# 产物（通用未签名包）：src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
$ANDROID_HOME/build-tools/36.0.0/apksigner sign \
  --ks ~/.android/debug.keystore --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --out release/LifeGrouth-0.2.2-arm64-release.apk \
  src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
adb install -r release/LifeGrouth-0.2.2-arm64-release.apk
```

- Android 版内容库作为 APK 资源打包（`assets/resources/lifestudy.db`，APK 内自动压缩），首次启动通过 JNI AssetManager 读取并释放到应用数据目录，不再编进原生库。
- `MainActivity.kt` 负责边到边适配：Android 15+ 强制内容延伸到状态栏 / 系统导航栏下方，WebView 的 `env(safe-area-inset-*)` 为 0；这里把系统栏、刘海、输入法高度换算成 CSS px 传给前端（`--sat / --sab / --sal / --sar`），并随主题切换状态栏 / 导航栏图标明暗。**重新运行 `tauri android init` 会覆盖此文件，需从 git 恢复。**
- 发布 APK 目前用本机 `~/.android/debug.keystore` 签名（方便覆盖安装调试版）；正式分发建议配置自己的 release keystore 并妥善备份。
- 构建机内存不足时限制并行度（如 `CARGO_BUILD_JOBS=3`），否则 release 的 thin-LTO 并行编译可能触发 OOM。

### 构建常见问题

- **Rust 版本**：依赖树中 `cargo-platform` 等新版本要求较新的 rustc；本仓库 `Cargo.lock` 已固定到兼容版本（rustc 1.93 可构建）。
- **sherpa-onnx 静态库下载失败（TLS/网络）**：`sherpa-onnx-sys` 的 build.rs 会用内置 TLS 下载静态库，在代理/受限网络下可能失败。可手动下载后用环境变量指定，构建时不再联网：
  ```bash
  mkdir -p /tmp/sherpa_archives
  curl -L -o /tmp/sherpa_archives/sherpa-onnx-v2.0.4-linux-x64-static-lib.tar.bz2 \
    https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-v2.0.4-linux-x64-static-lib.tar.bz2
  SHERPA_ONNX_ARCHIVE_DIR=/tmp/sherpa_archives npx tauri build --bundles deb
  ```
- **首次运行复制数据库**：桌面版首次启动会把 `resources/lifestudy.db` 复制到应用数据目录（约 81MB），耗时约 1 秒。

## 成品

- Linux 安装包：`release/LifeGrouth_0.2.2_amd64.deb`（约 42MB，内含内容库与参考音色）
- Windows 安装包：`LifeGrouth_0.2.2_x64-setup.exe`（NSIS，用户级安装无需管理员；由 GitHub Actions 工作流 `Build Windows (NSIS)` 手动触发构建）
- Android 安装包：`release/LifeGrouth-0.2.2-arm64-release.apk`（约 60MB，arm64-v8a，Android 7.0+）
- 更新清单：`update.json`（随 Release 附件上传）

`release/` 目录不提交进 git，发布时作为 **GitHub Release** 的附件上传。

## 说明

- 正文、图表等内容皆来自网络公开资料；本应用仅供个人学习，不上架公开分发。
- 朗读音色参考一段网络公开的朗读音频（《生命读经》马太福音第二十篇），通过 ZipVoice 零样本克隆实现；8.2 秒参考片段与文本内置在 `src-tauri/resources/voices/`。
- 一切内容和资源（正文、纲目、图表、朗读参考音频）均来自网络公开资料，经整理后用于离线阅读；详见 `docs/index.html` 的「内容与资源」一节。
- 已知取舍：搜索为 `instr()` 子串匹配（全库 11 万段落约几十毫秒级），后续可换 FTS5；书签/进度/设置存于 WebView localStorage；Android 打包与锁屏播放控制待后续阶段。
