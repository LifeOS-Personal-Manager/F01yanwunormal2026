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
    assert {s["key"] for s in d["sectors"]} == {"general", "exp", "pro", "quality"}
    assert sum(s["total"] for s in d["sectors"]) == 20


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
    assert d["growth"][0]["height_cm"] == 122.5 and len(d["screen"]) == 7 and len(d["lessons"]) == 20


def test_share_link(parent, client) -> None:
    token = parent.post("/api/parent/share").json()["token"]
    d = client.get(f"/api/share/{token}").json()
    assert d["lessons_total"] == 20 and "nickname" in d
    assert client.get("/api/share/invalid-token").status_code == 404


def test_frontend_and_headers(client) -> None:
    r = client.get("/")
    assert r.status_code == 200 and "云学堂特攻队" in r.text
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert client.get("/static/js/app.js").status_code == 200
    assert client.get("/static/nope.js").status_code == 404
    assert client.get("/api/health").json()["lessons"] == 20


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
    assert len(lessons) == 20
    assert {x.practice.type for x in lessons.values()} == {"choice", "listen", "match", "sort", "speed", "scenario"}
