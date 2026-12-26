"""课程视频管理与安全白名单模块（D36 合规）：
1. 严格拦截带算法推荐流或商业广告的视频平台域名（抖音、快手、B站、优酷、爱奇艺、腾讯视频、YouTube 等）；
2. 允许挂载经确认的无广告公开教育白名单域名（如国家中小学智慧教育平台、央视科教、LEGO Education 等），支持家长在后台扩展可信教育域名；
3. 支持本机原创有声动画微课（`media/lessons/<id>.mp4`）自动识别与家长实拍教学视频（`data/media/custom/*.mp4`）原子上传绑定；
4. 所有本机 `/media/...` 视频统一由登录与护眼锁屏门禁（`need_open`）保护，防路径穿越、零公网匿名泄露。
"""

from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .content import Lesson
from .db import Database

MAX_UPLOAD_BYTES = 80 * 1024 * 1024  # 单段 ≤ 3 分钟实拍或微课短片上限 80MB

DEFAULT_WHITELIST_DOMAINS: tuple[str, ...] = (
    "smartedu.cn",
    "eduyun.cn",
    "chinaedu.edu.cn",
    "moe.gov.cn",
    "cctv.com",
    "cntv.cn",
    "legoeducation.com",
    "education.lego.com",
    "khanacademy.org",
    "pbslearningmedia.org",
    "nasa.gov",
)

# D36 严禁嵌入带算法推荐流、弹幕评论或商业贴片广告的视频站点
BLOCKED_FEED_DOMAINS: tuple[str, ...] = (
    "douyin.com",
    "iesdouyin.com",
    "tiktok.com",
    "kuaishou.com",
    "bilibili.com",
    "b23.tv",
    "hdslb.com",
    "youku.com",
    "iqiyi.com",
    "qq.com",
    "ixigua.com",
    "youtube.com",
    "youtu.be",
    "xiaohongshu.com",
    "weibo.com",
    "mgtv.com",
    "sohu.com",
)

_SAFE_DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")
_SAFE_LOCAL_VIDEO_RE = re.compile(r"^/(?:media|static)/[A-Za-z0-9_./-]+\.(?:mp4|webm)$")
_SAFE_LESSON_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


class VideoError(Exception):
    """视频地址、域名白名单或上传文件不合法。"""


def _host_matches(host: str, domain: str) -> bool:
    h = host.lower().strip(".")
    d = domain.lower().strip(".")
    return h == d or h.endswith(f".{d}")


def normalize_domain(raw: str) -> str:
    """清洗并校验单个域名（如 `basic.smartedu.cn`），命中推荐流黑名单或格式非法时抛 VideoError。"""
    s = str(raw or "").strip().lower()
    if s.startswith(("https://", "http://")):
        s = (urlparse(s).hostname or "").strip().lower()
    s = s.strip().lstrip("*.").strip(".")
    if not s or not _SAFE_DOMAIN_RE.fullmatch(s):
        raise VideoError(f"域名格式不合法：{raw!r}（示例：basic.smartedu.cn）")
    for blocked in BLOCKED_FEED_DOMAINS:
        if _host_matches(s, blocked) or _host_matches(blocked, s):
            raise VideoError(f"根据儿童护眼与防沉迷规范（D36），禁止将带推荐流或广告的平台 {blocked} 加入白名单")
    return s


def extra_whitelist_domains(db: Database) -> list[str]:
    """读取家长在后台额外添加的可信无广告教育域名列表。"""
    saved = db.get_setting("video_whitelist_domains", [])
    if not isinstance(saved, list):
        return []
    out: list[str] = []
    for item in saved:
        try:
            d = normalize_domain(str(item))
            if d not in DEFAULT_WHITELIST_DOMAINS and d not in out:
                out.append(d)
        except VideoError:
            continue
    return out


def save_extra_whitelist_domains(db: Database, domains: list[str]) -> list[str]:
    """校验并保存家长提交的扩展教育视频白名单域名（上限 30 个）。"""
    if len(domains) > 30:
        raise VideoError("扩展白名单域名最多可配置 30 个")
    cleaned: list[str] = []
    for raw in domains:
        if not str(raw).strip():
            continue
        d = normalize_domain(raw)
        if d not in DEFAULT_WHITELIST_DOMAINS and d not in cleaned:
            cleaned.append(d)
    db.set_setting("video_whitelist_domains", cleaned)
    return cleaned


def all_whitelist_domains(db: Database) -> list[str]:
    """返回默认白名单与家长扩展白名单的合并列表。"""
    return [*DEFAULT_WHITELIST_DOMAINS, *extra_whitelist_domains(db)]


