"""十章深空远征（LV.1～LV.10）双轨升级、统一积分宪章、星航补给舱拆箱与反应堆注能点火测试。

覆盖：
1. 双轨等级规则（同时校验机甲零件 🔩 与累计星核能量 ⚡），18 零件 + 1116 能量处于 LV.5 木星光环形态并指向 LV.6 土星冰晶形态（解决 18/94 零件提前封顶问题）；
2. 星航补给舱（每日巡航四箱 + 12 枚勋章悬赏箱）手动拆箱、一键全拆、家长预览零污染及防重复拆箱/未解锁拒拆异常路径；
3. 机甲反应堆手动注能、章节跃迁点火（返回新一章星球有声故事）、已解锁形态试驾切换，以及储罐为空/零件不足/越级试驾等异常路径。
"""

from __future__ import annotations

from typing import Any

import pytest

from server import learning


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


def test_ten_chapter_dual_track_level_rules() -> None:
    """双轨晋升需同时满足零件与能量门槛；18 零件 + 1116 能量位于 LV.5 且下一目标为 LV.6（共 10 级）。"""
    assert len(learning.ODYSSEY_CHAPTERS) == 10
    assert learning.MAX_LEVEL == 10
    assert len(learning.POINT_RULES) == 6

    # 仅有 18 个零件但能量不足 40 时，停留在 LV.1（防止单靠单一维度虚高）
    assert learning.level_of(18, 20) == 1
    # 4 零件 + 40 能量 -> LV.2 月海前哨形态
    assert learning.level_of(4, 40) == 2
    # 真实库当前典型状态：18 零件 + 1116 能量 -> LV.5 木星光环形态（不再封顶，可继续冲刺 LV.6 土星冰晶形态）
    assert learning.level_of(18, 1116) == 5
    # 26 零件 + 950 能量 -> LV.6 土星冰晶形态
    assert learning.level_of(26, 950) == 6
    # 86 零件 + 3200 能量 -> LV.10 银河母舰·传奇形态
    assert learning.level_of(86, 3200) == 10


def test_supply_pods_manual_claim_batch_claim_and_exceptions(child: Any, parent: Any) -> None:
    """验证补给箱状态流转、家长只读预览、单箱/全箱原子领取及防重领/锁箱拒领异常路径。"""
    # 初始未探索时，首航箱处于 locked，不可提前拆箱（异常路径 1）
    h0 = child.get("/api/hangar").json()
    assert len(h0["chapters"]) == 10
    assert len(h0["point_rules"]) == 6
    first_daily = next(p for p in h0["supplies"] if p["key"].endswith(":first_flight"))
    assert first_daily["state"] == "locked"
    r_locked = child.post("/api/hangar/claim", json={"claim_key": first_daily["key"]})
    assert r_locked.status_code == 400 and "尚未达成" in r_locked.json()["detail"]

    # 不存在的补给箱编号返回 400（异常路径 2）
    assert child.post("/api/hangar/claim", json={"claim_key": "badge:nonexistent_pod"}).status_code == 400

    # 完成第 1 站星际探索（3 星 +20⚡），同时解锁今日首航箱（+10⚡）、连续巡航箱（+8⚡）、初航勋章箱（+20⚡）与首枚星标箱（+30⚡）
    l1 = child.get("/api/lessons/pro-01").json()
    child.post("/api/lessons/pro-01/complete", json={"results": _all_right(l1)})

    h1 = child.get("/api/hangar").json()
    e_before = h1["status"]["energy"]
    assert h1["status"]["claimable_pods"] >= 3

    # 家长预览模式下点击拆箱：零污染，不增加孩子能量，不改变补给箱状态
    r_parent = parent.post("/api/hangar/claim", json={"claim_key": first_daily["key"]}).json()
    assert r_parent["preview"] is True and r_parent["energy_gained"] == 0
    assert child.get("/api/hangar").json()["status"]["energy"] == e_before

    # 孩子亲手拆开单个「今日首航补给箱」（+10⚡）
    r_claim1 = child.post("/api/hangar/claim", json={"claim_key": first_daily["key"]})
    assert r_claim1.status_code == 200
    b1 = r_claim1.json()
    assert b1["energy_gained"] == 10
    assert b1["status"]["energy"] == e_before + 10

    # 重复拆同一个补给箱必须报错拒绝（异常路径 3）
    r_dup = child.post("/api/hangar/claim", json={"claim_key": first_daily["key"]})
    assert r_dup.status_code == 400 and "已经拆开" in r_dup.json()["detail"]

    # 一键拆开其余所有已就绪补给箱
    r_all = child.post("/api/hangar/claim", json={"claim_key": "ALL"})
    assert r_all.status_code == 200
    b_all = r_all.json()
    assert b_all["claimed_count"] >= 2 and b_all["energy_gained"] >= 50
    assert b_all["status"]["claimable_pods"] == 0

    # 已无待拆补给箱时再次点 ALL 返回 400（异常路径 4）
    assert child.post("/api/hangar/claim", json={"claim_key": "ALL"}).status_code == 400


