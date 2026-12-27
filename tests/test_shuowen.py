"""语文 · 说文解字（7–10岁四阶梯度 · 16期64字字源演化与练字讲堂 + 8站闯关探索课）专项自动化测试。

验证点：
1. `content/shuowen.json` 严格包含 4 大年龄学段梯度（T1..T4）、16 期讲堂（sw-01..sw-16）、64 个不重复汉字；
   重点包含一年级核心字「孩」（子+亥，9画，从子亥声，小儿笑也），每字笔顺列表长度与笔画数一致，且全部朗读文本在 TTS 长度预算（≤300字）内；
2. 异常路径：缺失文件、笔画数与笔顺不一致、重复汉字或小测答案越界必须抛 `ContentError`；
3. `/api/shuowen` 与 `/api/shuowen/reward` 权限门禁（未登录 401、孩子锁屏 423、家长不受锁屏限制、出生年月零泄露、家长预览零污染、孩子练字盖章发能量并激活训练营每日补给箱）；
4. 语文板块 8 站说文解字梯度探索课（`cn-sw-01`..`cn-sw-08`）：首站 `cn-sw-01` 与含“孩”字的 `cn-sw-03`（`sync_open: true`）默认向一年级开放，通关解锁后续阶梯；
5. 前端 `web/js/shuowen.js` 为全部 64 个 `glyph_key` 提供原创古文字 SVG 分支，且全模块零内联事件属性（100% CSP 合规）。
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from server import learning, tts
from server.content import ContentError, load_lessons, load_shuowen

ROOT = Path(__file__).resolve().parent.parent


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_shuowen_catalog_integrity_hai_etymology_and_tts_budget() -> None:
    """校验四阶 16 期 64 字结构完整性、「孩」字说文解字拆解准确度与全部语音台词长度上限。"""
    cat = load_shuowen(ROOT / "content")
    assert [s.id for s in cat.stages] == ["T1", "T2", "T3", "T4"]
    assert len(cat.issues) == 16

    all_chars = [c for iss in cat.issues for c in iss.chars]
    assert len(all_chars) == 64
    assert len({c.char for c in all_chars}) == 64

    # 重点核对家长点名的「孩」字：从子亥声、9画、子字旁横变提、五体演化齐备
    hai = next((c for c in all_chars if c.char == "孩"), None)
    assert hai is not None
    assert hai.pinyin == "hái"
    assert hai.stroke_count == 9
    assert hai.strokes == ["横撇", "弯钩", "提", "点", "横", "撇折", "撇", "撇", "点"]
    assert "子" in hai.formula and "亥" in hai.formula
    assert "小儿笑" in hai.classic_quote

    # 校验全部 4 条朗读拼接句式均不超过 /api/tts 的 MAX_TEXT_LEN (300)
    for c in all_chars:
        read_pron = f"{c.char}，拼音 {c.pinyin}，{c.structure}，共{c.stroke_count}画。组词：{'、'.join(c.words)}。{c.sentence}"
        read_orig = f"{c.char}字是怎么来的呢？{c.origin_story}"
        read_strk = f"{c.char}字共{c.stroke_count}画，笔顺依次是：{'、'.join(c.strokes)}。练字秘诀：{c.write_tips[0]}。"
        read_evo = (
            f"{c.char}字的演化过程：商代甲骨文，{c.evolution.oracle}；周代金文，{c.evolution.bronze}；"
            f"秦代小篆，{c.evolution.seal}；汉代隶书，{c.evolution.clerical}；一直变到今天我们写的规范楷书。"
        )
        for line in (read_pron, read_orig, read_strk, read_evo):
            assert len(line) <= tts.MAX_TEXT_LEN, f"{c.char} 朗读超长({len(line)}): {line}"


def test_shuowen_invalid_schema_rejected(tmp_path: Path) -> None:
    """异常路径：缺少文件、笔画数不匹配、重复汉字或小测答案越界均须抛 ContentError。"""
    with pytest.raises(ContentError, match="shuowen.json"):
        load_shuowen(tmp_path)

    raw = json.loads((ROOT / "content" / "shuowen.json").read_text(encoding="utf-8"))

    # 1. 笔画数与笔顺列表长度不一致
    bad_strokes = json.loads(json.dumps(raw))
    bad_strokes["issues"][0]["chars"][0]["stroke_count"] = 9
    (tmp_path / "shuowen.json").write_text(json.dumps(bad_strokes, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="笔画数"):
        load_shuowen(tmp_path)

    # 2. 跨期出现重复汉字
    dup_char = json.loads(json.dumps(raw))
    dup_char["issues"][1]["chars"][0]["char"] = dup_char["issues"][0]["chars"][0]["char"]
    (tmp_path / "shuowen.json").write_text(json.dumps(dup_char, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="重复汉字"):
        load_shuowen(tmp_path)

    # 3. 小测答案越界
    bad_quiz = json.loads(json.dumps(raw))
    bad_quiz["issues"][0]["quiz"][0]["answer"] = 7
    (tmp_path / "shuowen.json").write_text(json.dumps(bad_quiz, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="超出选项范围"):
        load_shuowen(tmp_path)


def test_shuowen_api_auth_lock_privacy_and_rewards(app: Any, client: Any, child: Any, parent: Any) -> None:
    """校验 /api/shuowen 登录与锁屏门禁、出生年月隐私零泄露、练字奖励与家长只读零污染。"""
    assert client.get("/api/shuowen").status_code == 401
    assert client.post("/api/shuowen/reward", json={"mode": "char", "energy": 6}).status_code == 401

    parent.post(
        "/api/parent/profile",
        json={
            "nickname": "言午",
            "en_name": "Andy",
            "color": "#38b6d6",
            "birth_date": "2019-05",
            "stage_override": "",
        },
    )

    res = child.get("/api/shuowen")
    assert res.status_code == 200
    body = res.json()
    assert len(body["stages"]) == 4
    assert len(body["issues"]) == 16
    assert "2019-05" not in res.text
    assert "birth_date" not in res.text

    before_energy = child.get("/api/home").json()["status"]["energy"]

    # 家长预览模式：不污染孩子能量
    rp = parent.post("/api/shuowen/reward", json={"mode": "char", "energy": 6, "label": "练字盖章·孩"})
    assert rp.status_code == 200
    assert rp.json()["preview"] is True and rp.json()["energy_gained"] == 0
    assert child.get("/api/home").json()["status"]["energy"] == before_energy

    # 孩子端描红盖章与分期字源小测奖励
    rc1 = child.post("/api/shuowen/reward", json={"mode": "char", "energy": 6, "label": "练字盖章·孩"})
    rc2 = child.post("/api/shuowen/reward", json={"mode": "quiz", "energy": 8, "label": "说文解字·第5期"})
    assert rc1.status_code == 200 and rc1.json()["energy_gained"] == 6
    assert rc2.status_code == 200 and rc2.json()["energy_gained"] == 8
    assert child.get("/api/home").json()["status"]["energy"] == before_energy + 14

    # 非法 mode 被 422 拦截
    assert child.post("/api/shuowen/reward", json={"mode": "invalid", "energy": 6}).status_code == 422

    # 屏幕时长耗尽后孩子端 423，家长端仍可 200 预览
    st = app.state.ys
    lim = learning.limits(st.db)
    st.db.execute(
        "INSERT OR REPLACE INTO screen_time(day, seconds) VALUES(?, ?)",
        (learning.today_str(), (lim["daily_limit_min"] + 5) * 60),
    )
    assert child.get("/api/shuowen").status_code == 423
    assert parent.get("/api/shuowen").status_code == 200


def test_shuowen_eight_chinese_lessons_unlock_progression(child: Any) -> None:
    """校验语文板块下 8 站说文解字梯度课（cn-sw-01..08）独立轨道解锁与“孩”字第3站即刻开放。"""
    lessons = load_lessons(ROOT / "content")
    cn_lessons = [x for x in lessons.values() if x.subject == "语文"]
    assert len(cn_lessons) == 14
    sw_lessons = [x for x in cn_lessons if x.id.startswith("cn-sw-")]
    assert len(sw_lessons) == 8

    sec = child.get("/api/sectors/literacy").json()
    by_id = {x["id"]: x for x in sec["lessons"]}
    # 首站 cn-sw-01 与重点含“孩”字的 cn-sw-03（sync_open=True）默认开启；cn-sw-02 与高阶 cn-sw-04 初始锁定
    assert by_id["cn-sw-01"]["unlocked"] is True
    assert by_id["cn-sw-02"]["unlocked"] is False
    assert by_id["cn-sw-03"]["unlocked"] is True
    assert by_id["cn-sw-04"]["unlocked"] is False

    # 三星通关 cn-sw-01 -> 解锁 cn-sw-02；三星通关 cn-sw-03（掌握 CN9）且通关前置链后跨学段解锁 cn-sw-04
    l1 = child.get("/api/lessons/cn-sw-01").json()
    assert child.post("/api/lessons/cn-sw-01/complete", json={"results": _all_right(l1)}).status_code == 200
    l2 = child.get("/api/lessons/cn-sw-02").json()
    assert child.post("/api/lessons/cn-sw-02/complete", json={"results": _all_right(l2)}).status_code == 200
    l3 = child.get("/api/lessons/cn-sw-03").json()
    assert child.post("/api/lessons/cn-sw-03/complete", json={"results": _all_right(l3)}).status_code == 200

    sec_after = child.get("/api/sectors/literacy").json()
    by_id_after = {x["id"]: x for x in sec_after["lessons"]}
    assert by_id_after["cn-sw-02"]["unlocked"] is True
    assert by_id_after["cn-sw-04"]["unlocked"] is True and by_id_after["cn-sw-04"]["early_unlocked"] is True


def test_shuowen_frontend_svg_coverage_and_csp() -> None:
    """确保全部 64 个汉字的 glyph_key 在前端均有原创古文字 SVG 分支，且零内联事件属性。"""
    cat = load_shuowen(ROOT / "content")
    sw_js = (ROOT / "web" / "js" / "shuowen.js").read_text(encoding="utf-8")
    app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")

    assert "说文解字" in app_js
    assert "#/shuowen" in app_js

    for iss in cat.issues:
        for c in iss.chars:
            assert f'case "{c.glyph_key}":' in sw_js, f"缺少汉字「{c.char}」的古文字 SVG 分支: {c.glyph_key}"

    assert not re.search(r"<[^>]+?\bon(?:click|change|input|submit|keydown|pointerdown)\s*=", sw_js)
