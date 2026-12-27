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

# 十章「太阳系 → 深空银河」双轨晋升故事线（需同时达标：机甲零件 req_parts + 星核能量 req_energy）
ODYSSEY_CHAPTERS: tuple[dict[str, Any], ...] = (
    {
        "level": 1,
        "short": "近地",
        "form": "近地启航形态",
        "planet": "地球同步空间站",
        "icon": "🌍",
        "req_parts": 0,
        "req_energy": 0,
        "gear": "星航白银基础装甲 · 离子推进靴",
        "story": "第一章，地球轨道点火！星航机甲在近地空间站完成首次组装，领航员小云已就位，准备飞向浩瀚深空！",
    },
    {
        "level": 2,
        "short": "月海",
        "form": "月海前哨形态",
        "planet": "月球宁静海基地",
        "icon": "🌙",
        "req_parts": 4,
        "req_energy": 40,
        "gear": "双肩脉冲激光炮",
        "story": "第二章，登陆月球环形山！机甲装上双肩脉冲激光炮，在宁静海建起第一座星际通讯灯塔！",
    },
    {
        "level": 3,
        "short": "火星",
        "form": "火星开拓形态",
        "planet": "火星奥林匹斯山",
        "icon": "🔴",
        "req_parts": 8,
        "req_energy": 180,
        "gear": "胸甲V型聚能护板 · 膝部推进器",
        "story": "第三章，穿越火星红尘暴！强化胸甲挡住了漫天沙砾，我们在太阳系最高峰插上了星航旗帜！",
    },
    {
        "level": 4,
        "short": "星带",
        "form": "星带破壁形态",
        "planet": "主小行星带航道",
        "icon": "☄️",
        "req_parts": 13,
        "req_energy": 360,
        "gear": "双侧等离子飞翼",
        "story": "第四章，突围密集小行星带！双侧等离子飞翼全力展开，灵巧闪避翻滚的巨型陨石群！",
    },
    {
        "level": 5,
        "short": "木星",
        "form": "木星光环形态",
        "planet": "木星大红斑轨道",
        "icon": "🪐",
        "req_parts": 18,
        "req_energy": 600,
        "gear": "行星引力能量环 · 双角领航天线",
        "story": "第五章，掠过木星风暴之眼！借着气态巨行星的引力弹弓，机甲点亮环形能量场，向太阳系外圈高速跃迁！",
    },
    {
        "level": 6,
        "short": "土星",
        "form": "土星冰晶形态",
        "planet": "土星璀璨冰环带",
        "icon": "💠",
        "req_parts": 26,
        "req_energy": 950,
        "gear": "泰坦冰晶双浮游护盾",
        "story": "第六章，漫游土星万道冰环！亿万颗发光冰晶在机甲身旁伴飞，化作两枚灵动的泰坦浮游护盾！",
    },
    {
        "level": 7,
        "short": "天王",
        "form": "天王极光形态",
        "planet": "天王星冰海极光带",
        "icon": "🌌",
        "req_parts": 36,
        "req_energy": 1350,
        "gear": "冰巨星青紫极光流翼",
        "story": "第七章，飞越躺着自转的天王星！幽蓝与翠绿交织的宇宙极光披在肩头，照亮零下两百度的深空！",
    },
    {
        "level": 8,
        "short": "海王",
        "form": "海王深空形态",
        "planet": "海王星钻石风暴眼",
        "icon": "🔱",
        "req_parts": 48,
        "req_energy": 1850,
        "gear": "深空三叉星芒聚变炉",
        "story": "第八章，征服海王星钻石雨风暴！三叉星芒聚变炉轰鸣运转，太阳系八大行星的航标已全部点亮！",
    },
    {
        "level": 9,
        "short": "柯伊伯",
        "form": "柯伊伯跃迁形态",
        "planet": "柯伊伯带曲率星门",
        "icon": "🌀",
        "req_parts": 66,
        "req_energy": 2450,
        "gear": "超光速双层曲率折跃光轮",
        "story": "第九章，冲出柯伊伯冰封边界！身后太阳化作一颗温暖明亮的金星，前方超光速曲率星门正徐徐开启！",
    },
    {
        "level": 10,
        "short": "银河",
        "form": "银河母舰·传奇形态",
        "planet": "猎户座星云核心",
        "icon": "👑",
        "req_parts": 86,
        "req_energy": 3200,
        "gear": "银河六翼星冕光轮 · 总舰长金星王冠",
        "story": "第十章，抵达猎户座创生之柱！机甲进化为银河星航传奇母舰，整片璀璨星河都在为你欢呼！",
    },
)

