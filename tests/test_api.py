"""云学堂 API 与学习逻辑测试：权限、课程完成、奖励、复习、时长、线下任务、分享、内容校验。"""

from __future__ import annotations

import json
import shutil
from datetime import datetime
from pathlib import Path

import pytest

from server import auth, learning
from server.content import ContentError, load_lessons

ROOT = Path(__file__).resolve().parent.parent


def all_right(lesson: dict) -> list[dict]:
    """生成一节课全部答对的结果。"""
    res = [{"qkey": f"p{i}", "correct": True} for i in range(len(lesson["practice"]["questions"]))]
    if not res:
        res = [{"qkey": "practice", "correct": True}]
    res += [{"qkey": f"b{i}", "correct": True} for i in range(len(lesson["battle"]["questions"]))]
    return res


# ---------- 权限 ----------

def test_unauthenticated_is_rejected(client) -> None:
    assert client.get("/api/home").status_code == 401
    assert client.get("/api/me").json()["role"] is None


def test_wrong_pin_then_lockout(client, creds) -> None:
    """连续 5 次口令错误后锁定，正确口令也暂时进不去。"""
    for _ in range(5):
        assert client.post("/api/login", json={"role": "child", "secret": "0000" if creds["child"] != "0000" else "1111"}).status_code == 401
    r = client.post("/api/login", json={"role": "child", "secret": creds["child"]})
    assert r.status_code == 401 and "分钟后再试" in r.json()["detail"]


def test_child_cannot_use_parent_api(child) -> None:
    assert child.get("/api/parent/overview").status_code == 403
    assert child.post("/api/parent/share").status_code == 403


def test_secret_rules(app) -> None:
    db = app.state.ys.db
    with pytest.raises(auth.AuthError):
        auth.set_secret(db, "child", "12a4")
    with pytest.raises(auth.AuthError):
        auth.set_secret(db, "parent", "short")
    auth.set_secret(db, "child", "2468")
    assert auth.login(db, "child", "2468")


def test_initial_password_file_created(data_dir, creds) -> None:
    assert len(creds["child"]) == 4 and len(creds["parent"]) >= 8


# ---------- 首页与课程 ----------

def test_home_has_today_tasks(child) -> None:
    d = child.get("/api/home").json()
    assert d["profile"]["nickname"] == "言午"
    assert len(d["today"]["lessons"]) == 2
    assert {s["key"] for s in d["sectors"]} == {"literacy", "tech", "hoops", "social", "family"}
    assert sum(s["total"] for s in d["sectors"]) == 129


def test_sector_unlock_chain(child) -> None:
    ls = child.get("/api/sectors/pro").json()["lessons"]
    assert ls[0]["unlocked"] and not ls[1]["unlocked"]
    lesson = child.get(f"/api/lessons/{ls[0]['id']}").json()
    child.post(f"/api/lessons/{lesson['id']}/complete", json={"results": all_right(lesson)})
    ls = child.get("/api/sectors/pro").json()["lessons"]
    assert ls[1]["unlocked"] and ls[0]["stars"] == 3


def test_complete_lesson_rewards_and_review(child) -> None:
    lesson = child.get("/api/lessons/pro-02").json()
    res = all_right(lesson)
    res[0]["correct"] = False  # p0 答错
    res[-1]["correct"] = False  # 最后一道战斗题答错
    r = child.post("/api/lessons/pro-02/complete", json={"results": res}).json()
    assert r["stars"] == 2 and r["new_part"] == "时间齿轮" and r["new_card"] == "准时卡"
    assert r["status"]["parts"] == 1 and r["energy_gained"] == 15
    again = child.post("/api/lessons/pro-02/complete", json={"results": all_right(lesson)}).json()
    assert again["new_part"] is None and again["energy_gained"] == 6
    # 错题明天到期，今天不出现
    assert child.get("/api/review").json()["items"] == []


def test_complete_rejects_foreign_qkey(child) -> None:
    r = child.post("/api/lessons/pro-01/complete", json={"results": [{"qkey": "p99", "correct": True}]})
    assert r.status_code == 400
    assert child.post("/api/lessons/pro-01/complete", json={"results": []}).status_code == 400
    assert child.get("/api/lessons/nope").status_code == 404


def test_level_up_after_four_parts(child) -> None:
    for lid in ["gen-01", "gen-02", "gen-03"]:
        lesson = child.get(f"/api/lessons/{lid}").json()
        child.post(f"/api/lessons/{lid}/complete", json={"results": all_right(lesson)})
    lesson = child.get("/api/lessons/gen-04").json()
    r = child.post("/api/lessons/gen-04/complete", json={"results": all_right(lesson)}).json()
    assert r["level_up"] and r["status"]["level"] == 2


# ---------- 复习舱 ----------

