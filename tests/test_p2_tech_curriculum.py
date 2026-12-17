"""P2 解构世界·科技特长课程包、跨学段前置解锁与线下实操任务专项测试。"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from server.content import SECTOR_GROUPS, load_json, load_lessons, load_offline_tasks

ROOT = Path(__file__).resolve().parent.parent


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_tech_curriculum_structure_stages_and_theory_practice_cards() -> None:
    """科技特长 18 节课覆盖 K→G1A→G1B→G2A→G2B→G3A(C1)，每组 6 课，每课含 4 张理论+搭建实操卡。"""
    lessons = load_lessons(ROOT / "content")
    tech = sorted((x for x in lessons.values() if x.sector == "tech"), key=lambda x: x.order)
    assert len(tech) == 18
    assert [x.order for x in tech] == list(range(1, 19))

    for g in SECTOR_GROUPS["tech"]:
        grp_items = [x for x in tech if x.group == g]
        assert len(grp_items) == 6
        assert all(x.subject == g for x in grp_items)

    stage_counts: dict[str, int] = {}
    for x in tech:
        stage_counts[x.stage] = stage_counts.get(x.stage, 0) + 1
        assert len(x.learn) == 4
        # 第 4 张卡片均提供周末线下实体搭建/实操指引
        assert any(kw in (x.learn[3].title + x.learn[3].text) for kw in ("实操", "路演", "搭建", "测试", "挑战"))

    assert stage_counts == {
        "K": 3,
        "G1A": 6,
        "G1B": 4,
        "G2A": 2,
        "G2B": 1,
        "G3A": 2,
    }

    skills_data = load_json(ROOT / "content", "skills.json")
    tech_skills = {
        s["id"]
        for g in skills_data  # type: ignore[union-attr]
        if g["sector"] == "tech"
        for s in g["skills"]
    }
    assert tech_skills == {f"TK{i}" for i in range(1, 19)}


def test_tech_prereq_early_unlock_chain_across_stages(child: Any, parent: Any) -> None:
    """验证 G1A 掌握前置课后自动提前解锁 G1B 进阶机械课，升学段至 G2B 后可提前解锁 G3A(C1) 竞赛课。"""
    sec0 = {x["id"]: x for x in child.get("/api/sectors/tech").json()["lessons"]}
    # K 首课解锁；G1B 课尚未满足前置，处于锁定
    assert sec0["tech-01"]["unlocked"] is True
    assert sec0["tech-10"]["unlocked"] is False
    assert sec0["tech-14"]["unlocked"] is False

    # 依次三星通关结构搭建组 tech-01(K) -> tech-04(G1A, TK4) -> tech-05(G1A, TK5)
    for lid in ("tech-01", "tech-04", "tech-05"):
        ld = child.get(f"/api/lessons/{lid}").json()
        r = child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(ld)})
        assert r.status_code == 200 and r.json()["graduated"] is True

    sec1 = {x["id"]: x for x in child.get("/api/sectors/tech").json()["lessons"]}
    # G1B 的 tech-10（前置 TK4, TK5）自动提前解锁，而跨两级的 G2A tech-14 保持锁定
    assert sec1["tech-10"]["unlocked"] is True
    assert sec1["tech-10"]["early_unlocked"] is True
    assert sec1["tech-14"]["unlocked"] is False

    # 通关 tech-10(TK10) 后，同为 G1B 的 tech-11（前置 TK5, TK10）也自动提前解锁
    ld10 = child.get("/api/lessons/tech-10").json()
    child.post("/api/lessons/tech-10/complete", json={"results": _all_right(ld10)})
    sec2 = {x["id"]: x for x in child.get("/api/sectors/tech").json()["lessons"]}
    assert sec2["tech-11"]["unlocked"] is True and sec2["tech-11"]["early_unlocked"] is True

    # 家长将学段升至 G2B，依次打通编程思维组直至提前解锁 G3A(C1) tech-17
    assert parent.post("/api/parent/profile", json={
        "nickname": "言午", "en_name": "Andy", "color": "#2374c7",
        "interests": "", "goal": "", "stage_override": "G2B",
    }).status_code == 200
    for lid in ("tech-02", "tech-06", "tech-07", "tech-12", "tech-15"):
        ld = child.get(f"/api/lessons/{lid}").json()
        child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(ld)})

    sec3 = {x["id"]: x for x in child.get("/api/sectors/tech").json()["lessons"]}
    assert sec3["tech-17"]["unlocked"] is True
    assert sec3["tech-17"]["early_unlocked"] is True


def test_tech_offline_hands_on_tasks_approval_flow(child: Any, parent: Any) -> None:
    """三项科技线下实操任务（实体搭建、SPIKE 联调、30 秒讲原理）可由孩子打卡并经家长确认发能量。"""
    tasks = {t.id: t for t in load_offline_tasks(ROOT / "content")}
    for tid, expected_energy in (("tech_build", 20), ("tech_code", 20), ("tech_explain", 15)):
        assert tid in tasks and tasks[tid].energy == expected_energy

    before_energy = child.get("/api/home").json()["status"]["energy"]
    for tid in ("tech_build", "tech_code", "tech_explain"):
        assert child.post(f"/api/offline/{tid}").json()["status"] == "pending"

    pending = parent.get("/api/parent/overview").json()["pending_offline"]
    tech_pending = [p for p in pending if p["task_id"] in {"tech_build", "tech_code", "tech_explain"}]
    assert len(tech_pending) == 3
    for p in tech_pending:
        assert parent.post(f"/api/parent/offline/{p['id']}", json={"approve": True}).status_code == 200

    after_energy = child.get("/api/home").json()["status"]["energy"]
    assert after_energy == before_energy + 55