def validate_video_url(url: str, allowed_domains: list[str] | tuple[str, ...] = DEFAULT_WHITELIST_DOMAINS) -> str:
    """校验课程视频地址：仅允许本机安全 `/media/*.mp4|webm` 路径或白名单域名下的 `https://` 地址。"""
    s = str(url or "").strip()
    if not s:
        return ""
    if len(s) > 600:
        raise VideoError("视频链接过长（上限 600 字符）")

    if s.startswith(("/media/", "/static/")):
        if ".." in s or "\\" in s or not _SAFE_LOCAL_VIDEO_RE.fullmatch(s):
            raise VideoError("本地视频路径仅支持 /media/ 或 /static/ 下的 .mp4 / .webm 文件")
        return s

    if not s.startswith("https://"):
        raise VideoError("外部教育视频必须使用加密的 https:// 链接（或本机 /media/ 路径）")

    parsed = urlparse(s)
    host = (parsed.hostname or "").lower().strip(".")
    if not host:
        raise VideoError("无法识别视频链接的域名")

    for blocked in BLOCKED_FEED_DOMAINS:
        if _host_matches(host, blocked):
            raise VideoError(
                f"根据儿童防沉迷规范（D36），禁止挂载带推荐流或广告的商业平台（{blocked}）；请使用自制微课、实拍上传或公开教育白名单平台"
            )

    if not any(_host_matches(host, d) for d in allowed_domains):
        raise VideoError(
            f"域名 {host} 尚未列入无广告教育视频白名单；如确认该站点无推荐流与商业广告，请先在下方加入可信白名单"
        )
    return s


def resolve_media_file(rel_path: str, project_media_dir: Path, data_media_dir: Path) -> Path:
    """安全解析 `/media/{rel_path}` 对应的本机磁盘文件（优先查 `data/media/` 家长实拍，再查 `media/` 原创微课）。"""
    clean = str(rel_path or "").strip().replace("\\", "/").lstrip("/")
    if not clean or ".." in clean.split("/"):
        raise VideoError("非法的媒体文件路径")
    suffix = Path(clean).suffix.lower()
    if suffix not in {".mp4", ".webm"}:
        raise VideoError("仅支持访问 .mp4 或 .webm 教学视频")

    for base in (data_media_dir, project_media_dir):
        root_resolved = base.resolve()
        candidate = (base / clean).resolve()
        try:
            candidate.relative_to(root_resolved)
        except ValueError as e:
            raise VideoError("媒体文件路径越界") from e
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(f"视频文件不存在：{clean}")


def media_content_type(path: Path) -> str:
    """返回媒体文件对应的标准 MIME 类型。"""
    return "video/webm" if path.suffix.lower() == ".webm" else "video/mp4"


def _local_url_exists(url: str, project_media_dir: Path, data_media_dir: Path, web_dir: Path) -> bool:
    if url.startswith("/media/"):
        try:
            resolve_media_file(url[len("/media/"):], project_media_dir, data_media_dir)
            return True
        except (VideoError, FileNotFoundError):
            return False
    if url.startswith("/static/"):
        rel = url[len("/static/"):]
        cand = (web_dir / rel).resolve()
        try:
            cand.relative_to(web_dir.resolve())
        except ValueError:
            return False
        return cand.is_file()
    return True


def builtin_video_for_lesson(
    lesson: Lesson,
    project_media_dir: Path,
    data_media_dir: Path,
    web_dir: Path,
) -> str | None:
    """检查课程自带或 `media/lessons/<lesson_id>.mp4` 原创有声动画微课是否就绪。"""
    if lesson.video:
        if lesson.video.startswith("https://") or _local_url_exists(lesson.video, project_media_dir, data_media_dir, web_dir):
            return lesson.video
    auto_rel = f"lessons/{lesson.id}.mp4"
    if (project_media_dir / auto_rel).is_file():
        return f"/media/{auto_rel}"
    return None


def effective_lesson_video(
    db: Database,
    lesson: Lesson,
    project_media_dir: Path,
    data_media_dir: Path,
    web_dir: Path,
) -> dict[str, Any]:
    """合并家长自定义绑定与内置原创微课，返回该课程当前生效的视频信息字典。"""
    builtin_url = builtin_video_for_lesson(lesson, project_media_dir, data_media_dir, web_dir)
    overrides = db.get_setting("lesson_videos", {}) or {}
    rec = overrides.get(lesson.id) if isinstance(overrides, dict) else None

    if isinstance(rec, dict):
        mode = str(rec.get("mode") or "")
        url = str(rec.get("url") or "").strip()
        title = str(rec.get("title") or "").strip()
        if mode == "mute":
            return {
                "video": None,
                "video_title": "",
                "video_source": "muted",
                "has_video": False,
                "has_builtin_video": bool(builtin_url),
            }
        if url:
            if url.startswith("https://") or _local_url_exists(url, project_media_dir, data_media_dir, web_dir):
                src = "custom_upload" if url.startswith("/media/custom/") else "whitelist_url"
                return {
                    "video": url,
                    "video_title": title or f"{lesson.title} · 拓展教学短片",
                    "video_source": src,
                    "has_video": True,
                    "has_builtin_video": bool(builtin_url),
                }

    if builtin_url:
        return {
            "video": builtin_url,
            "video_title": f"{lesson.title} · 小云原创有声动画微课",
            "video_source": "builtin_anim",
            "has_video": True,
            "has_builtin_video": True,
        }

    return {
        "video": None,
        "video_title": "",
        "video_source": "none",
        "has_video": False,
        "has_builtin_video": False,
    }