def test_spaced_review_cycle(app) -> None:
    st = app.state.ys
    lesson = st.lessons["pro-02"]
    learning.complete_lesson(st.db, lesson, [{"qkey": "b0", "correct": False}], day="2026-12-01")
    assert learning.due_reviews(st.db, st.lessons, day="2026-12-01") == []
    day = "2026-12-02"
    for stage in range(5):
        due = learning.due_reviews(st.db, st.lessons, day=day)
        assert len(due) == 1, f"第 {stage} 轮应到期"
        r = learning.submit_reviews(st.db, [{"lesson_id": "pro-02", "qkey": "b0", "correct": True}], day=day)
        day = learning.add_days(day, learning.REVIEW_INTERVALS[min(stage + 1, 4)])
    assert r["mastered"] == 1
    assert learning.due_reviews(st.db, st.lessons, day="2027-12-31") == []


def test_review_wrong_resets_and_bad_item(app) -> None:
    st = app.state.ys
    learning.complete_lesson(st.db, st.lessons["pro-01"], [{"qkey": "b1", "correct": False}], day="2026-12-01")
    learning.submit_reviews(st.db, [{"lesson_id": "pro-01", "qkey": "b1", "correct": False}], day="2026-12-02")
    assert len(learning.due_reviews(st.db, st.lessons, day="2026-12-03")) == 1
    with pytest.raises(learning.LearningError):
        learning.submit_reviews(st.db, [{"lesson_id": "pro-01", "qkey": "b4", "correct": True}])


# ---------- 时长 ----------

def test_daily_limit_locks_child_not_parent(app, child, parent) -> None:
    db = app.state.ys.db
    for _ in range(31):
        learning.add_screen_time(db, 60)
    r = child.get("/api/lessons/pro-01")
    assert r.status_code == 423 and "能量已经用完" in r.json()["detail"]
    assert parent.get("/api/lessons/pro-01").status_code == 200
    # 家长加时后解锁
    parent.post("/api/parent/settings", json={"daily_limit_min": 30, "night_lock_hour": 24,
                                              "morning_open_hour": 0, "rest_every_min": 15, "bonus_today": 10})
    assert child.get("/api/lessons/pro-01").status_code == 200


def test_night_lock(app) -> None:
    db = app.state.ys.db
    db.set_setting("limits", {"daily_limit_min": 30, "night_lock_hour": 20, "morning_open_hour": 6, "rest_every_min": 15})
    night = datetime(2026, 12, 11, 21, 0, tzinfo=learning.TZ)
    day = datetime(2026, 12, 11, 10, 0, tzinfo=learning.TZ)
    assert not learning.screen_check(db, night)["allowed"]
    assert learning.screen_check(db, day)["allowed"]


def test_heartbeat_caps_seconds(app, child) -> None:
    child.post("/api/heartbeat", json={"seconds": 9999})
    assert learning.screen_check(app.state.ys.db)["used_min"] == 1.0


def test_settings_validation(parent) -> None:
    r = parent.post("/api/parent/settings", json={"daily_limit_min": 1, "night_lock_hour": 20, "morning_open_hour": 6, "rest_every_min": 15})
    assert r.status_code == 422


# ---------- 线下任务 ----------

def test_offline_task_flow(child, parent) -> None:
    assert child.post("/api/offline/run").json()["status"] == "pending"
    assert child.post("/api/offline/run").json()["status"] == "pending"  # 不重复提交
    pend = parent.get("/api/parent/overview").json()["pending_offline"]
    assert len(pend) == 1
    before = child.get("/api/home").json()["status"]["energy"]
    assert parent.post(f"/api/parent/offline/{pend[0]['id']}", json={"approve": True}).json()["status"] == "approved"
    assert child.get("/api/home").json()["status"]["energy"] == before + 15
    assert parent.post(f"/api/parent/offline/{pend[0]['id']}", json={"approve": True}).status_code == 400
    assert child.post("/api/offline/nope").status_code == 404


# ---------- 家长与分享 ----------

def test_parent_overview_profile_growth(parent) -> None:
    r = parent.post("/api/parent/profile", json={"nickname": "Andy", "en_name": "Andy", "color": "#ff5a4e", "interests": "", "goal": ""})
    assert r.json()["color"] == "#ff5a4e"
    assert parent.post("/api/parent/profile", json={"nickname": "", "color": "red"}).status_code == 422
    assert parent.post("/api/parent/growth", json={"height_cm": 122.5}).status_code == 200
    assert parent.post("/api/parent/growth", json={}).status_code == 400
    d = parent.get("/api/parent/overview").json()
    assert d["growth"][0]["height_cm"] == 122.5 and len(d["screen"]) == 7 and len(d["lessons"]) == 129


def test_share_link(parent, client) -> None:
    token = parent.post("/api/parent/share").json()["token"]
    d = client.get(f"/api/share/{token}").json()
    assert d["lessons_total"] == 129 and "nickname" in d
    assert client.get("/api/share/invalid-token").status_code == 404


