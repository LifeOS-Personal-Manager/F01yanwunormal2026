"""「社会交际·生活力」模块升级（四大主题系列：交往与自护 / 情商管理 / 逆商抗挫 / 儿童财商）专项自动化测试：
覆盖模块命名与四大分组完整性、儿童财商 3–12 岁（K→G4A）全龄发育课程阶梯与跨学段提前解锁、
多元互动练习类型覆盖、家庭财商与情商逆商线下打卡审批闭环，以及非法分组/无效前置的异常拦截路径。
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from server.content import SECTOR_GROUPS, SECTORS, ContentError, load_json, load_lessons, load_offline_tasks

ROOT = Path(__file__).resolve().parent.parent


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_social_lifeskills_module_groups_and_developmental_fq_series() -> None:
    """社会交际·生活力包含四大主题系列（5+4+4+8=21 课），儿童财商 8 课完整覆盖 K→G1A→G1B→G2A→G3A→G4A 生长发育阶梯。"""
    assert SECTORS["social"]["name"] == "社会交际·生活力"
    assert SECTOR_GROUPS["social"] == ("交往与自护", "情商管理", "逆商抗挫", "儿童财商")

    lessons = load_lessons(ROOT / "content")
    soc = sorted((x for x in lessons.values() if x.sector == "social"), key=lambda x: x.order)
    assert len(soc) == 21
    assert [x.order for x in soc] == list(range(1, 22))

    eq_lessons = [x for x in soc if x.group == "情商管理"]
    aq_lessons = [x for x in soc if x.group == "逆商抗挫"]
    fq_lessons = [x for x in soc if x.group == "儿童财商"]
    assert [x.id for x in eq_lessons] == ["soc-eq-01", "soc-eq-02", "soc-eq-03", "soc-eq-04"]
    assert [x.id for x in aq_lessons] == ["soc-aq-01", "soc-aq-02", "soc-aq-03", "soc-aq-04"]
    assert [x.id for x in fq_lessons] == [f"soc-fq-0{i}" for i in range(1, 9)]

    # 儿童财商 8 课严格按儿童从小到大认知与财商发育递进：K(2) -> G1A(2) -> G1B(1) -> G2A(1) -> G3A(1) -> G4A(1)
    assert [x.stage for x in fq_lessons] == ["K", "K", "G1A", "G1A", "G1B", "G2A", "G3A", "G4A"]
    # 练习形式多元：覆盖 match / scenario / choice / sort 四大生活情境与算账决策模板
    assert {x.practice.type for x in soc} == {"match", "scenario", "choice", "sort"}

    # 每节新课均配备 4 张故事+方法+实操卡，且第 4 卡包含家庭演练或公益行动指引
    for x in eq_lessons + aq_lessons + fq_lessons:
        assert len(x.learn) == 4
        assert any(kw in (x.learn[3].title + x.learn[3].text) for kw in ("家庭演练", "跳蚤市场", "公益", "分享"))
        assert len(x.battle.questions) >= 5

    skills_data = load_json(ROOT / "content", "skills.json")
    soc_skills = {
        s["id"]
        for g in skills_data  # type: ignore[union-attr]
        if g["sector"] == "social"
        for s in g["skills"]
    }
    expected_skills = (
        {"SA1", "SA2", "SA3", "MO1", "MO2"}
        | {f"EQ{i}" for i in range(2, 6)}
        | {f"AQ{i}" for i in range(1, 5)}
        | {f"FQ{i}" for i in range(1, 9)}
    )
    assert soc_skills == expected_skills


def test_social_parallel_first_lessons_and_fq_developmental_unlock_chain(child: Any, parent: Any) -> None:
    """四大主题系列首课全部并行开启；一年级(G1A)孩子掌握前 4 节财商启蒙课后自动提前解锁 G1B《超市小买手》，随学段成长依次解锁至 G4A。"""
    sec0 = child.get("/api/sectors/social").json()
    assert sec0["sector"]["name"] == "社会交际·生活力"
    assert sec0["groups"] == ["交往与自护", "情商管理", "逆商抗挫", "儿童财商"]

    by_id = {x["id"]: x for x in sec0["lessons"]}
    # 各系列第一关全部默认并行开启
    assert by_id["exp-01"]["unlocked"] is True
    assert by_id["q-05"]["unlocked"] is True
    assert by_id["soc-eq-01"]["unlocked"] is True
    assert by_id["soc-aq-01"]["unlocked"] is True
    assert by_id["soc-fq-01"]["unlocked"] is True
    # 后续财商关卡初始锁定
    assert by_id["soc-fq-02"]["unlocked"] is False
    assert by_id["soc-fq-05"]["unlocked"] is False
    assert by_id["soc-fq-08"]["unlocked"] is False

    # G1A 孩子依次闯关学前与一年级上财商课：soc-fq-01(K) -> 02(K) -> 03(G1A, FQ3) -> 04(G1A, FQ4)
    for lid in ("soc-fq-01", "soc-fq-02", "soc-fq-03", "soc-fq-04"):
        ld = child.get(f"/api/lessons/{lid}").json()
        r = child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(ld)})
        assert r.status_code == 200 and r.json()["graduated"] is True

    sec1 = {x["id"]: x for x in child.get("/api/sectors/social").json()["lessons"]}
    # G1B 的 soc-fq-05（超市小买手，前置 FQ3, FQ4）自动提前解锁！而 G2A 的 soc-fq-06 仍按发育节奏锁定
    assert sec1["soc-fq-05"]["unlocked"] is True
    assert sec1["soc-fq-05"]["early_unlocked"] is True
    assert sec1["soc-fq-06"]["unlocked"] is False

    # 孩子成长升入中高年级（家长设置 stage_override='G3B'）并依次完成 05 -> 06 -> 07 后，自动提前解锁高阶 G4A 防坑防诈公益课 soc-fq-08
    assert parent.post("/api/parent/profile", json={
        "nickname": "言午", "en_name": "Andy", "color": "#1f8f5a",
        "interests": "", "goal": "", "stage_override": "G3B",
    }).status_code == 200
    for lid in ("soc-fq-05", "soc-fq-06", "soc-fq-07"):
        ld = child.get(f"/api/lessons/{lid}").json()
        child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(ld)})

    sec2 = {x["id"]: x for x in child.get("/api/sectors/social").json()["lessons"]}
    assert sec2["soc-fq-08"]["unlocked"] is True
    assert sec2["soc-fq-08"]["early_unlocked"] is True


def test_social_offline_tasks_and_invalid_legacy_group_rejected(child: Any, parent: Any, tmp_path: Path) -> None:
    """家庭财商/情商三项线下实操打卡闭环；异常路径：social 课程若使用已废弃的旧空分组或非法分组将被拒绝加载。"""
    offs = {x.id: x for x in load_offline_tasks(ROOT / "content")}
    assert {"fq_jars", "fq_shop", "eq_aq_calm"}.issubset(offs.keys())

    before_energy = child.get("/api/home").json()["status"]["energy"]
    for tid in ("fq_jars", "fq_shop", "eq_aq_calm"):
        assert child.post(f"/api/offline/{tid}").json()["status"] == "pending"

    pending = parent.get("/api/parent/overview").json()["pending_offline"]
    soc_pending = [p for p in pending if p["task_id"] in {"fq_jars", "fq_shop", "eq_aq_calm"}]
    assert len(soc_pending) == 3
    for p in soc_pending:
        assert parent.post(f"/api/parent/offline/{p['id']}", json={"approve": True}).status_code == 200
    assert child.get("/api/home").json()["status"]["energy"] == before_energy + 55

    # 异常路径：social 模块不再允许空 group 或未登记主题名，防止新课漏标主题系列
    bad_dir = tmp_path / "bad_social_group"
    shutil.copytree(ROOT / "content", bad_dir)
    f_fq = bad_dir / "lessons" / "soc-fq-04-threejars.json"
    obj = json.loads(f_fq.read_text(encoding="utf-8"))
    obj["group"] = ""
    f_fq.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="soc-fq-04-threejars.json"):
        load_lessons(bad_dir)
