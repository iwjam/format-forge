"""
Per-template cover media.

Every template gets its own asset instead of sharing one clip / waveform / page:
  covers/v-<id>.mp4 + .jpg + .gif     seven distinct 3 s clips, each titled with
                                      its own conversion
  covers/a-<n>.wav/.mp3 + a-<n>.png   seven tones and seven waveforms
  covers/d-<name>.png                 seven document pages, rendered from real
                                      DOCX/PPTX/XLSX through LibreOffice
  covers/i-<name>.png/.jpg/.webp      six image specimens

Run:  py -3.12 scripts/build-covers.py
"""
from __future__ import annotations

import math
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "covers"
TMP = ROOT / ".tmp" / "covers"

FFMPEG = shutil.which("ffmpeg") or r"C:\ffmpeg\bin\ffmpeg.exe"
SOFFICE = r"C:\Program Files\LibreOffice\program\soffice.exe"
FONT_CN = r"C:\Windows\Fonts\msyh.ttc"
FONT_CN_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_LATIN = r"C:\Windows\Fonts\bahnschrift.ttf"
FONT_MONO = r"C:\Windows\Fonts\consola.ttf"

INK = (16, 18, 22)
PAPER = (245, 246, 247)
CREAM = (242, 239, 233)
BLUE = (22, 119, 255)
ORANGE = (255, 143, 31)
GREY = (197, 204, 220)


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def run(cmd: list[str]) -> None:
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed:\n{result.stderr.decode('utf-8', 'ignore')[-1500:]}")


def grain(image: Image.Image, amount: float = 4.0) -> Image.Image:
    array = np.asarray(image).astype(np.float32)
    noise = np.random.default_rng(3).normal(0, amount, array.shape[:2])[..., None]
    return Image.fromarray(np.clip(array + noise, 0, 255).astype(np.uint8))


def gradient(size, top, bottom):
    width, height = size
    ramp = np.linspace(0, 1, height)[:, None]
    array = np.zeros((height, width, 3), dtype=np.float32)
    for channel in range(3):
        array[..., channel] = top[channel] * (1 - ramp) + bottom[channel] * ramp
    return Image.fromarray(array.astype(np.uint8))


# --------------------------------------------------------------------- video

VIDEOS = [
    # id, title, accent, motif
    ("mp4-gif", "MP4 → GIF", ORANGE, "disc"),
    ("mov-mp4", "MOV → MP4", BLUE, "bars"),
    ("mkv-mp4", "MKV → MP4", ORANGE, "grid"),
    ("mp4-webm", "MP4 → WebM", BLUE, "grid"),
    ("compress", "视频压缩", ORANGE, "bars"),
    ("gif-mp4", "GIF → MP4", BLUE, "disc"),
    ("old-mp4", "老视频 → MP4", ORANGE, "grid"),
]


def draw_pair(draw, title: str, center_x: float, y: float, typeface, fill) -> None:
    """Draw "MOV → MP4" with a geometric arrow (display fonts often lack U+2192)."""
    if "→" in title:
        left, right = [part.strip() for part in title.split("→", 1)]
        width_left = draw.textlength(left, font=typeface)
        width_right = draw.textlength(right, font=typeface)
        gap = 46
        arrow = 74
        total = width_left + gap + arrow + gap + width_right
        x = center_x - total / 2
        draw.text((x, y), left, font=typeface, fill=fill)
        arrow_x = x + width_left + gap
        arrow_y = y + typeface.size * 0.52
        draw.line((arrow_x, arrow_y, arrow_x + arrow * 0.55, arrow_y), fill=fill, width=max(4, int(typeface.size * 0.05)))
        draw.polygon(
            [
                (arrow_x + arrow * 0.55, arrow_y - typeface.size * 0.11),
                (arrow_x + arrow, arrow_y),
                (arrow_x + arrow * 0.55, arrow_y + typeface.size * 0.11),
            ],
            fill=fill,
        )
        draw.text((arrow_x + arrow + gap, y), right, font=typeface, fill=fill)
    else:
        draw.text((center_x - draw.textlength(title, font=typeface) / 2, y), title, font=typeface, fill=fill)


