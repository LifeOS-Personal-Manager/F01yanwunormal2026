"""课程有声动画微课、D36 零广告教育视频白名单与家长实拍上传专项自动化测试：
覆盖内置微课识别与登录鉴权流式读取、未登录 401 与路径穿越拦截、抖音/B站/YouTube 等推荐流站点强拦截、
国家智慧教育平台/LEGO Education 白名单绑定、扩展白名单管理、实拍 MP4 魔数校验上传及重置恢复。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any
from urllib.parse import quote

import pytest

from server import video

ROOT = Path(__file__).resolve().parent.parent


def test_d36_video_whitelist_blocks_commercial_feeds_and_allows_edu_domains(parent: Any, child: Any) -> None:
    """验证 D36 白名单允许国家智慧教育平台/LEGO 等无广告源，严格拒绝抖音/B站/YouTube/HTTP 及未授权域名。"""
    # 1. 允许内置教育白名单域名
    ok_res = parent.post(
        "/api/parent/lessons/hoops-01/video",
        json={
            "action": "bind",
            "url": "https://basic.smartedu.cn/syncClassroom/classActivity?id=demo1",
            "title": "国家中小学智慧教育平台篮球示范",
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["video_source"] == "whitelist_url"
    assert child.get("/api/lessons/hoops-01").json()["video"] == "https://basic.smartedu.cn/syncClassroom/classActivity?id=demo1"

    # 2. 异常路径：严禁挂载带推荐流或商业广告的视频站，以及非 HTTPS 链接与未知域名
    blocked_urls = [
        "https://www.douyin.com/video/7123456",
        "https://www.bilibili.com/video/BV1xx411c7mD",
        "https://v.qq.com/x/page/abc.html",
        "https://www.youtube.com/watch?v=abcdefghijk",
        "http://basic.smartedu.cn/insecure.mp4",
        "https://unknown-random-site.example.com/clip.mp4",
    ]
    for bad_url in blocked_urls:
        r_bad = parent.post(
            "/api/parent/lessons/hoops-01/video",
            json={"action": "bind", "url": bad_url, "title": "测试拦截"},
        )
        assert r_bad.status_code == 400, f"应拦截不合规链接：{bad_url}"

    # 3. 异常路径：禁止把推荐流平台加入扩展白名单
    r_bad_wl = parent.post("/api/parent/videos/whitelist", json={"domains": ["bilibili.com"]})
    assert r_bad_wl.status_code == 400

    # 4. 正常扩展可信无广告教育域名后可顺利绑定，随后 reset 恢复默认设置
    r_ok_wl = parent.post("/api/parent/videos/whitelist", json={"domains": ["open.museum.org.cn"]})
    assert r_ok_wl.status_code == 200 and "open.museum.org.cn" in r_ok_wl.json()["extra_whitelist"]

    r_ext_bind = parent.post(
        "/api/parent/lessons/hoops-01/video",
        json={"action": "bind", "url": "https://video.open.museum.org.cn/lesson01.mp4", "title": "数字博物馆短片"},
    )
    assert r_ext_bind.status_code == 200

    r_reset = parent.post("/api/parent/lessons/hoops-01/video", json={"action": "reset"})
    assert r_reset.status_code == 200


def test_parent_realshot_mp4_upload_magic_validation_and_protected_media_stream(
    client: Any,
    child: Any,
    parent: Any,
    tmp_path: Path,
) -> None:
    """验证家长实拍 MP4 上传校验文件魔数、落盘本机 data/media/custom/、未登录访问 401 拦截及路径穿越防护。"""
    # 1. 异常路径：伪造扩展名为 .mp4 的纯文本被文件头魔数检查拒绝
    r_fake = parent.post(
        "/api/parent/lessons/hoops-01/video-upload",
        content=b"not a real video file at all",
        headers={"X-Video-Filename": "fake.mp4", "Content-Type": "video/mp4"},
    )
    assert r_fake.status_code == 400

    # 2. 合法 MP4 文件头（ISO Base Media ftypisom box）上传成功并自动绑定到课程
    valid_mp4 = (
        b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41"
        b"\x00\x00\x00\x08free" + b"\x00" * 128
    )
    r_up = parent.post(
        "/api/parent/lessons/hoops-01/video-upload",
        content=valid_mp4,
        headers={
            "X-Video-Filename": quote("教练双变向慢放示范.mp4"),
            "X-Video-Title": quote("今日教练双变向侧拉实拍"),
            "Content-Type": "video/mp4",
        },
    )
    assert r_up.status_code == 200
    up_data = r_up.json()
    assert up_data["video_source"] == "custom_upload"
    media_url = up_data["video"]
    assert media_url.startswith("/media/custom/hoops-01_")

    # 3. 未登录匿名访客请求 /media/... 必须返回 401，防止家庭实拍外泄
    client.cookies.clear()
    assert client.get(media_url).status_code == 401

    # 4. 已登录孩子可正常流式读取该 MP4（返回 video/mp4 与完整字节）
    r_stream = child.get(media_url)
    assert r_stream.status_code == 200
    assert r_stream.headers["content-type"].startswith("video/mp4")
    assert r_stream.content == valid_mp4

    # 5. 异常路径：目录穿越与非视频后缀读取必须被拒绝
    with pytest.raises(video.VideoError):
        video.resolve_media_file("../server/app.py", tmp_path, tmp_path)
    with pytest.raises(video.VideoError):
        video.resolve_media_file("secret.db", tmp_path, tmp_path)

    # 6. 家长可关闭（mute）或恢复（reset）该课视频
    r_mute = parent.post("/api/parent/lessons/hoops-01/video", json={"action": "mute"})
    assert r_mute.status_code == 200 and r_mute.json()["has_video"] is False
    assert child.get("/api/lessons/hoops-01").json()["video"] is None


def test_builtin_animated_micro_lessons_autodiscovery_and_stream(child: Any) -> None:
    """当本机 media/lessons/ 已生成 13 节原创微课时，接口应自动点亮 builtin_anim 并支持流式播放。"""
    expected_ids = (
        "hoops-01", "soc-fq-01", "soc-fq-04", "soc-eq-02", "soc-aq-01",
        "pro-01", "pro-06", "pro-31", "gen-06", "gen-02",
        "tech-04", "tech-11", "tech-13",
    )
    media_lessons_dir = ROOT / "media" / "lessons"
    if not media_lessons_dir.is_dir():
        pytest.skip("本机尚未运行 scripts/build_lesson_videos.py 生成 media/lessons")

    for lid in expected_ids:
        mp4 = media_lessons_dir / f"{lid}.mp4"
        assert mp4.is_file() and mp4.stat().st_size > 50_000, f"微课文件缺失或异常：{mp4}"
        info = child.get(f"/api/lessons/{lid}").json()
        assert info["has_video"] is True
        assert info["video_source"] == "builtin_anim"
        assert info["video"] == f"/media/lessons/{lid}.mp4"

    # 抽检今日篮球课微课流媒体读取
    r_vid = child.get("/media/lessons/hoops-01.mp4")
    assert r_vid.status_code == 200
    assert r_vid.headers["content-type"].startswith("video/mp4")
    assert b"ftyp" in r_vid.content[:32]

