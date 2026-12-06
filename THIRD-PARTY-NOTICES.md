# 第三方组件

格式工坊本身以 MIT 许可发布。它调用或打包了下面这些组件：

| 组件 | 用途 | 许可 |
|---|---|---|
| [Electron](https://www.electronjs.org/) | 桌面窗口与运行时 | MIT |
| [React](https://react.dev/) | 界面 | MIT |
| [IBM Plex Sans / IBM Plex Mono](https://github.com/IBM/plex) | 拉丁字体（随应用打包） | SIL Open Font License 1.1 |
| [pdf-lib](https://pdf-lib.js.org/) | PDF 读取、合并、图片入页 | MIT |
| [FFmpeg](https://ffmpeg.org/) | 音视频、图片、GIF 转码（由用户自行安装，不随应用分发） | LGPL-2.1+ / GPL-2.0+（取决于构建） |
| [LibreOffice](https://www.libreoffice.org/) | Office 文档与 PDF 互转（由用户自行安装，不随应用分发） | MPL-2.0 |

应用不会下载或上传任何文件；FFmpeg 与 LibreOffice 只在本机以子进程方式调用。