def draw_video_frame(title: str, accent, motif: str, t: float, total: int, index: int) -> Image.Image:
    width, height = 1280, 720
    image = gradient((width, height), (24, 27, 33), (12, 14, 18))

    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    if motif == "disc":
        cx = int(width * (0.12 + 0.62 * (0.5 - 0.5 * math.cos(2 * math.pi * t))))
        cy = int(height * 0.58)
        radius = int(180 + 16 * math.sin(2 * math.pi * t * 3))
        odraw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=accent + (235,))
    elif motif == "bars":
        offset = int((t * 6) % 1 * 80)
        for i in range(-2, 18):
            x = i * 110 + offset
            odraw.rectangle((x, 0, x + 34, height), fill=accent + (40,))
    else:  # grid
        shift = int((t * 4) % 1 * 80)
        for x in range(-80, width + 160, 80):
            odraw.line([(x + shift, 0), (x + shift, height)], fill=accent + (46,), width=1)
        for y in range(0, height, 80):
            odraw.line([(0, y), (width, y)], fill=accent + (46,), width=1)
    image = Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(image)

    for x in range(0, width, 64):
        draw.line([(x, height - 40), (x, height - (24 if x % 256 else 12))], fill=(58, 63, 72), width=2)
    draw.line([(0, height - 40), (width, height - 40)], fill=(58, 63, 72), width=2)

    mono = font(FONT_MONO, 20)
    draw.text((48, 40), "FORMATFORGE / LOCAL ONLY", font=mono, fill=(150, 158, 170))
    draw.text((width - 190, 40), f"{min(index + 1, total):03d} / {total:03d}", font=mono, fill=(150, 158, 170))

    label = font(FONT_LATIN, 96)
    draw_pair(draw, title, width / 2, height * 0.3, label, CREAM)

    caption = "本机转换 · 不上传"
    cap_font = font(FONT_CN, 28)
    caption_width = draw.textlength(caption, font=cap_font)
    draw.text(((width - caption_width) / 2, height - 112), caption, font=cap_font, fill=(176, 182, 192))

    draw.rectangle((0, height - 6, int(width * t), height), fill=accent)
    return grain(image, 3)


def build_videos() -> None:
    TMP.mkdir(parents=True, exist_ok=True)
    fps, seconds = 24, 3
    total = fps * seconds
    for index, (ident, title, accent, motif) in enumerate(VIDEOS):
        frames_dir = TMP / f"frames-{ident}"
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
        frames_dir.mkdir(parents=True)
        for frame in range(total):
            image = draw_video_frame(title, accent, motif, frame / total, total, index)
            image.save(frames_dir / f"{frame:04d}.png", "PNG")

        mp4 = OUT / f"v-{ident}.mp4"
        run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-framerate", str(fps), "-i", str(frames_dir / "%04d.png"),
            "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", str(mp4),
        ])
        run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-ss", "0.7", "-i", str(mp4),
            "-frames:v", "1", "-q:v", "4", str(OUT / f"v-{ident}.jpg"),
        ])
        shutil.rmtree(frames_dir, ignore_errors=True)

        if ident == "mp4-gif":
            run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
                "-vf", "fps=12,scale=560:-2:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
                "-loop", "0", str(OUT / "v-mp4-gif.gif"),
            ])
        if ident == "gif-mp4":
            # a real source GIF for the GIF → MP4 recipe
            run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
                "-vf", "fps=10,scale=480:-2:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
                "-loop", "0", str(OUT / "v-gif-mp4-src.gif"),
            ])
        if ident == "mp4-webm":
            run([
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
                "-c:v", "libvpx-vp9", "-crf", "38", "-b:v", "0", "-row-mt", "1", "-an",
                str(OUT / "v-mp4-webm.webm"),
            ])


# --------------------------------------------------------------------- audio

AUDIO_SPECS = [
    (196.00, "mp3-wav", BLUE),
    (174.61, "wav-mp3", ORANGE),
    (220.00, "flac-mp3", BLUE),
    (246.94, "m4a-mp3", ORANGE),
    (164.81, "ncm-mp3", BLUE),
    (146.83, "ncm-flac", ORANGE),
    (261.63, "video-mp3", BLUE),
]
RATE = 44100


