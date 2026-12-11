"""学习逻辑：课程完成与评星、奖励与机甲等级、间隔复习、今日任务、屏幕时长、线下任务、家长统计。"""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

from .content import SECTORS, Lesson, OfflineTask, question_bank
from .db import Database

TZ = timezone(timedelta(hours=8))  # 北京时间，避免依赖系统时区数据
REVIEW_INTERVALS = [1, 2, 4, 7, 15]  # 第 n 次答对后隔几天再复习
LEVEL_NAMES = ["见习形态", "战斗形态", "强化形态", "飞翼形态", "终极形态"]
DEFAULT_PROFILE = {
    "nickname": "言午",
    "en_name": "Andy",
    "color": "#38e1ff",
    "interests": "机甲、恐龙、太空",
    "goal": "每天完成一次出动任务",
}
DEFAULT_LIMITS = {"daily_limit_min": 30, "night_lock_hour": 20, "morning_open_hour": 6, "rest_every_min": 15}


class LearningError(Exception):
    """学习数据提交不合法。"""


def now_local() -> datetime:
    """当前北京时间。"""
    return datetime.now(TZ)


def today_str(d: date | None = None) -> str:
    """日期字符串 YYYY-MM-DD（默认今天）。"""
    return (d or now_local().date()).isoformat()


def add_days(day: str, n: int) -> str:
    """给日期字符串加 n 天。"""
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


def stars_for(correct: int, total: int) -> int:
    """按正确率评星：≥90% 三星，≥70% 两星，其余一星；total 为 0 时抛 LearningError。"""
    if total <= 0:
        raise LearningError("没有答题记录")
    rate = correct / total
    return 3 if rate >= 0.9 else 2 if rate >= 0.7 else 1


# ---------- 状态与奖励 ----------

def energy_total(db: Database) -> int:
    """能量总数。"""
    row = db.one("SELECT COALESCE(SUM(amount),0) AS s FROM energy_log")
    return int(row["s"]) if row else 0


