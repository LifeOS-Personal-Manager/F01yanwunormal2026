"""译林出版社小学《英语》一年级上册（1A）与一年级下册（1B）全 16 单元同步课程及通识英语丰富度测试。

验证点：
1. 译林 1A（Unit 1–Unit 8：yl1a-01..07 + pro-31）与译林 1B（Unit 1–Unit 8：yl1b-01..08）共 16 单元全部归属通识素质 -> 语言表达 -> 英语启蒙；
2. 每单元严格遵循 5 拍课堂教学节奏（Story time 上/下 -> Words & Fun time -> Song/Rhyme time -> 开口迁移），所有卡片均配有英文示范 speak，全部练习题均为含 say 的听力题（>=6 题），挑战题 >=6 题；
3. 原有 11 节通识英语主题与短语课（pro-05, pro-09..16, pro-29..30）均已升级为 4 拍节奏卡与 >=6 题挑战，且保留原有链式解锁契约（pro-05 解锁、pro-09 锁定）；
4. G1A 学段下，译林 1A 与 1B 全部 16 单元同步课均对一年级学生直接开放（sync_open=True），完课正常计分并发放专属零件与知识卡；
5. 异常路径：若听力课（type='listen'）存在缺失 say 发音字段的题目，load_lessons 必须拒绝加载并指出具体文件名。
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from server.content import ContentError, load_json, load_lessons

ROOT = Path(__file__).resolve().parent.parent

YILIN_1A_IDS = ("yl1a-01", "yl1a-02", "yl1a-03", "yl1a-04", "yl1a-05", "yl1a-06", "yl1a-07", "pro-31")
YILIN_1B_IDS = ("yl1b-01", "yl1b-02", "yl1b-03", "yl1b-04", "yl1b-05", "yl1b-06", "yl1b-07", "yl1b-08")
TOPIC_EN_IDS = (
    "pro-05", "pro-09", "pro-10", "pro-11", "pro-12", "pro-13",
    "pro-14", "pro-15", "pro-16", "pro-29", "pro-30",
)


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_yilin_1a_1b_16_units_five_beat_rhythm_and_topic_enrichment() -> None:
    """译林 1A/1B 全 16 单元五拍结构、官方核心词覆盖与 11 节主题英语丰富度校验。"""
    lessons = load_lessons(ROOT / "content")
    en_lessons = {k: v for k, v in lessons.items() if v.subject == "英语启蒙"}
    assert len(en_lessons) == 47

    skills_raw = load_json(ROOT / "content", "skills.json")
    en_group = next(g for g in skills_raw if g["subject"] == "英语启蒙")  # type: ignore[union-attr]
    en_skill_ids = {s["id"] for s in en_group["skills"]}
    assert {f"EN{i}" for i in range(1, 28)}.issubset(en_skill_ids)

    for uid in YILIN_1A_IDS:
        L = lessons[uid]
        assert L.sector == "literacy" and L.group == "语言表达" and L.subject == "英语启蒙"
        assert L.stage == "G1A" and L.sync_open is True
        assert len(L.learn) == 5, f"{uid} 应包含 5 节完整课堂节奏卡"
        assert all(c.speak and any(ch.isalpha() for ch in c.speak) for c in L.learn)
        assert L.practice.type == "listen" and len(L.practice.questions) >= 6
        assert len(L.battle.questions) >= 6

    for uid in YILIN_1B_IDS:
        L = lessons[uid]
        assert L.sector == "literacy" and L.group == "语言表达" and L.subject == "英语启蒙"
        assert L.stage == "G1B" and L.sync_open is True
        assert len(L.learn) == 5, f"{uid} 应包含 5 节完整课堂节奏卡"
        assert all(c.speak and any(ch.isalpha() for ch in c.speak) for c in L.learn)
        assert L.practice.type == "listen" and len(L.practice.questions) >= 6
        assert len(L.battle.questions) >= 6

    # 抽检译林上下册标志性课文词汇与句型不缺漏
    assert "Liu Tao" in lessons["yl1a-01"].learn[0].text
    assert "Good evening!" in lessons["yl1a-02"].learn[1].text
    assert "puppy" in lessons["yl1a-04"].learn[1].text
    assert "cherry" in lessons["yl1a-05"].learn[0].text
    assert "balloon" in lessons["yl1a-06"].learn[0].text
    assert "beanie" in lessons["pro-31"].learn[0].text
    assert "marbles" in lessons["yl1b-01"].learn[0].text
    assert "rubber" in lessons["yl1b-02"].learn[1].text
    assert "carrots" in lessons["yl1b-03"].learn[0].text
    assert "colourful" in lessons["yl1b-04"].learn[1].text
    assert "ladybird" in lessons["yl1b-05"].learn[0].text
    assert "hop" in lessons["yl1b-06"].learn[2].text
    assert "lamb" in lessons["yl1b-07"].learn[1].text
    assert "hankie" in lessons["yl1b-08"].learn[0].text and "yo-yo" in lessons["yl1b-08"].learn[1].text

    # 原有 11 节通识英语主题课全部达到 4 拍节奏卡 + >=6 道挑战题
    for tid in TOPIC_EN_IDS:
        T = lessons[tid]
        assert len(T.learn) == 4, f"{tid} 应升级为 4 拍节奏卡"
        assert len(T.battle.questions) >= 6


def test_yilin_units_sync_unlocked_for_grade1_and_completable(child: Any) -> None:
    """一年级（G1A）学生可直接同步进入译林 1A 与 1B 全部 16 单元，且不影响常规主题链解锁。"""
    lit = child.get("/api/sectors/literacy").json()
    by_id = {x["id"]: x for x in lit["lessons"]}

    for uid in YILIN_1A_IDS + YILIN_1B_IDS:
        assert by_id[uid]["unlocked"] is True, f"译林同步单元 {uid} 应对一年级直接开放"

    # 常规主题链保持原顺序解锁（pro-05 开启，pro-09 仍需通关 pro-05 后解锁）
    assert by_id["pro-05"]["unlocked"] is True
    assert by_id["pro-09"]["unlocked"] is False

    # 完课闭环抽检：完成 1A Unit 1（yl1a-01）与 1B Unit 8（yl1b-08）正常获得三星与专属奖励
    for uid, expected_part in (("yl1a-01", "星际呼叫通讯徽章"), ("yl1b-08", "星际百宝折叠背包舱")):
        les = child.get(f"/api/lessons/{uid}").json()
        r = child.post(f"/api/lessons/{uid}/complete", json={"results": _all_right(les)})
        assert r.status_code == 200
        body = r.json()
        assert body["stars"] == 3 and body["graduated"] is True
        assert body["new_part"] == expected_part

    # 前端五拍点读台与 16 单元同步导学地图已挂载且无内联事件违规
    vis_js = (ROOT / "web" / "js" / "visuals.js").read_text(encoding="utf-8")
    assert "YILIN_UNIT_META" in vis_js and "renderYilinEnglishMapPanel" in vis_js


def test_yilin_listen_question_missing_say_rejected(tmp_path: Path) -> None:
    """异常路径：听力练习题（type='listen'）若漏填 say 朗读文本，必须拒绝加载并指出文件名。"""
    bad_dir = tmp_path / "bad_yilin"
    shutil.copytree(ROOT / "content", bad_dir)
    f_u1 = bad_dir / "lessons" / "yl1a-u1-hello.json"
    obj = json.loads(f_u1.read_text(encoding="utf-8"))
    obj["practice"]["questions"][0]["say"] = None
    f_u1.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")

    with pytest.raises(ContentError, match="yl1a-u1-hello.json"):
        load_lessons(bad_dir)