def build_audio() -> None:
    for index, (base, ident, accent) in enumerate(AUDIO_SPECS, start=1):
        seconds = 3.2
        t = np.linspace(0, seconds, int(RATE * seconds), endpoint=False)
        signal = np.zeros_like(t)
        for voice, ratio in enumerate((1.0, 1.25, 1.5)):
            signal += np.sin(2 * np.pi * base * ratio * t + voice) * (0.32 / (voice + 1))
        envelope = np.minimum(1, t / 0.25) * np.exp(-np.maximum(0, t - 1.9) * 2.0)
        signal = signal * envelope
        signal = signal / max(1e-9, np.max(np.abs(signal))) * 0.82
        pcm = (np.stack([signal, signal * 0.97], axis=1) * 32767).astype(np.int16)

        wav_path = OUT / f"a-{index}.wav"
        with wave.open(str(wav_path), "wb") as handle:
            handle.setnchannels(2)
            handle.setsampwidth(2)
            handle.setframerate(RATE)
            handle.writeframes(pcm.tobytes())

        run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-c:a", "libmp3lame", "-b:a", "320k", str(OUT / f"a-{index}.mp3")])
        run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-c:a", "flac", str(OUT / f"a-{index}.flac")])
        run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_path), "-c:a", "aac", "-b:a", "192k", str(OUT / f"a-{index}.m4a")])

        # waveform, distinct per track
        bars = 120
        window = max(1, len(signal) // bars)
        env = np.array([np.max(np.abs(signal[i * window:(i + 1) * window])) for i in range(bars)])
        env = env / max(1e-9, env.max())

        image = Image.new("RGBA", (1200, 240), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        for i, value in enumerate(env):
            x = 10 + i * 10
            height = max(4, int(value * 200))
            top = 120 - height // 2
            color = CREAM + (240,) if i % 9 else accent + (250,)
            draw.rectangle((x, top, x + 5, top + height), fill=color)
        image.save(OUT / f"a-{index}.png", "PNG")


# ------------------------------------------------------------------- images

def build_images() -> None:
    # 1. transparent sticker → flattened JPG
    size = (1600, 1000)
    sticker = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(sticker)
    draw.ellipse((560, 200, 1040, 680), fill=ORANGE + (255,))
    draw.ellipse((650, 290, 950, 590), fill=(255, 255, 255, 235))
    draw.rounded_rectangle((520, 720, 1080, 800), radius=20, fill=BLUE + (255,))

    # Soft shadow + grain inside the alpha area: real transparent PNGs carry this
    # kind of detail, and it makes the PNG → JPG size difference honest.
    shadow = sticker.split()[3].filter(ImageFilter.GaussianBlur(26))
    shadow_layer = Image.new("RGBA", size, (0, 0, 0, 0))
    shadow_layer.putalpha(shadow.point(lambda value: int(value * 0.35)))
    sticker = Image.alpha_composite(shadow_layer, sticker)

    array = np.asarray(sticker).astype(np.float32)
    noise = np.random.default_rng(11).normal(0, 10, array.shape[:2])[..., None]
    array[..., :3] = np.clip(array[..., :3] + noise, 0, 255)
    sticker = Image.fromarray(array.astype(np.uint8))

    sticker.save(OUT / "i-alpha.png", "PNG")
    flat = Image.new("RGB", size, PAPER)
    flat.paste(sticker, (0, 0), sticker)
    flat.save(OUT / "i-alpha-flat.jpg", "JPEG", quality=92)

    # 2. photo-ish still (paper) → PNG
    still = Image.new("RGB", size, (236, 231, 220))
    d = ImageDraw.Draw(still)
    for i, (box, angle, color) in enumerate([
        ((180, 240, 820, 860), 6, (250, 246, 237)),
        ((520, 170, 1180, 820), -4, (243, 236, 222)),
        ((880, 250, 1460, 870), 3, (232, 221, 203)),
    ]):
        layer = Image.new("RGBA", size, (0, 0, 0, 0))
        ImageDraw.Draw(layer).rectangle(box, fill=color + (255,))
        layer = layer.rotate(angle, resample=Image.BICUBIC, center=((box[0] + box[2]) / 2, (box[1] + box[3]) / 2))
        still = Image.alpha_composite(still.convert("RGBA"), layer).convert("RGB")
    still = grain(still, 3)
    still.save(OUT / "i-photo.jpg", "JPEG", quality=92)
    still.save(OUT / "i-photo.png", "PNG")

    # 3. gradient poster → WebP
    poster = gradient(size, (22, 119, 255), (255, 143, 31))
    d = ImageDraw.Draw(poster)
    d.text((120, 360), "WEB", font=font(FONT_LATIN, 260), fill=(255, 255, 255))
    d.text((120, 640), "同画质，更小的体积", font=font(FONT_CN, 46), fill=(255, 255, 255))
    poster.save(OUT / "i-web.jpg", "JPEG", quality=92)
    poster.save(OUT / "i-web.webp", "WEBP", quality=88)

    # 4. UI-like screenshot → PNG
    ui = Image.new("RGB", size, (245, 246, 247))
    d = ImageDraw.Draw(ui)
    d.rounded_rectangle((160, 180, 1440, 820), radius=24, fill=(255, 255, 255))
    d.rounded_rectangle((160, 180, 460, 820), radius=24, fill=(22, 119, 255))
    d.rounded_rectangle((520, 260, 1360, 330), radius=12, fill=(232, 243, 255))
    for row in range(3):
        d.rounded_rectangle((520, 380 + row * 130, 1360, 470 + row * 130), radius=12, fill=(245, 246, 247))
        d.ellipse((548, 402 + row * 130, 596, 450 + row * 130), fill=(22, 119, 255))
    ui.save(OUT / "i-ui.webp", "WEBP", quality=90)
    ui.save(OUT / "i-ui.png", "PNG")

    # 5. big / small pair for the "shrink photo" recipe
    big = Image.new("RGB", (2400, 1600), (240, 237, 230))
    d = ImageDraw.Draw(big)
    d.ellipse((300, 300, 1500, 1400), fill=BLUE)
    d.rectangle((1200, 500, 2100, 1120), fill=ORANGE)
    big = grain(big, 2)
    big.save(OUT / "i-big.jpg", "JPEG", quality=92)
    small = big.resize((1600, 1067), Image.LANCZOS)
    small.save(OUT / "i-small.jpg", "JPEG", quality=86)

    # 6. animated GIF → first frame PNG
    frames_dir = TMP / "gif-frames"
    if frames_dir.exists():
        shutil.rmtree(frames_dir)
    frames_dir.mkdir(parents=True)
    total = 24
    for frame in range(total):
        t = frame / total
        image = Image.new("RGB", (900, 600), (16, 18, 22))
        d = ImageDraw.Draw(image)
        x = int(120 + 660 * (0.5 - 0.5 * math.cos(2 * math.pi * t)))
        y = int(300 + 120 * math.sin(4 * math.pi * t))
        d.ellipse((x - 80, y - 80, x + 80, y + 80), fill=ORANGE)
        d.text((48, 40), "GIF", font=font(FONT_LATIN, 54), fill=(240, 238, 233))
        image.save(frames_dir / f"{frame:03d}.png")
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-framerate", "12", "-i", str(frames_dir / "%03d.png"),
        "-vf", "split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", "-loop", "0",
        str(OUT / "i-anim.gif"),
    ])
    shutil.rmtree(frames_dir, ignore_errors=True)
    run([
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(OUT / "i-anim.gif"),
        "-frames:v", "1", "-q:v", "2", str(OUT / "i-anim-frame.png"),
    ])


