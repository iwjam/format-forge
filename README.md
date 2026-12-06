# 格式工坊 FormatForge

**一个完全在本机运行的文件格式转换工具。不上传、不注册、不联网。**

音视频互转、图片转换、文档格式互转、PPT ⇄ PDF、PDF/PPT 合并、大纲生成 PPT。

![界面](docs/screenshot.png)

---

## 为什么做这个

市面上的转换工具基本分两种：

- **在线网站**：要上传你的文件，转完还得等下载，隐私文件不敢放
- **桌面软件**：装完弹广告，批量转换、PDF 合并这些功能锁在会员里

这个工具的想法很简单：**这些事本来就该在本地做，而且不该收钱。**

双击 `start.bat` → 浏览器打开 → 拖文件进去 → 转完直接拿走。文件从头到尾没离开你的电脑。

---

## 支持的转换

### 音视频

| 类型 | 格式 |
|---|---|
| 音频 | MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA、AIFF |
| 视频 | MP4、MKV、MOV、WebM、AVI、GIF |

- 任意方向互转；视频可以「只提取音轨」成 MP3/FLAC
- 三档质量：高品质（原尺寸 / 320 kbps）、标准（≤1080p / 192 kbps）、小体积（≤720p / 128 kbps）
- MP4/MOV 用 H.264 + AAC，WebM 用 VP9 + Opus，GIF 带调色板优化

### 图片

PNG、JPG、WebP、BMP、TIFF 互转；保留透明通道，质量档位同时控制压缩率和最大边长。

### 文档 / PDF

| 能做什么 | 说明 |
|---|---|
| Office ⇄ PDF | Word / Excel / PPT / ODT / RTF 都能转 PDF；PDF 也能转回 |
| PDF / PPT 合并 | 多个文件拼成一个 |
| 大纲生成 PPT | 给一份提纲，直接出一份能用的演示稿 |

### 纯文本（零依赖，本项目自己实现）

| 转换 | 用途 |
|---|---|
| **Markdown → HTML** | 出一份双击就能看的网页（自带排版） |
| **Markdown → 纯文本** | 去掉所有标记，只留文字 |
| **JSON → CSV** | 数组/对象自动拍平成表格，Excel 直接打开 |
| **CSV → JSON** | 表头变字段，数字和 true/false 自动转类型 |
| **SRT ⇄ VTT** | 字幕格式互转，剪辑软件和网页播放器通用 |
| **修复文本** | 乱码、BOM、CRLF 换行、行尾空格，一次统一成 UTF-8 + LF |

> 文本类的转换全部手写实现，不依赖任何 npm 包。

---

## 怎么跑

需要 **Node.js 22+**。

```bash
git clone <本仓库地址>
cd format-forge
node server.mjs
```

浏览器会自动打开 `http://127.0.0.1:8899`。

也可以双击 `start.bat`（Windows），它会自动找 Node 并启动。

**依赖说明**

| 功能 | 需要什么 |
|---|---|
| 文本、图片、PDF 合并 | 只要 Node |
| 音视频、GIF | FFmpeg（放 PATH 里即可） |
| Office ⇄ PDF | LibreOffice（`soffice`） |

缺哪个，界面会直接标出来，不会让你转到一半才失败。

---

## 设计原则

**1. 零 npm 依赖**

HTTP 服务、ZIP 打包、PPTX 生成、文本转换，全部用 Node 内置模块手写。拷一个文件夹到任何装了 Node 的机器上就能跑，不需要 `npm install`。

**2. 本地优先**

没有账号、没有云、没有遥测。文件只在你机器的 `data/` 目录里进出。

**3. 失败要说清楚**

转换失败不会只转圈：会告诉你卡在哪一步（是缺 FFmpeg、文件损坏，还是目标格式不支持）。

---

## 目录结构

```
format-forge/
├── server.mjs            HTTP 服务 + 转换调度（单文件）
├── lib/
│  ├── formats.mjs        格式识别、目标格式表、质量档位
│  ├── textkit.mjs        Markdown / CSV / 字幕 / 编码（零依赖）
│  ├── ffmpeg.mjs         调 FFmpeg 转码
│  ├── office.mjs         调 LibreOffice 转文档
│  ├── pdf-merge.mjs      PDF 合并
│  ├── pptx.mjs           PPTX 解析
│  └── pptx-generate.mjs  从大纲生成 PPTX
└── public/               前端（原生 HTML/CSS/JS，无框架）
```

---

## 已知限制

- **PDF → Word** 不做：还原排版的效果普遍很差，与其给个难看的结果，不如不做
- **音视频转换**强依赖 FFmpeg 的编码器支持，个别冷门格式可能失败
- **Office 转换**依赖 LibreOffice，纯 Node 环境不可用
- 大批量文件的进度是串行的，没有做并行加速

---

## 许可

MIT。用、改、商用都行，保留版权声明即可。

第三方组件的许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
