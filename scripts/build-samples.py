"""
Generate the sample files the template gallery shows.

Everything here is real media: the still is a rendered image, the clip is a
rendered animation, and every "after" file is produced by the same FFmpeg /
LibreOffice commands the app itself runs. Re-run with:

    py -3.12 scripts/build-samples.py
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "samples"
TMP = ROOT / ".tmp" / "samples"
FFMPEG = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
SOFFICE = r"C:\Program Files\LibreOffice\program\soffice.exe"
FONT_CN = r"C:\Windows\Fonts\msyh.ttc"
FONT_CN_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_LATIN = r"C:\Windows\Fonts\bahnschrift.ttf"
FONT_MONO = r"C:\Windows\Fonts\consola.ttf"

INK = (31, 35, 41)
PAPER = (245, 246, 247)
CREAM = (251, 247, 238)
ORANGE = (255, 143, 31)
TEAL = (22, 119, 255)
SAND = (229, 230, 235)
DAMSON = (22, 119, 255)
PAPER = (245, 246, 247)


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def run(cmd: list[str]) -> None:
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed:\n{result.stderr.decode('utf-8', 'ignore')[-1200:]}")


def add_grain(image: Image.Image, amount: float = 5.0) -> Image.Image:
    array = np.asarray(image).astype(np.float32)
    noise = np.random.default_rng(7).normal(0, amount, array.shape[:2])[..., None]
    array = np.clip(array + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(array)


def soft_shadow(size: tuple[int, int], draw_fn, blur: int = 26) -> Image.Image:
    layer = Image.new("L", size, 0)
    draw_fn(ImageDraw.Draw(layer))
    return layer.filter(ImageFilter.GaussianBlur(blur))


def gradient(size: tuple[int, int], top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    width, height = size
    ramp = np.linspace(0, 1, height)[:, None]
    array = np.zeros((height, width, 3), dtype=np.float32)
    for channel in range(3):
        array[..., channel] = top[channel] * (1 - ramp) + bottom[channel] * ramp
    return Image.fromarray(array.astype(np.uint8))


def build_still() -> Path:
    width, height = 2400, 1600
    canvas = gradient((width, height), (246, 241, 229), (206, 192, 168))

    # Warm light from the upper right.
    glow = Image.new("L", (width, height), 0)
    ImageDraw.Draw(glow).ellipse((width * 0.52, -height * 0.35, width * 1.15, height * 0.6), fill=150)
    glow = glow.filter(ImageFilter.GaussianBlur(180))
    canvas = Image.composite(Image.new("RGB", (width, height), (255, 250, 236)), canvas, glow)

    sheets = [
        ((300, 380, 1180, 1420), 7, (251, 247, 238)),
        ((760, 250, 1660, 1280), -5, (244, 236, 221)),
        ((1280, 360, 2140, 1360), 4, (233, 222, 203)),
    ]
    for index, (box, angle, color) in enumerate(sheets):
        layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        draw.rectangle(box, fill=color + (255,))
        # Printed marks so the sheets read as documents, not blank paper.
        x0, y0, x1, y1 = box
        draw.rectangle((x0 + 68, y0 + 84, x0 + 232, y0 + 102), fill=(32, 29, 22, 170))
        for line_index in range(9):
            line_y = y0 + 148 + line_index * 54
            if line_y > y1 - 90:
                break
            width_ratio = 0.34 + 0.42 * (((line_index * 7) % 5) / 4)
            draw.rectangle(
                (x0 + 68, line_y, x0 + 68 + int((x1 - x0 - 136) * width_ratio), line_y + 7),
                fill=(38, 34, 26, 52),
            )
        layer = layer.rotate(angle, resample=Image.BICUBIC, center=((box[0] + box[2]) / 2, (box[1] + box[3]) / 2))

        mask = layer.split()[3]
        shadow = mask.filter(ImageFilter.GaussianBlur(38))
        shadow_layer = Image.new("RGBA", (width, height), (60, 48, 32, 0))
        shadow_layer.putalpha(shadow.point(lambda value: int(value * 0.34)))
        canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow_layer)
        canvas = Image.alpha_composite(canvas, layer)

    # One signal-orange slip tucked between the sheets.
    slip = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(slip)
    draw.rectangle((1510, 760, 2040, 1010), fill=ORANGE + (255,))
    slip = slip.rotate(-6, resample=Image.BICUBIC, center=(1775, 885))
    mask = slip.split()[3]
    shadow = mask.filter(ImageFilter.GaussianBlur(30))
    shadow_layer = Image.new("RGBA", (width, height), (80, 40, 20, 0))
    shadow_layer.putalpha(shadow.point(lambda value: int(value * 0.3)))
    canvas = Image.alpha_composite(canvas, shadow_layer)
    canvas = Image.alpha_composite(canvas, slip)

    image = canvas.convert("RGB")
    image = add_grain(image, 6)

    # Vignette
    vignette = Image.new("L", (width, height), 0)
    ImageDraw.Draw(vignette).ellipse((-width * 0.25, -height * 0.35, width * 1.25, height * 1.35), fill=255)
    vignette = vignette.filter(ImageFilter.GaussianBlur(220))
    dark = Image.new("RGB", (width, height), (60, 50, 36))
    image = Image.composite(image, dark, vignette)

    target = OUT / "still.png"
    image.save(target, "PNG", compress_level=8, optimize=True)

    # Real conversions of the same still, used as the "after" files.
    write_image_derivatives("still")
    build_posters()

    # A resized copy, so the "shrink photo" recipe has an honest before/after.
    for name in ("still-b", "still-e"):
        run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(OUT / f"{name}.jpg"),
            "-vf", "scale=1600:-2", "-q:v", "4", str(OUT / f"{name}-small.jpg"),
        ])
    return target



def mix(a, b, t):
    return tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3))


def write_image_derivatives(name: str) -> None:
    """Every still gets real JPG + WebP siblings, produced by FFmpeg."""
    src = OUT / f"{name}.png"
    run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-q:v", "2", str(OUT / f"{name}.jpg")])
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
        "-c:v", "libwebp", "-quality", "90", str(OUT / f"{name}.webp"),
    ])


def build_posters() -> None:
    """Three typographic stills in the brand palette, so image recipes do not all
    show the same photograph."""
    specs = [
        ("still-b", (22, 119, 255), (255, 255, 255), "FORMAT", "01"),
        ("still-c", (245, 246, 247), (31, 35, 41), "SPECIMEN", "02"),
        ("still-d", (229, 230, 235), (22, 119, 255), "ARCHIVE", "03"),
        ("still-e", (255, 143, 31), (31, 35, 41), "SIGNAL", "04"),
    ]
    for name, bg, fg, word, index in specs:
        width, height = 2400, 1600
        image = Image.new("RGB", (width, height), bg)
        draw = ImageDraw.Draw(image)

        # fine measuring grid
        line_color = mix(bg, fg, 0.12)
        for x in range(0, width, 160):
            draw.line([(x, 0), (x, height)], fill=line_color, width=2)
        for y in range(0, height, 160):
            draw.line([(0, y), (width, y)], fill=line_color, width=2)

        if name == "still-c":
            draw.ellipse((1180, 180, 2260, 1260), fill=ORANGE)
        if name == "still-d":
            draw.rectangle((1300, 240, 2180, 1280), fill=(255, 255, 255))
            draw.rectangle((1300, 240, 2180, 300), fill=ORANGE)
            for bar in range(6):
                draw.rectangle((1360, 380 + bar * 130, 2120 - bar * 90, 410 + bar * 130), fill=mix((255, 255, 255), bg, 0.35))

        big = font(FONT_LATIN, 430)
        small = font(FONT_MONO, 34)
        draw.text((150, 170), f"FORMATFORGE / SPECIMEN {index}", font=small, fill=mix(bg, fg, 0.55))
        draw.text((140, 520), word, font=big, fill=fg)
        draw.text((155, 1120), "本地转换 · 不上传", font=font(FONT_CN, 64), fill=fg)


        image = add_grain(image, 5)
        image.save(OUT / f"{name}.png", "PNG", compress_level=8)
        write_image_derivatives(name)


def build_loop_frames() -> Path:
    frame_dir = TMP / "frames"
    if frame_dir.exists():
        shutil.rmtree(frame_dir)
    frame_dir.mkdir(parents=True)

    width, height = 1920, 1080
    fps = 24
    seconds = 6
    total = fps * seconds
    phrases = ["MP4 → GIF", "文件不出本机", "0 上传"]
    mono = font(FONT_MONO, 30)
    big = font(FONT_CN_BOLD, 150)
    latin = font(FONT_LATIN, 210)

    background = gradient((width, height), (24, 28, 34), (12, 14, 18))
    for frame_index in range(total):
        t = frame_index / total
        image = background.copy()
        draw = ImageDraw.Draw(image)

        # Ruler ticks
        for x in range(0, width, 64):
            draw.line([(x, height - 54), (x, height - (34 if x % 256 else 16))], fill=(60, 66, 74), width=2)
        draw.line([(0, height - 54), (width, height - 54)], fill=(60, 66, 74), width=2)

        # Orange disc sweeping behind the type
        cx = int(width * (0.15 + 0.7 * (0.5 - 0.5 * math.cos(2 * math.pi * t))))
        cy = int(height * 0.52)
        radius = int(250 + 30 * math.sin(2 * math.pi * t * 2))
        disc = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        ImageDraw.Draw(disc).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=TEAL + (235,))
        image = Image.alpha_composite(image.convert("RGBA"), disc).convert("RGB")
        draw = ImageDraw.Draw(image)

        # Big wordmark
        text = "FORMAT"
        bbox = draw.textbbox((0, 0), text, font=latin)
        draw.text((width / 2 - (bbox[2] - bbox[0]) / 2, height * 0.22), text, font=latin, fill=CREAM)

        # Paper band carrying the phrase — ink on cream reads at any size.
        band_top = int(height * 0.55)
        band_height = 200
        draw.rectangle((0, band_top, width, band_top + band_height), fill=CREAM)
        draw.line((0, band_top, width, band_top), fill=(200, 205, 212), width=3)
        draw.line((0, band_top + band_height, width, band_top + band_height), fill=(160, 166, 174), width=3)
        phrase = phrases[int(t * 3) % 3]
        draw.text(
            (width / 2, band_top + band_height / 2 - 6),
            phrase,
            font=big,
            fill=INK,
            anchor="mm",
        )

        counter = f"{frame_index:03d} / {total:03d}"
        draw.text((64, 56), "FORMATFORGE · LOCAL ONLY", font=mono, fill=(150, 160, 170))
        draw.text((width - 260, 56), counter, font=mono, fill=(150, 160, 170))

        progress = int(width * t)
        draw.rectangle((0, height - 8, progress, height), fill=ORANGE)

        image = add_grain(image, 4)
        image.save(frame_dir / f"frame-{frame_index:04d}.png", "PNG")

    return frame_dir


def build_video(frame_dir: Path) -> None:
    mp4 = OUT / "loop.mp4"
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-framerate", "24", "-i", str(frame_dir / "frame-%04d.png"),
        "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(mp4),
    ])

    gif = OUT / "loop.gif"
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
        "-vf", "fps=12,scale=640:-2:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
        "-loop", "0", str(gif),
    ])

    webm = OUT / "loop.webm"
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
        "-c:v", "libvpx-vp9", "-crf", "36", "-b:v", "0", "-row-mt", "1", "-an", str(webm),
    ])

    for index, at in enumerate(("0.4", "1.7", "3.3", "4.8"), start=1):
        run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-ss", at, "-i", str(mp4),
            "-frames:v", "1", "-q:v", "4", str(OUT / f"loop-poster-{index}.jpg"),
        ])
    shutil.copyfile(OUT / "loop-poster-1.jpg", OUT / "loop-poster.jpg")

    shutil.rmtree(frame_dir, ignore_errors=True)



def draw_waveform(stereo, name: str) -> None:
    mono = stereo.mean(axis=1)
    bars = 150
    window = max(1, len(mono) // bars)
    envelope = np.array([np.max(np.abs(mono[i * window:(i + 1) * window])) for i in range(bars)])
    envelope = envelope / max(1e-9, envelope.max())

    image = Image.new("RGBA", (1500, 260), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for i, value in enumerate(envelope):
        x = 8 + i * 10
        bar_height = max(3, int(value * 220))
        top = 130 - bar_height // 2
        color = (245, 246, 247, 240) if i % 11 else (255, 143, 31, 245)
        draw.rectangle((x, top, x + 4, top + bar_height), fill=color)
    image.save(OUT / name, "PNG")


def build_audio() -> None:
    rate = 44100
    seconds = 6.0
    t = np.linspace(0, seconds, int(rate * seconds), endpoint=False)
    left = np.zeros_like(t)
    right = np.zeros_like(t)

    chords = [
        (220.0, 277.18, 329.63),
        (196.0, 246.94, 293.66),
        (174.61, 220.0, 261.63),
        (196.0, 246.94, 293.66),
    ]
    for index, freqs in enumerate(chords):
        start = index * 1.5
        mask = (t >= start) & (t < start + 1.9)
        local = t[mask] - start
        envelope = np.minimum(1, local / 0.25) * np.exp(-np.maximum(0, local - 1.2) * 2.2)
        for freq in freqs:
            voice = (
                np.sin(2 * np.pi * freq * local)
                + 0.4 * np.sin(2 * np.pi * freq * 2 * local)
                + 0.18 * np.sin(2 * np.pi * freq * 3 * local)
            )
            left[mask] += voice * envelope * 0.10
            right[mask] += voice * envelope * 0.10 * (0.92 + 0.08 * math.sin(index))

    bell = np.exp(-((t - 3.0) ** 2) / 0.06) * np.sin(2 * np.pi * 880 * t)
    left += bell * 0.06
    right += bell * 0.05

    stereo = np.stack([left, right], axis=1)
    stereo = stereo / max(1e-9, np.max(np.abs(stereo))) * 0.84
    pcm = (stereo * 32767).astype(np.int16)

    wav_path = OUT / "tone.wav"
    import wave

    with wave.open(str(wav_path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(pcm.tobytes())

    run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-c:a", "libmp3lame", "-b:a", "320k", str(OUT / "tone.mp3")])
    run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-c:a", "flac", str(OUT / "tone.flac")])

    # Second piece: lower, slower, so audio cards do not all share one waveform.
    second = np.zeros_like(t)
    for index, freqs in enumerate([(146.83, 174.61, 220.0), (130.81, 164.81, 196.0), (110.0, 146.83, 174.61)]):
        start = index * 2.0
        mask = (t >= start) & (t < start + 2.4)
        local = t[mask] - start
        envelope = np.minimum(1, local / 0.5) * np.exp(-np.maximum(0, local - 1.6) * 1.6)
        for freq in freqs:
            voice = np.sin(2 * np.pi * freq * local) + 0.3 * np.sin(2 * np.pi * freq * 2 * local)
            second[mask] += voice * envelope * 0.12
    second = second / max(1e-9, np.max(np.abs(second))) * 0.8
    pcm2 = (np.stack([second, second * 0.96], axis=1) * 32767).astype(np.int16)
    wav2 = OUT / "tone-b.wav"
    with wave.open(str(wav2), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(pcm2.tobytes())
    run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav2), "-c:a", "libmp3lame", "-b:a", "320k", str(OUT / "tone-b.mp3")])
    run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav2), "-c:a", "flac", str(OUT / "tone-b.flac")])

    draw_waveform(stereo, "wave.png")
    draw_waveform(np.stack([second, second * 0.96], axis=1), "wave-b.png")


def build_documents() -> None:
    docx_path = OUT / "source.docx"
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    document = Document()
    normal = document.styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor(0x2B, 0x29, 0x20)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.paragraph_format.line_spacing = 1.45
    normal.paragraph_format.space_after = Pt(6)

    title = document.add_paragraph()
    title.paragraph_format.space_after = Pt(14)
    title_run = title.add_run("格式工坊 · 转换说明")
    title_run.font.name = "Microsoft YaHei"
    title_run.font.size = Pt(24)
    title_run.font.bold = True
    title_run.font.color.rgb = RGBColor(0x19, 0x17, 0x10)

    document.add_paragraph("这份文件用来当样张：它先被 LibreOffice 转成 PDF，再把第一页渲染成图片放进模板库。")

    heading = document.add_heading("三个原则", level=1)
    for text_run in heading.runs:
        text_run.font.name = "Microsoft YaHei"
        text_run.font.color.rgb = RGBColor(0xB9, 0x3D, 0x12)
        text_run.font.size = Pt(13)

    for line in [
        "文件只在本机读写，不经过任何服务器。",
        "缺哪个引擎就标出来，不让你转到一半才失败。",
        "失败时说清楚卡在哪一步，而不是只转圈。",
    ]:
        document.add_paragraph(line, style="List Bullet")

    heading = document.add_heading("支持的格式", level=1)
    for text_run in heading.runs:
        text_run.font.name = "Microsoft YaHei"
        text_run.font.color.rgb = RGBColor(0xB9, 0x3D, 0x12)
        text_run.font.size = Pt(13)

    table = document.add_table(rows=1, cols=3)
    table.style = "Table Grid"
    header = table.rows[0].cells
    for cell, value in zip(header, ("类别", "输入", "输出")):
        cell.text = value
        for paragraph in cell.paragraphs:
            for text_run in paragraph.runs:
                text_run.font.bold = True
                text_run.font.size = Pt(10)
    for row in [
        ("音频", "MP3 / WAV / FLAC / NCM", "MP3 / FLAC / WAV"),
        ("视频", "MP4 / MOV / MKV / GIF", "MP4 / WebM / GIF / MP3"),
        ("文档", "DOCX / PPTX / XLSX / PDF", "PDF / PPTX / 合并"),
    ]:
        cells = table.add_row().cells
        for cell, value in zip(cells, row):
            cell.text = value
            for paragraph in cell.paragraphs:
                for text_run in paragraph.runs:
                    text_run.font.size = Pt(10)

    footer = document.add_paragraph("—— 格式工坊 FormatForge")
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    for text_run in footer.runs:
        text_run.font.size = Pt(9)
        text_run.font.color.rgb = RGBColor(0x6E, 0x67, 0x59)

    document.save(docx_path)

    pptx_path = OUT / "source.pptx"
    from pptx import Presentation
    from pptx.dml.color import RGBColor as PptxColor
    from pptx.enum.text import PP_ALIGN
    from pptx.util import Inches, Pt as PptxPt

    presentation = Presentation()
    presentation.slide_width = Inches(13.333)
    presentation.slide_height = Inches(7.5)
    blank = presentation.slide_layouts[6]

    slides = [
        ("格式工坊", "把文件，换成你要的格式。", "FORMATFORGE · 34 TEMPLATES · LOCAL ONLY"),
        ("五个类别", "图片 · 音频 · 视频 · 文档 · 文本", "每一类都有真实可跑的转换"),
        ("本地优先", "不上传、不注册、不联网", "文件只在你的磁盘上读写"),
    ]
    for index, (title_text, body_text, foot_text) in enumerate(slides):
        slide = presentation.slides.add_slide(blank)
        background = slide.background.fill
        background.solid()
        background.fore_color.rgb = PptxColor(0xF7, 0xF3, 0xEA)

        bar = slide.shapes.add_shape(1, 0, 0, Inches(0.55), presentation.slide_height)
        bar.fill.solid()
        bar.fill.fore_color.rgb = PptxColor(0xE2, 0x52, 0x1C)
        bar.line.fill.background()

        title_box = slide.shapes.add_textbox(Inches(1.25), Inches(1.5), Inches(10.8), Inches(1.4))
        title_run = title_box.text_frame.paragraphs[0].add_run()
        title_run.text = title_text
        title_run.font.size = PptxPt(54)
        title_run.font.bold = True
        title_run.font.name = "Microsoft YaHei"
        title_run.font.color.rgb = PptxColor(0x19, 0x17, 0x10)

        line = slide.shapes.add_shape(1, Inches(1.25), Inches(3.05), Inches(1.6), Inches(0.06))
        line.fill.solid()
        line.fill.fore_color.rgb = PptxColor(0xE2, 0x52, 0x1C)
        line.line.fill.background()

        body_box = slide.shapes.add_textbox(Inches(1.25), Inches(3.35), Inches(10.8), Inches(1.2))
        body_run = body_box.text_frame.paragraphs[0].add_run()
        body_run.text = body_text
        body_run.font.size = PptxPt(24)
        body_run.font.name = "Microsoft YaHei"
        body_run.font.color.rgb = PptxColor(0x3B, 0x37, 0x2C)

        foot_box = slide.shapes.add_textbox(Inches(1.25), Inches(6.4), Inches(10.8), Inches(0.5))
        foot_run = foot_box.text_frame.paragraphs[0].add_run()
        foot_run.text = foot_text
        foot_run.font.size = PptxPt(11)
        foot_run.font.name = "Consolas"
        foot_run.font.color.rgb = PptxColor(0x6E, 0x67, 0x59)

    presentation.save(pptx_path)

    xlsx_path = OUT / "source.xlsx"
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "转换记录"
    rows = [
        ("日期", "文件", "来源格式", "目标格式", "耗时"),
        ("2026-11-30", "讲座录音", "M4A", "MP3", "0:04"),
        ("2026-12-01", "产品演示", "MOV", "MP4", "0:12"),
        ("2026-12-02", "扫描件", "JPG", "PDF", "0:02"),
        ("2026-12-03", "提纲", "MD", "PPTX", "0:01"),
    ]
    for row in rows:
        sheet.append(row)

    header_fill = PatternFill("solid", fgColor="191710")
    for cell in sheet[1]:
        cell.fill = header_fill
        cell.font = Font(name="Microsoft YaHei", size=10, bold=True, color="FBF7EE")
        cell.alignment = Alignment(vertical="center")
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.font = Font(name="Microsoft YaHei", size=10, color="2B2920")
    sheet.row_dimensions[1].height = 24
    sheet.column_dimensions["A"].width = 14
    sheet.column_dimensions["B"].width = 18
    sheet.column_dimensions["C"].width = 14
    sheet.column_dimensions["D"].width = 14
    sheet.column_dimensions["E"].width = 10
    sheet.sheet_view.showGridLines = False
    workbook.save(xlsx_path)

    work = TMP / "docs"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)

    for source, name in [(docx_path, "doc"), (pptx_path, "deck"), (xlsx_path, "sheet")]:
        run([
            SOFFICE, "--headless", "--norestore", "--invisible", "--nodefault",
            f"-env:UserInstallation=file:///{(TMP / 'lo-profile').as_posix()}",
            "--convert-to", "pdf", "--outdir", str(OUT), str(source),
        ])
        produced = OUT / f"{source.stem}.pdf"
        target_pdf = OUT / f"{name}.pdf"
        if produced.exists() and produced != target_pdf:
            produced.replace(target_pdf)

    import pymupdf

    for name in ("doc", "deck", "sheet"):
        pdf_path = OUT / f"{name}.pdf"
        if not pdf_path.exists():
            raise RuntimeError(f"LibreOffice did not produce {pdf_path}")
        pdf = pymupdf.open(pdf_path)
        page = pdf[0]
        pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
        pix.save(OUT / f"{name}-page.png")
        pdf.close()


def build_icon() -> None:
    build_dir = ROOT / "build"
    build_dir.mkdir(exist_ok=True)
    size = 512
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((16, 16, size - 16, size - 16), radius=96, fill=(22, 119, 255, 255))

    # Two opposing arrows: the "convert" mark, drawn as geometry (no fonts).
    ink = (255, 255, 255, 255)
    cream = (255, 255, 255, 255)
    # upper arrow points right
    draw.rounded_rectangle((112, 168, 340, 238), radius=12, fill=ink)
    draw.polygon([(340, 140), (340, 266), (430, 203)], fill=ink)
    # lower arrow points left
    draw.rounded_rectangle((172, 274, 400, 344), radius=12, fill=ink)
    draw.polygon([(172, 246), (172, 372), (82, 309)], fill=ink)
    # a cream seam between the two arrows keeps them legible at 16 px
    draw.rectangle((100, 250, 420, 262), fill=(22, 119, 255, 255))

    image.save(build_dir / "icon.png", "PNG")
    image.save(build_dir / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def build_manifest() -> None:
    manifest = {}
    for path in sorted(OUT.glob("*")):
        if path.is_file():
            manifest[path.name] = {"size": path.stat().st_size}
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    TMP.mkdir(parents=True, exist_ok=True)
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None

    if only in (None, "still"):
        print("still…", flush=True)
        build_still()
    if only in (None, "video"):
        print("frames…", flush=True)
        frames = build_loop_frames()
        print("video…", flush=True)
        build_video(frames)
    if only in (None, "audio"):
        print("audio…", flush=True)
        build_audio()
    if only in (None, "docs"):
        print("documents…", flush=True)
        build_documents()
    if only in (None, "icon"):
        print("icon…", flush=True)
        build_icon()
    print("manifest…", flush=True)
    build_manifest()
    print("done:", OUT)


if __name__ == "__main__":
    sys.exit(main())