LEVEL_NAMES = [str(ch["form"]) for ch in ODYSSEY_CHAPTERS]
MAX_LEVEL = len(ODYSSEY_CHAPTERS)

# 全站统一的星核能量（积分）产出与升级宪章
POINT_RULES: tuple[dict[str, str], ...] = (
    {
        "id": "explore_first",
        "icon": "🪐",
        "title": "星区探索站首航",
        "rule": "1★ +10⚡ · 2★ +15⚡ · 3★ +20⚡",
        "detail": "首次通关额外必得 1 个机甲零件 🔩 + 1 张星际知识卡 🃏；全对三星直接点亮星标 🌟",
    },
    {
        "id": "explore_replay",
        "icon": "🛸",
        "title": "航线冲星巩固",
        "rule": "1★ +4⚡ · 2★ +5⚡ · 3★ +6⚡",
        "detail": "未点亮星标前再次挑战更高星级，每次巩固持续获得充能",
    },
    {
        "id": "signal_review",
        "icon": "🛰️",
        "title": "信号巩固舱校准",
        "rule": "每答对 1 题 +2⚡ · 5 轮锁定 +5⚡",
        "detail": "按 1/2/4/7/15 天校准满 5 轮彻底锁定记忆，触发额外锁定能量奖",
    },
    {
        "id": "camp_sim",
        "icon": "🕹️",
        "title": "星际训练营三大模拟舱",
        "rule": "每次通关 +6～12⚡（每日英语宝箱 +15⚡）",
        "detail": "数学思维馆、英语词卡馆、文思文学馆自由挑战赚能量，每日首胜还可拆开训练营补给箱 +12⚡",
    },
    {
        "id": "earth_mission",
        "icon": "🌍",
        "title": "地球基地现实任务",
        "rule": "每次打卡经指挥舱确认 +15～25⚡",
        "detail": "篮球连招、积木实操、运动跳绳、财商三罐实践与亲子共读同样算数",
    },
    {
        "id": "supply_pod",
        "icon": "🎁",
        "title": "星航补给舱手动拆箱",
        "rule": "每日巡航箱 +8～20⚡ · 勋章/星区悬赏 +20～200⚡",
        "detail": "达成每日航行、连续出动或解锁荣誉勋章后，在机库亲手拆箱领取并注入反应堆点火晋升",
    },
)