def test_frontend_and_headers(client) -> None:
    r = client.get("/")
    assert r.status_code == 200 and "言午的星航基地" in r.text
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert client.get("/static/js/app.js").status_code == 200
    assert client.get("/static/nope.js").status_code == 404
    assert client.get("/api/health").json()["lessons"] == 129


# ---------- 内容校验（异常路径） ----------

def test_content_validation_errors(tmp_path: Path) -> None:
    src = ROOT / "content"
    dst = tmp_path / "content"
    shutil.copytree(src, dst)
    f = dst / "lessons" / "pro-02-clock.json"
    data = json.loads(f.read_text(encoding="utf-8"))
    data["battle"]["questions"][0]["answer"] = 9
    f.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="pro-02-clock.json"):
        load_lessons(dst)


def test_scenario_dangling_node_rejected(tmp_path: Path) -> None:
    dst = tmp_path / "content"
    shutil.copytree(ROOT / "content", dst)
    f = dst / "lessons" / "exp-01-traffic.json"
    data = json.loads(f.read_text(encoding="utf-8"))
    data["practice"]["nodes"]["start"]["choices"][0]["next"] = "missing"
    f.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError):
        load_lessons(dst)


def test_all_real_content_loads() -> None:
    lessons = load_lessons(ROOT / "content")
    assert len(lessons) == 129
    assert {x.practice.type for x in lessons.values()} == {"choice", "listen", "match", "sort", "speed", "scenario"}
    skills_data = json.loads((ROOT / "content" / "skills.json").read_text(encoding="utf-8"))
    all_skills = {s["id"] for g in skills_data for s in g["skills"]}
    covered = {sk for x in lessons.values() for sk in x.skills}
    assert all_skills == covered


# ---------- 安全性、原子性与新功能测试 ----------

def test_parent_preview_does_not_pollute_child_data(app, parent, child) -> None:
    """家长预览课程和复习舱不会写入孩子成绩、奖励、能量或错题。"""
    lesson = parent.get("/api/lessons/pro-02").json()
    res = all_right(lesson)
    res[0]["correct"] = False
    r = parent.post("/api/lessons/pro-02/complete", json={"results": res})
    assert r.status_code == 200
    body = r.json()
    assert body["preview"] is True and body["energy_gained"] == 0 and body["new_part"] is None
    # 孩子数据仍为空
    home = child.get("/api/home").json()
    assert home["status"]["parts"] == 0 and home["status"]["energy"] == 0
    assert app.state.ys.db.one("SELECT COUNT(*) AS n FROM answers")["n"] == 0
    assert app.state.ys.db.one("SELECT COUNT(*) AS n FROM review_items")["n"] == 0
    # 家长预览复习提交同样不修改数据库
    rev = parent.post("/api/review", json={"results": [{"lesson_id": "pro-02", "qkey": "b0", "correct": True}]})
    assert rev.status_code == 200 and rev.json()["preview"] is True
    assert parent.post("/api/review", json={"results": []}).status_code == 400


def test_secret_change_revokes_old_sessions(app, parent, child, creds) -> None:
    """修改孩子 PIN 立即吊销孩子旧会话；修改家长密码保留当前家长会话但吊销其他家长会话。"""
    from fastapi.testclient import TestClient

    other_parent = TestClient(app)
    assert other_parent.post("/api/login", json={"role": "parent", "secret": creds["parent"]}).status_code == 200
    # 修改孩子 PIN → 原 child 会话立即失效
    assert parent.post("/api/parent/secret", json={"role": "child", "secret": "9527"}).status_code == 200
    assert child.get("/api/home").status_code == 401
    # 修改家长密码 → 当前 parent 仍有效，other_parent 失效
    assert parent.post("/api/parent/secret", json={"role": "parent", "secret": "NewParentPass99"}).status_code == 200
    assert parent.get("/api/parent/overview").status_code == 200
    assert other_parent.get("/api/parent/overview").status_code == 401


def test_share_revoke_and_count(parent, client) -> None:
    """家长可查看有效分享链接数并一键作废全部旧链接。"""
    t1 = parent.post("/api/parent/share").json()["token"]
    t2 = parent.post("/api/parent/share").json()["token"]
    assert parent.get("/api/parent/overview").json()["active_shares"] == 2
    assert client.get(f"/api/share/{t1}").status_code == 200
    rev = parent.post("/api/parent/share/revoke").json()
    assert rev["revoked"] == 2
    assert client.get(f"/api/share/{t1}").status_code == 404
    assert client.get(f"/api/share/{t2}").status_code == 404