# ---------------------------------------------------------------- documents

def office_to_pdf(source: Path) -> Path:
    run([
        SOFFICE, "--headless", "--norestore", "--invisible", "--nodefault",
        f"-env:UserInstallation=file:///{(TMP / 'lo-profile').as_posix()}",
        "--convert-to", "pdf", "--outdir", str(OUT), str(source),
    ])
    return OUT / f"{source.stem}.pdf"


def render_first_page(pdf: Path, target: Path) -> None:
    import pymupdf

    document = pymupdf.open(pdf)
    page = document[0]
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
    pix.save(target)
    document.close()


def build_documents() -> None:
    from docx import Document
    from docx.shared import Pt, RGBColor
    from openpyxl import Workbook

    # Word
    word = Document()
    heading = word.add_paragraph()
    run_ = heading.add_run("Word → PDF")
    run_.font.size = Pt(24)
    run_.font.bold = True
    run_.font.color.rgb = RGBColor(0x1F, 0x23, 0x29)
    word.add_paragraph("定稿文件锁住版式，谁打开都一样。")
    for line in ["字号、行距、分页按本机 LibreOffice 排版", "表格与页眉页脚一并保留", "导出后不再依赖字体是否安装"]:
        word.add_paragraph(line, style="List Bullet")
    table = word.add_table(rows=2, cols=3)
    table.style = "Table Grid"
    for cell, value in zip(table.rows[0].cells, ("项目", "页数", "格式")):
        cell.text = value
    for cell, value in zip(table.rows[1].cells, ("方案", "3", "PDF")):
        cell.text = value
    word.save(OUT / "d-word.docx")

    # PowerPoint
    from pptx import Presentation
    from pptx.dml.color import RGBColor as PptxColor
    from pptx.util import Inches, Pt as PptxPt

    deck = Presentation()
    deck.slide_width = Inches(13.333)
    deck.slide_height = Inches(7.5)
    blank = deck.slide_layouts[6]
    slides = [
        ("PPT → PDF", "发给别人看，不担心字体缺、动画乱。"),
        ("每页一页", "12 页幻灯片 → 12 页 PDF"),
        ("备注不带", "演讲备注不会过去"),
    ]
    for title, body in slides:
        slide = deck.slides.add_slide(blank)
        fill = slide.background.fill
        fill.solid()
        fill.fore_color.rgb = PptxColor(0xF5, 0xF6, 0xF7)
        bar = slide.shapes.add_shape(1, 0, 0, Inches(0.5), deck.slide_height)
        bar.fill.solid()
        bar.fill.fore_color.rgb = PptxColor(0x16, 0x77, 0xFF)
        bar.line.fill.background()
        box = slide.shapes.add_textbox(Inches(1.1), Inches(1.4), Inches(11), Inches(1.4))
        run_ = box.text_frame.paragraphs[0].add_run()
        run_.text = title
        run_.font.size = PptxPt(52)
        run_.font.bold = True
        run_.font.name = "Microsoft YaHei"
        run_.font.color.rgb = PptxColor(0x1F, 0x23, 0x29)
        body_box = slide.shapes.add_textbox(Inches(1.1), Inches(3.2), Inches(11), Inches(1.2))
        body_run = body_box.text_frame.paragraphs[0].add_run()
        body_run.text = body
        body_run.font.size = PptxPt(24)
        body_run.font.name = "Microsoft YaHei"
        body_run.font.color.rgb = PptxColor(0x64, 0x6A, 0x73)
    deck.save(OUT / "d-deck.pptx")

    # Excel
    book = Workbook()
    sheet = book.active
    sheet.title = "导出"
    rows = [
        ("类别", "输入", "输出", "页数"),
        ("音频", "MP3 / WAV / FLAC", "MP3 / FLAC / WAV", "—"),
        ("视频", "MP4 / MOV / MKV", "MP4 / WebM / GIF", "—"),
        ("文档", "DOCX / PPTX / XLSX", "PDF / PPTX / 合并", "1"),
    ]
    for row in rows:
        sheet.append(row)
    from openpyxl.styles import Font as XlFont, PatternFill

    for cell in sheet[1]:
        cell.font = XlFont(bold=True, color="F5F6F7")
        cell.fill = PatternFill("solid", fgColor="1F2329")
    sheet.sheet_view.showGridLines = False
    book.save(OUT / "d-sheet.xlsx")

    # outline deck (same generator family as the app's "outline → pptx")
    outline_deck = Presentation()
    outline_deck.slide_width = Inches(13.333)
    outline_deck.slide_height = Inches(7.5)
    slide = outline_deck.slides.add_slide(outline_deck.slide_layouts[6])
    box = slide.shapes.add_textbox(Inches(1), Inches(1.4), Inches(11), Inches(1.4))
    run_ = box.text_frame.paragraphs[0].add_run()
    run_.text = "大纲 → PPT"
    run_.font.size = PptxPt(54)
    run_.font.bold = True
    run_.font.name = "Microsoft YaHei"
    run_.font.color.rgb = PptxColor(0x1F, 0x23, 0x29)
    body = slide.shapes.add_textbox(Inches(1), Inches(3.2), Inches(11), Inches(2))
    for i, line in enumerate(["一份 Markdown 提纲", "按 # 分页，- 变要点", "生成后还能继续改"]):
        paragraph = body.text_frame.paragraphs[0] if i == 0 else body.text_frame.add_paragraph()
        r = paragraph.add_run()
        r.text = "· " + line
        r.font.size = PptxPt(22)
        r.font.name = "Microsoft YaHei"
        r.font.color.rgb = PptxColor(0x64, 0x6A, 0x73)
    outline_deck.save(OUT / "d-outline.pptx")

    for name in ("d-word", "d-deck", "d-sheet", "d-outline"):
        pdf = office_to_pdf(OUT / f"{name}.docx" if name == "d-word" else OUT / f"{name}.pptx" if name != "d-sheet" else OUT / f"{name}.xlsx")
        render_first_page(pdf, OUT / f"{name}.png")

    # merged stacks for the two merge recipes
    import pymupdf

    merged = pymupdf.open()
    for name in ("d-word.pdf", "d-sheet.pdf", "d-deck.pdf"):
        source = pymupdf.open(OUT / name)
        merged.insert_pdf(source)
        source.close()
    merged.save(OUT / "d-merge.pdf")
    merged.close()
    render_first_page(OUT / "d-merge.pdf", OUT / "d-merge.png")

    # images → one PDF page
    images_pdf = pymupdf.open()
    page = images_pdf.new_page(width=595, height=842)
    for index, path in enumerate(("i-photo.jpg", "i-big.jpg", "i-ui.png")):
        rect = pymupdf.Rect(40, 40 + index * 260, 555, 280 + index * 260)
        page.insert_image(rect, filename=str(OUT / path))
    images_pdf.save(OUT / "d-images.pdf")
    images_pdf.close()
    render_first_page(OUT / "d-images.pdf", OUT / "d-images.png")


