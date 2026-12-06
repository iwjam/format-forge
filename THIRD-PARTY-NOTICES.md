# 第三方组件说明

## pdf-lib

`lib/vendor/pdf-lib.cjs` 是 [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 的压缩构建，用于 PDF 合并与图片转 PDF。

```
MIT License

Copyright (c) 2019 Andrew Dillon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## FFmpeg

通过系统已安装的 FFmpeg / ffprobe 调用（GPL/LGPL，取决于构建）。本项目不重新分发 FFmpeg 二进制。

## LibreOffice Kit

Office 与 PDF 渲染使用 DeepSeek Harness 自带的 `@deepseek-ai/libreoffice-kit`，不随本项目分发；其许可与源码说明见该软件包内的 `LICENSE` / `NOTICE`。


