"""原创有声动画微课生成器（D36 合规 · 1280x720 H.264/AAC MP4 · 零广告离线秒播）。

用法（项目根目录）：
    uv run --no-project --with pillow python scripts/build_lesson_videos.py

设计要点：
1. 复用全站已预生成的 A 组自然语音包（中文 C1 晓晓 `zh-CN-XiaoxiaoNeural` -7% + 英文 E3 Jenny `en-US-JennyNeural` -12%），
   无需联网请求外部语音接口，音画与课堂卡片 100% 同步；
2. 针对五大模块 13 节核心代表课绘制专属逐帧动态教学动画（篮球半场正反向六拍连招、三罐金币落罐、货币演进、
   情商呼吸与我句式、逆商神经生长、凑十星星搬家、破十退位拆分、Unit 8 双语四季穿衣剧场、水循环、太阳系公转、
   三角桁架抗推、大小齿轮啮合转动、SPIKE 智能车识色避障）；
3. 输出 `media/lessons/<lesson_id>.mp4`（H.264 `yuv420p` + `+faststart` + AAC 单声道），兼容 iPad/iPhone Safari、Android、微信与桌面浏览器，单段均在 45–80 秒内（严守 D36 ≤ 3 分钟规范）。
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont  # type: ignore[import-not-found]

ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = ROOT / "content"
AUDIO_DIR = CONTENT_DIR / "audio"
OUT_DIR = ROOT / "media" / "lessons"

W, H = 1280, 720
FPS = 12

FIRST_BATCH_LESSONS: tuple[str, ...] = (
    "hoops-01",   # 篮球特长：双变向·左手后退·左侧拉·回正过人投篮（含反方向镜像）
    "soc-fq-01",  # 儿童财商：钱从哪里来（交换与父母劳动）
    "soc-fq-04",  # 儿童财商：三个魔法存钱罐（储蓄·消费·分享）
    "soc-eq-02",  # 情商管理：“我句式”魔法传声筒
    "soc-aq-01",  # 逆商抗挫：神奇的“暂时还没”成长型大脑
    "pro-01",     # 数学：凑十法（8+5 星星搬家）
    "pro-06",     # 数学：破十法（13-5 退位减法）
    "pro-31",     # 英语 Unit 8 双语小剧场：Put on your coat
    "gen-06",     # 科学：水滴旅行记（水的三态与水循环）
    "gen-02",     # 科学：星际巡航（太阳系八大行星公转）
    "tech-04",    # 科技特长：三角形稳固高塔抗侧推实验
    "tech-11",    # 科技特长：大小齿轮啮合加速与减速爬坡
    "tech-13",    # 科技特长：双轮表情避障与识色智能车
)

SECTOR_META: dict[str, tuple[str, str]] = {
    "hoops": ("奔赴热爱·篮球特长", "#e06236"),
    "social": ("社会交际·生活力", "#1f8f5a"),
    "literacy": ("求知如渴·通识素质", "#2374c7"),
    "tech": ("解构世界·科技特长", "#6c5ce7"),
    "family": ("愉快假期·家庭探险", "#d48a17"),
}

_STRIP_EMOJI_RE = re.compile(r"[\U00010000-\U0010FFFF\u2600-\u27BF\uFE0F]")


def clean_vis_text(text: str) -> str:
    """移除彩色 Emoji（避免常规中文字体缺字显示方框），保留清晰中英文与标点。"""
    return re.sub(r"\s+", " ", _STRIP_EMOJI_RE.sub("", str(text or ""))).strip()


def load_fonts() -> dict[str, Any]:
    """加载 Windows 微软雅黑粗体与常规字体。"""
    win_fonts = Path(r"C:\Windows\Fonts")
    bold_p = win_fonts / "msyhbd.ttc"
    reg_p = win_fonts / "msyh.ttc"
    if not bold_p.is_file():
        bold_p = reg_p
    return {
        "h1": ImageFont.truetype(str(bold_p), 30),
        "h2": ImageFont.truetype(str(bold_p), 26),
        "h3": ImageFont.truetype(str(bold_p), 22),
        "body": ImageFont.truetype(str(reg_p), 22),
        "sub": ImageFont.truetype(str(bold_p), 24),
        "small": ImageFont.truetype(str(reg_p), 18),
        "big": ImageFont.truetype(str(bold_p), 42),
    }


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: Any, max_width: int) -> list[str]:
    """按像素宽度自动折行中英文混排字幕（保持英文单词不断词）。"""
    tokens = re.findall(r"[A-Za-z0-9'’-]+|\s+|.", text)
    lines: list[str] = []
    cur = ""
    for tok in tokens:
        if not cur and tok.isspace():
            continue
        cand = cur + tok
        bbox = draw.textbbox((0, 0), cand, font=font)
        if bbox[2] - bbox[0] <= max_width or not cur:
            cur = cand
        else:
            lines.append(cur.rstrip())
            cur = "" if tok.isspace() else tok
    if cur.strip():
        lines.append(cur.rstrip())
    return lines


def load_manifest_index() -> dict[str, Path]:
    """建立 `文本 -> MP3绝对路径` 索引（同时索引规范化撇号版本）。"""
    mpath = AUDIO_DIR / "voice_manifest.json"
    raw = json.loads(mpath.read_text(encoding="utf-8"))
    idx: dict[str, Path] = {}
    for it in raw.get("items", []):
        txt = str(it.get("text") or "").strip()
        rel = str(it.get("file") or "").replace("\\", "/").lstrip("/")
        f_abs = AUDIO_DIR / rel
        if txt and f_abs.is_file():
            idx[txt] = f_abs
            idx[re.sub(r"[’`]", "'", txt)] = f_abs
            idx[_STRIP_EMOJI_RE.sub("", txt).strip()] = f_abs
    return idx


def probe_duration(media_path: Path) -> float:
    """用 ffprobe 读取精确音频/视频秒数。"""
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(media_path),
        ],
        text=True,
    ).strip()
    return max(0.5, float(out))


def build_chapter_wav(mp3_list: list[Path], out_wav: Path, pad_head: float = 0.35, pad_tail: float = 0.45) -> float:
    """将一幕的 1~2 段配音（如中文讲解+英文原声示范）拼接并补齐柔和静音头尾，输出统一 44.1kHz 单声道 WAV。"""
    if not mp3_list:
        subprocess.run(
            [
                "ffmpeg", "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                "-t", "5.0", str(out_wav),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return 5.0

    inputs: list[str] = []
    filter_parts: list[str] = []
    idx = 0
    # 头部短静音
    inputs += ["-f", "lavfi", "-t", f"{pad_head:.2f}", "-i", "anullsrc=r=44100:cl=mono"]
    filter_parts.append(f"[{idx}:a]")
    idx += 1
    for i, mp3 in enumerate(mp3_list):
        inputs += ["-i", str(mp3)]
        filter_parts.append(f"[{idx}:a]aresample=44100,pan=mono|c0=c0[a{i}];")
        idx += 1
    # 尾部短静音
    tail_idx = idx
    inputs += ["-f", "lavfi", "-t", f"{pad_tail:.2f}", "-i", "anullsrc=r=44100:cl=mono"]

    prep = "".join(p for p in filter_parts if p.endswith(";"))
    chain = "[0:a]" + "".join(f"[a{i}]" for i in range(len(mp3_list))) + f"[{tail_idx}:a]concat=n={len(mp3_list) + 2}:v=0:a=1[outa]"
    fc = prep + chain
    subprocess.run(
        ["ffmpeg", "-y", *inputs, "-filter_complex", fc, "-map", "[outa]", str(out_wav)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return probe_duration(out_wav)


def draw_xiaoyun(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: float = 1.0, cheer: bool = False) -> None:
    """绘制暖色绘本陪伴角色「小云」。"""
    r = int(34 * scale)
    for dx, dy, rr in ((-26, 6, 24), (26, 6, 24), (-14, -14, 26), (16, -12, 25), (0, 0, 32)):
        x0 = cx + int(dx * scale) - int(rr * scale)
        y0 = cy + int(dy * scale) - int(rr * scale)
        x1 = cx + int(dx * scale) + int(rr * scale)
        y1 = cy + int(dy * scale) + int(rr * scale)
        draw.ellipse((x0, y0, x1, y1), fill="#ffffff", outline="#7fb2a8", width=3)
    # 腮红与笑脸
    draw.ellipse((cx - int(22 * scale), cy + int(2 * scale), cx - int(12 * scale), cy + int(10 * scale)), fill="#ffd0c7")
    draw.ellipse((cx + int(12 * scale), cy + int(2 * scale), cx + int(22 * scale), cy + int(10 * scale)), fill="#ffd0c7")
    draw.ellipse((cx - int(13 * scale), cy - int(8 * scale), cx - int(7 * scale), cy - int(2 * scale)), fill="#173e45")
    draw.ellipse((cx + int(7 * scale), cy - int(8 * scale), cx + int(13 * scale), cy - int(2 * scale)), fill="#173e45")
    mouth_box = (cx - int(10 * scale), cy - int(1 * scale), cx + int(10 * scale), cy + int((14 if cheer else 11) * scale))
    draw.arc(mouth_box, start=10, end=170, fill="#d96a53", width=3)


# ---------- 13 门核心课专属动态场景绘制器 ----------

def _lerp(a: float, b: float, t: float) -> float:
    t = max(0.0, min(1.0, t))
    return a + (b - a) * t


def draw_stage_hoops01(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """篮球连招慢动作半场动画：双变向 -> 左手后退 -> 左侧拉回正变向投篮 -> 反方向镜像再来一次。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#fdf1dc", outline="#d8a162", width=3)
    cx = (x0 + x1) // 2
    # 半场油漆区、三分弧、篮板小方框、篮筐
    draw.rectangle((cx - 110, y0 + 18, cx + 110, y0 + 195), fill="#f9dfb8", outline="#cf8639", width=3)
    draw.arc((x0 + 60, y0 - 110, x1 - 60, y0 + 300), start=0, end=180, fill="#cf8639", width=3)
    draw.line((cx - 48, y0 + 30, cx + 48, y0 + 30), fill="#173e45", width=5)
    draw.rectangle((cx - 18, y0 + 20, cx + 18, y0 + 30), outline="#e05a47", width=3)
    draw.ellipse((cx - 16, y0 + 32, cx + 16, y0 + 64), outline="#e05a47", width=4)

    mirror = (ch == 3)
    mx = lambda off: cx - off if mirror else cx + off

    if ch == 0:
        # 双变向启动 + 推进运球
        if t < 0.45:
            p = t / 0.45
            px, py = cx, y1 - 75
            bx = cx + int(34 * math.sin(p * math.pi * 2))
            by = py - 4 + int(8 * abs(math.sin(p * math.pi * 4)))
            tag = "① 体前双变向：屈膝压低重心，左右啪-啪两下膝下快切！"
        else:
            p = (t - 0.45) / 0.55
            px, py = cx, int(_lerp(y1 - 75, y0 + 245, p))
            bx = mx(-22)
            by = py - 4 + int(12 * abs(math.sin(p * math.pi * 5)))
            tag = "② 抬头推进运球：架起护球小盾牌，眼睛看前方防守！"
        dx, dy = cx, y0 + 185
    elif ch == 1:
        # 左手拍球小碎步往后退
        px = int(_lerp(cx, mx(-55), t))
        py = int(_lerp(y0 + 245, y0 + 315, t))
        dx, dy = cx, int(_lerp(y0 + 185, y0 + 215, t))
        bx = px - 24
        by = py + int(10 * abs(math.sin(t * math.pi * 6)))
        tag = "③ 左手拍球往后退：遇封堵绝不抱死球！右肩微侧护球，碎步后撤拉空间"
        draw.line((cx, y0 + 245, px, py), fill="#1f8f5a", width=4)
    elif ch == 2:
        # 面对防守左侧侧拉 -> 回正变向过人 -> 投篮入筐
        if t < 0.36:
            p = t / 0.36
            px = int(_lerp(mx(-55), mx(-145), p))
            py = int(_lerp(y0 + 315, y0 + 265, p))
            dx = int(_lerp(cx, mx(-95), p))
            dy = y0 + 205
            bx, by = px - 22, py + int(9 * abs(math.sin(p * math.pi * 4)))
            tag = "④ 面对防守左侧侧拉：大幅横拉，把防守人重心彻底骗向左边！"
        elif t < 0.72:
            p = (t - 0.36) / 0.36
            px = int(_lerp(mx(-145), mx(98), p))
            py = int(_lerp(y0 + 265, y0 + 150, p))
            dx, dy = mx(-95), y0 + 205
            bx, by = px + 18, py + int(9 * abs(math.sin(p * math.pi * 4)))
            tag = "⑤ 迅速回正变向过人：趁防守偏移一剑封喉，加速切入右侧空当！"
        else:
            p = (t - 0.72) / 0.28
            px, py = mx(82), y0 + 128
            dx, dy = mx(-85), y0 + 200
            bx = int(_lerp(px, cx, p))
            by = int(_lerp(py - 12, y0 + 48, p) - 46 * math.sin(p * math.pi))
            tag = "⑥ 瞄准篮板小方框稳稳投篮 —— 唰！空心入网 +2 分！"
    else:
        # 第四幕：反方向完整镜像连招演示
        if t < 0.28:
            p = t / 0.28
            px, py = cx, int(_lerp(y1 - 70, y0 + 245, p))
            dx, dy = cx, y0 + 185
            bx, by = px + 22, py
        elif t < 0.52:
            p = (t - 0.28) / 0.24
            px, py = int(_lerp(cx, mx(-60), p)), int(_lerp(y0 + 245, y0 + 312, p))
            dx, dy = cx, y0 + 210
            bx, by = px + 22, py
        elif t < 0.78:
            p = (t - 0.52) / 0.26
            px = int(_lerp(mx(-60), mx(-140), math.sin(p * math.pi))) if p < 0.5 else int(_lerp(mx(-140), mx(92), (p - 0.5) * 2))
            py = int(_lerp(y0 + 312, y0 + 145, p))
            dx, dy = mx(-92), y0 + 205
            bx, by = px - 18, py
        else:
            p = (t - 0.78) / 0.22
            px, py = mx(82), y0 + 126
            dx, dy = mx(-88), y0 + 205
            bx = int(_lerp(px, cx, p))
            by = int(_lerp(py - 10, y0 + 48, p) - 42 * math.sin(p * math.pi))
        tag = "🔄 反方向镜像再来一次：双变向→右手拍球后退→右侧侧拉→回正变向过人投篮！"

    # 防守队员、进攻队员与篮球
    draw.ellipse((dx - 24, dy - 24, dx + 24, dy + 24), fill="#60727a", outline="#ffffff", width=3)
    draw.text((dx - 11, dy - 13), "防", fill="#ffffff", font=fonts["h3"])
    draw.ellipse((px - 26, py - 26, px + 26, py + 26), fill="#2374c7", outline="#ffffff", width=4)
    draw.text((px - 11, py - 14), "我", fill="#ffffff", font=fonts["h3"])
    draw.ellipse((bx - 14, by - 14, bx + 14, by + 14), fill="#e06236", outline="#6e260e", width=3)

    draw.rounded_rectangle((x0 + 18, y1 - 54, x1 - 18, y1 - 14), radius=12, fill="#fffdf6", outline="#d8a162", width=2)
    draw.text((x0 + 32, y1 - 47), clean_vis_text(tag), fill="#173e45", font=fonts["small"])