LESSON_STATES = ("not_started", "learning", "reviewing", "mastered", "graduated")
STATE_LABELS: dict[str, str] = {
    "not_started": "待启航",
    "learning": "探索中",
    "reviewing": "巩固中",
    "mastered": "已掌握",
    "graduated": "已点亮星标",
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


def level_of(parts: int, energy: int | None = None) -> int:
    """机甲双轨潜力等级（LV.1～LV.10）：同时考核已收集零件数与累计星核能量；单参调用时仅按零件阶梯推算。"""
    lv = 1
    for ch in ODYSSEY_CHAPTERS:
        if parts >= int(ch["req_parts"]) and (energy is None or energy >= int(ch["req_energy"])):
            lv = int(ch["level"])
    return lv


def _get_odyssey_state(db: Database, total_energy: int, unlocked_level: int) -> dict[str, int]:
    """读取并规范化本机反应堆注能与已点火远征章节状态。"""
    raw = db.get_setting("odyssey_state", {}) or {}
    injected = max(0, min(total_energy, int(raw.get("injected_energy", 0) or 0)))
    ignited = max(1, min(MAX_LEVEL, int(raw.get("ignited_level", 1) or 1)))
    # 若历史已点火章节高于当前零件/能量（例如测试重置），安全夹紧至已达标上限
    max_selectable = max(unlocked_level, ignited)
    equipped = int(raw.get("equipped_level", 0) or 0)
    if equipped < 0 or equipped > max_selectable:
        equipped = 0
    return {
        "injected_energy": injected,
        "ignited_level": ignited,
        "equipped_level": equipped,
    }


def build_supply_pods(db: Database, day: str | None = None) -> list[dict[str, Any]]:
    """计算全站统一「星航补给舱」清单（每日巡航三箱 + 12 枚荣誉勋章悬赏箱 + 四大星区开拓箱）。"""
    today = day or today_str()
    claimed_rows = {
        str(r["claim_key"]): r
        for r in db.all("SELECT claim_key, claimed_at, day, energy FROM supply_claims")
    }
    parts = int(db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='part'")["n"])  # type: ignore[index]
    cards = int(db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='card'")["n"])  # type: ignore[index]
    grads = int(db.one("SELECT COUNT(*) AS n FROM lesson_graduations")["n"])  # type: ignore[index]
    energy = energy_total(db)
    lv = level_of(parts, energy)
    streak = streak_days(db, day=today)

    # 今日活跃统计：今日答题课程数、今日线下通过数、今日训练营/能量获得笔数
    ans_today_row = db.one("SELECT COUNT(DISTINCT lesson_id) AS lessons_n, COUNT(*) AS ans_n FROM answers WHERE day=?", (today,))
    lessons_today = int(ans_today_row["lessons_n"] or 0) if ans_today_row else 0
    ans_today = int(ans_today_row["ans_n"] or 0) if ans_today_row else 0
    off_today_row = db.one("SELECT COUNT(*) AS n FROM offline_log WHERE day=? AND status IN ('pending', 'approved')", (today,))
    off_today = int(off_today_row["n"] or 0) if off_today_row else 0
    day_start_ts = datetime.fromisoformat(f"{today}T00:00:00+08:00").timestamp()
    day_end_ts = day_start_ts + 86400
    camp_today_row = db.one(
        "SELECT COUNT(*) AS n FROM energy_log WHERE at>=? AND at<? AND ("
        "reason LIKE '数学思维特训营%' OR reason LIKE '英语卡牌大冒险%' OR reason LIKE '文思文学馆%' OR reason LIKE '说文解字讲堂%')",
        (day_start_ts, day_end_ts),
    )
    camp_today = int(camp_today_row["n"] or 0) if camp_today_row else 0

    streak_reward = 20 if streak >= 7 else (15 if streak >= 3 else 8)
    specs: list[dict[str, Any]] = [
        # 1. 每日巡航补给箱（按自然日刷新）
        {
            "key": f"daily:{today}:first_flight",
            "category": "daily",
            "icon": "🚀",
            "title": "今日首航补给箱",
            "desc": "今天完成任意 1 站星区探索或信号校准答题",
            "energy": 10,
            "ready": ans_today >= 1,
            "progress": "今日已启航 ✓" if ans_today >= 1 else "待完成今日首次探索",
        },
        {
            "key": f"daily:{today}:camp_drill",
            "category": "daily",
            "icon": "🕹️",
            "title": "模拟舱特训补给箱",
            "desc": "今天在训练营（数学/英语/文学馆）完成任意 1 次闯关",
            "energy": 12,
            "ready": camp_today >= 1,
            "progress": f"今日已特训 {camp_today} 次" if camp_today >= 1 else "待前往训练营闯关 1 次",
        },
        {
            "key": f"daily:{today}:double_action",
            "category": "daily",
            "icon": "🛸",
            "title": "双轨协同补给箱",
            "desc": "今天探索满 2 站，或完成「1 站探索 + 1 项地球任务打卡」",
            "energy": 15,
            "ready": (lessons_today >= 2) or (lessons_today >= 1 and off_today >= 1),
            "progress": f"今日已闯 {lessons_today} 站 · 任务 {off_today} 项",
        },
        {
            "key": f"daily:{today}:streak_fuel",
            "category": "daily",
            "icon": "🔥",
            "title": "连续巡航燃料箱",
            "desc": "保持连续探索活跃即可每日领取（满3天+15⚡，满7天+20⚡）",
            "energy": streak_reward,
            "ready": streak >= 1 and (ans_today >= 1 or off_today >= 1),
            "progress": f"当前连续巡航 {streak} 天",
        },
        # 2. 十二枚星航荣誉勋章悬赏箱（永久里程碑，与勋章墙一一对应）
        {
            "key": "badge:first_star",
            "badge_id": "first_star",
            "category": "badge",
            "icon": "🚀",
            "title": "初航点亮 · 勋章悬赏",
            "desc": "完成第 1 站星际探索",
            "energy": 20,
            "ready": cards >= 1,
            "progress": f"{min(cards, 1)} / 1 站",
        },
        {
            "key": "badge:first_beacon",
            "badge_id": "first_beacon",
            "category": "badge",
            "icon": "🌟",
            "title": "首枚星标 · 勋章悬赏",
            "desc": "第 1 个探索站达成三星点亮星标",
            "energy": 30,
            "ready": grads >= 1,
            "progress": f"{min(grads, 1)} / 1 星标",
        },
        {
            "key": "badge:streak_3",
            "badge_id": "streak_3",
            "category": "badge",
            "icon": "🛸",
            "title": "三日巡航 · 勋章悬赏",
            "desc": "连续探索满 3 天",
            "energy": 30,
            "ready": streak >= 3,
            "progress": f"{min(streak, 3)} / 3 天",
        },
        {
            "key": "badge:energy_100",
            "badge_id": "energy_100",
            "category": "badge",
            "icon": "⚡",
            "title": "百能聚变 · 勋章悬赏",
            "desc": "累计获得 100 点星核能量",
            "energy": 25,
            "ready": energy >= 100,
            "progress": f"{min(energy, 100)} / 100 ⚡",
        },
        {
            "key": "badge:parts_5",
            "badge_id": "parts_5",
            "category": "badge",
            "icon": "🔩",
            "title": "新锐改装师 · 勋章悬赏",
            "desc": "收集满 5 个机甲零件",
            "energy": 30,
            "ready": parts >= 5,
            "progress": f"{min(parts, 5)} / 5 零件",
        },
        {
            "key": "badge:lv_3",
            "badge_id": "lv_3",
            "category": "badge",
            "icon": "🛡️",
            "title": "火星开拓者 · 勋章悬赏",
            "desc": "机甲达标 LV.3 火星开拓形态（8零件+180⚡）",
            "energy": 40,
            "ready": lv >= 3,
            "progress": f"LV.{min(lv, 3)} / LV.3",
        },
        {
            "key": "badge:cards_10",
            "badge_id": "cards_10",
            "category": "badge",
            "icon": "🃏",
            "title": "十卡收藏家 · 勋章悬赏",
            "desc": "收集点亮 10 张星际知识卡",
            "energy": 40,
            "ready": cards >= 10,
            "progress": f"{min(cards, 10)} / 10 张",
        },
        {
            "key": "badge:lv_5",
            "badge_id": "lv_5",
            "category": "badge",
            "icon": "🪐",
            "title": "木星飞翼官 · 勋章悬赏",
            "desc": "机甲达标 LV.5 木星光环形态（18零件+600⚡）",
            "energy": 50,
            "ready": lv >= 5,
            "progress": f"LV.{min(lv, 5)} / LV.5",
        },
        {
            "key": "badge:beacon_10",
            "badge_id": "beacon_10",
            "category": "badge",
            "icon": "✨",
            "title": "十星领航官 · 勋章悬赏",
            "desc": "累计 10 个探索站达成点亮星标",
            "energy": 60,
            "ready": grads >= 10,
            "progress": f"{min(grads, 10)} / 10 星标",
        },
        {
            "key": "badge:lv_6",
            "badge_id": "lv_6",
            "category": "badge",
            "icon": "💠",
            "title": "土星破冰者 · 勋章悬赏",
            "desc": "机甲达标 LV.6 土星冰晶形态（26零件+950⚡）",
            "energy": 80,
            "ready": lv >= 6,
            "progress": f"{min(parts, 26)} / 26 零件",
        },
        {
            "key": "badge:lv_8",
            "badge_id": "lv_8",
            "category": "badge",
            "icon": "🔱",
            "title": "深空远征军 · 勋章悬赏",
            "desc": "机甲达标 LV.8 海王深空形态（48零件+1850⚡）",
            "energy": 120,
            "ready": lv >= 8,
            "progress": f"{min(parts, 48)} / 48 零件",
        },
        {
            "key": "badge:lv_10",
            "badge_id": "lv_10",
            "category": "badge",
            "icon": "👑",
            "title": "银河总舰长 · 勋章悬赏",
            "desc": "机甲达标 LV.10 银河母舰·传奇形态（86零件+3200⚡）",
            "energy": 200,
            "ready": lv >= 10,
            "progress": f"{min(parts, 86)} / 86 零件",
        },
    ]

    pods: list[dict[str, Any]] = []
    for sp in specs:
        ckey = str(sp["key"])
        is_claimed = ckey in claimed_rows
        state = "claimed" if is_claimed else ("claimable" if sp["ready"] else "locked")
        pods.append({
            **sp,
            "claimed": is_claimed,
            "state": state,
        })
    return pods


def claim_supply_pod(db: Database, claim_key: str, day: str | None = None) -> dict[str, Any]:
    """亲手拆开单个或全部已就绪的星航补给箱，原子发放星核能量并防重复领取。"""
    today = day or today_str()
    key_clean = str(claim_key or "").strip()
    if not key_clean:
        raise LearningError("补给箱编号不能为空")

    with db.transaction():
        pods = build_supply_pods(db, day=today)
        by_key = {str(p["key"]): p for p in pods}
        if key_clean == "ALL":
            targets = [p for p in pods if p["state"] == "claimable"]
            if not targets:
                raise LearningError("当前没有可拆开的星航补给箱")
        else:
            pod = by_key.get(key_clean)
            if not pod:
                raise LearningError(f"未找到补给箱：{key_clean}")
            if pod["state"] == "claimed":
                raise LearningError("这个补给箱已经拆开领取过啦")
            if pod["state"] != "claimable":
                raise LearningError("这个补给箱尚未达成解锁条件")
            targets = [pod]

        now_ts = time.time()
        gained = 0
        claimed_titles: list[str] = []
        for t in targets:
            # 二次核对数据库主键防止并发重入
            if db.one("SELECT 1 FROM supply_claims WHERE claim_key=?", (t["key"],)):
                raise LearningError("这个补给箱已经拆开领取过啦")
            amt = int(t["energy"])
            db.execute(
                "INSERT INTO supply_claims(claim_key, category, title, energy, day, claimed_at) VALUES(?,?,?,?,?,?)",
                (t["key"], t["category"], t["title"], amt, today, now_ts),
            )
            _add_energy(db, amt, f"开启星航补给箱 · {t['title']}")
            gained += amt
            claimed_titles.append(str(t["title"]))

        after_status = status(db, day=today)
        after_pods = build_supply_pods(db, day=today)

    return {
        "ok": True,
        "claimed_count": len(claimed_titles),
        "claimed_titles": claimed_titles,
        "energy_gained": gained,
        "status": after_status,
        "supplies": after_pods,
    }


def operate_odyssey_reactor(
    db: Database,
    action: str,
    amount: int = 100,
    target_level: int = 0,
    day: str | None = None,
) -> dict[str, Any]:
    """机库反应堆注能、章节跃迁点火与机甲形态切换试驾交互接口。

    - `action == 'inject'`：从待注入储罐向反应堆核心注入 `amount` 点星核能量；
    - `action == 'ignite'`：当下一章节所需零件与反应堆注能均达标（或储罐总能量足够自动补足）时，点火跃迁解锁新星球章节与有声故事；
    - `action == 'equip'`：切换当前出战展示的已解锁机甲形态（`0` 为自动跟随最高等级，`1..max_unlocked` 为指定形态）。
    """
    today = day or today_str()
    if action not in ("inject", "ignite", "equip"):
        raise LearningError(f"不支持的反应堆指令：{action}")

    with db.transaction():
        parts = int(db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='part'")["n"])  # type: ignore[index]
        total_energy = energy_total(db)
        unlocked_lv = level_of(parts, total_energy)
        ost = _get_odyssey_state(db, total_energy, unlocked_lv)
        injected = ost["injected_energy"]
        ignited = ost["ignited_level"]
        equipped = ost["equipped_level"]
        ignited_chapter: dict[str, Any] | None = None
        injected_delta = 0

        if action == "inject":
            step = max(1, min(5000, int(amount or 100)))
            reserve = max(0, total_energy - injected)
            if reserve <= 0:
                raise LearningError("储罐里的星核能量已全部注入反应堆，快去探索或拆补给箱赚取新能量吧！")
            injected_delta = min(step, reserve)
            injected += injected_delta

        elif action == "ignite":
            if ignited >= MAX_LEVEL:
                raise LearningError("已全部点火抵达第十章银河母舰传奇形态！")
            next_ch = ODYSSEY_CHAPTERS[ignited]  # ignited 为 1-based，下标正好是下一章
            need_parts = int(next_ch["req_parts"])
            need_energy = int(next_ch["req_energy"])
            if parts < need_parts:
                raise LearningError(f"点火第 {next_ch['level']} 章还差 {need_parts - parts} 个机甲零件，去闯新探索站收集吧！")
            if total_energy < need_energy:
                raise LearningError(f"点火第 {next_ch['level']} 章还差 {need_energy - total_energy} 点星核能量！")
            if injected < need_energy:
                injected_delta = need_energy - injected
                injected = need_energy
            ignited = int(next_ch["level"])
            equipped = ignited
            ignited_chapter = dict(next_ch)

        elif action == "equip":
            max_allowed = max(unlocked_lv, ignited)
            tlv = int(target_level or 0)
            if tlv < 0 or tlv > max_allowed:
                raise LearningError(f"LV.{tlv} 形态尚未解锁，无法切换试驾")
            equipped = tlv

        db.set_setting(
            "odyssey_state",
            {
                "injected_energy": injected,
                "ignited_level": ignited,
                "equipped_level": equipped,
            },
        )
        after_status = status(db, day=today)

    return {
        "ok": True,
        "action": action,
        "injected_delta": injected_delta,
        "ignited_chapter": ignited_chapter,
        "status": after_status,
    }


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


def status(db: Database, day: str | None = None) -> dict[str, Any]:
    """驾驶员全景状态：双轨等级（LV.1～LV.10）、反应堆注能进度、已点火故事章节、待拆补给箱数与形态信息。"""
    today = day or today_str()
    parts = int(db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='part'")["n"])  # type: ignore[index]
    cards = int(db.one("SELECT COUNT(*) AS n FROM rewards WHERE kind='card'")["n"])  # type: ignore[index]
    grads = int(db.one("SELECT COUNT(*) AS n FROM lesson_graduations")["n"])  # type: ignore[index]
    total_energy = energy_total(db)
    lv = level_of(parts, total_energy)
    ost = _get_odyssey_state(db, total_energy, lv)

    cur_ch = ODYSSEY_CHAPTERS[lv - 1]
    next_ch = ODYSSEY_CHAPTERS[lv] if lv < MAX_LEVEL else None
    ignite_next_ch = ODYSSEY_CHAPTERS[ost["ignited_level"]] if ost["ignited_level"] < MAX_LEVEL else None
    display_lv = ost["equipped_level"] if ost["equipped_level"] > 0 else lv
    display_ch = ODYSSEY_CHAPTERS[display_lv - 1]

    pods = build_supply_pods(db, day=today)
    claimable_count = sum(1 for p in pods if p["state"] == "claimable")
    can_ignite_next = bool(
        ignite_next_ch
        and parts >= int(ignite_next_ch["req_parts"])
        and total_energy >= int(ignite_next_ch["req_energy"])
    )

    return {
        "energy": total_energy,
        "injected_energy": ost["injected_energy"],
        "reserve_energy": max(0, total_energy - ost["injected_energy"]),
        "parts": parts,
        "cards": cards,
        "graduated_lessons": grads,
        "level": lv,
        "max_level": MAX_LEVEL,
        "ignited_level": ost["ignited_level"],
        "equipped_level": display_lv,
        "form": str(cur_ch["form"]),
        "equipped_form": str(display_ch["form"]),
        "planet": str(cur_ch["planet"]),
        "planet_icon": str(cur_ch["icon"]),
        "next_level_parts": int(next_ch["req_parts"]) if next_ch else None,
        "next_level_energy": int(next_ch["req_energy"]) if next_ch else None,
        "next_level_form": str(next_ch["form"]) if next_ch else None,
        "next_level_planet": str(next_ch["planet"]) if next_ch else None,
        "ignite_next_level": int(ignite_next_ch["level"]) if ignite_next_ch else None,
        "ignite_next_parts": int(ignite_next_ch["req_parts"]) if ignite_next_ch else None,
        "ignite_next_energy": int(ignite_next_ch["req_energy"]) if ignite_next_ch else None,
        "ignite_next_form": str(ignite_next_ch["form"]) if ignite_next_ch else None,
        "can_ignite_next": can_ignite_next,
        "claimable_pods": claimable_count,
        "streak_days": streak_days(db, day=today),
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
            chain_key = f"track:{x.track_chain}" if x.track_chain else x.subject
            if chain_key not in subj_chain_open:
                subj_chain_open[chain_key] = True
            if x.subject not in subj_prior_skills:
                subj_prior_skills[x.subject] = []
            has_done = (x.id in prog) or (x.id in grads)
            l_idx = stage_index(x.stage)
            if has_done:
                stage_open = True
            elif l_idx <= cur_idx:
                if x.track_chain and x.prereq:
                    stage_open = all(sk_states.get(sk) in ("mastered", "graduated") for sk in x.prereq)
                else:
                    stage_open = True
            elif l_idx == cur_idx + 1:
                if x.sync_open:
                    stage_open = True
                else:
                    reqs = list(x.prereq) if x.prereq else list(subj_prior_skills[x.subject])
                    stage_open = bool(reqs) and all(sk_states.get(sk) in ("mastered", "graduated") for sk in reqs)
            else:
                stage_open = False

            unlocked = has_done or ((subj_chain_open[chain_key] or x.sync_open) and stage_open)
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
            if not x.sync_open:
                subj_chain_open[chain_key] = has_done
            for sk in x.skills:
                if sk not in subj_prior_skills[x.subject]:
                    subj_prior_skills[x.subject].append(sk)
    return result


ENGLISH_SLA_STAGES: tuple[dict[str, Any], ...] = (
    {
        "stage": 1,
        "code": "S1",
        "icon": "👂",
        "name": "第一阶 · 磨耳辨音与高频声音词",
        "en_name": "Phonemic Awareness & Sound-Meaning",
        "goal": "打通「英语声音 ↔ 实物画面/动作」直接反射，培养四拍韵律与 100 个身边高频听觉词",
        "rhythm": "每日 10 分钟：先点词卡磨耳 3 遍 → 跟拍儿歌 → 听音选图，不急于拼写背字母",
    },
    {
        "stage": 2,
        "code": "S2",
        "icon": "🔤",
        "name": "第二阶 · 26 字母名与字母音启蒙",
        "en_name": "Alphabet & Letter Sounds",
        "goal": "认清 A–Z 大小写字形与四线三格，分清「字母名 Letter Name」与「单词首音 Letter Sound」",
        "rhythm": "每站攻克 4–5 个字母：用第一阶听熟的词（如 B→bag/balloon）反哺首音，形音一次配齐",
    },
    {
        "stage": 3,
        "code": "S3",
        "icon": "🧩",
        "name": "第三阶 · 自然拼读解码与高频视觉词",
        "en_name": "Phonics Blending & Sight Words",
        "goal": "掌握 CVC 短元音拼读、魔法 e、常见字母组合与 50 个高频视觉词，实现见词能拼、听音能拆",
        "rhythm": "拨动三段拼读滑块（c-a-t → cat），配合高频词 1 秒闪认，彻底告别死记硬背整词",
    },
    {
        "stage": 4,
        "code": "S4",
        "icon": "🎙️",
        "name": "第四阶 · 发音校准与儿童音标定音",
        "en_name": "Pronunciation & Child-Friendly IPA",
        "goal": "循序引入 48 国际音标口型标尺，校准长短元音、清浊辅音声带震动、咬舌音与多音节弱读重音",
        "rhythm": "看口型舌位图 + 摸喉咙测清浊 + 最小对立对（sheep/ship, shirt/skirt）录音比对",
    },
    {
        "stage": 5,
        "code": "S5",
        "icon": "💬",
        "name": "第五阶 · 核心语块与真实情境交际",
        "en_name": "Lexical Chunks & Situational Fluency",
        "goal": "以整块句型（Sentence Frames）驱动流利口语；译林 1A/1B 全 16 单元与日常短语在此挂载实战",
        "rhythm": "按 Story 剧场 → 词汇游戏 → 歌谣鼓点 → 亲子角色扮演五拍节奏，整句脱口而出",
    },
    {
        "stage": 6,
        "code": "S6",
        "icon": "🌐",
        "name": "第六阶 · 全通识双语阅读与跨科输出",
        "en_name": "CLIL All-Literacy Bilingual Reading",
        "goal": "把英语作为探索数理、科学、艺术与生活力的工具，读懂短绘本并在全通识模块自然复现",
        "rhythm": "精读 4–6 句双语跨科绘本 + 在数学/科学/美术/生活课点亮同频双语能量角",
    },
)


def compute_english_sla_progress(
    lessons: dict[str, Lesson],
    unlock_map: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """计算孩子当前所处的英语科学习得阶梯（1..6）及各阶完成度，驱动全通识模块 CLIL 同频双语角。"""
    by_stage: dict[int, list[Lesson]] = {i: [] for i in range(1, 7)}
    for les in lessons.values():
        if les.subject == "英语启蒙" and 1 <= les.en_stage <= 6:
            by_stage[les.en_stage].append(les)

    stages_summary: list[dict[str, Any]] = []
    active_stage = 1
    for meta in ENGLISH_SLA_STAGES:
        st_num = int(meta["stage"])
        items = sorted(by_stage[st_num], key=lambda x: x.order)
        backbones = [x for x in items if x.en_role == "backbone"] or items
        done_cnt = sum(1 for x in items if unlock_map.get(x.id, {}).get("stars", 0) > 0 or unlock_map.get(x.id, {}).get("graduated"))
        grad_cnt = sum(1 for x in items if unlock_map.get(x.id, {}).get("graduated"))
        bb_done = sum(1 for x in backbones if unlock_map.get(x.id, {}).get("stars", 0) > 0 or unlock_map.get(x.id, {}).get("graduated"))
        # 若前一阶主干完成过半或本阶已有主干完成，则推进当前活跃英语习得阶梯
        if st_num > 1 and bb_done > 0:
            active_stage = max(active_stage, st_num)
        if backbones and bb_done >= max(1, (len(backbones) + 1) // 2) and st_num < 6:
            active_stage = max(active_stage, st_num + 1)
        stages_summary.append({
            **meta,
            "total": len(items),
            "done": done_cnt,
            "graduated": grad_cnt,
            "backbone_total": len(backbones),
            "backbone_done": bb_done,
        })

    return {
        "current_stage": active_stage,
        "stages": stages_summary,
    }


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
