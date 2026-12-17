"""文思文学馆（训练营子板块）专项自动化测试：
覆盖题库模型与飞花令唯一解校验、异常格式拦截、登录与护眼锁屏门禁、
三大游戏（飞花令 / 看图说话 / 猜字谜）能量奖励与家长零污染预览、出生年月隐私隔离及前端 CSP 合规校验。
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from server import learning, tts
from server.content import ContentError, load_literature_hall

ROOT = Path(__file__).resolve().parent.parent


def test_literature_hall_content_integrity_and_tts_length_budget() -> None:
    """校验文思文学馆题库完整度、飞花令令字唯一性及全部朗读文本不超过 TTS 长度上限。"""
    hall = load_literature_hall(ROOT / "content")
    assert len(hall.feihua_themes) == 8
    assert {t.token for t in hall.feihua_themes} == {"月", "花", "春", "风", "山", "水", "日", "云"}
    assert len(hall.couplet_drills) >= 16
    assert len(hall.pictures) == 6
    assert len(hall.riddles) >= 24

    # 所有将送入 /api/tts 的诗句、谜面、提示与参考范文均须在 MAX_TEXT_LEN (300) 以内
    for theme in hall.feihua_themes:
        for rd in theme.rounds:
            assert len(rd.bot_line) <= tts.MAX_TEXT_LEN
            assert len(rd.full_couplet) <= tts.MAX_TEXT_LEN
            if rd.kind == "keyword":
                hits = [opt for opt in rd.options if theme.token in opt]
                assert hits == [rd.options[rd.answer]]

    for pic in hall.pictures:
        assert len(f"{pic.sample_title}。{pic.sample_text}") <= tts.MAX_TEXT_LEN
        assert len(pic.template) <= tts.MAX_TEXT_LEN
        assert "【" in pic.template and "】" in pic.template

    for rid in hall.riddles:
        assert len(rid.rhyme) <= tts.MAX_TEXT_LEN
        assert len(f"答对啦！是{rid.options[rid.answer]}字！{rid.explain}") <= tts.MAX_TEXT_LEN


def test_literature_hall_invalid_schema_rejected(tmp_path: Path) -> None:
    """异常路径：题库缺失、飞花令选项不含令字/多解歧义、字谜答案越界或重复选项均须抛 ContentError。"""
    # 1. 文件缺失
    with pytest.raises(ContentError, match="literature_hall.json"):
        load_literature_hall(tmp_path)

    raw = json.loads((ROOT / "content" / "literature_hall.json").read_text(encoding="utf-8"))

    # 2. 飞花令关键词题存在多个含令字选项（多解歧义）
    dup_token = json.loads(json.dumps(raw))
    dup_token["feihua_themes"][0]["rounds"][0]["options"][1] = "明月几时有，把酒问青天。"
    (tmp_path / "literature_hall.json").write_text(json.dumps(dup_token, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="多个含"):
        load_literature_hall(tmp_path)

    # 3. 飞花令关键词题正确选项不含令字
    missing_token = json.loads(json.dumps(raw))
    missing_token["feihua_themes"][0]["rounds"][0]["options"][0] = "春眠不觉晓，处处闻啼鸟。"
    (tmp_path / "literature_hall.json").write_text(json.dumps(missing_token, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="不含令字"):
        load_literature_hall(tmp_path)

    # 4. 字谜存在重复候选字或答案下标越界
    bad_riddle = json.loads(json.dumps(raw))
    bad_riddle["riddles"][0]["options"] = ["日", "日", "田", "口"]
    (tmp_path / "literature_hall.json").write_text(json.dumps(bad_riddle, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="重复选项"):
        load_literature_hall(tmp_path)


def test_literature_hall_api_auth_lock_and_privacy(app: Any, client: Any, child: Any, parent: Any) -> None:
    """验证 /api/literature-hall 未登录 401、孩子锁屏 423、家长不受锁屏限制且绝不泄露出生年月。"""
    assert client.get("/api/literature-hall").status_code == 401

    parent.post(
        "/api/parent/profile",
        json={
            "nickname": "小云朵",
            "en_name": "Cloudy",
            "color": "#2374c7",
            "birth_date": "2019-06",
            "stage_override": "",
        },
    )

    res = child.get("/api/literature-hall")
    assert res.status_code == 200
    body = res.json()
    assert len(body["feihua_themes"]) == 8
    assert len(body["pictures"]) == 6
    assert len(body["riddles"]) >= 24
    assert "2019-06" not in res.text
    assert "birth_date" not in res.text

    # 孩子屏幕时长耗尽后应返回 423，家长预览仍可正常读取 200
    st = app.state.ys
    lim = learning.limits(st.db)
    learning.add_screen_time(st.db, (lim["daily_limit_min"] + 5) * 60)
    # add_screen_time 单次封顶 60s，直接写入当日超时记录验证门禁
    st.db.execute(
        "INSERT OR REPLACE INTO screen_time(day, seconds) VALUES(?, ?)",
        (learning.today_str(), (lim["daily_limit_min"] + 5) * 60),
    )
    assert child.get("/api/literature-hall").status_code == 423
    assert parent.get("/api/literature-hall").status_code == 200


def test_literature_hall_rewards_and_parent_zero_pollution(client: Any, child: Any, parent: Any) -> None:
    """孩子通关飞花令、看图说话、猜字谜正常奖励能量；家长预览只读零污染；非法参数 422。"""
    assert client.post("/api/literature-hall/reward", json={"mode": "feihua", "energy": 8}).status_code == 401

    before_energy = child.get("/api/home").json()["status"]["energy"]

    # 家长预览三大模式：绝不增加孩子能量
    for mode in ("feihua", "picture", "riddle"):
        rp = parent.post("/api/literature-hall/reward", json={"mode": mode, "energy": 8, "label": "家长试玩"})
        assert rp.status_code == 200
        assert rp.json()["preview"] is True
        assert rp.json()["energy_gained"] == 0

    assert child.get("/api/home").json()["status"]["energy"] == before_energy

    # 孩子端三大模式通关奖励
    for mode, label in (("feihua", "飞花令·月字令"), ("picture", "看图说话·放风筝"), ("riddle", "猜字谜")):
        rc = child.post("/api/literature-hall/reward", json={"mode": mode, "energy": 8, "label": label})
        assert rc.status_code == 200
        data = rc.json()
        assert data["preview"] is False
        assert data["energy_gained"] == 8

    after_energy = child.get("/api/home").json()["status"]["energy"]
    assert after_energy == before_energy + 24

    # 异常路径：未知模式或越界能量被 422 拦截
    assert child.post("/api/literature-hall/reward", json={"mode": "unknown", "energy": 8}).status_code == 422
    assert child.post("/api/literature-hall/reward", json={"mode": "riddle", "energy": 0}).status_code == 422
    assert child.post("/api/literature-hall/reward", json={"mode": "riddle", "energy": 99}).status_code == 422


def test_literature_hall_frontend_svg_coverage_and_csp() -> None:
    """确保每幅看图说话的 scene_key 均有对应原创 SVG 分支，且新增前端文件严格遵守 CSP。"""
    hall = load_literature_hall(ROOT / "content")
    lh_js = (ROOT / "web" / "js" / "literature_hall.js").read_text(encoding="utf-8")
    app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")

    assert "文思文学馆" in app_js
    assert "#/literature-hall" in app_js
    for pic in hall.pictures:
        assert f'case "{pic.scene_key}":' in lh_js, f"缺少看图说话 SVG 场景分支: {pic.scene_key}"

    assert not re.search(r"<[^>]+?\bon(?:click|change|input|submit|keydown)\s*=", lh_js)