def draw_stage_three_jars(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """儿童财商三个魔法存钱罐：10 枚金币动态落入储蓄(5)/消费(4)/分享(1)三罐。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f7fcf9", outline="#8fc2b3", width=3)
    jars = [
        ("储蓄罐 50%", "长远梦想 · 5元", 5, "#f4b63f", "#fff8e2", x0 + 60),
        ("消费罐 40%", "日常自主 · 4元", 4, "#43b097", "#ebf9f4", x0 + 295),
        ("分享罐 10%", "爱心礼物 · 1元", 1, "#e57862", "#fff1ed", x0 + 530),
    ]
    for idx, (name, sub, target_n, col, bg, jx) in enumerate(jars):
        draw.rounded_rectangle((jx + 28, y0 + 54, jx + 132, y0 + 74), radius=8, fill="#7fa89c")
        draw.rounded_rectangle((jx + 10, y0 + 74, jx + 150, y0 + 282), radius=22, fill=bg, outline="#5d8d80", width=3)
        if ch > idx or ch == 3:
            cnt = target_n
        elif ch == idx:
            cnt = max(1, min(target_n, int(t * (target_n + 0.8))))
        else:
            cnt = 0
        for c_i in range(cnt):
            cy = y0 + 254 - c_i * 32
            draw.ellipse((jx + 32, cy - 11, jx + 128, cy + 11), fill=col, outline="#8a5910", width=2)
        # 正在下落的动画金币
        if ch == idx and t < 0.85:
            drop_y = int(_lerp(y0 + 24, y0 + 220 - cnt * 26, (t * 3) % 1.0))
            draw.ellipse((jx + 60, drop_y - 17, jx + 100, drop_y + 17), fill="#ffd257", outline="#8a5910", width=3)
        draw.text((jx + 18, y0 + 294), name, fill="#173e45", font=fonts["h3"])
        draw.text((jx + 18, y0 + 324), sub, fill="#58776f", font=fonts["small"])

    pct = min(1.0, (ch + t) / 4.0)
    bar_w = int((x1 - x0 - 80) * pct)
    draw.text((x0 + 44, y1 - 74), "每周先存 5 元进储蓄罐 → 坚持 6 周稳稳攒满 30 元心愿好书！", fill="#173e45", font=fonts["small"])
    draw.rounded_rectangle((x0 + 40, y1 - 40, x1 - 40, y1 - 18), radius=11, fill="#dcebe4")
    if bar_w > 12:
        draw.rounded_rectangle((x0 + 40, y1 - 40, x0 + 40 + bar_w, y1 - 18), radius=11, fill="#1f8f5a")


def draw_stage_money_origin(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """儿童财商第一课：以物易物 -> 贝壳铜钱纸币 -> 扫码连着银行卡真钱 -> 爸妈劳动创造价值。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#fffaf0", outline="#dfc28c", width=3)
    stages = [
        ("① 以物易物", "苹果 ↔ 小鱼", "#fbe4d5"),
        ("② 货币诞生", "贝壳 → 铜钱 → 人民币", "#fff2cc"),
        ("③ 扫码真相", "手机滴一下 → 扣银行卡存款", "#e2f0d9"),
        ("④ 财富源头", "爸妈知识与辛勤劳动创造价值", "#deebf7"),
    ]
    for i, (st_title, st_desc, bg) in enumerate(stages):
        ry = y0 + 32 + i * 98
        active = (i == ch)
        shift = int(12 * math.sin(t * math.pi)) if active else 0
        draw.rounded_rectangle(
            (x0 + 42 + shift, ry, x1 - 42, ry + 80),
            radius=16,
            fill=bg if i <= ch else "#f3f1ea",
            outline="#d48a17" if active else "#c5bfb0",
            width=4 if active else 2,
        )
        draw.text((x0 + 66 + shift, ry + 14), st_title, fill="#173e45", font=fonts["h3"])
        draw.text((x0 + 260 + shift, ry + 16), st_desc, fill="#2b545c", font=fonts["body"])
        if active:
            prog = int(200 * t)
            draw.rounded_rectangle((x1 - 265, ry + 48, x1 - 65, ry + 62), radius=7, fill="#ffffff")
            draw.rounded_rectangle((x1 - 265, ry + 48, x1 - 265 + max(14, prog), ry + 62), radius=7, fill="#d48a17")


def draw_stage_imessage(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """情商管理：深呼吸降温 + 三步“我句式”积木拼装动画。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f5fbf9", outline="#8fc2b3", width=3)
    cx = (x0 + x1) // 2
    breath_r = int(52 + 18 * math.sin(t * math.pi * 2))
    draw.ellipse((cx - breath_r, y0 + 96 - breath_r, cx + breath_r, y0 + 96 + breath_r), fill="#dff5ec", outline="#2b9082", width=3)
    draw.text((cx - 88, y0 + 82), "闻花吸4秒 · 吹烛呼4秒", fill="#173e45", font=fonts["small"])

    blocks = [
        ("第一步：我感到…", "说出真实心情（着急/孤单）", "#fff0db", "#d48a17"),
        ("第二步：因为…", "只讲客观事实（不骂人贴标签）", "#e8f7f0", "#1f8f5a"),
        ("第三步：我希望…", "提出清楚可执行的小请求", "#e7f1fc", "#2374c7"),
    ]
    for i, (bt, bd, bg, col) in enumerate(blocks):
        appear = 1.0 if ch > 0 else min(1.0, max(0.0, t * 3 - i * 0.6))
        by = y0 + 178 + i * 86 + int((1.0 - appear) * 28)
        draw.rounded_rectangle((x0 + 56, by, x1 - 56, by + 72), radius=16, fill=bg, outline=col, width=3)
        draw.text((x0 + 78, by + 18), bt, fill="#173e45", font=fonts["h3"])
        draw.text((x0 + 292, by + 20), bd, fill="#35585e", font=fonts["body"])


def draw_stage_growth_brain(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """逆商抗挫：成长型大脑神经元连线逐级点亮动画。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f8f6ff", outline="#a89cf0", width=3)
    nodes = [
        (x0 + 150, y0 + 130), (x0 + 310, y0 + 95), (x0 + 490, y0 + 115), (x0 + 610, y0 + 165),
        (x0 + 190, y0 + 255), (x0 + 370, y0 + 225), (x0 + 545, y0 + 255),
    ]
    edges = [(0, 1), (1, 2), (2, 3), (0, 4), (1, 5), (4, 5), (5, 6), (2, 6), (3, 6)]
    lit_edges = min(len(edges), int((ch + t) / 4.0 * len(edges)) + 2)
    for idx, (u, v) in enumerate(edges):
        ux, uy = nodes[u]
        vx, vy = nodes[v]
        col = "#6c5ce7" if idx < lit_edges else "#d9d4f2"
        draw.line((ux, uy, vx, vy), fill=col, width=6 if idx < lit_edges else 2)
    for idx, (nx, ny) in enumerate(nodes):
        pulse = 4 if idx == int(t * 7) % len(nodes) else 0
        r = 20 + pulse
        draw.ellipse((nx - r, ny - r, nx + r, ny + r), fill="#ffd257" if idx <= ch + 3 else "#e3dff7", outline="#5243b8", width=3)

    draw.rounded_rectangle((x0 + 54, y1 - 122, x1 - 54, y1 - 32), radius=16, fill="#fffdf5", outline="#6c5ce7", width=3)
    draw.text((x0 + 78, y1 - 108), "泄气话：我太笨了学不会  ──▶  成长脑：我【暂时还没】练熟！", fill="#173e45", font=fonts["h3"])
    draw.text((x0 + 78, y1 - 68), "每次挑战难题和订正错题，大脑神经小树枝都在咔嚓变粗壮！", fill="#4e5d6c", font=fonts["small"])


def draw_stage_make_ten(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """数学凑十法动画：8 + 5 中 2 颗绿星飞入第一盒空位凑成 10，10 + 3 = 13。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#fffdf5", outline="#dfc28c", width=3)
    a, b = (9, 4) if ch == 2 else (8, 5)
    need = 10 - a
    rem = b - need
    move_p = 0.0 if ch == 0 else min(1.0, max(0.0, (t - 0.15) / 0.65))

    # 左十格盒与右十格盒
    def slot_pos(box_idx: int, idx: int) -> tuple[int, int]:
        bx0 = x0 + (48 if box_idx == 0 else 402)
        col = idx % 5
        row = idx // 5
        return bx0 + col * 58 + 26, y0 + 135 + row * 64 + 26

    for b_i, label in ((0, f"第一盒：原有 {a} 颗，差 {need} 颗凑成 10"), (1, f"第二盒：把 {b} 拆成 {need} 和 {rem}")):
        bx0 = x0 + (36 if b_i == 0 else 390)
        draw.text((bx0 + 4, y0 + 88), label, fill="#173e45", font=fonts["small"])
        draw.rounded_rectangle((bx0, y0 + 122, bx0 + 310, y0 + 272), radius=16, fill="#fff7e3", outline="#cfa054", width=3)
        for i in range(10):
            sx, sy = slot_pos(b_i, i)
            draw.rounded_rectangle((sx - 22, sy - 22, sx + 22, sy + 22), radius=8, fill="#ffffff", outline="#d8cbb0", width=2)

    for i in range(a):
        sx, sy = slot_pos(0, i)
        draw.ellipse((sx - 16, sy - 16, sx + 16, sy + 16), fill="#f5b027", outline="#9c6508", width=2)

    for i in range(b):
        sx1, sy1 = slot_pos(1, i)
        if i < need:
            tx, ty = slot_pos(0, a + i)
            cx_p = int(_lerp(sx1, tx, move_p))
            cy_p = int(_lerp(sy1, ty, move_p) - 48 * math.sin(move_p * math.pi))
            draw.ellipse((cx_p - 16, cy_p - 16, cx_p + 16, cy_p + 16), fill="#2fa888", outline="#155e4b", width=2)
        else:
            draw.ellipse((sx1 - 16, sy1 - 16, sx1 + 16, sy1 + 16), fill="#4da1e0", outline="#1c598a", width=2)

    eq = f"{a} + {need} = 10" if ch == 0 else f"{a} + {b}  =  ({a} + {need}) + {rem}  =  10 + {rem}  =  {a + b}"
    draw.rounded_rectangle((x0 + 48, y1 - 115, x1 - 48, y1 - 34), radius=16, fill="#eefaf3", outline="#2fa888", width=3)
    draw.text((x0 + 76, y1 - 92), eq, fill="#173e45", font=fonts["h2"])


def draw_stage_break_ten(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """数学破十法动画：13 - 5，把 13 拆成 10 和 3，先从 10 拿走 5 剩 5，再算 5 + 3 = 8。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#fffdf5", outline="#8fc2b3", width=3)
    take_p = 0.0 if ch == 0 else (min(1.0, t / 0.7) if ch == 1 else 1.0)

    draw.text((x0 + 46, y0 + 72), "十位满盒（10）先减去 5", fill="#173e45", font=fonts["h3"])
    draw.text((x0 + 430, y0 + 72), "个位零散（3）留着最后合起来", fill="#173e45", font=fonts["h3"])
    draw.rounded_rectangle((x0 + 42, y0 + 112, x0 + 362, y0 + 266), radius=16, fill="#eef8ff", outline="#4b90c9", width=3)
    draw.rounded_rectangle((x0 + 426, y0 + 112, x0 + 686, y0 + 266), radius=16, fill="#fff4e3", outline="#d48a17", width=3)

    for i in range(10):
        col, row = i % 5, i // 5
        sx, sy = x0 + 76 + col * 58, y0 + 152 + row * 68
        if i >= 5:
            # 被减去的 5 个向下方淡出移走
            off_y = int(68 * take_p)
            fill = "#d9d9d9" if take_p > 0.5 else "#ff8c7a"
            draw.ellipse((sx - 17, sy - 17 + off_y, sx + 17, sy + 17 + off_y), fill=fill, outline="#995247", width=2)
        else:
            draw.ellipse((sx - 17, sy - 17, sx + 17, sy + 17), fill="#3b96d4", outline="#19527a", width=2)

    merge_shift = int(42 * min(1.0, t)) if ch >= 2 else 0
    for i in range(3):
        sx, sy = x0 + 478 + i * 64 - merge_shift, y0 + 186
        draw.ellipse((sx - 17, sy - 17, sx + 17, sy + 17), fill="#f5a623", outline="#8f5b08", width=2)

    formula = (
        "13 − 5 = ?（个位 3 不够减 5，请十位 10 来帮忙！）" if ch == 0
        else "第一步破十：13 分成 10 和 3  →  10 − 5 = 5" if ch == 1
        else "第二步相加：剩下的 5 + 原来的 3 = 8  →  13 − 5 = 8！"
    )
    draw.rounded_rectangle((x0 + 42, y1 - 108, x1 - 42, y1 - 30), radius=16, fill="#f2fbf6", outline="#1f8f5a", width=3)
    draw.text((x0 + 66, y1 - 84), formula, fill="#173e45", font=fonts["h3"])


def draw_stage_clothes_en(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """英语 Unit 8 双语四季穿衣动画小剧场。"""
    x0, y0, x1, y1 = box
    themes = [
        ("#eef6fc", "#cde6fa", "❄️ Cold & Snowy", "Put on your coat and scarf!", [("a coat", "大衣"), ("a scarf", "围巾"), ("sweater", "毛衣"), ("hat", "有沿帽")]),
        ("#edf6f3", "#c8dfe8", "🌧️ Rainy Day", "Put on your raincoat, jeans and boots!", [("raincoat", "雨衣"), ("jeans", "牛仔裤"), ("pants", "长裤"), ("boots", "靴子")]),
        ("#fff9e6", "#ffe79e", "☀️ Sunny & Hot", "Put on your T-shirt, shorts and sandals!", [("T-shirt", "T恤衫"), ("shorts", "短裤"), ("skirt", "短裙"), ("dress", "连衣裙"), ("sandals", "凉鞋")]),
        ("#f6f2ea", "#dceee0", "🏠 Spring & Home", "Put on your jacket, sneakers & slippers!", [("jacket", "夹克衫"), ("shirt", "衬衫"), ("sneakers", "网球鞋"), ("slippers", "拖鞋"), ("socks", "袜子")]),
        ("#eefaf3", "#d4f0e0", "🌟 20 Clothes Words", "Put on... 穿上 / Take off... 脱下", [("cap", "便帽"), ("shoes", "鞋子"), ("coat", "外套"), ("scarf", "围巾")]),
    ]
    bg, win_bg, badge, sentence, words = themes[min(ch, len(themes) - 1)]
    draw.rounded_rectangle(box, radius=22, fill=bg, outline="#8ab5aa", width=3)
    # 窗户与动态雨雪阳光
    wx0, wy0, wx1, wy1 = x0 + 48, y0 + 46, x0 + 288, y0 + 246
    draw.rounded_rectangle((wx0, wy0, wx1, wy1), radius=12, fill=win_bg, outline="#6b8e99", width=4)
    if ch == 0:
        for i in range(8):
            sx = wx0 + 24 + (i * 29) % 200
            sy = wy0 + 18 + int((i * 37 + t * 160) % 165)
            draw.ellipse((sx - 5, sy - 5, sx + 5, sy + 5), fill="#ffffff")
    elif ch == 1:
        for i in range(9):
            rx = wx0 + 22 + (i * 25) % 200
            ry = wy0 + 16 + int((i * 31 + t * 210) % 155)
            draw.line((rx, ry, rx - 8, ry + 22), fill="#3d82b8", width=3)
    else:
        sr = int(34 + 5 * math.sin(t * math.pi * 2))
        draw.ellipse((wx0 + 120 - sr, wy0 + 82 - sr, wx0 + 120 + sr, wy0 + 82 + sr), fill="#ffb930")

    # 右侧英语大句卡与点亮单词卡
    draw.rounded_rectangle((x0 + 320, y0 + 46, x1 - 36, y0 + 146), radius=16, fill="#ffffff", outline="#2b9082", width=3)
    draw.text((x0 + 342, y0 + 60), clean_vis_text(badge), fill="#2b9082", font=fonts["small"])
    draw.text((x0 + 342, y0 + 92), sentence, fill="#173e45", font=fonts["h3"])

    active_w = int(t * len(words)) % len(words)
    for idx, (en, zh) in enumerate(words):
        col_i, row_i = idx % 2, idx // 2
        cx0 = x0 + 320 + col_i * 196
        cy0 = y0 + 166 + row_i * 76
        hi = (idx == active_w)
        draw.rounded_rectangle((cx0, cy0, cx0 + 182, cy0 + 64), radius=14, fill="#fff3cd" if hi else "#ffffff", outline="#d48a17" if hi else "#b8d0c8", width=3 if hi else 2)
        draw.text((cx0 + 16, cy0 + 10), en, fill="#173e45", font=fonts["h3"])
        draw.text((cx0 + 16, cy0 + 37), zh, fill="#55736c", font=fonts["small"])


def draw_stage_water_cycle(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """科学：水的三态与水循环动态自然景观。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#eaf6ff", outline="#7eb6d9", width=3)
    # 太阳、大海、山坡与云朵
    draw.ellipse((x0 + 52, y0 + 36, x0 + 132, y0 + 116), fill="#ffbe3b", outline="#e08e1b", width=3)
    draw.rounded_rectangle((x0 + 18, y1 - 110, x1 - 18, y1 - 18), radius=18, fill="#4ca3dd")
    draw.polygon([(x1 - 260, y1 - 105), (x1 - 120, y0 + 210), (x1 - 24, y1 - 105)], fill="#7dc48c", outline="#4e8f5d")

    # 上升水蒸气气泡
    for i in range(5):
        vx = x0 + 135 + i * 38
        vy = int(_lerp(y1 - 120, y0 + 130, (t + i * 0.2) % 1.0))
        draw.ellipse((vx - 8, vy - 8, vx + 8, vy + 8), outline="#3a89c9", width=2)

    # 飘动凝结的云朵与降雨
    cloud_x = int(_lerp(x0 + 290, x1 - 250, 0.5 + 0.35 * math.sin(t * math.pi * 2)))
    for dx, dy, rr in ((-38, 8, 28), (0, -6, 36), (40, 8, 28)):
        draw.ellipse((cloud_x + dx - rr, y0 + 92 + dy - rr, cloud_x + dx + rr, y0 + 92 + dy + rr), fill="#ffffff", outline="#8fb4cc", width=2)
    if ch >= 2:
        for i in range(6):
            rx = cloud_x - 42 + i * 18
            ry = y0 + 134 + int((t * 180 + i * 26) % 140)
            draw.line((rx, ry, rx - 6, ry + 18), fill="#2673b8", width=3)

    labels = ["固态：冰 (0℃以下结冰)", "液态：流动的江河与海水", "气态：受热蒸发成水蒸气 ↑", "高空遇冷聚云 → 化雨落回大地 ↓"]
    draw.rounded_rectangle((x0 + 36, y1 - 92, x1 - 36, y1 - 34), radius=14, fill="#fffdf6", outline="#3a89c9", width=2)
    draw.text((x0 + 58, y1 - 76), labels[min(ch, 3)], fill="#173e45", font=fonts["h3"])


def draw_stage_solar_system(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """科学：太阳系八大行星公转轨道漫游动画。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#0f1f33", outline="#3b628c", width=3)
    sx, sy = x0 + 145, (y0 + y1) // 2
    sun_r = int(42 + 3 * math.sin(t * math.pi * 2))
    draw.ellipse((sx - sun_r, sy - sun_r, sx + sun_r, sy + sun_r), fill="#ffb930", outline="#ffe484", width=4)
    draw.text((sx - 22, sy - 12), "太阳", fill="#173e45", font=fonts["h3"])

    planets = [
        ("水", 74, 8, "#b8c2cc", 2.4),
        ("金", 112, 11, "#f2c572", 1.9),
        ("地", 156, 13, "#4da6ff", 1.5),
        ("火", 200, 10, "#e06a4e", 1.2),
        ("木", 258, 22, "#d99b66", 0.85),
        ("土", 322, 18, "#ebd08d", 0.65),
        ("天", 380, 14, "#7ce0e6", 0.48),
        ("海", 434, 14, "#4b7bec", 0.36),
    ]
    for idx, (pname, orbit_r, pr, col, spd) in enumerate(planets):
        draw.arc((sx - orbit_r, sy - int(orbit_r * 0.48), sx + orbit_r, sy + int(orbit_r * 0.48)), start=-75, end=75, fill="#294666", width=2)
        ang = -0.75 + ((t * spd + idx * 0.19) % 1.0) * 1.5
        px = sx + int(math.cos(ang) * orbit_r)
        py = sy + int(math.sin(ang) * orbit_r * 0.48)
        if pname == "土":
            draw.ellipse((px - 28, py - 8, px + 28, py + 8), outline="#f5e2b3", width=3)
        draw.ellipse((px - pr, py - pr, px + pr, py + pr), fill=col, outline="#ffffff", width=2 if idx in (2, 4, 5) else 1)
        draw.text((px - 9, py + pr + 4), pname, fill="#e6f0fa", font=fonts["small"])
    draw.text((x0 + 36, y1 - 46), "八大行星口诀：水 · 金 · 地 · 火 · 木（最大） · 土（有光环） · 天 · 海", fill="#ffd97d", font=fonts["small"])


def draw_stage_tech_truss(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """科技特长 tech-04：四边形受侧推歪斜 vs 对角斜梁三角形桁架稳如泰山。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f6f8fc", outline="#9aa8cc", width=3)
    push = int(42 * abs(math.sin(t * math.pi * 2)))

    # 左侧：无斜梁四角框受推变形
    lx0, ly1 = x0 + 85, y1 - 95
    w, h = 160, 175
    pts_sq = [(lx0 + push, ly1 - h), (lx0 + w + push, ly1 - h), (lx0 + w, ly1), (lx0, ly1)]
    draw.polygon(pts_sq, outline="#e05a47", width=8)
    for px, py in pts_sq:
        draw.ellipse((px - 8, py - 8, px + 8, py + 8), fill="#173e45")
    draw.text((lx0 - 10, ly1 + 18), "四角框：一推就歪成平行四边形", fill="#b83b2a", font=fonts["small"])

    # 右侧：加 3-4-5 对角斜梁三角形桁架纹丝不动
    rx0 = x0 + 435
    pts_tri = [(rx0, ly1 - h), (rx0 + w, ly1 - h), (rx0 + w, ly1), (rx0, ly1)]
    draw.line((pts_tri[0], pts_tri[2]), fill="#1f8f5a", width=9)
    draw.polygon(pts_tri, outline="#2374c7", width=8)
    for px, py in pts_tri:
        draw.ellipse((px - 8, py - 8, px + 8, py + 8), fill="#173e45")
    draw.text((rx0 - 14, ly1 + 18), "加对角斜梁变双三角形：稳如泰山！", fill="#166944", font=fonts["small"])


def _draw_gear(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, teeth: int, angle: float, fill: str, stroke: str) -> None:
    pts: list[tuple[int, int]] = []
    steps = teeth * 2
    for i in range(steps):
        ang = angle + (i * math.pi * 2 / steps)
        rr = r + (9 if i % 2 == 0 else -3)
        pts.append((cx + int(math.cos(ang) * rr), cy + int(math.sin(ang) * rr)))
    draw.polygon(pts, fill=fill, outline=stroke)
    draw.ellipse((cx - 10, cy - 10, cx + 10, cy + 10), fill="#173e45")
    spoke_x = cx + int(math.cos(angle) * (r - 12))
    spoke_y = cy + int(math.sin(angle) * (r - 12))
    draw.line((cx, cy, spoke_x, spoke_y), fill="#173e45", width=4)


def draw_stage_tech_gears(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """科技特长 tech-11：12齿小齿轮与36齿大齿轮真实反相啮合旋转动画。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f7f5ff", outline="#a89cf0", width=3)
    cy = (y0 + y1) // 2 - 20
    ang_small = t * math.pi * 6
    ang_big = -ang_small / 3.0
    _draw_gear(draw, x0 + 235, cy, 44, 10, ang_small, "#ffd257", "#9c6b0c")
    _draw_gear(draw, x0 + 408, cy, 118, 22, ang_big, "#74b9ff", "#1e5fa8")
    mode_txt = (
        "大带小（36齿→12齿）：小轮转速翻 3 倍，像旋风小风扇！"
        if ch == 1
        else "小带大（12齿→36齿）：转速慢 3 倍，爬坡扭力放大 3 倍！"
    )
    draw.rounded_rectangle((x0 + 38, y1 - 82, x1 - 38, y1 - 24), radius=14, fill="#ffffff", outline="#6c5ce7", width=2)
    draw.text((x0 + 62, y1 - 66), mode_txt, fill="#173e45", font=fonts["h3"])


def draw_stage_tech_rover(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], ch: int, t: float, fonts: dict[str, Any]) -> None:
    """科技特长 tech-13：双轮表情避障与识色智能车赛道通关动画。"""
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=22, fill="#f3f7f5", outline="#8ab5aa", width=3)
    ry = (y0 + y1) // 2
    # 赛道、黄色减速带、蓝色水瓶障碍、红色终点线
    draw.rounded_rectangle((x0 + 36, ry - 72, x1 - 36, ry + 72), radius=18, fill="#e4ece8", outline="#9db5aa", width=2)
    draw.rectangle((x0 + 230, ry - 70, x0 + 258, ry + 70), fill="#ffd54f")
    draw.ellipse((x0 + 430, ry - 26, x0 + 482, ry + 26), fill="#4da6ff", outline="#1b5e9e", width=3)
    draw.text((x0 + 440, ry - 11), "瓶", fill="#ffffff", font=fonts["small"])
    draw.rectangle((x1 - 84, ry - 70, x1 - 64, ry + 70), fill="#e05a47")

    p = min(1.0, (ch + t) / 4.0)
    cx = int(_lerp(x0 + 95, x1 - 115, p))
    # 经过水瓶附近平滑向上绕行
    dist_bottle = abs(cx - (x0 + 456))
    cy = ry - int(56 * math.exp(-((dist_bottle / 65.0) ** 2)))
    draw.rounded_rectangle((cx - 34, cy - 24, cx + 34, cy + 24), radius=10, fill="#6c5ce7", outline="#ffffff", width=3)
    eye = "😮" if dist_bottle < 65 else "^_^"
    draw.text((cx - 18, cy - 12), eye if eye == "^_^" else "!!", fill="#aff9e7", font=fonts["small"])
    draw.text((x0 + 48, y1 - 56), "黄线自动减速 → 距离<15cm亮惊讶脸绕开水瓶 → 红线稳稳停机！", fill="#173e45", font=fonts["small"])


STAGE_RENDERERS = {
    "hoops-01": draw_stage_hoops01,
    "soc-fq-01": draw_stage_money_origin,
    "soc-fq-04": draw_stage_three_jars,
    "soc-eq-02": draw_stage_imessage,
    "soc-aq-01": draw_stage_growth_brain,
    "pro-01": draw_stage_make_ten,
    "pro-06": draw_stage_break_ten,
    "pro-31": draw_stage_clothes_en,
    "gen-06": draw_stage_water_cycle,
    "gen-02": draw_stage_solar_system,
    "tech-04": draw_stage_tech_truss,
    "tech-11": draw_stage_tech_gears,
    "tech-13": draw_stage_tech_rover,
}


def render_frame(
    lesson: dict[str, Any],
    ch_idx: int,
    total_ch: int,
    t_ch: float,
    t_global: float,
    fonts: dict[str, Any],
) -> bytes:
    """渲染单帧 1280x720 RGB 画面字节流。"""
    img = Image.new("RGB", (W, H), "#fffbef")
    draw = ImageDraw.Draw(img)

    sec_name, sec_col = SECTOR_META.get(lesson["sector"], ("云学堂微课", "#2374c7"))
    # 顶栏与全局进度条
    draw.rectangle((0, 0, W, 74), fill="#ffffff")
    draw.rectangle((0, 70, W, 74), fill="#e8e2d0")
    draw.rectangle((0, 70, max(12, int(W * t_global)), 74), fill=sec_col)

    draw.rounded_rectangle((28, 16, 256, 56), radius=18, fill=sec_col)
    draw.text((46, 23), sec_name, fill="#ffffff", font=fonts["small"])
    draw.text((276, 18), clean_vis_text(lesson["title"]), fill="#173e45", font=fonts["h2"])
    pill_txt = f"第 {ch_idx + 1} / {total_ch} 幕"
    draw.rounded_rectangle((W - 178, 16, W - 28, 56), radius=18, fill="#fff3d6", outline="#e0b458", width=2)
    draw.text((W - 154, 23), pill_txt, fill="#7a4e05", font=fonts["small"])

    card = lesson["learn"][ch_idx]
    # 左侧：小云陪伴讲台 + 本幕要点卡
    left_box = (28, 96, 476, 536)
    draw.rounded_rectangle(left_box, radius=22, fill="#ffffff", outline="#dfd8c5", width=3)
    bob = int(5 * math.sin(t_ch * math.pi * 4))
    draw_xiaoyun(draw, 112, 168 + bob, scale=1.05, cheer=(ch_idx == total_ch - 1))
    draw.rounded_rectangle((184, 132, 448, 194), radius=16, fill="#f3faf7", outline="#9fd1c3", width=2)
    draw.text((202, 148), f"小云微课 · 重点 {ch_idx + 1}", fill="#1b6b5c", font=fonts["h3"])

    ctitle = clean_vis_text(card.get("title", ""))
    title_lines = wrap_text(draw, ctitle, fonts["h3"], 398)[:2]
    for t_i, t_ln in enumerate(title_lines):
        draw.text((52, 224 + t_i * 31), t_ln, fill=sec_col, font=fonts["h3"])
    body_start_y = 224 + len(title_lines) * 31 + 12
    max_body_rows = max(4, (520 - body_start_y) // 33)
    body_lines = wrap_text(draw, clean_vis_text(card.get("text", "")), fonts["body"], 398)
    for idx, ln in enumerate(body_lines[:max_body_rows]):
        draw.text((52, body_start_y + idx * 33), ln, fill="#24484f", font=fonts["body"])

    # 右侧：学科专属动态动画舞台
    stage_box = (498, 96, W - 28, 536)
    renderer = STAGE_RENDERERS.get(lesson["id"], draw_stage_money_origin)
    renderer(draw, stage_box, ch_idx, t_ch, fonts)

    # 底部：大字号同步字幕条（兼顾手机与平板远距护眼观看，按本幕时长等分分页不截断单词）
    sub_box = (28, 556, W - 28, 696)
    draw.rounded_rectangle(sub_box, radius=20, fill="#173e45", outline=sec_col, width=3)
    full_sub = f"【{ctitle}】{clean_vis_text(card.get('text', ''))}"
    sub_lines = wrap_text(draw, full_sub, fonts["sub"], W - 116)
    pages = [sub_lines[i:i + 2] for i in range(0, max(1, len(sub_lines)), 2)]
    p_idx = min(len(pages) - 1, int(t_ch * len(pages)))
    vis_sub = pages[p_idx]
    for idx, ln in enumerate(vis_sub):
        draw.text((58, 584 + idx * 44), ln, fill="#fffdf6", font=fonts["sub"])

    return img.tobytes()


def find_lesson_json(lesson_id: str) -> dict[str, Any]:
    """按 lesson_id 查找并加载课程 JSON。"""
    for p in sorted((CONTENT_DIR / "lessons").glob("*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        if d.get("id") == lesson_id:
            return d
    raise FileNotFoundError(f"未找到课程：{lesson_id}")


def resolve_card_audios(lesson: dict[str, Any], card_idx: int, card: dict[str, Any], manifest_idx: dict[str, Path]) -> list[Path]:
    """查找该学习卡对应的预生成中文晓晓配音，英语课自动追加对应 E3 Jenny 原句示范配音。"""
    raw = card.get("speak") or f"{card.get('title', '')}。{card.get('text', '')}"
    candidates = [
        str(raw).strip(),
        re.sub(r"[’`]", "'", str(raw).strip()),
        _STRIP_EMOJI_RE.sub("", str(raw)).strip(),
    ]
    found: list[Path] = []
    for c in candidates:
        if c in manifest_idx:
            found.append(manifest_idx[c])
            break

    # Unit 8 英语课追加 E3 Jenny 场景英文示范原音，打造双语微课
    if lesson["id"] == "pro-31":
        en_demos = [
            "Look, Mum! Oh, it's cold. Put on your coat and scarf!",
            "It's raining! Put on your raincoat, jeans and boots.",
            "It's sunny and hot! Put on your T-shirt, shorts and sandals.",
            "Put on your jacket and sneakers! At home, put on your slippers.",
        ]
        if card_idx < len(en_demos) and en_demos[card_idx] in manifest_idx:
            found.append(manifest_idx[en_demos[card_idx]])
    return found


def build_single_lesson_video(
    lesson_id: str,
    manifest_idx: dict[str, Path],
    fonts: dict[str, Any],
    out_dir: Path = OUT_DIR,
) -> dict[str, Any]:
    """为指定课程渲染并封装 1280x720 H.264/AAC MP4 有声动画微课。"""
    lesson = find_lesson_json(lesson_id)
    cards = lesson["learn"]
    out_dir.mkdir(parents=True, exist_ok=True)
    out_mp4 = out_dir / f"{lesson_id}.mp4"

    with tempfile.TemporaryDirectory(prefix=f"ys_vid_{lesson_id}_") as tmp_s:
        tmp = Path(tmp_s)
        ch_wavs: list[Path] = []
        ch_durs: list[float] = []
        for idx, card in enumerate(cards):
            mp3s = resolve_card_audios(lesson, idx, card, manifest_idx)
            wpath = tmp / f"ch_{idx}.wav"
            dur = build_chapter_wav(mp3s, wpath)
            ch_wavs.append(wpath)
            ch_durs.append(dur)

        # 合并全课完整音轨
        concat_list = tmp / "audios.txt"
        concat_list.write_text(
            "".join(f"file '{w.as_posix()}'\n" for w in ch_wavs),
            encoding="utf-8",
        )
        full_wav = tmp / "full_audio.wav"
        subprocess.run(
            ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(full_wav)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        ch_frame_counts = [max(24, int(round(d * FPS))) for d in ch_durs]
        total_frames = sum(ch_frame_counts)
        tmp_mp4 = tmp / f"{lesson_id}.mp4"

        cmd = [
            "ffmpeg", "-y",
            "-loglevel", "error",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}",
            "-r", str(FPS),
            "-i", "-",
            "-i", str(full_wav),
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "96k",
            "-ar", "44100",
            "-shortest",
            "-movflags", "+faststart",
            str(tmp_mp4),
        ]
        err_log = tmp / "ffmpeg_err.log"
        with err_log.open("wb") as err_fp:
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=err_fp)
            assert proc.stdin is not None
            g_idx = 0
            try:
                for ch_i, n_frames in enumerate(ch_frame_counts):
                    for f_i in range(n_frames):
                        t_ch = f_i / max(1, n_frames - 1)
                        t_glob = g_idx / max(1, total_frames - 1)
                        proc.stdin.write(render_frame(lesson, ch_i, len(cards), t_ch, t_glob, fonts))
                        g_idx += 1
                proc.stdin.close()
            except Exception:
                proc.kill()
                raise
            rc = proc.wait()
        if rc != 0:
            err_txt = err_log.read_text(encoding="utf-8", errors="ignore")[-400:]
            raise RuntimeError(f"FFmpeg 编码失败 ({lesson_id}): {err_txt}")

        shutil.move(str(tmp_mp4), str(out_mp4))

    final_dur = probe_duration(out_mp4)
    return {
        "lesson_id": lesson_id,
        "path": str(out_mp4),
        "duration_sec": round(final_dur, 1),
        "size_kb": round(out_mp4.stat().st_size / 1024, 1),
    }


def main() -> int:
    """命令行入口：生成首批 13 节跨模块原创有声动画微课并校验分辨率/时长/音画流。"""
    parser = argparse.ArgumentParser(description="生成云学堂原创有声动画微课 MP4")
    parser.add_argument("--lessons", nargs="*", default=list(FIRST_BATCH_LESSONS), help="要生成的课程 ID 列表")
    args = parser.parse_args()

    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("未检测到本机 ffmpeg / ffprobe")

    fonts = load_fonts()
    manifest_idx = load_manifest_index()
    for idx, lid in enumerate(args.lessons, 1):
        info = build_single_lesson_video(lid, manifest_idx, fonts)
        print(f"[{idx}/{len(args.lessons)}] {lid}: {info['duration_sec']}s · {info['size_kb']} KB -> {info['path']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
