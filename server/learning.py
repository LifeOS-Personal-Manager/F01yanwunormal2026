"""学习逻辑：学段计算、课程完成与评星、五态掌握与毕业、长期稀疏抽查、间隔复习、今日任务、屏幕时长、线下任务、家长统计。"""

from __future__ import annotations

import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

from .content import SECTORS, STAGE_NAMES, STAGES, Lesson, OfflineTask, question_bank, stage_index
from .db import Database

TZ = timezone(timedelta(hours=8))  # 北京时间，避免依赖系统时区数据
REVIEW_INTERVALS = [1, 2, 4, 7, 15]  # 第 n 次答对后隔几天再复习
SPOT_CHECK_DAYS = [30, 90, 180]      # 毕业后长期稀疏抽查天数
DAILY_SPOT_CHECK_LIMIT = 2           # 每天混入复习的毕业抽查上限
LEVEL_NAMES = ["见习形态", "战斗形态", "强化形态", "飞翼形态", "终极形态"]

LESSON_STATES = ("not_started", "learning", "reviewing", "mastered", "graduated")
STATE_LABELS: dict[str, str] = {
    "not_started": "未开始",
    "learning": "学习中",
    "reviewing": "复习中",
    "mastered": "已掌握",
    "graduated": "已毕业",
}

DEFAULT_PROFILE = {
    "nickname": "言午",
    "en_name": "Andy",
    "color": "#38e1ff",
    "interests": "机甲、恐龙、太空",
    "goal": "每天完成一次出动任务",
}
PUBLIC_PROFILE_KEYS = ("nickname", "en_name", "color", "interests", "goal")
DEFAULT_LIMITS = {"daily_limit_min": 30, "night_lock_hour": 20, "morning_open_hour": 6, "rest_every_min": 15}


class LearningError(Exception):
    """学习数据或档案参数提交不合法。"""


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


# ---------- 成长档案与学段计算（D33） ----------

def parse_birth_input(birth: str | date) -> tuple[int, int, int, str]:
    """解析并校验出生年月（YYYY-MM）或出生日期（YYYY-MM-DD / date），返回 (年, 月, 日, 规范字符串)。"""
    if isinstance(birth, date):
        return birth.year, birth.month, birth.day, birth.isoformat()
    s = str(birth).strip()
    m_ym = re.fullmatch(r"(\d{4})-(\d{2})", s)
    if m_ym:
        y, mo = int(m_ym.group(1)), int(m_ym.group(2))
        if not (1990 <= y <= 2100 and 1 <= mo <= 12):
            raise LearningError("出生年月超出有效范围（格式 YYYY-MM）")
        return y, mo, 1, f"{y:04d}-{mo:02d}"
    m_ymd = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m_ymd:
        try:
            dt = date.fromisoformat(s)
        except ValueError as e:
            raise LearningError("出生日期不是有效日历日期") from e
        if not (1990 <= dt.year <= 2100):
            raise LearningError("出生年份超出有效范围")
        return dt.year, dt.month, dt.day, dt.isoformat()
    raise LearningError("出生年月格式应为 YYYY-MM（或 YYYY-MM-DD）")


def compute_stage(
    birth: str | date | None,
    ref_day: str | date | None = None,
    override: str | None = None,
) -> str:
    """按“9 月 1 日前满 6 周岁入一年级、每年 9 月升学年、2 月换下学期”计算学段编码（K / G1A…G6B）。

    - 若家长设置了手动覆盖 override，直接返回该学段；
    - 未填写出生年月且无覆盖时，默认返回 G1A；
    - 8 月 31 日及之前出生（month <= 8）在满 6 周岁当年 9 月入 G1A；9 月 1 日及之后出生顺延至次年 9 月入 G1A。
    """
    ov = (override or "").strip()
    if ov:
        if ov not in STAGES:
            raise LearningError(f"不支持的学段编码：{ov}")
        return ov
    if birth is None or (isinstance(birth, str) and not birth.strip()):
        return "G1A"

    by, bm, bd, _ = parse_birth_input(birth)
    if isinstance(ref_day, date):
        ref = ref_day
    elif isinstance(ref_day, str) and ref_day.strip():
        try:
            ref = date.fromisoformat(ref_day.strip())
        except ValueError as e:
            raise LearningError("参考日期格式错误") from e
    else:
        ref = now_local().date()

    # 9 月 1 日前满 6 周岁：第 6 个生日 (by + 6, bm, bd) < (by + 6, 9, 1) <=> bm < 9
    sixth_bday_before_sep1 = (bm, bd) < (9, 1)
    grade1_year = by + 6 if sixth_bday_before_sep1 else by + 7

    if ref.month >= 9:
        acad_start_year = ref.year
        semester = "A"
    elif ref.month == 1:
        acad_start_year = ref.year - 1
        semester = "A"
    else:
        # 2 月至 8 月为本学年下学期（B）
        acad_start_year = ref.year - 1
        semester = "B"

    grade = acad_start_year - grade1_year + 1
    if grade < 1:
        return "K"
    if grade > 6:
        return "G6B"
    return f"G{grade}{semester}"


def growth_stage_settings(db: Database) -> dict[str, str]:
    """读取仅限家长端使用的成长档案设置（出生年月只存本机数据库，不外泄给孩子端）。"""
    raw = db.get_setting("growth_profile", {}) or {}
    return {
        "birth_date": str(raw.get("birth_date") or "").strip(),
        "stage_override": str(raw.get("stage_override") or "").strip(),
    }


