"""「奔赴热爱·篮球特长」今日实战连招课（hoops-01：双变向→运球→左手后退→左侧拉→回正变向过人投篮→反方向镜像）专项测试：
覆盖球性与技术分组并行解锁、六步连招排序结构完整性、通关毕业与线下正反向 5 组打卡闭环，以及排序项不足异常拦截路径。
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from server.content import ContentError, load_lessons, load_offline_tasks

ROOT = Path(__file__).resolve().parent.parent


def test_hoops_combo_lesson_structure_unlock_and_offline_checkin(child: Any, parent: Any, tmp_path: Path) -> None:
    """hoops-01 归属球性与技术分组并对 G1A 即刻解锁，完整覆盖双变向→运球→左手后退→左侧拉→回正变向投篮→反方向再来一次。"""
    hoops = child.get("/api/sectors/hoops").json()
    by_id = {x["id"]: x for x in hoops["lessons"]}
    assert "hoops-01" in by_id
    assert by_id["hoops-01"]["group"] == "球性与技术"
    assert by_id["hoops-01"]["unlocked"] is True

    ld = child.get("/api/lessons/hoops-01").json()
    assert ld["skills"] == ["BK1"]
    assert len(ld["learn"]) == 4
    assert ld["practice"]["type"] == "sort"
    assert len(ld["practice"]["items"]) == 6
    joined_steps = " ".join(ld["practice"]["items"])
    for kw in ("双变向", "推进运球", "左手", "往后退", "左侧", "侧拉", "回正变向", "投篮", "反方向"):
        assert kw in joined_steps
    assert len(ld["battle"]["questions"]) == 6

    # 通关课程验证评星与毕业
    res = [{"qkey": "practice", "correct": True}] + [
        {"qkey": f"b{i}", "correct": True} for i in range(len(ld["battle"]["questions"]))
    ]
    comp = child.post("/api/lessons/hoops-01/complete", json={"results": res})
    assert comp.status_code == 200 and comp.json()["stars"] == 3 and comp.json()["graduated"] is True

    # 线下正反向 5 组连招打卡与家长确认能量闭环
    offs = {t.id: t for t in load_offline_tasks(ROOT / "content")}
    assert "hoops_combo" in offs and offs["hoops_combo"].energy == 25
    before_e = child.get("/api/home").json()["status"]["energy"]
    assert child.post("/api/offline/hoops_combo").json()["status"] == "pending"
    pending = parent.get("/api/parent/overview").json()["pending_offline"]
    rec = next(p for p in pending if p["task_id"] == "hoops_combo")
    assert parent.post(f"/api/parent/offline/{rec['id']}", json={"approve": True}).status_code == 200
    assert child.get("/api/home").json()["status"]["energy"] == before_e + 25

    # 异常路径：若 sort 练习步骤少于 3 项，启动加载必须抛 ContentError 并指明文件名
    bad_dir = tmp_path / "bad_hoops"
    shutil.copytree(ROOT / "content", bad_dir)
    f_hp = bad_dir / "lessons" / "hoops-01-combo-crossover.json"
    obj = json.loads(f_hp.read_text(encoding="utf-8"))
    obj["practice"]["items"] = ["只有一步"]
    f_hp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="hoops-01-combo-crossover.json"):
        load_lessons(bad_dir)
