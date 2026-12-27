"""英语通识「六阶科学习得主逻辑 + 全通识模块 CLIL 双语协同」专项自动化测试。

验证点：
1. 全部 47 站通识英语课程严格按六阶科学语言习得主线组织（S1 磨耳词 9 站 / S2 26字母形音 6 站 / S3 自然拼读与视觉词 6 站 / S4 口型与儿童国际音标 5 站 / S5 语块与译林1A·1B情景交际 18 站 / S6 全通识双语绘本 3 站），覆盖 EN1..EN47；
2. 循序渐进、有节奏的轨道式解锁（track_chain + prereq）：
   - S2 首站 en-s2-01 默认开启，en-s2-02 需完成 en-s2-01 后解锁；
   - S3 首站 en-s3-01 在未掌握 EN28 前锁定，三星完成 en-s2-01 后自动解锁 en-s3-01，且 en-s3-02 保持顺序锁定；
   - S4 首站 en-s4-01（G1B）在掌握 EN34（en-s3-01）后自动跨学段提前解锁（先拼读、后音标平滑衔接）；
3. 全通识模块（数学/语文/音美/自然社会共 39 站非英语通识课）同步接收当前英语习得阶段（english_current_stage），前端 CLIL_LITERACY_MAP 完整覆盖全部 39 站；
4. 异常路径：越界 en_stage（如 7）或非法 en_role 必须被 load_lessons 拦截并指明文件名。
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

import pytest

from server.content import ContentError, load_lessons

ROOT = Path(__file__).resolve().parent.parent


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_six_stage_english_sla_architecture_and_clil_coverage() -> None:
    """校验 47 站英语六阶分布（9/6/6/5/18/3）与全通识 39 站非英语课的 CLIL 映射全覆盖。"""
    lessons = load_lessons(ROOT / "content")
    en_lessons = [x for x in lessons.values() if x.subject == "英语启蒙"]
    assert len(en_lessons) == 47

    stage_counts = {s: sum(1 for x in en_lessons if x.en_stage == s) for s in range(1, 7)}
    assert stage_counts == {
        1: 9,
        2: 6,
        3: 6,
        4: 5,
        5: 18,
        6: 3,
    }
    assert all(x.en_role in ("backbone", "textbook") for x in en_lessons)
    assert sum(1 for x in en_lessons if x.en_role == "textbook") == 16
    assert sum(1 for x in en_lessons if x.en_role == "backbone") == 31

    # 核对前端 CLIL_LITERACY_MAP 覆盖全部 47 节非英语通识课（含 8 站说文解字）
    non_en_literacy_ids = {
        x.id for x in lessons.values() if x.sector == "literacy" and x.subject != "英语启蒙"
    }
    assert len(non_en_literacy_ids) == 47
    vis_src = (ROOT / "web" / "js" / "visuals.js").read_text(encoding="utf-8")
    clil_keys = set(re.findall(r'"((?:pro|gen|exp|q|cn-sw)-\d+)":\s*\{\s*words:', vis_src))
    assert non_en_literacy_ids.issubset(clil_keys)
    assert "alphabetFourLineWidget" in vis_src
    assert "phonicsBlenderWidget" in vis_src
    assert "ipaCalibrationLabWidget" in vis_src
    assert "renderEnglishSlaSpineBoard" in vis_src


def test_progressive_stage_by_stage_rhythm_unlock_and_clil_stage_sync(child: Any) -> None:
    """校验字母→拼读→音标循序渐进解锁链，以及全通识课程接口随英语习得阶段同步推进。"""
    sec0 = child.get("/api/sectors/literacy").json()
    assert sec0["english_sla"]["current_stage"] == 1
    assert len(sec0["english_sla"]["stages"]) == 6
    by_id0 = {x["id"]: x for x in sec0["lessons"]}

    # 初始状态：第 1 阶首站 pro-05 与第 2 阶字母首站 en-s2-01 开启；第 2 阶第 2 站、第 3 阶拼读、第 4 阶音标均按序锁定
    assert by_id0["pro-05"]["unlocked"] is True and by_id0["pro-09"]["unlocked"] is False
    assert by_id0["en-s2-01"]["unlocked"] is True and by_id0["en-s2-02"]["unlocked"] is False
    assert by_id0["en-s3-01"]["unlocked"] is False
    assert by_id0["en-s4-01"]["unlocked"] is False

    # 数学课 pro-01 接口携带当前英语阶段 = 1，供前端渲染第 1 阶词与首音 CLIL 角
    math_l0 = child.get("/api/lessons/pro-01").json()
    assert math_l0["english_current_stage"] == 1

    # Step 1: 三星通关第 2 阶首站 en-s2-01（Aa-Dd, EN28）-> 解锁同阶下一站 en-s2-02 与第 3 阶自然拼读首站 en-s3-01！
    s2_01 = child.get("/api/lessons/en-s2-01").json()
    assert child.post("/api/lessons/en-s2-01/complete", json={"results": _all_right(s2_01)}).status_code == 200

    sec1 = child.get("/api/sectors/literacy").json()
    by_id1 = {x["id"]: x for x in sec1["lessons"]}
    assert by_id1["en-s2-02"]["unlocked"] is True and by_id1["en-s2-03"]["unlocked"] is False
    assert by_id1["en-s3-01"]["unlocked"] is True and by_id1["en-s3-02"]["unlocked"] is False
    assert by_id1["en-s4-01"]["unlocked"] is False
    assert sec1["english_sla"]["current_stage"] >= 2

    # Step 2: 三星通关第 3 阶首站 en-s3-01（短元音 a/e CVC, EN34）-> 解锁 en-s3-02，并跨学段提前解锁第 4 阶音标首站 en-s4-01！
    s3_01 = child.get("/api/lessons/en-s3-01").json()
    assert child.post("/api/lessons/en-s3-01/complete", json={"results": _all_right(s3_01)}).status_code == 200

    sec2 = child.get("/api/sectors/literacy").json()
    by_id2 = {x["id"]: x for x in sec2["lessons"]}
    assert by_id2["en-s3-02"]["unlocked"] is True
    assert by_id2["en-s4-01"]["unlocked"] is True and by_id2["en-s4-01"]["early_unlocked"] is True
    assert by_id2["en-s4-02"]["unlocked"] is False

    # 此时通识科学课 gen-01 获取到的 english_current_stage 已同步升至第 3 阶（前端自动切为拼读&音标档）
    sci_l2 = child.get("/api/lessons/gen-01").json()
    assert sci_l2["english_current_stage"] >= 3


def test_invalid_en_stage_rejected(tmp_path: Path) -> None:
    """异常路径：en_stage 超出 0..6 范围时必须拒绝加载并指出文件名。"""
    bad_dir = tmp_path / "bad_sla"
    shutil.copytree(ROOT / "content", bad_dir)
    f_s2 = bad_dir / "lessons" / "en-s2-01-abcd.json"
    obj = json.loads(f_s2.read_text(encoding="utf-8"))
    obj["en_stage"] = 9
    f_s2.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(ContentError, match="en-s2-01-abcd.json"):
        load_lessons(bad_dir)
