<div align="center">
  <img src="build/icon.png" width="88" alt="FormatForge" />
  <h1>格式工坊 · FormatForge</h1>
  <p><strong>把文件，换成你要的格式。</strong><br />34 条转换模板，全部在本机完成 —— 不上传、不注册、不联网。</p>
  <p><sub>A local-first file converter for Windows &amp; macOS. No uploads, no account.</sub></p>
  <p>
    <a href="../../releases/latest"><img alt="下载" src="https://img.shields.io/badge/下载-Windows%20便携版-E2521C?style=flat-square" /></a>
    <img alt="license" src="https://img.shields.io/badge/license-MIT-191710?style=flat-square" />
    <img alt="platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-191710?style=flat-square" />
    <img alt="electron" src="https://img.shields.io/badge/Electron-45-191710?style=flat-square" />
  </p>
</div>

![格式工坊转换台](docs/screenshot.png)

---

## 下载

到 [Releases](../../releases/latest) 下载对应系统的压缩包，解压后双击 `FormatForge.exe` 即可，不需要安装 Node、FFmpeg 或任何运行库。

| 系统 | 文件 | 说明 |
|---|---|---|
| Windows 10/11 x64 | `FormatForge-2.3.0-win-x64.zip` | 解压到任意文件夹，双击运行 |
| macOS Apple Silicon | `FormatForge-2.3.0-mac-arm64.zip` | 首次打开需右键 →「打开」 |

> 应用没有代码签名证书，Windows 首次运行会提示「Windows 已保护你的电脑」。点「更多信息 → 仍要运行」即可。所有免费开源软件都是这个待遇。

### 怎么确认不是病毒

未签名 + 新软件 + 内置 FFmpeg，容易被 SmartScreen 和杀软按启发式误判——这是身份和信誉问题，不是代码问题。想自己核实：

1. 下载 `SHA256SUMS.txt`，和本地文件对一下哈希
2. 用 GitHub CLI 验证构建来源：`gh attestation verify FormatForge-*.zip --repo iwjam/format-forge`
3. 源码全公开，按下面「开发」一节可以自己构建，比对产物

这三个都不需要信任我，只需要信任哈希和 GitHub 的构建记录。

---

## 它是什么

一个本地优先的格式转换台。不是网页版、不需要上传，也没有会员和广告。

- **文件不出本机**：转换全程只读写你自己的磁盘，没有账号、没有云、没有遥测。
- **能真的转，不是演示**：音视频走 FFmpeg，Office 文档走 LibreOffice，文本与 PDF 拼接是应用自己实现的。
- **失败要说清楚**：缺引擎、文件损坏、目标磁盘写不进去，都会明确告诉你是哪一步，而不是一直转圈。

### 为什么做这个

在线转换的流程是：上传 → 等 → 限大小 → 看广告。文件只要离开本机，就有隐私成本。格式工坊把这一步拿掉：转换只读写本地磁盘，断网也能用。

### 模板库

打开「模板库」会看到 34 条转换，按图片 / 音频 / 视频 / 文档 / 文本分成五类。每张卡片的样张都是本机引擎真实转出来的，不是示意图。

![模板库](docs/library.png)

点任意一张卡片可以看说明和样张对比，然后直接带着目标格式回到转换台。

### PPT 工作室

客户只给一页封面，也能接着往下做：把封面（`.pptx` 或 PNG / JPG）拖进「PPT 工作室」，它会读取封面实际用到的**配色、字体和画布比例**，再用同一套视觉生成整套演示稿——封面、目录、章节页、内容页、结尾页。

大纲用 Markdown 写，`##` 分页、`-` 要点；生成的是可继续编辑的 `.pptx`，不是图片拼贴。

![PPT 工作室](docs/ppt.png)

> 只读取封面的设计 token，不会把封面图直接贴进内页；复杂的母版图形（比如装饰插画）暂不复刻。

---

## 支持的转换

### 图片

PNG、JPG、WebP、BMP、TIFF 互转；GIF 取首帧；按长边压到 1600px 做「照片瘦身」。质量档位同时控制压缩率与最大边长。

### 音频

MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA、AIFF 任意方向互转；从视频里直接抽音轨。

**NCM 解密**：网易云下载的加密容器，解出原始音频（MP3 / FLAC，不重编码），并保留封面、歌名、歌手、专辑信息。只用于你有权使用的文件。

### 视频

MP4、MKV、MOV、WebM、AVI、GIF 互转；MP4 → GIF 带调色板优化；视频压缩到 720p；视频 → MP3 / 任意音频格式（没有音轨时会直接说明，不甩 FFmpeg 报错）；视频 → 首帧 PNG。

### 文档

Word / Excel / PPT / ODT / RTF → PDF；Word → TXT、Excel → CSV 直接在进程里读 OOXML，不需要 LibreOffice；PDF 拆成单页 PDF（ZIP，矢量不栅格化）；PDF 合并、PPT 合并；多张图片合成一份 PDF；一份 Markdown 大纲直接排成 PPTX（内置四套配色，生成后还能继续编辑）。

> PDF 逐页渲染成 PNG / PPT 需要完整版（DSH）引擎，公开版不提供这两个目标，避免点了才失败。

