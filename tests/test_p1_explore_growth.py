"""P1 改版专项自动化测试（T1–T4 + 数据迁移）：
覆盖五模块与四分组课程计数和非法字段报错、旧板块重定向、旧库原子迁移与快照对比、
学段边界日期推算与手动覆盖、掌握即毕业与 30/90/180 天抽查（含每日 2 题上限与答错退回）、
缺少 stage 异常路径，以及出生年月在全部孩子端响应与日志中的零泄露隐私隔离。
"""

from __future__ import annotations

import json
import shutil
import sqlite3
from pathlib import Path
from typing import Any

import pytest

from scripts.migrate_p1 import export_snapshot, migrate_database, verify_snapshots
from server import learning, tts
from server.content import SECTOR_GROUPS, SECTORS, ContentError, load_lessons

ROOT = Path(__file__).resolve().parent.parent


def _all_right(lesson_dict: dict[str, Any]) -> list[dict[str, Any]]:
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson_dict["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson_dict["battle"]["questions"]))]
    return res


# ---------- 1. 五模块与四分组课程归属及异常校验 ----------

def test_five_modules_counts_groups_and_invalid_sector_group_rejected(tmp_path: Path) -> None:
    """五模块课程数严格为 94 / 18 / 4 / 21 / 0（通识四组 61/13/6/14，科技三组 6/6/6，篮球 3+1，社交生活力四组 5/4/4/8），非法 sector/group 报错并指出文件名。"""
    lessons = load_lessons(ROOT / "content")
    assert len(lessons) == 137

    sec_counts = {k: sum(1 for x in lessons.values() if x.sector == k) for k in SECTORS}
    assert sec_counts == {
        "literacy": 94,
        "tech": 18,
        "hoops": 4,
        "social": 21,
        "family": 0,
    }

    tech_groups = {
        g: sum(1 for x in lessons.values() if x.sector == "tech" and x.group == g)
        for g in SECTOR_GROUPS["tech"]
    }
    assert tech_groups == {
        "结构搭建": 6,
        "编程思维": 6,
        "机器人": 6,
    }

    lit_groups = {
        g: sum(1 for x in lessons.values() if x.sector == "literacy" and x.group == g)
        for g in SECTOR_GROUPS["literacy"]
    }
    assert lit_groups == {
        "语言表达": 61,
        "自然数理": 13,
        "音乐美术": 6,
        "自然&社会": 14,
    }

    # 精确核对篮球特长 4 节（身体素质 3 节 + 球性与技术 1 节）与社会交际·生活力四大主题分组
    assert {x.id for x in lessons.values() if x.sector == "hoops"} == {"q-03", "q-07", "q-11", "hoops-01"}
    soc_groups = {
        g: sum(1 for x in lessons.values() if x.sector == "social" and x.group == g)
        for g in SECTOR_GROUPS["social"]
    }
    assert soc_groups == {
        "交往与自护": 5,
        "情商管理": 4,
        "逆商抗挫": 4,
        "儿童财商": 8,
    }
    assert {x.id for x in lessons.values() if x.sector == "social" and x.group == "交往与自护"} == {
        "exp-01", "exp-02", "exp-03", "exp-08", "q-05",
    }

    # 异常路径 A：非法 sector 报错并指出文件名
    bad_sec_dir = tmp_path / "bad_sector"
    shutil.copytree(ROOT / "content", bad_sec_dir)
    f_sec = bad_sec_dir / "lessons" / "pro-01-add20.json"
    d_sec = json.loads(f_sec.read_text(encoding="utf-8"))
    d_sec["sector"] = "invalid_sector"
    f_sec.write_text(json.dumps(d_sec, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="pro-01-add20.json"):
        load_lessons(bad_sec_dir)

    # 异常路径 B：非法 group 报错并指出文件名
    bad_grp_dir = tmp_path / "bad_group"
    shutil.copytree(ROOT / "content", bad_grp_dir)
    f_grp = bad_grp_dir / "lessons" / "gen-01-seasons.json"
    d_grp = json.loads(f_grp.read_text(encoding="utf-8"))
    d_grp["group"] = "不存在的分组"
    f_grp.write_text(json.dumps(d_grp, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="gen-01-seasons.json"):
        load_lessons(bad_grp_dir)


# ---------- 2. 旧 sector 重定向、空状态模块与未知模块 404 ----------

def test_legacy_sector_redirects_coming_soon_and_unknown_404(child: Any) -> None:
    """旧四基地接口参数 307 重定向至对应新模块；空模块正常返回空列表；未知模块返回 404。"""
    expected_map = {
        "pro": "literacy",
        "general": "literacy",
        "exp": "social",
        "quality": "literacy",
    }
    for old_key, new_key in expected_map.items():
        r_no_follow = child.get(f"/api/sectors/{old_key}", follow_redirects=False)
        assert r_no_follow.status_code == 307
        assert r_no_follow.headers["location"] == f"/api/sectors/{new_key}"

        r_follow = child.get(f"/api/sectors/{old_key}")
        assert r_follow.status_code == 200
        assert r_follow.json()["sector"]["key"] == new_key

    # 家庭探险暂无课程，返回 coming_soon 空状态且不报错；科技特长已开放 18 课
    res_tech = child.get("/api/sectors/tech").json()
    assert res_tech["sector"]["coming_soon"] is False and len(res_tech["lessons"]) == 18
    for empty_sec in ("family",):
        res = child.get(f"/api/sectors/{empty_sec}")
        assert res.status_code == 200
        body = res.json()
        assert body["sector"]["coming_soon"] is True
        assert body["lessons"] == []

    # 未知模块返回 404
    assert child.get("/api/sectors/mars_colony").status_code == 404


# ---------- 3. 旧版数据库迁移前后快照逐课一致、幂等与失败零改动 ----------

def _build_legacy_v34_db(db_path: Path) -> None:
    """构造不含 lesson_graduations / spot_check_log 的旧版 v3.4.1 数据库并灌入多状态测试数据。"""
    conn = sqlite3.connect(str(db_path))
    try:
        conn.executescript(
            """
            CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE lesson_progress (
                lesson_id TEXT PRIMARY KEY,
                best_stars INTEGER NOT NULL DEFAULT 0,
                times INTEGER NOT NULL DEFAULT 0,
                last_at REAL NOT NULL,
                first_day TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE review_items (
                lesson_id TEXT NOT NULL,
                qkey TEXT NOT NULL,
                stage INTEGER NOT NULL DEFAULT 0,
                due_day TEXT NOT NULL,
                PRIMARY KEY (lesson_id, qkey)
            );
            CREATE TABLE rewards (
                kind TEXT NOT NULL,
                item_id TEXT NOT NULL,
                at REAL NOT NULL,
                PRIMARY KEY (kind, item_id)
            );
            CREATE TABLE energy_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount INTEGER NOT NULL,
                reason TEXT NOT NULL,
                at REAL NOT NULL
            );
            CREATE TABLE answers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                lesson_id TEXT NOT NULL,
                qkey TEXT NOT NULL,
                skill TEXT NOT NULL,
                correct INTEGER NOT NULL,
                at REAL NOT NULL,
                day TEXT NOT NULL
            );
            """
        )
        # pro-01: 三星且无待复习题 -> 迁移应自动记为已毕业
        conn.execute("INSERT INTO lesson_progress VALUES('pro-01', 3, 2, 1700000100.0, '2026-12-10')")
        # q-03 (迁往 hoops): 三星且无待复习题 -> 迁移应自动记为已毕业
        conn.execute("INSERT INTO lesson_progress VALUES('q-03', 3, 1, 1700000200.0, '2026-12-11')")
        # pro-02: 三星但仍有未答满 5 轮的复习题 -> 不应毕业
        conn.execute("INSERT INTO lesson_progress VALUES('pro-02', 3, 2, 1700000300.0, '2026-12-12')")
        conn.execute("INSERT INTO review_items VALUES('pro-02', 'b0', 2, '2026-12-18')")
        # exp-01 (迁往 social): 两星无待复习 -> 已掌握但未达三星，不应毕业
        conn.execute("INSERT INTO lesson_progress VALUES('exp-01', 2, 1, 1700000400.0, '2026-12-13')")
        # gen-01: 一星有待复习 -> 复习中，不应毕业
        conn.execute("INSERT INTO lesson_progress VALUES('gen-01', 1, 1, 1700000500.0, '2026-12-14')")
        conn.execute("INSERT INTO review_items VALUES('gen-01', 'b1', 0, '2026-12-17')")

        conn.execute("INSERT INTO rewards VALUES('part', 'part_star_tray', 1700000100.0)")
        conn.execute("INSERT INTO rewards VALUES('card', 'card_make_ten', 1700000100.0)")
        conn.execute("INSERT INTO energy_log(amount, reason, at) VALUES(45, '历史学习', 1700000100.0)")
        conn.execute("INSERT INTO answers(lesson_id, qkey, skill, correct, at, day) VALUES('pro-01','b0','MA1',1,1700000100.0,'2026-12-10')")
        conn.commit()
    finally:
        conn.close()


def test_p1_migration_preserves_progress_rolls_back_on_error_and_is_idempotent(tmp_path: Path) -> None:
    """迁移前后每课进度/星级/复习项严格等于 before.json；中途失败原库零改动；可重复运行且抽查从迁移日起算。"""
    db_path = tmp_path / "legacy.db"
    _build_legacy_v34_db(db_path)
    before_path = tmp_path / "snapshots" / "before.json"
    after_path = tmp_path / "snapshots" / "after.json"

    # 1. 注入故障验证原子回滚：失败时不改动原库（表结构与数据均保持旧样）
    def injected_failure() -> None:
        raise RuntimeError("模拟迁移中途故障")

    with pytest.raises(RuntimeError, match="模拟迁移中途故障"):
        migrate_database(db_path, content_dir=ROOT / "content", migration_day="2026-12-17", fail_hook=injected_failure)

    conn_chk = sqlite3.connect(str(db_path))
    try:
        tables_after_fail = {r[0] for r in conn_chk.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    finally:
        conn_chk.close()
    assert "lesson_graduations" not in tables_after_fail

    # 2. 正常执行迁移并落盘 before.json / after.json
    res1 = migrate_database(
        db_path,
        content_dir=ROOT / "content",
        migration_day="2026-12-17",
        before_json=before_path,
        after_json=after_path,
    )
    assert res1["ok"] is True
    assert set(res1["newly_graduated"]) == {"pro-01", "q-03"}
    assert res1["total_graduated"] == 2

    before_data = json.loads(before_path.read_text(encoding="utf-8"))
    after_data = json.loads(after_path.read_text(encoding="utf-8"))
    verify_snapshots(before_data, after_data)
    assert before_data["lesson_progress"] == after_data["lesson_progress"]
    assert before_data["review_items"] == after_data["review_items"]
    assert after_data["graduations"]["pro-01"]["graduated_day"] == "2026-12-17"
    assert after_data["graduations"]["q-03"]["graduated_day"] == "2026-12-17"
    assert "pro-02" not in after_data["graduations"]
    assert "exp-01" not in after_data["graduations"]

    # 3. 次日重复运行：完全幂等，不覆盖原迁移毕业日
    res2 = migrate_database(db_path, content_dir=ROOT / "content", migration_day="2026-12-25")
    assert res2["newly_graduated"] == []
    snap2 = export_snapshot(db_path)
    assert snap2["graduations"]["pro-01"]["graduated_day"] == "2026-12-17"


# ---------- 4. 学段计算（8/31 与 9/1 边界、2 月换下学期、手动覆盖与前置提前解锁） ----------

def test_stage_calculation_boundaries_semester_switch_override_and_early_unlock(app: Any, parent: Any, child: Any) -> None:
    """验证 8 月 31 日 vs 9 月 1 日入学边界、2 月换下学期、家长手动覆盖及前置掌握提前解锁。"""
    # 2020-08-31 出生：2026 年 9 月 1 日前已满 6 周岁 -> 2026-09 入 G1A
    assert learning.compute_stage("2020-08-31", ref_day="2026-08-31") == "K"
    assert learning.compute_stage("2020-08-31", ref_day="2026-09-01") == "G1A"
    assert learning.compute_stage("2020-08-31", ref_day="2027-01-31") == "G1A"
    assert learning.compute_stage("2020-08-31", ref_day="2027-02-01") == "G1B"  # 2 月换下学期
    assert learning.compute_stage("2020-08-31", ref_day="2027-09-01") == "G2A"  # 9 月升学年

    # 2020-09-01 出生：9 月 1 日当天满 6 周岁（未在 9 月 1 日前满） -> 2026 学年仍为 K，2027-09 入 G1A
    assert learning.compute_stage("2020-09-01", ref_day="2026-09-01") == "K"
    assert learning.compute_stage("2020-09-01", ref_day="2027-08-31") == "K"
    assert learning.compute_stage("2020-09-01", ref_day="2027-09-01") == "G1A"
    assert learning.compute_stage("2020-09-01", ref_day="2028-02-15") == "G1B"

    # YYYY-MM 出生年月格式同样准确
    assert learning.compute_stage("2020-08", ref_day="2026-10-01") == "G1A"
    assert learning.compute_stage("2020-09", ref_day="2026-10-01") == "K"

    # 家长手动覆盖优先于自动计算
    assert learning.compute_stage("2020-09-01", ref_day="2026-10-01", override="G2B") == "G2B"

    # 异常路径：非法日期或非法学段覆盖被拒绝
    with pytest.raises(learning.LearningError):
        learning.compute_stage("2020-13", ref_day="2026-10-01")
    assert parent.post(
        "/api/parent/profile",
        json={"nickname": "Andy", "en_name": "Andy", "color": "#2374c7", "birth_date": "2099-01", "stage_override": ""},
    ).status_code == 400
    assert parent.post(
        "/api/parent/profile",
        json={"nickname": "Andy", "en_name": "Andy", "color": "#2374c7", "birth_date": "", "stage_override": "G9Z"},
    ).status_code == 400

    # 前置能力掌握提前解锁下一学段：当前为 G1A，pro-06（破十法，stage=G1B，prereq=["MA1"]）
    sec_before = {x["id"]: x for x in child.get("/api/sectors/literacy").json()["lessons"]}
    assert sec_before["pro-06"]["stage"] == "G1B"
    assert not sec_before["pro-06"]["unlocked"]

    # 完成 pro-01（MA1 达三星毕业）与同科前置关 pro-02 -> G1B 的 pro-06 无需等升学段即可提前解锁
    for lid in ("pro-01", "pro-02"):
        les = child.get(f"/api/lessons/{lid}").json()
        child.post(f"/api/lessons/{lid}/complete", json={"results": _all_right(les)})

    sec_after = {x["id"]: x for x in child.get("/api/sectors/literacy").json()["lessons"]}
    assert sec_after["pro-06"]["unlocked"] is True
    assert sec_after["pro-06"]["early_unlocked"] is True


# ---------- 5. 掌握即毕业、长期稀疏抽查（30/90/180 天）、答错退回与每日 2 题上限 ----------

def test_graduation_lifecycle_spot_checks_demotion_and_daily_cap(app: Any, parent: Any) -> None:
    """达标毕业、毕业课不进今日、30/90/180 天抽查、答错退回复习中第 1 轮、每天抽查上限 2 题及家长手动控制。"""
    st = app.state.ys

    # 1. 路径 A：三星但有 1 题答错 -> 状态为“复习中”；答满 5 轮复习后自动升级为“已毕业”
    L1 = st.lessons["pro-01"]
    res_with_1_err = [{"qkey": f"p{i}", "correct": True} for i in range(len(L1.practice.questions))]
    res_with_1_err += [{"qkey": f"b{i}", "correct": True} for i in range(len(L1.battle.questions))]
    # 若总题数 < 10，先三星通关一次再模拟复习完成；或先两星留错题、重做拿三星、再完成 5 轮复习
    res_with_1_err[0]["correct"] = False
    learning.complete_lesson(st.db, L1, res_with_1_err, day="2026-11-01")
    # 再次全对拿到三星，但原错题仍在 review_items 中未满 5 轮 -> 仍为 reviewing，尚未毕业
    r_3star = learning.complete_lesson(
        st.db,
        L1,
        [{"qkey": f"p{i}", "correct": True} for i in range(len(L1.practice.questions))]
        + [{"qkey": f"b{i}", "correct": True} for i in range(len(L1.battle.questions))],
        day="2026-11-01",
    )
    assert r_3star["stars"] == 3 and r_3star["graduated"] is False
    assert learning.lesson_states(st.db, st.lessons)["pro-01"] == "reviewing"

    err_qkey = res_with_1_err[0]["qkey"]
    rev_day = "2026-11-02"
    for stage in range(5):
        r_rev = learning.submit_reviews(
            st.db,
            [{"lesson_id": "pro-01", "qkey": err_qkey, "correct": True}],
            day=rev_day,
            lessons=st.lessons,
        )
        if stage < 4:
            assert r_rev["graduated"] == 0
            rev_day = learning.add_days(rev_day, learning.REVIEW_INTERVALS[stage + 1])
    # 第 5 轮完成当天（rev_day = 2026-11-30）自动进入已毕业！
    assert r_rev["mastered"] == 1 and r_rev["graduated"] == 1
    assert learning.lesson_states(st.db, st.lessons)["pro-01"] == "graduated"
    grad_day = rev_day  # 2026-11-30

    # 2. 已毕业课程绝不出现在今日推荐列表中
    today_on_grad = learning.today_tasks(st.db, st.lessons, st.offline, day=grad_day, skills=st.skills)
    assert "pro-01" not in [x["id"] for x in today_on_grad["lessons"]]
    today_next = learning.today_tasks(st.db, st.lessons, st.offline, day=learning.add_days(grad_day, 1), skills=st.skills)
    assert "pro-01" not in [x["id"] for x in today_next["lessons"]]

    # 3. 第 29 天无抽查；第 30 天触发 1 道抽查题
    day_29 = learning.add_days(grad_day, 29)
    day_30 = learning.add_days(grad_day, 30)
    assert learning.due_reviews(st.db, st.lessons, day=day_29) == []
    due_30 = learning.due_reviews(st.db, st.lessons, day=day_30)
    assert len(due_30) == 1
    assert due_30[0]["lesson_id"] == "pro-01" and due_30[0]["spot_check"] is True and due_30[0]["spot_days"] == 30

    # 第 30 天抽查答对 -> 保持已毕业，推进至第 90 天抽查
    learning.submit_reviews(
        st.db,
        [{"lesson_id": "pro-01", "qkey": due_30[0]["qkey"], "correct": True}],
        day=day_30,
        lessons=st.lessons,
    )
    assert learning.due_reviews(st.db, st.lessons, day=learning.add_days(grad_day, 89)) == []
    due_90 = learning.due_reviews(st.db, st.lessons, day=learning.add_days(grad_day, 90))
    assert len(due_90) == 1 and due_90[0]["spot_days"] == 90

    # 4. 第 90 天抽查答错 -> 取消毕业，退回“复习中”第 1 轮（stage=0，次日到期）
    day_90 = learning.add_days(grad_day, 90)
    dem_res = learning.submit_reviews(
        st.db,
        [{"lesson_id": "pro-01", "qkey": due_90[0]["qkey"], "correct": False}],
        day=day_90,
        lessons=st.lessons,
    )
    assert dem_res["demoted"] == 1
    assert learning.lesson_states(st.db, st.lessons)["pro-01"] == "reviewing"
    rev_back = learning.due_reviews(st.db, st.lessons, day=learning.add_days(day_90, 1))
    assert len(rev_back) == 1 and rev_back[0]["lesson_id"] == "pro-01" and rev_back[0]["stage"] == 0 and not rev_back[0]["spot_check"]

    # 5. 每天长期抽查最多 2 题上限验证
    batch_grad_day = "2027-05-01"
    for lid in ("q-03", "q-07", "exp-01", "gen-01"):
        les_obj = st.lessons[lid]
        full_ok = [{"qkey": f"p{i}", "correct": True} for i in range(len(les_obj.practice.questions))]
        if not full_ok:
            full_ok = [{"qkey": "practice", "correct": True}]
        full_ok += [{"qkey": f"b{i}", "correct": True} for i in range(len(les_obj.battle.questions))]
        r_g = learning.complete_lesson(st.db, les_obj, full_ok, day=batch_grad_day)
        assert r_g["graduated"] is True

    # 清空先前 pro-01 的常规错题以免干扰计数
    st.db.execute("DELETE FROM review_items")
    spot_due_day = learning.add_days(batch_grad_day, 30)
    due_cap = learning.due_reviews(st.db, st.lessons, day=spot_due_day)
    assert len(due_cap) == 2 and all(it["spot_check"] for it in due_cap)

    # 当天答完这 2 道抽查题后，同一天不再继续塞入第 3、第 4 道抽查题
    learning.submit_reviews(
        st.db,
        [{"lesson_id": it["lesson_id"], "qkey": it["qkey"], "correct": True} for it in due_cap],
        day=spot_due_day,
        lessons=st.lessons,
    )
    assert learning.due_reviews(st.db, st.lessons, day=spot_due_day) == []
    # 剩余 2 题顺延到次日出现
    due_next_day = learning.due_reviews(st.db, st.lessons, day=learning.add_days(spot_due_day, 1))
    assert len(due_next_day) == 2

    # 6. 家长端手动“标记毕业”与“重新学习”
    r_man_grad = parent.post("/api/parent/lessons/pro-08/graduation", json={"action": "graduate"})
    assert r_man_grad.status_code == 200 and r_man_grad.json()["graduated"] is True
    assert learning.lesson_states(st.db, st.lessons)["pro-08"] == "graduated"

    r_relearn = parent.post("/api/parent/lessons/pro-08/graduation", json={"action": "relearn"})
    assert r_relearn.status_code == 200 and r_relearn.json()["state"] == "not_started"
    assert learning.lesson_states(st.db, st.lessons)["pro-08"] == "not_started"


# ---------- 6. 缺少 stage 报错（异常路径） ----------

def test_lesson_missing_stage_rejected(tmp_path: Path) -> None:
    """课程 JSON 缺少必填 stage 字段或学段编码非法时，加载必须拒绝并指出文件名。"""
    dst = tmp_path / "missing_stage"
    shutil.copytree(ROOT / "content", dst)
    f = dst / "lessons" / "q-03-warmup.json"
    data = json.loads(f.read_text(encoding="utf-8"))
    del data["stage"]
    f.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="q-03-warmup.json"):
        load_lessons(dst)


# ---------- 7. 出生年月零泄露隐私审计 ----------

def test_birth_date_never_leaks_to_child_endpoints_share_or_logs(
    app: Any,
    parent: Any,
    child: Any,
    client: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """家长端填写的出生年月仅家长接口可读，绝不出现在任何孩子端响应、分享链接、AI 提问日志或 TTS 送合成文本中。"""
    secret_birth = "2019-07"
    r_save = parent.post(
        "/api/parent/profile",
        json={
            "nickname": "小航",
            "en_name": "Leo",
            "color": "#2374c7",
            "interests": "积木与篮球",
            "goal": "探索新模块",
            "birth_date": secret_birth,
            "stage_override": "",
        },
    )
    assert r_save.status_code == 200
    assert r_save.json()["birth_date"] == secret_birth
    assert parent.get("/api/parent/overview").json()["profile"]["birth_date"] == secret_birth

    # 检查全部孩子端与公开接口响应体均不含 secret_birth 与 birth_date 字段
    share_token = parent.post("/api/parent/share").json()["token"]
    child_endpoints = [
        "/api/me",
        "/api/home",
        "/api/bootstrap",
        "/api/sectors/literacy",
        "/api/sectors/hoops",
        "/api/lessons/pro-01",
        "/api/review",
        "/api/hangar",
        "/api/offline",
        "/api/english-quest",
        "/api/health",
        f"/api/share/{share_token}",
    ]
    for ep in child_endpoints:
        resp = client.get(ep) if ep.startswith(("/api/share/", "/api/health")) else child.get(ep)
        assert resp.status_code == 200, ep
        raw_text = resp.text
        assert secret_birth not in raw_text, f"{ep} 泄露了出生年月"
        assert "birth_date" not in raw_text, f"{ep} 暴露了 birth_date 键"

    # 孩子在教官对话中输入含该出生年月的文本，数据库 ai_logs 与响应均不得留存明文出生年月
    r_coach = child.post("/api/coach/ask", json={"prompt": f"为什么 {secret_birth} 会有夏天？"})
    assert r_coach.status_code == 200
    assert secret_birth not in r_coach.text
    logs = app.state.ys.db.all("SELECT prompt, reply FROM ai_logs")
    assert all(secret_birth not in str(row["prompt"]) and secret_birth not in str(row["reply"]) for row in logs)

    # 动态 TTS 脱敏同样剔除出生年月
    captured_tts: list[str] = []

    def fake_neural(text: str, _lang: str, out_path: Path) -> None:
        captured_tts.append(text)
        out_path.write_bytes(b"ID3" + b"\x00" * 128)

    monkeypatch.setattr(tts, "_synthesize_neural_to_file", fake_neural)
    r_tts = child.get("/api/tts", params={"text": f"记下代号 {secret_birth} 出发", "lang": "zh-CN"})
    assert r_tts.status_code == 200
    assert captured_tts and secret_birth not in captured_tts[0]
