"""第一批改版（v3.4）专项自动化测试：
覆盖音频版本化缓存、预生成 C1/E3 样音优先命中与诚实回退头、常驻进程挂起超时恢复、
算式口语化清洗、缺失音源清单生成、全部前端 ES 模块 CSP 合规审计及 pro-01 凑十法全课结构。
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

import pytest

from scripts.build_voice_pack import build_missing_report
from server import tts

ROOT = Path(__file__).resolve().parent.parent


def test_math_and_symbol_speech_normalization() -> None:
    """中文算式应转为自然口语读法，不生硬读符号；英文短语保持原词句。"""
    assert tts.normalize_for_speech("8 + 2 = 10", "zh-CN") == "8加2等于10"
    assert tts.normalize_for_speech("算 8 ＋ 5 ＝ ？", "zh-CN") == "算 8加5等于几"
    assert tts.normalize_for_speech("15 − 8 = 7", "zh-CN") == "15减8等于7"
    assert tts.normalize_for_speech("Good morning! How are you?", "en-US") == "Good morning! How are you?"


def test_tts_cache_key_includes_voice_rate_and_version(monkeypatch: pytest.MonkeyPatch) -> None:
    """更换资源版本或语言音色时，缓存键必须变化，杜绝命中旧音色文件。"""
    k_zh_v1 = tts.build_cache_key("zh-CN", "八加二等于十", engine="windows-sapi")
    k_en_v1 = tts.build_cache_key("en-US", "八加二等于十", engine="windows-sapi")
    assert k_zh_v1 != k_en_v1

    monkeypatch.setattr(tts, "ASSET_VERSION", "v9.9-next")
    k_zh_v2 = tts.build_cache_key("zh-CN", "八加二等于十", engine="windows-sapi")
    assert k_zh_v1 != k_zh_v2


def test_pregenerated_c1_e3_hit_vs_honest_local_fallback_headers(client: Any, child: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    """命中 manifest 的试听样音返回 audio/mpeg 与 fallback=0；未收录台词回退本机 SAPI 并诚实标注 fallback=1。"""
    # 未登录访问 /api/tts/meta 必须 401
    assert client.get("/api/tts/meta").status_code == 401

    meta = child.get("/api/tts/meta").json()
    assert meta["target_voices"]["zh-CN"]["id"] == "zh-CN-XiaoxiaoNeural"
    assert meta["target_voices"]["zh-CN"]["rate"] == "-7%"
    assert meta["target_voices"]["en-US"]["id"] == "en-US-JennyNeural"
    assert meta["target_voices"]["en-US"]["rate"] == "-12%"
    assert meta["pregenerated_ready"] >= 4

    # 1. 命中已核验 C1-1 预生成样音
    c1_line = "早上好！今天，我们一起数星星吧。看，这里有八颗星星。还差几颗，就能凑成十呢？"
    r_pre = child.get("/api/tts", params={"text": c1_line, "lang": "zh-CN"})
    assert r_pre.status_code == 200
    assert r_pre.headers["content-type"].startswith("audio/mpeg")
    assert r_pre.headers["x-tts-source"] == "pregenerated"
    assert r_pre.headers["x-tts-voice"] == "zh-CN-XiaoxiaoNeural"
    assert r_pre.headers["x-tts-fallback"] == "0"
    assert len(r_pre.content) > 1000

    # 2. 命中已核验 E3-1 预生成样音
    e3_line = "Good morning! Let’s count the stars together. I can see eight stars. How many more do we need to make ten?"
    r_pre_en = child.get("/api/tts", params={"text": e3_line, "lang": "en-US"})
    assert r_pre_en.status_code == 200
    assert r_pre_en.headers["x-tts-source"] == "pregenerated"
    assert r_pre_en.headers["x-tts-voice"] == "en-US-JennyNeural"
    assert r_pre_en.headers["x-tts-fallback"] == "0"

    # 3. 脱敏动态自然语音合成（Tier 2）：剔除孩子昵称/英文名与手机号后以 C1/E3 MP3 缓存返回（fallback=0）
    parent_prof = {"nickname": "小石头", "en_name": "Rocky", "color": "#ff5a4e", "interests": "", "goal": ""}
    child.app.state.ys.db.set_setting("profile", parent_prof)

    neural_captured: list[tuple[str, str]] = []
    fake_mp3 = b"ID3" + b"\x00" * 160

    def fake_neural(text: str, lang: str, out_path: Path) -> None:
        neural_captured.append((text, lang))
        out_path.write_bytes(fake_mp3)

    monkeypatch.setattr(tts, "_synthesize_neural_to_file", fake_neural)
    r_dyn = child.get("/api/tts", params={"text": "太棒啦，小石头！用了 9.2 秒完成挑战！13812345678", "lang": "zh-CN"})
    assert r_dyn.status_code == 200
    assert r_dyn.headers["content-type"].startswith("audio/mpeg")
    assert r_dyn.headers["x-tts-source"] == "neural-c1-e3"
    assert r_dyn.headers["x-tts-voice"] == "zh-CN-XiaoxiaoNeural"
    assert r_dyn.headers["x-tts-fallback"] == "0"
    assert len(neural_captured) == 1
    assert "小石头" not in neural_captured[0][0] and "小朋友" in neural_captured[0][0]
    assert "13812345678" not in neural_captured[0][0]

    # 4. 断网应急回退（Tier 3）：当动态自然语音不可用时自动滑落至本机离线 WAV，并诚实标注 fallback=1
    def failing_neural(_text: str, _lang: str, _out_path: Path) -> None:
        raise tts.TTSUnavailableError("模拟网络断开")

    monkeypatch.setattr(tts, "_synthesize_neural_to_file", failing_neural)
    fake_wav = b"RIFF" + b"\x00" * 64
    captured: list[tuple[str, str]] = []

    def fake_synth(text: str, lang: str, out_path: Path) -> None:
        captured.append((text, lang))
        out_path.write_bytes(fake_wav)

    monkeypatch.setattr(tts, "_DEFAULT_SYNTHESIZE_TO_FILE", fake_synth)
    monkeypatch.setattr(tts, "_synthesize_to_file", fake_synth)
    r_fb = child.get("/api/tts", params={"text": "动态未缓存算式 17 - 9 = 8", "lang": "zh-CN"})
    assert r_fb.status_code == 200
    assert r_fb.headers["content-type"].startswith("audio/wav")
    assert r_fb.headers["x-tts-source"] == "local-fallback"
    assert r_fb.headers["x-tts-fallback"] == "1"
    assert r_fb.headers["x-tts-voice"] != "zh-CN-XiaoxiaoNeural"
    assert captured == [("动态未缓存算式 17减9等于8", "zh-CN")]


def test_worker_hang_timeout_recovers_cleanly(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """异常路径：常驻合成子进程无响应挂起时，必须在超时时间内终止并返回 False 交由兜底，绝不永久死锁。"""
    worker = tts._WinTTSWorker()
    # 启动一个只输出 READY 后睡眠挂起的 Python 子进程模拟 PowerShell 管道卡死
    hang_cmd = [
        "python",
        "-u",
        "-c",
        "import time, sys; print('READY', flush=True); sys.stdin.readline(); time.sleep(30)",
    ]
    orig_popen = subprocess.Popen

    def fake_popen(_cmd: Any, **kwargs: Any) -> Any:
        return orig_popen(hang_cmd, **kwargs)

    monkeypatch.setattr(subprocess, "Popen", fake_popen)
    try:
        out_wav = tmp_path / "timeout_test.wav"
        ok = worker.speak_to_file("测试超时恢复", "zh-CN", out_wav, timeout=0.35)
        assert ok is False
        # 超时后常驻进程必须已被清理重置
        assert worker._proc is None
    finally:
        worker.close()


def test_voice_pack_full_coverage_and_azure_key_guard() -> None:
    """全站固定台词语音包覆盖率校验；未配置官方 Azure 凭据时严禁误调 Azure 接口。"""
    from scripts.build_voice_pack import synthesize_with_official_azure

    rep = build_missing_report(ROOT / "content")
    assert rep["catalog_total"] >= 800
    assert rep["ready_in_manifest"] >= rep["catalog_total"]
    assert rep["missing_total"] == 0

    with pytest.raises(RuntimeError, match="AZURE_SPEECH_KEY"):
        synthesize_with_official_azure(ROOT / "content", limit=1)


def test_pro01_cards_alignment_and_all_js_csp_clean(child: Any) -> None:
    """pro-01 凑十法首卡讲配对、次卡讲 8+5 拆 8+2+3；全部前端 JS/HTML 严格无内联事件处理器。"""
    lesson = child.get("/api/lessons/pro-01").json()
    assert lesson["subject"] == "数学"
    assert len(lesson["learn"]) == 4
    # 首卡只讲凑十配对（8 和 2 等好朋友），不混入 8+5
    assert "8 + 5" not in lesson["learn"][0]["text"]
    assert "好朋友" in lesson["learn"][0]["text"]
    # 第 2 卡明确演示 8 + 5 拆成 2 和 3 先凑 8 + 2 = 10
    assert "8 + 5" in lesson["learn"][1]["text"] and "8 + 2 = 10" in lesson["learn"][1]["text"]

    inline_handler_re = re.compile(r"\bon(?:click|change|input|submit|keydown|load|error)\s*=", re.IGNORECASE)
    index_html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert not inline_handler_re.search(index_html)
    for js_file in sorted((ROOT / "web" / "js").glob("*.js")):
        src = js_file.read_text(encoding="utf-8")
        # 确认 HTML 模板内没有内联 on*= 属性（JS 属性赋值如 el.onclick = ... 不含 `<... onclick="`）
        assert not re.search(r"<[^>]+?\bon(?:click|change|input|submit|keydown)\s*=", src), f"{js_file.name} 存在违反 CSP 的内联事件属性"


def test_english_clothes_lesson_sync_open_and_quest_expansion(child: Any, tmp_path: Path) -> None:
    """验证 Unit 8 穿衣主线课 pro-31 默认同步解锁、衣物服饰 20 词与 3 场情景对话完整，以及非法 sync_open 校验报错。"""
    import json
    import shutil
    from server.content import ContentError, load_lessons

    lit = child.get("/api/sectors/literacy").json()
    by_id = {x["id"]: x for x in lit["lessons"]}
    # pro-31 作为课本同步课直接向当前 G1A 孩子解锁，同时不影响常规链式解锁（pro-09 仍锁定）
    assert by_id["pro-31"]["unlocked"] is True
    assert by_id["pro-09"]["unlocked"] is False

    lesson = child.get("/api/lessons/pro-31").json()
    assert lesson["subject"] == "英语启蒙" and lesson["skills"] == ["EN12"]
    assert len(lesson["learn"]) == 5
    assert len(lesson["practice"]["questions"]) == 8
    assert len(lesson["battle"]["questions"]) == 8

    eq = child.get("/api/english-quest").json()
    clothes_cat = next((c for c in eq["categories"] if c["id"] == "clothes"), None)
    assert clothes_cat is not None
    words_set = {w["w"] for w in clothes_cat["words"]}
    expected_20 = {
        "coat", "scarf", "jacket", "shirt", "T-shirt", "sweater", "raincoat",
        "skirt", "dress", "jeans", "pants", "shorts", "socks", "shoes",
        "sneakers", "slippers", "sandals", "boots", "hat", "cap",
    }
    assert words_set == expected_20

    dressing_pack = next((p for p in eq["phrase_packs"] if p["id"] == "dressing"), None)
    assert dressing_pack is not None and len(dressing_pack["items"]) == 8

    all_scene_ids = {sc["id"] for w in eq["worlds"] for sc in w["scenes"]}
    assert {"snowcoat", "rainyday", "clothesshop"}.issubset(all_scene_ids)

    # 异常路径：非法 sync_open 类型应被 Pydantic/load_lessons 拦截并指明文件名
    bad_dir = tmp_path / "bad_clothes"
    shutil.copytree(ROOT / "content", bad_dir)
    f_clothes = bad_dir / "lessons" / "pro-31-clothes-en.json"
    bad_obj = json.loads(f_clothes.read_text(encoding="utf-8"))
    bad_obj["sync_open"] = ["invalid_type"]
    f_clothes.write_text(json.dumps(bad_obj, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="pro-31-clothes-en.json"):
        load_lessons(bad_dir)