> 文档类需要本机安装 [LibreOffice](https://www.libreoffice.org/)（免费）。没装时界面会直接标出来，并把文档模板置灰，不会让你转到一半才失败。

### 文本

Markdown → HTML / 纯文本；JSON ⇄ CSV（嵌套字段用点号拍平）；SRT ⇄ VTT；乱码 / BOM / CRLF 一次性修成 UTF-8 + LF。

全部手写实现，不依赖任何 npm 包。

---

## 怎么用

1. 把文件拖进窗口，或按 `Ctrl+O` 选择文件。
2. 每个文件右侧点「→ 格式」，挑一个目标格式；也可以在右侧面板统一改质量档位和输出位置。
3. 点「开始转换」。完成后会提示实际保存路径，点「在文件夹中显示」就能拿到文件。

快捷键：`Ctrl+O` 添加文件 · `Ctrl+1..5` 切换页面 · `Ctrl+K` 搜索模板 · `Esc` 关闭详情。

---

## 引擎

| 功能 | 需要什么 | 没有时 |
|---|---|---|
| 图片、音频、视频、GIF、首帧图 | FFmpeg | 相关模板标灰，设置页给出下载入口 |
| Word / Excel / PPT ⇄ PDF | LibreOffice | 文档模板标灰，其余功能照常 |
| Word → TXT、Excel → CSV、PDF 拆分 | 无 | 一直可用 |
| 文本、PDF 合并、大纲成稿、NCM | 无 | 一直可用 |

应用启动时自动在 `PATH`、常见安装目录和程序自带目录里找引擎；也可以在设置页点「重新检测引擎」。检测结果会出现在左下角和设置页里。

---

## 开发

需要 Node.js 22+。

```bash
npm install
npm run dev        # Vite + Electron 热更新
npm test           # Vitest：格式表、文本转换、PDF/PPTX、引擎主流程
npm run build      # 只构建渲染进程
npm run package    # 打包便携版到 release/
npm run package -- --zip   # 额外打一个 zip
```

仓库里的样张由脚本重新生成（需要本机 FFmpeg + LibreOffice + Python 依赖）：

```bash
py -3.12 -m pip install pillow numpy python-docx python-pptx openpyxl pymupdf
py -3.12 scripts/build-covers.py
```

### 目录

```
electron/
  main.mjs            窗口、IPC、协议、生命周期
  preload.mjs         暴露给界面的窄接口（无 node 权限）
  engine/
    index.mjs         引擎门面（任务队列入口）
    analyze.mjs       读取文件、判断类型、取缩略图
    convert.mjs       单文件转换路由（文本 / 媒体 / 文档 / NCM）
    merge.mjs         PDF 合并、PPT 合并、大纲成稿
    cover.mjs         读取客户封面（pptx / 图片）的配色、字体、比例
    deck-style.mjs    按封面风格生成整套演示稿
    jobs.mjs          两条并发的任务队列 + 节流进度
    output.mjs        写入磁盘：备选目录链、原子替换、失败原因
    tools.mjs         查找 FFmpeg / LibreOffice
    lib/              FFmpeg 参数表、文本转换、PDF、PPTX、ZIP、NCM
src/
  pages/              转换台、模板库、队列、设置
  components/         标题栏、导航、文件行、模板卡、提示
  data/templates.ts   34 条模板（含样张与说明）
  styles/             token（三层）+ 布局
scripts/              开发启动、打包、样张生成
tests/                Vitest
```

**数据流**：渲染进程只拿到文件路径和元数据；转换在 Electron 主进程里跑，进度通过 IPC 单向上报；主进程从不把整个文件读进内存再传给界面。

**输出策略**：先写临时文件再原子改名；如果目标文件夹不可写（只读、满盘、被杀毒软件锁住），自动退到桌面 → 文档 → 下载 → 应用目录 → 临时目录，并把实际路径显示出来。失败的完整原因写进 `export.log`。

---

## 发版

推一个标签即可，GitHub Actions 会在 Windows 与 macOS 上构建便携版并挂到 Release：

```bash
git tag v2.3.0
git push origin v2.3.0
```

---

## 设计

界面按国内桌面工具最熟悉的那套语言来做：**浅灰画布 + 白色圆角卡片 + 柔和阴影**，主操作统一用蓝色 `#1677FF`，成功 / 警告 / 错误各有固定语义色，不再靠“黑白米色 + 一个强调色”那套编辑风。

图片、GIF、波形和代码样张统一放进**深色媒体槽**，保证缩略图的对比度；圆角只有 8px（控件）和 12px（卡片）两档，数字用等宽表格数字。

动效只有两处：文件进入队列时按 40ms 错峰进入；转换时队列行底部一条 2px 蓝色进度条。`prefers-reduced-motion` 下全部关闭。

### 模板封面

34 条模板的封面都是本机引擎真实转出来的，而且**每条都有自己的素材**：7 条各自带标题的短视频、7 段不同音高的音频与对应波形、7 份各自排版的文档页、6 张各自用途的图片样张。模板库里不会出现同一张图被复制到多条卡片上的情况。

---

## 已知限制

- **PDF → Word / PPT** 不做：还原排版的效果普遍很差，与其给个难看的结果，不如不做。
- **Office 转换**依赖 LibreOffice 的过滤器，个别老格式可能失败。
- **音视频**依赖 FFmpeg 的编码器支持，冷门格式请先看错误提示。
- 批量任务是两条并发，没有做并行加速。
- 安装包约 180–220 MB：Electron 自带 Chromium + Node，这是「能转音视频」的体积代价。后续会评估更小的运行时。

---

## 许可

MIT。用、改、商用都行，保留版权声明即可。

第三方组件许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

---

<sub>FormatForge is a local-first file format converter for Windows and macOS. 34 conversion recipes, real sample assets, no uploads, no accounts. Built with Electron + React + TypeScript.</sub>