def build_icon() -> None:
    build_dir = ROOT / "build"
    build_dir.mkdir(exist_ok=True)
    size = 512
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((16, 16, size - 16, size - 16), radius=96, fill=BLUE + (255,))
    ink = (255, 255, 255, 255)
    draw.rounded_rectangle((112, 168, 340, 238), radius=12, fill=ink)
    draw.polygon([(340, 140), (340, 266), (430, 203)], fill=ink)
    draw.rounded_rectangle((172, 274, 400, 344), radius=12, fill=ink)
    draw.polygon([(172, 246), (172, 372), (82, 309)], fill=ink)
    draw.rectangle((100, 250, 420, 262), fill=BLUE + (255,))
    image.save(build_dir / "icon.png", "PNG")
    image.save(build_dir / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def write_manifest() -> None:
    import json

    manifest = {}
    for entry in sorted(OUT.iterdir()):
        if entry.is_file():
            manifest[entry.name] = {"size": entry.stat().st_size}
    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    (ROOT / "src" / "data" / "samples.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    import sys

    OUT.mkdir(parents=True, exist_ok=True)
    TMP.mkdir(parents=True, exist_ok=True)
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    if only in (None, "video"):
        print("videos…", flush=True)
        build_videos()
    if only in (None, "audio"):
        print("audio…", flush=True)
        build_audio()
    if only in (None, "images"):
        print("images…", flush=True)
        build_images()
    if only in (None, "documents"):
        print("documents…", flush=True)
        build_documents()
    if only in (None, "icon"):
        print("icon…", flush=True)
        build_icon()
    write_manifest()
    print("done:", OUT)


if __name__ == "__main__":
    main()