def level_of(parts: int) -> int:
    """机甲等级：每 4 个零件升一级，最高 5 级。"""
    return min(5, 1 + parts // 4)


def status(db: Database) -> dict[str, Any]:
    """驾驶员状态：能量、零件数、卡牌数、等级与形态名。"""
    parts = db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='part'")["n"]  # type: ignore[index]
    cards = db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='card'")["n"]  # type: ignore[index]
    lv = level_of(parts)
    return {
        "energy": energy_total(db),
        "parts": parts,
        "cards": cards,
        "level": lv,
        "form": LEVEL_NAMES[lv - 1],
        "next_level_parts": None if lv >= 5 else lv * 4,
    }


def profile(db: Database) -> dict[str, Any]:
    """驾驶员档案（缺省值补齐）。"""
    return {**DEFAULT_PROFILE, **(db.get_setting("profile", {}) or {})}


def limits(db: Database) -> dict[str, int]:
    """时长限制设置（缺省值补齐）。"""
    return {**DEFAULT_LIMITS, **(db.get_setting("limits", {}) or {})}


def _grant(db: Database, kind: str, item_id: str) -> bool:
    """发放零件或卡牌；已拥有返回 False。"""
    if db.one("SELECT 1 FROM rewards WHERE kind=? AND item_id=?", (kind, item_id)):
        return False
    db.execute("INSERT INTO rewards(kind, item_id, at) VALUES(?,?,?)", (kind, item_id, time.time()))
    return True


def _add_energy(db: Database, amount: int, reason: str) -> None:
    """记一笔能量。"""
    db.execute("INSERT INTO energy_log(amount, reason, at) VALUES(?,?,?)", (amount, reason, time.time()))


# ---------- 课程完成 ----------

def complete_lesson(db: Database, lesson: Lesson, results: list[dict[str, Any]], day: str | None = None) -> dict[str, Any]:
    """记录一节课的答题结果，评星、发奖励、把错题放进复习舱。

    results 每项为 {"qkey": "p0"/"b1"/"practice", "correct": bool}；
    qkey 不属于本课时抛 LearningError。
    """
    day = day or today_str()
    bank = question_bank(lesson)
    if not results:
        raise LearningError("没有答题记录")
    correct = 0
    for r in results:
        qkey, ok = str(r.get("qkey", "")), bool(r.get("correct"))
        if qkey == "practice":
            skill = lesson.practice.skill or lesson.skills[0]
        elif qkey in bank:
            skill = bank[qkey].skill
        else:
            raise LearningError(f"题目编号 {qkey} 不属于课程 {lesson.id}")
        correct += ok
        db.execute(
            "INSERT INTO answers(lesson_id, qkey, skill, correct, at, day) VALUES(?,?,?,?,?,?)",
            (lesson.id, qkey, skill, int(ok), time.time(), day),
        )
        if not ok and qkey in bank:
            db.execute(
                "INSERT INTO review_items(lesson_id, qkey, stage, due_day) VALUES(?,?,0,?) "
                "ON CONFLICT(lesson_id, qkey) DO UPDATE SET stage=0, due_day=excluded.due_day",
                (lesson.id, qkey, add_days(day, 1)),
            )
    stars = stars_for(correct, len(results))
    before = status(db)
    prev = db.one("SELECT best_stars, times FROM lesson_progress WHERE lesson_id=?", (lesson.id,))
    db.execute(
        "INSERT INTO lesson_progress(lesson_id, best_stars, times, last_at) VALUES(?,?,1,?) "
        "ON CONFLICT(lesson_id) DO UPDATE SET best_stars=MAX(best_stars, excluded.best_stars), "
        "times=times+1, last_at=excluded.last_at",
        (lesson.id, stars, time.time()),
    )
    gained = 5 + 5 * stars if not prev else 3 + stars
    _add_energy(db, gained, f"完成课程 {lesson.title}")
    new_part = _grant(db, "part", lesson.reward.part)
    new_card = _grant(db, "card", lesson.reward.card)
    after = status(db)
    return {
        "stars": stars,
        "correct": correct,
        "total": len(results),
        "energy_gained": gained,
        "new_part": lesson.reward.part_name if new_part else None,
        "new_card": lesson.reward.card_name if new_card else None,
        "level_up": after["level"] > before["level"],
        "status": after,
    }


def lesson_progress(db: Database) -> dict[str, dict[str, Any]]:
    """所有课程的进度：lesson_id → {best_stars, times}。"""
    return {r["lesson_id"]: r for r in db.all("SELECT lesson_id, best_stars, times FROM lesson_progress")}


# ---------- 复习舱 ----------

def due_reviews(db: Database, lessons: dict[str, Lesson], day: str | None = None, limit: int = 10) -> list[dict[str, Any]]:
    """今天到期的复习题（课程已下架的题目自动跳过）。"""
    day = day or today_str()
    out = []
    for r in db.all("SELECT lesson_id, qkey, stage FROM review_items WHERE due_day<=? ORDER BY due_day", (day,)):
        lesson = lessons.get(r["lesson_id"])
        q = question_bank(lesson).get(r["qkey"]) if lesson else None
        if q:
            out.append({"lesson_id": r["lesson_id"], "lesson_title": lesson.title, "qkey": r["qkey"],  # type: ignore[union-attr]
                        "stage": r["stage"], "question": q.model_dump()})
        if len(out) >= limit:
            break
    return out


def submit_reviews(db: Database, results: list[dict[str, Any]], day: str | None = None) -> dict[str, Any]:
    """提交复习结果：答对进入下一间隔，答满 5 轮即“已掌握”；答错回到第一轮。"""
    day = day or today_str()
    mastered = correct = 0
    for r in results:
        lid, qkey, ok = str(r.get("lesson_id")), str(r.get("qkey")), bool(r.get("correct"))
        row = db.one("SELECT stage FROM review_items WHERE lesson_id=? AND qkey=?", (lid, qkey))
        if not row:
            raise LearningError(f"复习题不存在：{lid}/{qkey}")
        skill_row = db.one("SELECT skill FROM answers WHERE lesson_id=? AND qkey=? LIMIT 1", (lid, qkey))
        db.execute(
            "INSERT INTO answers(lesson_id, qkey, skill, correct, at, day) VALUES(?,?,?,?,?,?)",
            (lid, qkey, skill_row["skill"] if skill_row else "", int(ok), time.time(), day),
        )
        if ok:
            correct += 1
            stage = row["stage"] + 1
            if stage >= len(REVIEW_INTERVALS):
                db.execute("DELETE FROM review_items WHERE lesson_id=? AND qkey=?", (lid, qkey))
                mastered += 1
            else:
                db.execute("UPDATE review_items SET stage=?, due_day=? WHERE lesson_id=? AND qkey=?",
                           (stage, add_days(day, REVIEW_INTERVALS[stage]), lid, qkey))
        else:
            db.execute("UPDATE review_items SET stage=0, due_day=? WHERE lesson_id=? AND qkey=?",
                       (add_days(day, 1), lid, qkey))
    if correct:
        _add_energy(db, 2 * correct, "复习舱")
    return {"correct": correct, "total": len(results), "mastered": mastered, "energy_gained": 2 * correct}


# ---------- 今日任务 ----------

def today_tasks(db: Database, lessons: dict[str, Lesson], offline: list[OfflineTask], day: str | None = None) -> dict[str, Any]:
    """今日任务：最多 2 节新课（优先完成得少的板块）+ 到期复习 + 1 个线下任务。"""
    day = day or today_str()
    done = lesson_progress(db)
    done_today = {r["lesson_id"] for r in db.all("SELECT DISTINCT lesson_id FROM answers WHERE day=?", (day,))}
    by_sector: dict[str, list[Lesson]] = {s: [] for s in SECTORS}
    for lesson in sorted(lessons.values(), key=lambda x: x.order):
        by_sector[lesson.sector].append(lesson)
    # 统计时不算今天完成的课，保证今天的任务列表在完成后不跳变
    count = {s: sum(1 for x in ls if x.id in done and x.id not in done_today) for s, ls in by_sector.items()}
    picks: list[dict[str, Any]] = []
    for s in sorted(SECTORS, key=lambda k: (count[k], list(SECTORS).index(k))):
        nxt = next((x for x in by_sector[s] if x.id not in done or x.id in done_today), None)
        if nxt and len(picks) < 2:
            picks.append({"id": nxt.id, "title": nxt.title, "sector": s, "subject": nxt.subject,
                          "done": nxt.id in done_today})
    idx = date.fromisoformat(day).toordinal() % max(1, len(offline))
    task = offline[idx] if offline else None
    task_status = None
    if task:
        row = db.one("SELECT status FROM offline_log WHERE task_id=? AND day=? ORDER BY id DESC LIMIT 1", (task.id, day))
        task_status = row["status"] if row else None
    return {
        "lessons": picks,
        "review_due": len(due_reviews(db, lessons, day, limit=99)),
        "offline": ({**task.model_dump(), "status": task_status} if task else None),
    }


# ---------- 屏幕时长 ----------

def add_screen_time(db: Database, seconds: int, day: str | None = None) -> int:
    """累加今日使用秒数（单次最多计 60 秒，防止异常上报），返回今日累计。"""
    day = day or today_str()
    seconds = max(0, min(60, int(seconds)))
    db.execute(
        "INSERT INTO screen_time(day, seconds) VALUES(?,?) "
        "ON CONFLICT(day) DO UPDATE SET seconds=seconds+excluded.seconds",
        (day, seconds),
    )
    return int(db.one("SELECT seconds FROM screen_time WHERE day=?", (day,))["seconds"])  # type: ignore[index]


def screen_check(db: Database, at: datetime | None = None) -> dict[str, Any]:
    """判断孩子现在能否使用：夜间锁定、每日时长上限（含家长当日加时）。"""
    at = at or now_local()
    day = today_str(at.date())
    lim = limits(db)
    used = db.one("SELECT seconds FROM screen_time WHERE day=?", (day,))
    used_s = int(used["seconds"]) if used else 0
    bonus = int(db.get_setting(f"bonus_{day}", 0) or 0)
    limit_s = (lim["daily_limit_min"] + bonus) * 60
    res = {"used_min": round(used_s / 60, 1), "limit_min": lim["daily_limit_min"] + bonus,
           "rest_every_min": lim["rest_every_min"], "allowed": True, "reason": ""}
    if at.hour >= lim["night_lock_hour"] or at.hour < lim["morning_open_hour"]:
        res.update(allowed=False, reason=f"机甲基地 {lim['night_lock_hour']}:00 后进入休眠，明天早上见！")
    elif used_s >= limit_s:
        res.update(allowed=False, reason="今天的能量已经用完啦，去休息、运动或者看看书吧！")
    return res


# ---------- 线下任务 ----------

def submit_offline(db: Database, task: OfflineTask, day: str | None = None) -> str:
    """孩子提交线下任务完成（同一天同一任务只能提交一次），返回状态。"""
    day = day or today_str()
    row = db.one("SELECT status FROM offline_log WHERE task_id=? AND day=? AND status!='rejected'", (task.id, day))
    if row:
        return str(row["status"])
    db.execute("INSERT INTO offline_log(task_id, day, status, at) VALUES(?,?, 'pending', ?)", (task.id, day, time.time()))
    return "pending"


def review_offline(db: Database, log_id: int, approve: bool, tasks: dict[str, OfflineTask]) -> str:
    """家长确认或退回线下任务；确认时发能量。记录不存在或已处理时抛 LearningError。"""
    row = db.one("SELECT task_id, status FROM offline_log WHERE id=?", (log_id,))
    if not row or row["status"] != "pending":
        raise LearningError("这条线下任务不存在或已经处理过")
    status_ = "approved" if approve else "rejected"
    db.execute("UPDATE offline_log SET status=? WHERE id=?", (status_, log_id))
    task = tasks.get(row["task_id"])
    if approve and task:
        _add_energy(db, task.energy, f"线下任务 {task.title}")
    return status_


# ---------- 家长统计 ----------

def parent_overview(db: Database, lessons: dict[str, Lesson], skills: dict[str, str], tasks: dict[str, OfflineTask]) -> dict[str, Any]:
    """家长端总览：近 7 天时长、板块进度与正确率、能力点掌握度、待确认线下任务、成长记录。"""
    today = today_str()
    days = [add_days(today, -i) for i in range(6, -1, -1)]
    st = {r["day"]: r["seconds"] for r in db.all("SELECT day, seconds FROM screen_time WHERE day>=?", (days[0],))}
    progress = lesson_progress(db)
    sectors = []
    for key, meta in SECTORS.items():
        ids = [x.id for x in lessons.values() if x.sector == key]
        acc = db.one(
            f"SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c FROM answers WHERE lesson_id IN ({','.join('?' * len(ids))})",
            tuple(ids),
        ) if ids else {"n": 0, "c": 0}
        sectors.append({"key": key, **meta, "total": len(ids), "done": sum(1 for i in ids if i in progress),
                        "accuracy": round(acc["c"] / acc["n"] * 100) if acc and acc["n"] else None})  # type: ignore[index]
    skill_rows = db.all("SELECT skill, COUNT(*) AS n, SUM(correct) AS c FROM answers WHERE skill!='' GROUP BY skill")
    skill_list = [{"id": r["skill"], "name": skills.get(r["skill"], r["skill"]), "n": r["n"],
                   "accuracy": round(r["c"] / r["n"] * 100)} for r in skill_rows]
    pending = [{**r, "title": tasks[r["task_id"]].title if r["task_id"] in tasks else r["task_id"]}
               for r in db.all("SELECT id, task_id, day FROM offline_log WHERE status='pending' ORDER BY id")]
    return {
        "profile": profile(db),
        "status": status(db),
        "limits": limits(db),
        "screen": [{"day": d, "minutes": round(st.get(d, 0) / 60, 1)} for d in days],
        "sectors": sectors,
        "skills": sorted(skill_list, key=lambda x: x["accuracy"]),
        "review_items": db.one("SELECT COUNT(*) AS n FROM review_items")["n"],  # type: ignore[index]
        "pending_offline": pending,
        "growth": db.all("SELECT day, height_cm, weight_kg, note FROM growth_records ORDER BY day DESC LIMIT 10"),
        "bonus_today": int(db.get_setting(f"bonus_{today}", 0) or 0),
    }