def test_atomic_rollback_on_partial_invalid_submission(app, child) -> None:
    """批量提交中混入非法题目编号时整体回滚，不留部分脏数据。"""
    r = child.post(
        "/api/lessons/pro-02/complete",
        json={"results": [{"qkey": "b0", "correct": False}, {"qkey": "bad_key", "correct": True}]},
    )
    assert r.status_code == 400
    db = app.state.ys.db
    assert db.one("SELECT COUNT(*) AS n FROM answers")["n"] == 0
    assert db.one("SELECT COUNT(*) AS n FROM review_items")["n"] == 0
    # 复习提交原子性 + 空提交拒绝
    learning.complete_lesson(db, app.state.ys.lessons["pro-02"], [{"qkey": "b0", "correct": False}], day="2026-12-01")
    assert child.post("/api/review", json={"results": []}).status_code == 400
    bad_rev = child.post(
        "/api/review",
        json={"results": [
            {"lesson_id": "pro-02", "qkey": "b0", "correct": True},
            {"lesson_id": "pro-02", "qkey": "missing", "correct": True},
        ]},
    )
    assert bad_rev.status_code == 400
    assert db.one("SELECT stage FROM review_items WHERE lesson_id='pro-02' AND qkey='b0'")["stage"] == 0


def test_review_old_lesson_does_not_pollute_today_tasks(app) -> None:
    """今天复习旧课错题，不会把旧课误算进今日新课任务。"""
    st = app.state.ys
    learning.complete_lesson(st.db, st.lessons["gen-01"], [{"qkey": "b0", "correct": False}], day="2026-12-01")
    learning.submit_reviews(st.db, [{"lesson_id": "gen-01", "qkey": "b0", "correct": True}], day="2026-12-02")
    tasks = learning.today_tasks(st.db, st.lessons, st.offline, day="2026-12-02")
    ids = [x["id"] for x in tasks["lessons"]]
    assert "gen-01" not in ids


def test_growth_delete_and_not_found(parent) -> None:
    """家长可删除误录成长记录；删除不存在的记录返回 404。"""
    created = parent.post("/api/parent/growth", json={"height_cm": 123.0, "note": "体检"}).json()
    assert created["ok"] and created["id"] > 0
    assert parent.delete(f"/api/parent/growth/{created['id']}").status_code == 200
    assert parent.delete(f"/api/parent/growth/{created['id']}").status_code == 404


def test_static_cache_and_hangar_lesson_links(child, client) -> None:
    """静态资源带 no-store 防止浏览器与 Cloudflare 缓存旧壳；机库零件/卡牌返回对应课程提示。"""
    assert "no-store" in client.get("/static/js/app.js").headers.get("cache-control", "")
    hangar = child.get("/api/hangar").json()
    assert hangar["parts"][0]["lesson_title"]
    assert hangar["cards"][0]["lesson_title"]