def current_stage(db: Database, ref_day: str | date | None = None) -> str:
    """返回孩子当前生效学段编码（K / G1A…G6B）。"""
    gs = growth_stage_settings(db)
    try:
        return compute_stage(gs["birth_date"] or None, ref_day=ref_day, override=gs["stage_override"] or None)
    except LearningError:
        return "G1A"


# ---------- 状态与奖励 ----------

def energy_total(db: Database) -> int:
    """能量总数。"""
    row = db.one("SELECT COALESCE(SUM(amount),0) AS s FROM energy_log")
    return int(row["s"]) if row else 0


def level_of(parts: int) -> int:
    """机甲等级：每 4 个零件升一级，最高 5 级。"""
    return min(5, 1 + parts // 4)


def streak_days(db: Database, day: str | None = None) -> int:
    """计算连续出动天数（有答题或通过的线下任务即计为活跃日；今天未开始时从昨天续算）。"""
    today = day or today_str()
    rows = db.all(
        "SELECT DISTINCT day FROM answers UNION SELECT DISTINCT day FROM offline_log WHERE status='approved'"
    )
    active = {str(r["day"]) for r in rows if r.get("day")}
    if not active:
        return 0
    cur = today if today in active else add_days(today, -1)
    if cur not in active:
        return 0
    streak = 0
    while cur in active:
        streak += 1
        cur = add_days(cur, -1)
    return streak


def status(db: Database) -> dict[str, Any]:
    """驾驶员状态：能量、零件数、卡牌数、等级、形态名、连续出动天数与毕业课数。"""
    parts = db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='part'")["n"]  # type: ignore[index]
    cards = db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='card'")["n"]  # type: ignore[index]
    grads = db.one("SELECT COUNT(*) AS n FROM lesson_graduations")["n"]  # type: ignore[index]
    lv = level_of(parts)
    return {
        "energy": energy_total(db),
        "parts": parts,
        "cards": cards,
        "graduated_lessons": grads,
        "level": lv,
        "form": LEVEL_NAMES[lv - 1],
        "next_level_parts": None if lv >= 5 else lv * 4,
        "streak_days": streak_days(db),
    }


def profile(db: Database) -> dict[str, Any]:
    """孩子端安全档案（严格剥离出生年月等私密字段，仅附带当前生效学段编码与名称）。"""
    saved = db.get_setting("profile", {}) or {}
    clean = {k: saved.get(k, DEFAULT_PROFILE[k]) for k in PUBLIC_PROFILE_KEYS}
    stg = current_stage(db)
    return {
        **DEFAULT_PROFILE,
        **clean,
        "stage": stg,
        "stage_name": STAGE_NAMES.get(stg, stg),
    }


def parent_profile(db: Database, ref_day: str | date | None = None) -> dict[str, Any]:
    """家长端完整档案：含出生年月、自动推算学段与手动覆盖学段（仅家长接口可读取）。"""
    base = profile(db)
    gs = growth_stage_settings(db)
    birth = gs["birth_date"]
    override = gs["stage_override"]
    try:
        auto_stg = compute_stage(birth or None, ref_day=ref_day, override=None)
    except LearningError:
        auto_stg = "G1A"
    eff_stg = compute_stage(birth or None, ref_day=ref_day, override=override or None) if (birth or override) else "G1A"
    return {
        **base,
        "stage": eff_stg,
        "stage_name": STAGE_NAMES.get(eff_stg, eff_stg),
        "birth_date": birth,
        "stage_override": override,
        "auto_stage": auto_stg,
        "auto_stage_name": STAGE_NAMES.get(auto_stg, auto_stg),
    }


def save_parent_profile(db: Database, payload: dict[str, Any], ref_day: str | date | None = None) -> dict[str, Any]:
    """校验并保存家长提交的驾驶员档案与出生年月/学段覆盖（出生年月单独隔离存储）。"""
    birth_raw = str(payload.get("birth_date") or "").strip()
    norm_birth = ""
    if birth_raw:
        by, bm, bd, norm_birth = parse_birth_input(birth_raw)
        ref = date.fromisoformat(ref_day) if isinstance(ref_day, str) and ref_day else (ref_day if isinstance(ref_day, date) else now_local().date())
        if date(by, bm, bd) > ref:
            raise LearningError("出生日期不能晚于今天")

    override_raw = str(payload.get("stage_override") or "").strip()
    if override_raw and override_raw not in STAGES:
        raise LearningError(f"不支持的学段覆盖编码：{override_raw}")

    pub_data = {k: payload.get(k, DEFAULT_PROFILE[k]) for k in PUBLIC_PROFILE_KEYS}
    with db.transaction():
        db.set_setting("profile", pub_data)
        db.set_setting("growth_profile", {"birth_date": norm_birth, "stage_override": override_raw})
    return parent_profile(db, ref_day=ref_day)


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


# ---------- 五态掌握与毕业状态机（D34） ----------

def lesson_progress(db: Database) -> dict[str, dict[str, Any]]:
    """所有课程的进度：lesson_id → {best_stars, times, first_day}。"""
    return {r["lesson_id"]: r for r in db.all("SELECT lesson_id, best_stars, times, first_day FROM lesson_progress")}


def lesson_graduations(db: Database) -> dict[str, dict[str, Any]]:
    """所有已毕业课程：lesson_id → {graduated_day, spot_stage, last_spot_day, source}。"""
    return {
        r["lesson_id"]: r
        for r in db.all("SELECT lesson_id, graduated_day, spot_stage, last_spot_day, source FROM lesson_graduations")
    }


def active_review_counts(db: Database) -> dict[str, int]:
    """每节课在复习舱中尚未答满 5 轮的活跃复习题数量。"""
    return {
        str(r["lesson_id"]): int(r["n"])
        for r in db.all("SELECT lesson_id, COUNT(*) AS n FROM review_items GROUP BY lesson_id")
    }


def _maybe_graduate_lesson(db: Database, lesson_id: str, day: str, source: str = "auto") -> bool:
    """检查单节课是否满足毕业条件（三星且无未完成复习题）；满足且未毕业则登记毕业并返回 True。"""
    if db.one("SELECT 1 FROM lesson_graduations WHERE lesson_id=?", (lesson_id,)):
        return False
    prog = db.one("SELECT best_stars FROM lesson_progress WHERE lesson_id=?", (lesson_id,))
    if not prog or int(prog["best_stars"]) < 3:
        return False
    pending = db.one("SELECT COUNT(*) AS n FROM review_items WHERE lesson_id=?", (lesson_id,))
    if pending and int(pending["n"]) > 0:
        return False
    db.execute(
        "INSERT INTO lesson_graduations(lesson_id, graduated_day, spot_stage, last_spot_day, source, updated_at) "
        "VALUES(?, ?, 0, '', ?, ?)",
        (lesson_id, day, source, time.time()),
    )
    return True


def compute_lesson_states(
    lessons: dict[str, Lesson],
    progress: dict[str, dict[str, Any]],
    grads: dict[str, dict[str, Any]],
    rev_counts: dict[str, int],
) -> dict[str, str]:
    """计算全部课程的五态（not_started / learning / reviewing / mastered / graduated）。"""
    out: dict[str, str] = {}
    for lid in lessons:
        rev_n = rev_counts.get(lid, 0)
        if rev_n > 0:
            out[lid] = "reviewing"
        elif lid in grads:
            out[lid] = "graduated"
        elif lid not in progress:
            out[lid] = "not_started"
        else:
            stars = int(progress[lid].get("best_stars") or 0)
            if stars >= 3:
                out[lid] = "graduated"
            elif stars >= 2:
                out[lid] = "mastered"
            else:
                out[lid] = "learning"
    return out


def lesson_states(db: Database, lessons: dict[str, Lesson]) -> dict[str, str]:
    """从数据库读取并计算每节课的当前五态。"""
    return compute_lesson_states(lessons, lesson_progress(db), lesson_graduations(db), active_review_counts(db))


def skill_states(
    db: Database,
    lessons: dict[str, Lesson],
    skills: dict[str, str] | None = None,
    l_states: dict[str, str] | None = None,
) -> dict[str, str]:
    """计算每个能力点的五态（未开始 / 学习中 / 复习中 / 已掌握 / 已毕业）。"""
    ls_map = l_states if l_states is not None else lesson_states(db, lessons)
    by_skill: dict[str, list[str]] = {}
    for lesson in lessons.values():
        for sk in lesson.skills:
            by_skill.setdefault(sk, []).append(lesson.id)
    answered = {str(r["skill"]) for r in db.all("SELECT DISTINCT skill FROM answers WHERE skill!=''")}
    all_skill_ids = set(skills.keys()) if skills else set(by_skill.keys()) | answered
    out: dict[str, str] = {}
    for sk in all_skill_ids:
        lids = by_skill.get(sk, [])
        if not lids:
            out[sk] = "learning" if sk in answered else "not_started"
            continue
        sts = [ls_map.get(lid, "not_started") for lid in lids]
        if all(s == "graduated" for s in sts):
            out[sk] = "graduated"
        elif any(s == "reviewing" for s in sts):
            out[sk] = "reviewing"
        elif all(s in ("mastered", "graduated") for s in sts):
            out[sk] = "mastered"
        elif any(s != "not_started" for s in sts) or sk in answered:
            out[sk] = "learning"
        else:
            out[sk] = "not_started"
    return out


def compute_unlock_map(
    db: Database,
    lessons: dict[str, Lesson],
    skills: dict[str, str] | None = None,
    ref_day: str | None = None,
) -> dict[str, dict[str, Any]]:
    """统一计算所有课程在各模块内的解锁状态、五态与学段标签。

    规则（D20–D22 + D33）：
    1. 同模块同学科按 order 依次解锁（每科第 1 课默认开启）；已学或已毕业课程永不回锁。
    2. 当前及更低学段课程直接遵循学科链解锁；
    3. 下一学段课程（如当前 G1A 时的 G1B 课）在其前置能力点（prereq，未填则取同科前置课能力点）全部达“已掌握/已毕业”时提前解锁。
    """
    cur_stg = current_stage(db, ref_day=ref_day)
    cur_idx = stage_index(cur_stg)
    prog = lesson_progress(db)
    grads = lesson_graduations(db)
    rev_counts = active_review_counts(db)
    l_states = compute_lesson_states(lessons, prog, grads, rev_counts)
    sk_states = skill_states(db, lessons, skills=skills, l_states=l_states)

    result: dict[str, dict[str, Any]] = {}
    for sec_key in SECTORS:
        sec_items = sorted((x for x in lessons.values() if x.sector == sec_key), key=lambda x: x.order)
        subj_chain_open: dict[str, bool] = {}
        subj_prior_skills: dict[str, list[str]] = {}
        for x in sec_items:
            if x.subject not in subj_chain_open:
                subj_chain_open[x.subject] = True
                subj_prior_skills[x.subject] = []
            has_done = (x.id in prog) or (x.id in grads)
            l_idx = stage_index(x.stage)
            if has_done:
                stage_open = True
            elif l_idx <= cur_idx:
                stage_open = True
            elif l_idx == cur_idx + 1:
                reqs = list(x.prereq) if x.prereq else list(subj_prior_skills[x.subject])
                stage_open = bool(reqs) and all(sk_states.get(sk) in ("mastered", "graduated") for sk in reqs)
            else:
                stage_open = False

            unlocked = has_done or (subj_chain_open[x.subject] and stage_open)
            p = prog.get(x.id)
            st_code = l_states.get(x.id, "not_started")
            stars_val = 3 if (x.id in grads and not p) else (int(p["best_stars"]) if p else 0)
            result[x.id] = {
                "unlocked": unlocked,
                "stage_open": stage_open,
                "early_unlocked": bool(unlocked and l_idx > cur_idx),
                "state": st_code,
                "state_label": STATE_LABELS[st_code],
                "graduated": st_code == "graduated",
                "stars": stars_val,
            }
            subj_chain_open[x.subject] = has_done
            for sk in x.skills:
                if sk not in subj_prior_skills[x.subject]:
                    subj_prior_skills[x.subject].append(sk)
    return result


def set_lesson_graduation(db: Database, lesson: Lesson, action: str, day: str | None = None) -> dict[str, Any]:
    """家长端手动控制课程状态：action='graduate'（标记已毕业）或 'relearn'（重新学习）。"""
    day = day or today_str()
    now_ts = time.time()
    if action not in ("graduate", "relearn"):
        raise LearningError(f"不支持的毕业操作：{action}")
    with db.transaction():
        if action == "graduate":
            db.execute("DELETE FROM review_items WHERE lesson_id=?", (lesson.id,))
            db.execute(
                "INSERT INTO lesson_progress(lesson_id, best_stars, times, last_at, first_day) VALUES(?, 3, 0, ?, '') "
                "ON CONFLICT(lesson_id) DO UPDATE SET best_stars=MAX(best_stars, 3), last_at=excluded.last_at",
                (lesson.id, now_ts),
            )
            db.execute(
                "INSERT INTO lesson_graduations(lesson_id, graduated_day, spot_stage, last_spot_day, source, updated_at) "
                "VALUES(?, ?, 0, '', 'parent', ?) "
                "ON CONFLICT(lesson_id) DO UPDATE SET graduated_day=excluded.graduated_day, "
                "spot_stage=0, last_spot_day='', source='parent', updated_at=excluded.updated_at",
                (lesson.id, day, now_ts),
            )
            state_code = "graduated"
        else:
            db.execute("DELETE FROM lesson_graduations WHERE lesson_id=?", (lesson.id,))
            db.execute("DELETE FROM review_items WHERE lesson_id=?", (lesson.id,))
            db.execute("DELETE FROM lesson_progress WHERE lesson_id=?", (lesson.id,))
            state_code = "not_started"
    return {
        "lesson_id": lesson.id,
        "state": state_code,
        "state_label": STATE_LABELS[state_code],
        "graduated": state_code == "graduated",
    }


# ---------- 课程完成 ----------

def _validate_lesson_results(lesson: Lesson, results: list[dict[str, Any]]) -> list[tuple[str, str, bool]]:
    """校验一节课的答题提交列表，返回 (qkey, skill, correct) 列表；任一非法则抛 LearningError。"""
    if not results:
        raise LearningError("没有答题记录")
    bank = question_bank(lesson)
    parsed: list[tuple[str, str, bool]] = []
    for r in results:
        qkey, ok = str(r.get("qkey", "")), bool(r.get("correct"))
        if qkey == "practice":
            skill = lesson.practice.skill or lesson.skills[0]
        elif qkey in bank:
            skill = bank[qkey].skill
        else:
            raise LearningError(f"题目编号 {qkey} 不属于课程 {lesson.id}")
        parsed.append((qkey, skill, ok))
    return parsed


def preview_lesson(db: Database, lesson: Lesson, results: list[dict[str, Any]]) -> dict[str, Any]:
    """家长预览模式下计算课程得分，不写入任何学习记录、奖励或错题。"""
    parsed = _validate_lesson_results(lesson, results)
    correct = sum(1 for _, _, ok in parsed if ok)
    stars = stars_for(correct, len(parsed))
    return {
        "preview": True,
        "stars": stars,
        "correct": correct,
        "total": len(parsed),
        "energy_gained": 0,
        "new_part": None,
        "new_card": None,
        "level_up": False,
        "graduated": False,
        "replayed_graduated": False,
        "status": status(db),
    }


def complete_lesson(db: Database, lesson: Lesson, results: list[dict[str, Any]], day: str | None = None) -> dict[str, Any]:
    """原子记录一节课的答题结果，评星、发奖励、把错题放进复习舱，并在达标时自动毕业。

    - 已毕业课程自愿重玩时保留毕业状态且不计入今日新课任务；
    - 未毕业课程若达三星且无待复习题，立即进入“已毕业”并开启 30/90/180 天抽查计时。
    """
    day = day or today_str()
    bank = question_bank(lesson)
    parsed = _validate_lesson_results(lesson, results)
    correct = sum(1 for _, _, ok in parsed if ok)
    stars = stars_for(correct, len(parsed))
    now_ts = time.time()
    newly_graduated = False
    with db.transaction():
        before = status(db)
        was_graduated = db.one("SELECT 1 FROM lesson_graduations WHERE lesson_id=?", (lesson.id,)) is not None
        for qkey, skill, ok in parsed:
            db.execute(
                "INSERT INTO answers(lesson_id, qkey, skill, correct, at, day) VALUES(?,?,?,?,?,?)",
                (lesson.id, qkey, skill, int(ok), now_ts, day),
            )
            if not was_graduated and not ok and qkey in bank:
                db.execute(
                    "INSERT INTO review_items(lesson_id, qkey, stage, due_day) VALUES(?,?,0,?) "
                    "ON CONFLICT(lesson_id, qkey) DO UPDATE SET stage=0, due_day=excluded.due_day",
                    (lesson.id, qkey, add_days(day, 1)),
                )
        prev = db.one("SELECT best_stars, times FROM lesson_progress WHERE lesson_id=?", (lesson.id,))
        first_day_val = "" if was_graduated else day
        db.execute(
            "INSERT INTO lesson_progress(lesson_id, best_stars, times, last_at, first_day) VALUES(?,?,1,?,?) "
            "ON CONFLICT(lesson_id) DO UPDATE SET best_stars=MAX(best_stars, excluded.best_stars), "
            "times=times+1, last_at=excluded.last_at, "
            "first_day=CASE WHEN first_day='' AND excluded.first_day!='' THEN excluded.first_day ELSE first_day END",
            (lesson.id, stars, now_ts, first_day_val),
        )
        if was_graduated:
            gained = 0
        else:
            gained = 5 + 5 * stars if not prev else 3 + stars
            _add_energy(db, gained, f"完成课程 {lesson.title}")
        new_part = _grant(db, "part", lesson.reward.part)
        new_card = _grant(db, "card", lesson.reward.card)
        if not was_graduated:
            newly_graduated = _maybe_graduate_lesson(db, lesson.id, day, source="auto")
        is_grad = was_graduated or newly_graduated
        after = status(db)
    return {
        "preview": False,
        "stars": stars,
        "correct": correct,
        "total": len(parsed),
        "energy_gained": gained,
        "new_part": lesson.reward.part_name if new_part else None,
        "new_card": lesson.reward.card_name if new_card else None,
        "level_up": after["level"] > before["level"],
        "graduated": is_grad,
        "newly_graduated": newly_graduated,
        "replayed_graduated": was_graduated,
        "status": after,
    }


# ---------- 复习舱与长期稀疏抽查（D34） ----------

def spot_qkey_for(lesson: Lesson, spot_stage: int) -> str | None:
    """为已毕业课程的第 spot_stage 轮长期抽查确定性挑选 1 道题目（30/90/180 天轮换不同题）。"""
    b_keys = [f"b{i}" for i in range(len(lesson.battle.questions))]
    p_keys = [f"p{i}" for i in range(len(lesson.practice.questions))]
    keys = b_keys + p_keys
    if not keys:
        return None
    return keys[int(spot_stage) % len(keys)]


def _due_spot_checks(db: Database, lessons: dict[str, Lesson], day: str, max_items: int) -> list[dict[str, Any]]:
    """查询当天到期的已毕业长期抽查题（30/90/180 天各 1 题，每天最多 2 题）。"""
    if max_items <= 0:
        return []
    done_today_row = db.one("SELECT COUNT(*) AS n FROM spot_check_log WHERE day=?", (day,))
    done_spots = int(done_today_row["n"]) if done_today_row else 0
    quota = min(max_items, max(0, DAILY_SPOT_CHECK_LIMIT - done_spots))
    if quota <= 0:
        return []

    active_rev_lessons = {str(r["lesson_id"]) for r in db.all("SELECT DISTINCT lesson_id FROM review_items")}
    rows = db.all(
        "SELECT lesson_id, graduated_day, spot_stage, last_spot_day "
        "FROM lesson_graduations WHERE spot_stage < ? ORDER BY graduated_day, lesson_id",
        (len(SPOT_CHECK_DAYS),),
    )
    picks: list[dict[str, Any]] = []
    for r in rows:
        lid = str(r["lesson_id"])
        if lid in active_rev_lessons or r["last_spot_day"] == day:
            continue
        lesson = lessons.get(lid)
        if not lesson:
            continue
        s_idx = int(r["spot_stage"])
        due_day = add_days(str(r["graduated_day"]), SPOT_CHECK_DAYS[s_idx])
        if due_day > day:
            continue
        qkey = spot_qkey_for(lesson, s_idx)
        bank = question_bank(lesson)
        q = bank.get(qkey) if qkey else None
        if not q or not qkey:
            continue
        picks.append({
            "lesson_id": lid,
            "lesson_title": lesson.title,
            "qkey": qkey,
            "stage": s_idx,
            "spot_check": True,
            "spot_days": SPOT_CHECK_DAYS[s_idx],
            "question": q.model_dump(),
        })
        if len(picks) >= quota:
            break
    return picks


def due_reviews(db: Database, lessons: dict[str, Lesson], day: str | None = None, limit: int = 10) -> list[dict[str, Any]]:
    """今天到期的复习题（常规间隔复习 + 每天最多 2 道毕业长期抽查题）。"""
    day = day or today_str()
    out: list[dict[str, Any]] = []
    for r in db.all("SELECT lesson_id, qkey, stage FROM review_items WHERE due_day<=? ORDER BY due_day, lesson_id, qkey", (day,)):
        lesson = lessons.get(r["lesson_id"])
        q = question_bank(lesson).get(r["qkey"]) if lesson else None
        if q and lesson:
            out.append({
                "lesson_id": r["lesson_id"],
                "lesson_title": lesson.title,
                "qkey": r["qkey"],
                "stage": r["stage"],
                "spot_check": False,
                "question": q.model_dump(),
            })
        if len(out) >= limit:
            return out

    if len(out) < limit:
        out.extend(_due_spot_checks(db, lessons, day, limit - len(out)))
    return out


def preview_reviews(results: list[dict[str, Any]]) -> dict[str, Any]:
    """家长预览复习舱时仅统计正确数，不修改孩子的间隔复习状态。"""
    if not results:
        raise LearningError("没有复习答题记录")
    correct = sum(1 for r in results if bool(r.get("correct")))
    return {"preview": True, "correct": correct, "total": len(results), "mastered": 0, "graduated": 0, "demoted": 0, "energy_gained": 0}


def submit_reviews(
    db: Database,
    results: list[dict[str, Any]],
    day: str | None = None,
    lessons: dict[str, Lesson] | None = None,
) -> dict[str, Any]:
    """原子提交复习与长期抽查结果。

    - 常规复习：答对进入下一间隔，答满 5 轮即掌握；若所属课已三星且无剩余复习题则自动毕业；答错回第 1 轮。
    - 毕业长期抽查（30/90/180 天）：答对进入下一抽查节点；答错取消毕业状态，退回“复习中”第 1 轮。
    """
    if not results:
        raise LearningError("没有复习答题记录")
    day = day or today_str()
    now_ts = time.time()
    parsed: list[tuple[str, str, bool]] = [
        (str(r.get("lesson_id")), str(r.get("qkey")), bool(r.get("correct"))) for r in results
    ]
    mastered = correct = graduated_cnt = demoted_cnt = 0
    with db.transaction():
        # 先全部校验（支持常规 review_items 或当天到期的毕业长期抽查）
        item_kinds: dict[tuple[str, str], str] = {}
        for lid, qkey, _ in parsed:
            if (lid, qkey) in item_kinds:
                continue
            rev_row = db.one("SELECT stage FROM review_items WHERE lesson_id=? AND qkey=?", (lid, qkey))
            if rev_row:
                item_kinds[(lid, qkey)] = "regular"
                continue
            grad_row = db.one(
                "SELECT graduated_day, spot_stage FROM lesson_graduations WHERE lesson_id=?",
                (lid,),
            )
            if grad_row and int(grad_row["spot_stage"]) < len(SPOT_CHECK_DAYS):
                s_idx = int(grad_row["spot_stage"])
                due_d = add_days(str(grad_row["graduated_day"]), SPOT_CHECK_DAYS[s_idx])
                valid_qkey = bool(re.fullmatch(r"[pb]\d+", qkey))
                if lessons is not None:
                    lesson_obj = lessons.get(lid)
                    valid_qkey = bool(lesson_obj and qkey in question_bank(lesson_obj))
                if due_d <= day and valid_qkey:
                    item_kinds[(lid, qkey)] = "spot"
                    continue
            raise LearningError(f"复习题不存在：{lid}/{qkey}")

        for lid, qkey, ok in parsed:
            kind = item_kinds[(lid, qkey)]
            skill_val = ""
            if lessons and lid in lessons:
                q_obj = question_bank(lessons[lid]).get(qkey)
                if q_obj:
                    skill_val = q_obj.skill
            if not skill_val:
                skill_row = db.one("SELECT skill FROM answers WHERE lesson_id=? AND qkey=? LIMIT 1", (lid, qkey))
                skill_val = str(skill_row["skill"]) if skill_row else ""

            db.execute(
                "INSERT INTO answers(lesson_id, qkey, skill, correct, at, day) VALUES(?,?,?,?,?,?)",
                (lid, qkey, skill_val, int(ok), now_ts, day),
            )

            if kind == "regular":
                row = db.one("SELECT stage FROM review_items WHERE lesson_id=? AND qkey=?", (lid, qkey))
                if not row:
                    continue
                if ok:
                    correct += 1
                    stage = int(row["stage"]) + 1
                    if stage >= len(REVIEW_INTERVALS):
                        db.execute("DELETE FROM review_items WHERE lesson_id=? AND qkey=?", (lid, qkey))
                        mastered += 1
                        if _maybe_graduate_lesson(db, lid, day, source="auto"):
                            graduated_cnt += 1
                    else:
                        db.execute(
                            "UPDATE review_items SET stage=?, due_day=? WHERE lesson_id=? AND qkey=?",
                            (stage, add_days(day, REVIEW_INTERVALS[stage]), lid, qkey),
                        )
                else:
                    db.execute(
                        "UPDATE review_items SET stage=0, due_day=? WHERE lesson_id=? AND qkey=?",
                        (add_days(day, 1), lid, qkey),
                    )
            else:
                # 毕业长期抽查
                grad_row = db.one("SELECT spot_stage FROM lesson_graduations WHERE lesson_id=?", (lid,))
                if not grad_row:
                    continue
                db.execute(
                    "INSERT INTO spot_check_log(lesson_id, qkey, day, correct, at) VALUES(?,?,?,?,?)",
                    (lid, qkey, day, int(ok), now_ts),
                )
                if ok:
                    correct += 1
                    db.execute(
                        "UPDATE lesson_graduations SET spot_stage=spot_stage+1, last_spot_day=?, updated_at=? WHERE lesson_id=?",
                        (day, now_ts, lid),
                    )
                else:
                    # 抽查答错：取消毕业，退回“复习中”第 1 轮（stage=0）
                    demoted_cnt += 1
                    db.execute("DELETE FROM lesson_graduations WHERE lesson_id=?", (lid,))
                    db.execute(
                        "INSERT INTO review_items(lesson_id, qkey, stage, due_day) VALUES(?,?,0,?) "
                        "ON CONFLICT(lesson_id, qkey) DO UPDATE SET stage=0, due_day=excluded.due_day",
                        (lid, qkey, add_days(day, 1)),
                    )
        if correct:
            _add_energy(db, 2 * correct, "复习舱")
    return {
        "preview": False,
        "correct": correct,
        "total": len(parsed),
        "mastered": mastered,
        "graduated": graduated_cnt,
        "demoted": demoted_cnt,
        "energy_gained": 2 * correct,
    }


# ---------- 今日任务（D31 + D33 + D34） ----------

def today_tasks(
    db: Database,
    lessons: dict[str, Lesson],
    offline: list[OfflineTask],
    day: str | None = None,
    skills: dict[str, str] | None = None,
) -> dict[str, Any]:
    """今日任务：最多 2 节新课（排除全部已毕业课，优先当前学段与完成较少的模块）+ 到期复习（含抽查）+ 1 个线下任务。"""
    day = day or today_str()
    cur_stg = current_stage(db, ref_day=day)
    cur_idx = stage_index(cur_stg)
    done = lesson_progress(db)
    grads = lesson_graduations(db)
    unlock_map = compute_unlock_map(db, lessons, skills=skills, ref_day=day)

    # 今天首次学习的课程（含今天刚毕业的课，占用今日 2 课配额防止无限加课；但已毕业课绝不出现在 today.lessons）
    first_learned_today = {lid for lid, r in done.items() if r.get("first_day") == day}
    graduated_today_ids = {lid for lid in first_learned_today if lid in grads}
    non_grad_done_today = first_learned_today - set(grads.keys())
    max_active_picks = max(0, 2 - len(graduated_today_ids))

    by_sector: dict[str, list[Lesson]] = {s: [] for s in SECTORS}
    for lesson in sorted(lessons.values(), key=lambda x: x.order):
        by_sector[lesson.sector].append(lesson)

    count = {
        s: sum(1 for x in ls if (x.id in done or x.id in grads) and x.id not in first_learned_today)
        for s, ls in by_sector.items()
    }

    def candidate_key(x: Lesson) -> tuple[int, int]:
        # 优先当前及以下学段（0），其次前置已掌握提前解锁的下一学段（1），同级内按 order
        s_rank = 0 if stage_index(x.stage) <= cur_idx else 1
        return (s_rank, x.order)

    def is_candidate(x: Lesson) -> bool:
        if x.id in grads:
            return False
        if x.id in non_grad_done_today:
            return True
        if x.id in done:
            return False
        return bool(unlock_map.get(x.id, {}).get("unlocked"))

    picks: list[dict[str, Any]] = []
    picked_ids: set[str] = set()
    ordered_sectors = sorted(SECTORS, key=lambda k: (count[k], list(SECTORS).index(k)))

    for s in ordered_sectors:
        if len(picks) >= max_active_picks:
            break
        cands = sorted((x for x in by_sector[s] if is_candidate(x)), key=candidate_key)
        if cands:
            nxt = cands[0]
            picked_ids.add(nxt.id)
            picks.append({
                "id": nxt.id,
                "title": nxt.title,
                "sector": s,
                "group": nxt.group,
                "subject": nxt.subject,
                "stage": nxt.stage,
                "done": nxt.id in non_grad_done_today,
            })

    # 若部分模块暂无课程或已学完，从剩余有可学课程的模块补足今日配额
    if len(picks) < max_active_picks:
        extra_pool = sorted(
            (x for s in ordered_sectors for x in by_sector[s] if is_candidate(x) and x.id not in picked_ids),
            key=lambda x: (candidate_key(x)[0], ordered_sectors.index(x.sector), x.order),
        )
        for nxt in extra_pool:
            if len(picks) >= max_active_picks:
                break
            picked_ids.add(nxt.id)
            picks.append({
                "id": nxt.id,
                "title": nxt.title,
                "sector": nxt.sector,
                "group": nxt.group,
                "subject": nxt.subject,
                "stage": nxt.stage,
                "done": nxt.id in non_grad_done_today,
            })

    done_today_items = [
        {"id": lessons[lid].id, "title": lessons[lid].title, "subject": lessons[lid].subject, "graduated": lid in grads}
        for lid in sorted(first_learned_today)
        if lid in lessons
    ]

    idx = date.fromisoformat(day).toordinal() % max(1, len(offline))
    task = offline[idx] if offline else None
    task_status = None
    if task:
        row = db.one("SELECT status FROM offline_log WHERE task_id=? AND day=? ORDER BY id DESC LIMIT 1", (task.id, day))
        task_status = row["status"] if row else None

    due_list = due_reviews(db, lessons, day, limit=99)
    return {
        "stage": cur_stg,
        "stage_name": STAGE_NAMES.get(cur_stg, cur_stg),
        "lessons": picks,
        "done_today": done_today_items,
        "review_due": len(due_list),
        "spot_check_due": sum(1 for it in due_list if it.get("spot_check")),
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
    res = {
        "used_min": round(used_s / 60, 1),
        "limit_min": lim["daily_limit_min"] + bonus,
        "rest_every_min": lim["rest_every_min"],
        "allowed": True,
        "reason": "",
    }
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
    """家长确认或退回线下任务；确认时原子发能量。记录不存在或已处理时抛 LearningError。"""
    with db.transaction():
        row = db.one("SELECT task_id, status FROM offline_log WHERE id=?", (log_id,))
        if not row or row["status"] != "pending":
            raise LearningError("这条线下任务不存在或已经处理过")
        status_ = "approved" if approve else "rejected"
        db.execute("UPDATE offline_log SET status=? WHERE id=?", (status_, log_id))
        task = tasks.get(row["task_id"])
        if approve and task:
            _add_energy(db, task.energy, f"线下任务 {task.title}")
    return status_


def delete_growth_record(db: Database, record_id: int) -> None:
    """删除一条成长记录；不存在时抛 LearningError。"""
    if db.execute_rowcount("DELETE FROM growth_records WHERE id=?", (record_id,)) == 0:
        raise LearningError("这条成长记录不存在")


# ---------- 家长统计（五模块口径 + 五态能力与毕业统计） ----------

def parent_overview(
    db: Database,
    lessons: dict[str, Lesson],
    skills: dict[str, str],
    tasks: dict[str, OfflineTask],
) -> dict[str, Any]:
    """家长端总览：近 7 天时长、五大探索模块进度与正确率、能力点五态掌握度、待确认任务、成长记录。"""
    today = today_str()
    days = [add_days(today, -i) for i in range(6, -1, -1)]
    st = {r["day"]: r["seconds"] for r in db.all("SELECT day, seconds FROM screen_time WHERE day>=?", (days[0],))}
    progress = lesson_progress(db)
    grads = lesson_graduations(db)
    rev_counts = active_review_counts(db)
    l_states = compute_lesson_states(lessons, progress, grads, rev_counts)
    sk_states = skill_states(db, lessons, skills=skills, l_states=l_states)

    sectors = []
    for key, meta in SECTORS.items():
        ids = [x.id for x in lessons.values() if x.sector == key]
        acc = (
            db.one(
                f"SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c FROM answers WHERE lesson_id IN ({','.join('?' * len(ids))})",
                tuple(ids),
            )
            if ids
            else {"n": 0, "c": 0}
        )
        n_ans = int(acc["n"]) if acc else 0
        c_ans = int(acc["c"]) if acc else 0
        sectors.append({
            "key": key,
            **meta,
            "total": len(ids),
            "done": sum(1 for i in ids if i in progress or i in grads),
            "graduated": sum(1 for i in ids if l_states.get(i) == "graduated"),
            "questions_answered": n_ans,
            "accuracy": round(c_ans / n_ans * 100) if n_ans else None,
        })

    skill_rows = db.all("SELECT skill, COUNT(*) AS n, SUM(correct) AS c FROM answers WHERE skill!='' GROUP BY skill")
    skill_list = [
        {
            "id": r["skill"],
            "name": skills.get(r["skill"], r["skill"]),
            "n": r["n"],
            "accuracy": round(r["c"] / r["n"] * 100),
            "state": sk_states.get(r["skill"], "learning"),
            "state_label": STATE_LABELS[sk_states.get(r["skill"], "learning")],
        }
        for r in skill_rows
    ]
    pending = [
        {**r, "title": tasks[r["task_id"]].title if r["task_id"] in tasks else r["task_id"]}
        for r in db.all("SELECT id, task_id, day FROM offline_log WHERE status='pending' ORDER BY id")
    ]
    return {
        "profile": parent_profile(db),
        "stages": [{"code": c, "name": STAGE_NAMES[c]} for c in STAGES],
        "status": status(db),
        "limits": limits(db),
        "screen": [{"day": d, "minutes": round(st.get(d, 0) / 60, 1)} for d in days],
        "sectors": sectors,
        "skills": sorted(skill_list, key=lambda x: x["accuracy"]),
        "skill_states": sk_states,
        "lesson_states": l_states,
        "review_items": db.one("SELECT COUNT(*) AS n FROM review_items")["n"],  # type: ignore[index]
        "graduated_count": len(grads),
        "pending_offline": pending,
        "growth": db.all("SELECT id, day, height_cm, weight_kg, note FROM growth_records ORDER BY day DESC, id DESC LIMIT 10"),
        "bonus_today": int(db.get_setting(f"bonus_{today}", 0) or 0),
    }