def test_reactor_injection_chapter_ignition_form_equip_and_exceptions(child: Any, parent: Any) -> None:
    """验证反应堆手动注能、章节跃迁点火故事解锁、形态切换及越权/缺件异常拦截。"""
    # 先完成 4 站探索（集齐 4 个零件 + 80⚡ 星核能量，达标 LV.2 月海前哨形态）
    for lid in ("gen-01", "gen-02", "gen-03", "gen-04"):
        les = child.get(f"/api/lessons/{lid}").json()
        child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(les)})

    h = child.get("/api/hangar").json()
    assert h["status"]["level"] == 2
    assert h["status"]["ignited_level"] == 1
    assert h["status"]["reserve_energy"] == 80
    assert h["status"]["can_ignite_next"] is True

    # 家长预览点击注能或点火：不改动数据库
    rp = parent.post("/api/hangar/reactor", json={"action": "ignite"}).json()
    assert rp["preview"] is True
    assert child.get("/api/hangar").json()["status"]["ignited_level"] == 1

    # 孩子端手动注入 30⚡
    r_inj = child.post("/api/hangar/reactor", json={"action": "inject", "amount": 30})
    assert r_inj.status_code == 200
    assert r_inj.json()["injected_delta"] == 30
    assert r_inj.json()["status"]["injected_energy"] == 30
    assert r_inj.json()["status"]["reserve_energy"] == 50

    # 孩子端点击「点火跃迁第 2 章」：自动从储罐补齐剩余 10⚡ 并解锁第 2 章月球故事
    r_ign = child.post("/api/hangar/reactor", json={"action": "ignite"})
    assert r_ign.status_code == 200
    ign_body = r_ign.json()
    assert ign_body["ignited_chapter"]["level"] == 2
    assert "月球" in ign_body["ignited_chapter"]["story"]
    assert ign_body["status"]["ignited_level"] == 2
    assert ign_body["status"]["equipped_level"] == 2

    # 自由切换回 LV.1 出战形态试驾
    r_eq1 = child.post("/api/hangar/reactor", json={"action": "equip", "target_level": 1})
    assert r_eq1.status_code == 200 and r_eq1.json()["status"]["equipped_level"] == 1

    # 异常路径 1：尝试切换尚未解锁的 LV.6 土星冰晶形态 -> 400
    r_bad_eq = child.post("/api/hangar/reactor", json={"action": "equip", "target_level": 6})
    assert r_bad_eq.status_code == 400 and "尚未解锁" in r_bad_eq.json()["detail"]

    # 异常路径 2：零件仅 4 个（未达 LV.3 所需的 8 个零件）时尝试继续点火第 3 章 -> 400
    r_bad_ign = child.post("/api/hangar/reactor", json={"action": "ignite"})
    assert r_bad_ign.status_code == 400 and "机甲零件" in r_bad_ign.json()["detail"]

    # 把剩余储罐全部注完后，再次注能返回 400（异常路径 3）
    child.post("/api/hangar/reactor", json={"action": "inject", "amount": 500})
    r_empty = child.post("/api/hangar/reactor", json={"action": "inject", "amount": 50})
    assert r_empty.status_code == 400 and "储罐" in r_empty.json()["detail"]