def set_lesson_video_binding(
    db: Database,
    lesson: Lesson,
    *,
    action: str,
    url: str = "",
    title: str = "",
) -> dict[str, Any]:
    """家长端设置课程视频绑定：action 支持 'bind'（绑定白名单链接/本地路径）、'reset'（恢复默认微课）、'mute'（关闭本课视频）。"""
    overrides = db.get_setting("lesson_videos", {}) or {}
    if not isinstance(overrides, dict):
        overrides = {}

    if action == "reset":
        overrides.pop(lesson.id, None)
        db.set_setting("lesson_videos", overrides)
        return {"ok": True, "lesson_id": lesson.id, "action": "reset"}

    if action == "mute":
        overrides[lesson.id] = {"mode": "mute", "url": "", "title": "", "updated_at": time.time()}
        db.set_setting("lesson_videos", overrides)
        return {"ok": True, "lesson_id": lesson.id, "action": "mute"}

    if action != "bind":
        raise VideoError(f"不支持的视频操作：{action}")

    clean_url = validate_video_url(url, allowed_domains=all_whitelist_domains(db))
    if not clean_url:
        raise VideoError("请填写有效的视频地址")
    clean_title = str(title or "").strip()[:80]
    overrides[lesson.id] = {
        "mode": "custom",
        "url": clean_url,
        "title": clean_title,
        "updated_at": time.time(),
    }
    db.set_setting("lesson_videos", overrides)
    return {"ok": True, "lesson_id": lesson.id, "action": "bind", "url": clean_url, "title": clean_title}


def save_uploaded_lesson_video(
    db: Database,
    data_dir: Path,
    lesson: Lesson,
    filename: str,
    raw_bytes: bytes,
    title: str = "",
) -> dict[str, Any]:
    """校验家长上传的实拍 MP4/WebM 视频文件头与大小，原子落盘至 `data/media/custom/` 并绑定到课程。"""
    if not _SAFE_LESSON_ID_RE.fullmatch(lesson.id):
        raise VideoError("非法的课程编号")
    if not raw_bytes:
        raise VideoError("上传的视频文件为空")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise VideoError("单个视频文件请控制在 80MB 以内（遵循 D36 单段 ≤ 3 分钟规范）")

    ext = Path(str(filename or "video.mp4")).suffix.lower()
    if ext not in {".mp4", ".webm"}:
        raise VideoError("仅支持上传标准 .mp4 或 .webm 视频文件")

    head = raw_bytes[:32]
    is_mp4 = b"ftyp" in head[:16]
    is_webm = head.startswith(b"\x1a\x45\xdf\xa3")
    if (ext == ".mp4" and not is_mp4) or (ext == ".webm" and not is_webm):
        raise VideoError("文件内容与 MP4/WebM 视频格式头不匹配，请上传真实视频文件")

    custom_dir = data_dir / "media" / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    ts = int(time.time() * 1000)
    out_name = f"{lesson.id}_{ts}{ext}"
    tmp_path = custom_dir / f".tmp_{out_name}"
    final_path = custom_dir / out_name
    tmp_path.write_bytes(raw_bytes)
    tmp_path.replace(final_path)

    media_url = f"/media/custom/{out_name}"
    clean_title = str(title or "").strip()[:80] or f"{lesson.title} · 家长实拍示范"
    overrides = db.get_setting("lesson_videos", {}) or {}
    if not isinstance(overrides, dict):
        overrides = {}

    # 清理该课旧的自定义上传文件（不影响内置 media/lessons/）
    prev = overrides.get(lesson.id)
    if isinstance(prev, dict):
        prev_url = str(prev.get("url") or "")
        if prev_url.startswith("/media/custom/"):
            old_name = Path(prev_url).name
            old_file = custom_dir / old_name
            if old_file.is_file() and old_file != final_path:
                try:
                    old_file.unlink()
                except OSError:
                    pass

    overrides[lesson.id] = {
        "mode": "custom",
        "url": media_url,
        "title": clean_title,
        "updated_at": time.time(),
    }
    db.set_setting("lesson_videos", overrides)
    return {"ok": True, "lesson_id": lesson.id, "url": media_url, "title": clean_title, "bytes": len(raw_bytes)}


def video_policy_summary(db: Database) -> dict[str, Any]:
    """返回家长端展示用的视频白名单与防沉迷策略摘要。"""
    return {
        "default_whitelist": list(DEFAULT_WHITELIST_DOMAINS),
        "extra_whitelist": extra_whitelist_domains(db),
        "blocked_examples": ["douyin.com", "bilibili.com", "kuaishou.com", "youku.com", "iqiyi.com", "qq.com", "youtube.com"],
        "max_upload_mb": MAX_UPLOAD_BYTES // (1024 * 1024),
        "rules": "单段 ≤ 3 分钟 · 不自动连播 · 计入每日护眼时长 · 严禁嵌入带推荐流的商业视频站",
    }