def test_stricter_content_validations(tmp_path: Path) -> None:
    """校验不安全视频链接、同板块重复序号、重复奖励 ID 与无正确选项场景节点。"""
    # 1. 不安全视频协议
    dst1 = tmp_path / "c1"
    shutil.copytree(ROOT / "content", dst1)
    f1 = dst1 / "lessons" / "pro-02-clock.json"
    d1 = json.loads(f1.read_text(encoding="utf-8"))
    d1["video"] = "javascript:alert(1)"
    f1.write_text(json.dumps(d1, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError):
        load_lessons(dst1)

    # 2. 重复奖励零件 ID
    dst2 = tmp_path / "c2"
    shutil.copytree(ROOT / "content", dst2)
    f2a = dst2 / "lessons" / "pro-01-add20.json"
    f2b = dst2 / "lessons" / "pro-02-clock.json"
    d2a = json.loads(f2a.read_text(encoding="utf-8"))
    d2b = json.loads(f2b.read_text(encoding="utf-8"))
    d2b["reward"]["part"] = d2a["reward"]["part"]
    f2b.write_text(json.dumps(d2b, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError, match="零件"):
        load_lessons(dst2)

    # 3. 场景节点缺少正确选项
    dst3 = tmp_path / "c3"
    shutil.copytree(ROOT / "content", dst3)
    f3 = dst3 / "lessons" / "exp-01-traffic.json"
    d3 = json.loads(f3.read_text(encoding="utf-8"))
    for ch in d3["practice"]["nodes"]["start"]["choices"]:
        ch["good"] = False
    f3.write_text(json.dumps(d3, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ContentError):
        load_lessons(dst3)


def test_backup_script_and_rotation(app, data_dir: Path, tmp_path: Path) -> None:
    """热备份脚本可生成通过完整性校验的副本、按份数轮转，并对缺失数据库报错。"""
    from scripts.backup_db import backup_database

    db_file = data_dir / "yanwustudy.db"
    out_dir = tmp_path / "backups"
    b1 = backup_database(db_file, out_dir, keep=2)
    b2 = backup_database(db_file, out_dir, keep=2)
    b3 = backup_database(db_file, out_dir, keep=2)
    assert b3.exists()
    remaining = list(out_dir.glob("yanwustudy_*.db"))
    assert len(remaining) == 2 and b1 not in remaining and b2 in remaining
    with pytest.raises(FileNotFoundError):
        backup_database(tmp_path / "missing.db", out_dir, keep=2)
    with pytest.raises(ValueError):
        backup_database(db_file, out_dir, keep=0)


# ---------- M2：LLM 网关、儿童护栏与内容工坊 ----------

def test_llm_gateway_failover_cache_and_quota(app) -> None:
    """主线路失败自动切换至 DeepSeek 备线、命中缓存、超日上限拦截。"""
    from server import llm

    db = app.state.ys.db
    provs = [
        {"name": "primary", "base_url": "https://primary.test/v1", "api_key": "k1", "model": "m1"},
        {"name": "deepseek", "base_url": "https://backup.test/v1", "api_key": "k2", "model": "m2"},
    ]
    calls = []

    def fake_transport(url: str, api_key: str, payload: dict, timeout: float) -> dict:
        calls.append(url)
        if "primary.test" in url:
            raise llm.LLMError("primary down")
        return {
            "choices": [{"message": {"content": "地球是离太阳第 3 颗行星。"}}],
            "usage": {"prompt_tokens": 50, "completion_tokens": 20},
        }

    r1 = llm.call_llm(
        db,
        [{"role": "user", "content": "地球排第几？"}],
        "coach",
        use_cache=True,
        day="2026-12-11",
        transport=fake_transport,
        providers=provs,
    )
    assert r1["provider"] == "deepseek" and r1["switched"] is True and not r1["cached"]
    assert len(calls) == 2
    u = llm.usage_today(db, "2026-12-11")
    assert u["calls"] == 1 and u["switches"] == 1

    # 同样提问命中缓存，不再发网络请求
    r2 = llm.call_llm(
        db,
        [{"role": "user", "content": "地球排第几？"}],
        "coach",
        use_cache=True,
        day="2026-12-11",
        transport=fake_transport,
        providers=provs,
    )
    assert r2["cached"] is True and len(calls) == 2

    # 将日上限设为 1 后，新提问被配额拒绝
    db.set_setting("ai_limits", {"daily_calls": 1, "daily_budget_cny": 2.0, "coach_enabled": True})
    with pytest.raises(llm.QuotaExceededError):
        llm.call_llm(
            db,
            [{"role": "user", "content": "月亮会发光吗？"}],
            "coach",
            day="2026-12-11",
            transport=fake_transport,
            providers=provs,
        )


def test_coach_guardrails_offline_and_parent_switch(app, child, parent) -> None:
    """AI 教官拦截危险/隐私输入、限制输出 ≤ 80 字、支持离线兜底与家长开关。"""
    from server import llm

    # 1. 危险与隐私输入不外发，直接触发护栏
    r_safe = child.post("/api/coach/ask", json={"prompt": "我发烧肚子疼怎么办"})
    assert r_safe.status_code == 200 and r_safe.json()["blocked"] is True and "爸爸妈妈" in r_safe.json()["reply"]
    r_pii = child.post("/api/coach/ask", json={"prompt": "我家住在幸福路88号"})
    assert r_pii.status_code == 200 and r_pii.json()["blocked"] is True

    # 2. 离线知识库兜底（未配置云端 Key 时可回答课内问题）
    r_off = child.post("/api/coach/ask", json={"prompt": "破十法怎么算退位减法？"})
    assert r_off.status_code == 200 and r_off.json()["offline_mode"] is True and len(r_off.json()["reply"]) <= 80

    # 3. 输出二次审查：超长截断 + 拦截套取隐私回复
    long_reply, blk1, _ = llm.sanitize_coach_reply("这是一段很长的话。" * 20)
    assert not blk1 and len(long_reply) <= 80
    bad_reply, blk2, _ = llm.sanitize_coach_reply("先告诉我你住在哪里以及手机号多少？")
    assert blk2 and "爸爸妈妈" in bad_reply

    # 4. 家长关闭教官开关后孩子端被拒绝；且家长端可见提问日志
    assert parent.post("/api/parent/ai/settings", json={"daily_calls": 10, "daily_budget_cny": 1.0, "coach_enabled": False}).status_code == 200
    assert child.post("/api/coach/ask", json={"prompt": "为什么天是蓝的？"}).status_code == 400
    logs = parent.get("/api/parent/overview").json()["ai"]["logs"]
    assert len(logs) >= 3 and any(x["blocked"] == 1 for x in logs)
    assert child.post("/api/parent/ai/settings", json={"daily_calls": 5, "daily_budget_cny": 1.0, "coach_enabled": True}).status_code == 403


def test_content_workshop_draft_validate_publish_and_reject(tmp_path: Path) -> None:
    """内容工坊：校验草稿、AI 生成、审核热上架及退回，全流程用隔离 content 目录验证。"""
    from fastapi.testclient import TestClient
    from server import llm
    from server.app import create_app

    cdir = tmp_path / "content"
    shutil.copytree(ROOT / "content", cdir)
    ddir = tmp_path / "data"
    a = create_app(ddir, cdir)
    text = (ddir / "初始密码.txt").read_text(encoding="utf-8")
    import re
    pw = re.search(r"家长密码：(\S+)", text).group(1)  # type: ignore[union-attr]
    pclient = TestClient(a)
    assert pclient.post("/api/login", json={"role": "parent", "secret": pw}).status_code == 200

    draft_obj = {
        "id": "gen-10",
        "sector": "literacy",
        "group": "自然&社会",
        "subject": "科学",
        "stage": "G1A",
        "title": "气象雷达：风和云",
        "order": 52,
        "skills": ["SC1"],
        "intro": "看看风和云是怎么帮地球带来雨水的！",
        "learn": [{"emoji": "☁️", "title": "云是小水滴", "text": "太阳晒热水变成水蒸气升上天空，遇冷变成小水滴聚成云。"}],
        "practice": {
            "type": "choice",
            "prompt": "选出正确答案",
            "questions": [{"q": "云是由什么聚集而成的？", "options": ["小水滴和冰晶", "棉花糖"], "answer": 0, "explain": "云是小水滴和小冰晶聚在一起。", "skill": "SC1"}],
        },
        "battle": {
            "time_limit": 90,
            "questions": [
                {"q": "太阳晒水会变成？", "options": ["水蒸气", "石头"], "answer": 0, "explain": "受热蒸发成水蒸气。", "skill": "SC1"},
                {"q": "乌云变重可能会？", "options": ["下雨", "长树"], "answer": 0, "explain": "水滴变重落下就是雨。", "skill": "SC1"},
                {"q": "空气流动形成了？", "options": ["风", "沙子"], "answer": 0, "explain": "空气流动就是风。", "skill": "SC1"},
            ],
        },
        "reward": {"part": "part_cloud_radar", "part_name": "气象雷达", "card": "card_cloud", "card_name": "云朵观察卡", "card_text": "抬头看云，就能猜到天气变化！"},
    }

    # 非法草稿被拦截
    assert pclient.post("/api/parent/drafts", json={"content_json": "{bad"}).status_code == 400
    # 合法草稿保存并审核热上架
    saved = pclient.post("/api/parent/drafts", json={"content_json": json.dumps(draft_obj, ensure_ascii=False)}).json()
    assert saved["status"] == "draft" and saved["lesson_id"] == "gen-10"
    assert pclient.get(f"/api/parent/drafts/{saved['id']}").status_code == 200
    pub = pclient.post(f"/api/parent/drafts/{saved['id']}/publish").json()
    assert pub["ok"] and pub["total_lessons"] == 130
    assert (cdir / "lessons" / "gen-10.json").exists()
    assert pclient.get("/api/lessons/gen-10").status_code == 200
    # 已上架草稿不可重复上架或退回
    assert pclient.post(f"/api/parent/drafts/{saved['id']}/publish").status_code == 400
    assert pclient.post(f"/api/parent/drafts/{saved['id']}/reject").status_code == 400

    # AI 生成草稿 + 退回流程
    draft2 = {**draft_obj, "id": "gen-11", "order": 53,
              "reward": {"part": "part_wind_vane", "part_name": "风向标", "card": "card_wind", "card_name": "追风卡", "card_text": "感受风的方向！"}}
    gen = llm.generate_draft(
        a.state.ys.db,
        skill_id="SC1",
        skill_name="四季与天气",
        sector="literacy",
        group="自然&社会",
        subject="科学",
        stage="G1A",
        game_type="choice",
        topic_hint="风和云",
        existing_lessons=a.state.ys.lessons,
        skills=a.state.ys.skills,
        transport=lambda u, k, p, t: {"choices": [{"message": {"content": f"```json\n{json.dumps(draft2, ensure_ascii=False)}\n```"}}]},
        providers=[{"name": "primary", "base_url": "https://p.test/v1", "api_key": "k", "model": "m"}],
    )
    assert gen["lesson_id"] == "gen-11"
    assert pclient.post(f"/api/parent/drafts/{gen['id']}/reject").status_code == 200


def test_powershell_scripts_are_ascii() -> None:
    """PowerShell 脚本保持纯 ASCII，兼容 Windows PowerShell 5.1。"""
    for ps1 in (ROOT / "scripts").glob("*.ps1"):
        ps1.read_text(encoding="ascii")


def test_four_bases_and_parallel_subject_unlock(child) -> None:
    """五大探索模块命名清晰，各学科第 1 关并行开启，同科依次解锁。"""
    home = child.get("/api/home").json()
    names = [s["name"] for s in home["sectors"]]
    assert names == ["求知如渴·通识素质", "解构世界·科技特长", "奔赴热爱·篮球特长", "社会交际·生活力", "愉快假期·家庭探险"]
    lit = child.get("/api/sectors/literacy").json()
    assert set(lit["subjects"]) == {"数学", "语文", "英语启蒙", "音乐", "美术", "科学", "文化", "安全", "自我成长"}
    by_id = {x["id"]: x for x in lit["lessons"]}
    # 语数英及各学科第一关均已开启，同科第二关锁定
    assert by_id["pro-01"]["unlocked"] and not by_id["pro-02"]["unlocked"]
    assert by_id["pro-03"]["unlocked"] and not by_id["pro-04"]["unlocked"]
    assert by_id["pro-05"]["unlocked"] and not by_id["pro-09"]["unlocked"]
    assert by_id["pro-31"]["unlocked"]
    assert by_id["gen-01"]["unlocked"] and not by_id["gen-02"]["unlocked"]
    assert by_id["q-02"]["unlocked"] and not by_id["q-06"]["unlocked"]
    assert len(lit["lessons"]) == 86
    # 社会交际·生活力包含交往与自护(5) + 情商管理(4) + 逆商抗挫(4) + 儿童财商(8) = 21
    soc = child.get("/api/sectors/social").json()
    assert soc["subjects"] == ["安全", "自我成长", "情商管理", "逆商抗挫", "儿童财商"] and len(soc["lessons"]) == 21
    # 篮球特长包含身体素质(3) + 球性与技术(1) = 4
    hoops = child.get("/api/sectors/hoops").json()
    assert hoops["subjects"] == ["运动", "球性与技术"] and len(hoops["lessons"]) == 4
    assert {x["id"]: x for x in hoops["lessons"]}["hoops-01"]["unlocked"] is True
    # 科技特长包含结构搭建(6) + 编程思维(6) + 机器人(6) = 18，各组第 1 关均并行开启；家庭探险当前为 0 节即将开放
    tech = child.get("/api/sectors/tech").json()
    assert tech["subjects"] == ["结构搭建", "编程思维", "机器人"] and len(tech["lessons"]) == 18
    tech_by_id = {x["id"]: x for x in tech["lessons"]}
    assert tech_by_id["tech-01"]["unlocked"] and not tech_by_id["tech-04"]["unlocked"]
    assert tech_by_id["tech-02"]["unlocked"] and not tech_by_id["tech-06"]["unlocked"]
    assert tech_by_id["tech-03"]["unlocked"] and not tech_by_id["tech-08"]["unlocked"]
    assert len(child.get("/api/sectors/family").json()["lessons"]) == 0


def test_english_quest_content_and_energy_sync(child, parent) -> None:
    """英语卡牌大冒险完整数据（10卡组131词/42句/7世界41场景/7短语包56句）与能量同步及家长预览隔离。"""
    q = child.get("/api/english-quest").json()
    assert q["en_name"] == "Andy"
    assert len(q["categories"]) == 10
    assert sum(len(c["words"]) for c in q["categories"]) == 131
    assert len(q["sentences"]) == 42
    assert len(q["worlds"]) == 7
    assert sum(len(w["scenes"]) for w in q["worlds"]) == 41
    assert len(q["phrase_packs"]) == 7
    assert sum(len(p["items"]) for p in q["phrase_packs"]) == 56

    before = child.get("/api/home").json()["status"]["energy"]
    r = child.post("/api/english-quest/reward", json={"mode": "battle", "energy": 8, "label": "动物对战"})
    assert r.status_code == 200 and r.json()["energy_gained"] == 8
    rp = child.post("/api/english-quest/reward", json={"mode": "phrases", "energy": 9, "label": "礼貌短语"})
    assert rp.status_code == 200 and rp.json()["energy_gained"] == 9
    assert child.get("/api/home").json()["status"]["energy"] == before + 17

    # 家长预览不增加孩子能量；非法参数返回 422
    pr = parent.post("/api/english-quest/reward", json={"mode": "talk", "energy": 8, "label": "预览"})
    assert pr.status_code == 200 and pr.json()["preview"] is True and pr.json()["energy_gained"] == 0
    assert child.get("/api/home").json()["status"]["energy"] == before + 17
    assert child.post("/api/english-quest/reward", json={"mode": "invalid", "energy": 5}).status_code == 422
    assert child.post("/api/english-quest/reward", json={"mode": "battle", "energy": 99}).status_code == 422


def test_tts_endpoint_cache_auth_and_csp(client, child, monkeypatch) -> None:
    """后端 /api/tts 鉴权、语言识别、磁盘缓存与 CSP blob 音频放行。"""
    from server import tts

    assert tts.resolve_lang("你好，云学堂！") == "zh-CN"
    assert tts.resolve_lang("Don’t worry, Andy!") == "en-US"
    assert tts.clean_text("🔊 Hello   world! 🎉") == "Hello world!"

    # 未登录禁止调用，防止公网滥用
    assert client.get("/api/tts", params={"text": "hello"}).status_code == 401
    # 空文本/纯表情返回 400
    assert child.get("/api/tts", params={"text": "🔊🎉"}).status_code == 400

    calls = {"n": 0}
    fake_wav = b"RIFF" + b"\x00" * 60

    def fake_synth(text: str, lang: str, out_path) -> None:
        calls["n"] += 1
        assert text == "Good job!" and lang == "en-US"
        out_path.write_bytes(fake_wav)

    monkeypatch.setattr(tts, "_synthesize_to_file", fake_synth)

    r1 = child.get("/api/tts", params={"text": "🎉 Good job!"})
    assert r1.status_code == 200
    assert r1.headers["content-type"].startswith("audio/wav")
    assert "max-age=" in r1.headers.get("cache-control", "")
    assert "blob:" in r1.headers.get("content-security-policy", "")
    assert r1.content == fake_wav

    # 第二次命中磁盘缓存，不再重复合成
    r2 = child.get("/api/tts", params={"text": "Good job!", "lang": "en-US"})
    assert r2.status_code == 200 and r2.content == fake_wav
    assert calls["n"] == 1

    health = client.get("/api/health").json()
    assert health["ok"] is True and isinstance(health["tts_backend"], bool)
    # Windows PowerShell 5.1 语法防回归 + 静态资源禁止 Cloudflare 长缓存
    assert "New-Object -TypeName System.Speech.Synthesis.SpeechSynthesizer" in tts._WIN_PS_SCRIPT
    assert "SAPI.SpVoice" in tts._WIN_PS_SCRIPT
    assert "SpeechAudioFormatInfo(" not in tts._WIN_PS_SCRIPT
    js_resp = client.get("/static/js/speech.js")
    assert js_resp.status_code == 200 and "no-store" in js_resp.headers.get("cache-control", "")


def test_bootstrap_gzip_immutable_cache_and_prewarm(client, child) -> None:
    """一站式 /api/bootstrap、版本化静态强缓存、GZip 压缩与语音预热清单校验。"""
    from pathlib import Path
    from scripts.prewarm_tts import collect_phrases
    from server import tts

    assert client.get("/api/bootstrap").status_code == 401
    b = child.get("/api/bootstrap", headers={"Accept-Encoding": "gzip"})
    assert b.status_code == 200
    assert b.headers.get("content-encoding") == "gzip"
    payload = b.json()
    assert "home" in payload and set(payload["sectors_map"].keys()) == {"literacy", "tech", "hoops", "social", "family"}
    assert sum(len(v["lessons"]) for v in payload["sectors_map"].values()) == 129
    assert all("stars" in s and "max_stars" in s for s in payload["home"]["sectors"])

    # 带 ?v= 的静态模块启用 immutable 强缓存，首页与无版本号请求保持 no-store
    v_js = client.get("/static/js/visuals.js?v=20261211e")
    assert v_js.status_code == 200 and "immutable" in v_js.headers.get("cache-control", "")
    assert "no-store" in client.get("/").headers.get("cache-control", "")

    # 常驻工作进程脚本 PS5.1 语法防回归 + 预热词条提取
    assert "-ArgumentList" in tts._WIN_DAEMON_SCRIPT
    assert "SpeechAudioFormatInfo(" not in tts._WIN_DAEMON_SCRIPT
    phrases = collect_phrases(Path(__file__).resolve().parent.parent / "content")
    assert len(phrases) >= 295
    tts.shutdown_worker()


def test_math_gym_reward_and_new_thinking_lessons(child, parent) -> None:
    """数学思维特训营 6 大模式能量奖励、家长预览零污染及新主线课校验。"""
    for lid in ("pro-26", "pro-27", "pro-28"):
        r = child.get(f"/api/lessons/{lid}")
        assert r.status_code == 200 and r.json()["subject"] == "数学"

    before = child.get("/api/home").json()["status"]["energy"]
    for idx, mode in enumerate(("schulte", "tangram", "match", "maze", "pattern", "hanoi"), 1):
        res = child.post("/api/math-gym/reward", json={"mode": mode, "energy": 8, "label": f"挑战{mode}"})
        assert res.status_code == 200 and res.json()["energy_gained"] == 8
        assert child.get("/api/home").json()["status"]["energy"] == before + idx * 8

    # 家长预览不污染孩子能量；非法模式或越界能量返回 422
    pr = parent.post("/api/math-gym/reward", json={"mode": "hanoi", "energy": 10, "label": "预览"})
    assert pr.status_code == 200 and pr.json()["preview"] is True and pr.json()["energy_gained"] == 0
    assert child.get("/api/home").json()["status"]["energy"] == before + 48
    assert child.post("/api/math-gym/reward", json={"mode": "other", "energy": 5}).status_code == 422
    assert child.post("/api/math-gym/reward", json={"mode": "schulte", "energy": 99}).status_code == 422
