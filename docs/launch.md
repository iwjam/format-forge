# 公开发布清单

这份文件只做一件事：把「仓库已经公开」变成「有人能看到」。

---

## 0. 先补 GitHub 仓库信息（手机 1 分钟）

仓库首页 → 右侧 **About** 旁的齿轮：

**Description**

```
本地文件格式转换器：34 条模板，图片 / 音频 / 视频 / 文档 / 文本，FFmpeg + LibreOffice，不上传、不注册、不联网。Windows / macOS 便携版。
```

**Topics**（逐个粘贴）

```
electron  file-converter  ffmpeg  libreoffice  desktop-app  privacy  offline  windows  macos  typescript
```

**Social preview**

设置 → General → Social preview → 上传 `docs/social-preview.png`（1280×640）。

---

## 1. 首发文案

### 少数派（社区发帖 / 投稿）

**标题**：这个开源小工具，把 34 种格式转换都留在了本机

**开头**：

> 在线转换工具的通病是：文件要先上传，免费版限大小，转完还要看广告。格式工坊反过来——所有转换都在你自己的电脑上跑，不联网也能用。

**正文要点**：

- 34 条模板，按图片 / 音频 / 视频 / 文档 / 文本分类，每条都有真实转换出来的样张
- 音视频走 FFmpeg，Office 走 LibreOffice，PDF 合并和文本转换是自己实现的
- 两个我常用的场景：把会议录音的 M4A 转 MP3；把 10 张现场照片拼成一份 PDF
- Windows / macOS 便携版，解压即用；开源 MIT

**结尾**：GitHub 搜 `format-forge`，或直接 releases 下载。

### V2EX（分享创造节点）

**标题**：`[分享创造] 做了个完全本地的格式转换器，34 条模板，Windows/macOS 便携版`

**正文**：

> 起因是给客户发文件，在线转换要排队、限 10MB，还得先上传。索性自己写了一个：拖进去、选目标格式、本机转完，文件不出磁盘。
>
> 现在支持：图片 5 种互转、音频 9 种互转、视频 6 种 + 抽音轨 + 首帧、Word/Excel/PPT→PDF、PDF 拆分合并、JSON/CSV/SRT 互转、NCM 解密。
>
> Electron + 自带 FFmpeg/LibreOffice 检测，没装引擎会直接标灰而不是转一半失败。MIT，无会员无广告。
>
> 想听两类反馈：一是你常用的转换缺不缺；二是 Windows 上有没有杀软误报（没有签名证书，大概率会被 SmartScreen 拦一次）。

### 小红书 / 即刻（短版）

**标题**：再也不用为了转个格式开会员了

**正文**：

> 自己做了个纯本地的格式转换器，34 种转换，拖进去就转，不上传、不注册、不联网。
> 视频转 MP3、Word 转 PDF、十张图拼一个 PDF 都能干。
> Windows / macOS 都有，开源免费。
> #效率工具 #开源 #格式转换 #电脑软件

### Hacker News / Reddit（英文）

**Show HN: FormatForge – a local-first file converter for Windows and macOS**

> Most online converters upload your files, cap the free tier, and show ads. FormatForge runs everything on your machine: FFmpeg for media, LibreOffice for Office documents, and a small Rust-free JS core for PDF/text.
>
> 34 recipes (image/audio/video/document/text), drag-and-drop, no account, no telemetry. MIT, portable builds for Windows and Apple Silicon.

---

## 2. 发布节奏

1. **周一到周三**：补 About / Topics / Social preview，README 首屏确认能看懂
2. **周四**：V2EX 发「分享创造」——这里反馈最快，也最容易收到真实 bug
3. **周五**：小红书 / 即刻短版，配 3 张图（转换台、模板库、队列）
4. **下周一**：少数派社区长文（先解决 V2EX 收到的问题，再发长文）
5. **有英文基础再发** Show HN（周二/周三太平洋时间上午）

---

## 3. 发之前必须确认

- [ ] Releases 里 Windows / macOS 两个 zip 都能下载、能解压
- [ ] README 第一屏有截图、有下载入口、有一句话说明「不上传」
- [ ] 仓库 About 有描述和 topics（否则搜不到）
- [ ] 没有把任何客户文件、密钥、私人路径提交进仓库
- [ ] 知道怎么回滚：删 tag + 删 Release，发下一个版本号

---

## 4. 预期

第一周大概率是 **0–20 star**，这正常。GitHub 的自然流量很弱，真正的来源是社区帖子带来的外部点击。有人提 issue 比 star 更有价值——那说明真的有人在用。
