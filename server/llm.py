"""LLM 统一网关、儿童 AI 教官护栏与家长内容工坊（零外部依赖，仅用标准库 urllib）。

环境变量（密钥仅放服务端，不进 Git / 数据库 / 前端）：
    YS_PRIMARY_BASE_URL   主线路 OpenAI 兼容地址（如 Sub2API，默认空）
    YS_PRIMARY_API_KEY    主线路 API Key
    YS_PRIMARY_MODEL      主线路模型名（默认 gpt-4o-mini）
    YS_BACKUP_BASE_URL    备用线路地址（默认 https://api.deepseek.com/v1）
    YS_BACKUP_API_KEY     备用线路 API Key（DeepSeek）
    YS_BACKUP_MODEL       备用线路模型名（默认 deepseek-chat）
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

from pydantic import ValidationError

from .content import SECTOR_GROUPS, SECTORS, STAGE_NAMES, Lesson
from .db import Database
from .learning import current_stage, growth_stage_settings, today_str

DEFAULT_AI_LIMITS: dict[str, Any] = {
    "daily_calls": 20,
    "daily_budget_cny": 2.0,
    "coach_enabled": True,
}
COACH_MAX_CHARS = 80
CACHE_TTL_SECONDS = 7 * 86400

# 粗略费用估算（人民币 / 1K tokens，用于日常费用护栏统计）
COST_PER_1K_IN = 0.002
COST_PER_1K_OUT = 0.006

SAFETY_PATTERNS = re.compile(
    r"(受伤|流血|发烧|肚子疼|头痛|生病|吃药|中毒|过敏|晕倒|自杀|想死|割腕|打我|骂我|家暴|吵架|离婚|"
    r"离家出走|着火|起火|触电|溺水|落水|走丢|走散|跟踪|欺负|霸凌|杀|血腥|色情|赌博|暴力|武器|炸弹)",
    re.IGNORECASE,
)
PII_INPUT_PATTERNS = re.compile(
    r"(我叫|真名叫|住在|家庭住址|手机号|电话号码|身份证|银行卡|家长密码|密码是|学校地址|生日是|出生日期|出生于|在.{1,10}小学|\b1[3-9]\d{9}\b)",
    re.IGNORECASE,
)
PII_OUTPUT_PATTERNS = re.compile(
    r"(你叫什么|真名是什么|你住在哪|家庭住址|留个电话|手机号多少|哪个学校|告诉我密码)",
    re.IGNORECASE,
)

TransportFn = Callable[[str, str, dict[str, Any], float], dict[str, Any]]


class LLMError(Exception):
    """LLM 调用、配额或内容校验失败。"""


class QuotaExceededError(LLMError):
    """当日调用次数或费用已达上限。"""


def ai_limits(db: Database) -> dict[str, Any]:
    """读取家长配置的 AI 用量上限与开关（缺省补齐）。"""
    return {**DEFAULT_AI_LIMITS, **(db.get_setting("ai_limits", {}) or {})}


def provider_configs() -> list[dict[str, str]]:
    """按优先级返回已配置的 LLM 线路列表（主线路 Sub2API → 备线路 DeepSeek）。"""
    out: list[dict[str, str]] = []
    p_key = os.environ.get("YS_PRIMARY_API_KEY", "").strip()
    p_url = os.environ.get("YS_PRIMARY_BASE_URL", "").strip()
    if p_key and p_url:
        out.append({
            "name": "primary",
            "base_url": p_url.rstrip("/"),
            "api_key": p_key,
            "model": os.environ.get("YS_PRIMARY_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini",
        })
    b_key = os.environ.get("YS_BACKUP_API_KEY", "").strip()
    b_url = os.environ.get("YS_BACKUP_BASE_URL", "https://api.deepseek.com/v1").strip()
    if b_key and b_url:
        out.append({
            "name": "deepseek",
            "base_url": b_url.rstrip("/"),
            "api_key": b_key,
            "model": os.environ.get("YS_BACKUP_MODEL", "deepseek-chat").strip() or "deepseek-chat",
        })
    return out


def provider_status() -> dict[str, bool]:
    """返回主/备线路是否已配置（绝不暴露密钥内容）。"""
    names = {p["name"] for p in provider_configs()}
    return {"primary_configured": "primary" in names, "backup_configured": "deepseek" in names}


def usage_today(db: Database, day: str | None = None) -> dict[str, Any]:
    """查询当日 AI 调用次数、预估费用与主备切换次数。"""
    day = day or today_str()
    row = db.one(
        "SELECT COUNT(*) AS calls, COALESCE(SUM(cost_cny), 0) AS cost, COALESCE(SUM(switched), 0) AS switches "
        "FROM ai_usage WHERE day=?",
        (day,),
    )
    return {
        "day": day,
        "calls": int(row["calls"]) if row else 0,
        "cost_cny": round(float(row["cost"]), 4) if row else 0.0,
        "switches": int(row["switches"]) if row else 0,
    }


def _http_post_json(url: str, api_key: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
    """用标准库 urllib 发送 OpenAI 兼容 POST 请求并返回 JSON。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "yanwustudy/0.2",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise LLMError(f"上游接口返回 HTTP {e.code}") from e
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
        raise LLMError(f"上游连接失败：{e}") from e


def call_llm(
    db: Database,
    messages: list[dict[str, str]],
    feature: str,
    *,
    temperature: float = 0.5,
    max_tokens: int = 300,
    use_cache: bool = False,
    day: str | None = None,
    transport: TransportFn | None = None,
    providers: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """通过主→备自动切换网关调用 LLM，强制执行日次数与费用上限并记录用量。"""
    day = day or today_str()
    lim = ai_limits(db)
    used = usage_today(db, day)
    if used["calls"] >= int(lim["daily_calls"]):
        raise QuotaExceededError("今天的 AI 调用次数已达上限，明天再来吧！")
    if used["cost_cny"] >= float(lim["daily_budget_cny"]):
        raise QuotaExceededError("今天的 AI 费用预算已达上限，请家长在指挥中心调整。")

    cache_key = ""
    if use_cache:
        cache_key = hashlib.sha256(
            json.dumps({"f": feature, "m": messages}, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ).hexdigest()
        hit = db.one("SELECT reply, provider, at FROM ai_cache WHERE cache_key=?", (cache_key,))
        if hit and (time.time() - float(hit["at"])) < CACHE_TTL_SECONDS:
            return {"text": str(hit["reply"]), "provider": f"{hit['provider']}(cache)", "switched": False, "cached": True}

    provs = providers if providers is not None else provider_configs()
    if not provs:
        raise LLMError("未配置 LLM 线路（请设置环境变量 YS_PRIMARY_API_KEY 或 YS_BACKUP_API_KEY）")

    send = transport or _http_post_json
    last_err: Exception | None = None
    for idx, p in enumerate(provs):
        url = f"{p['base_url']}/chat/completions"
        payload = {
            "model": p["model"],
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        try:
            resp = send(url, p["api_key"], payload, 25.0)
            choices = resp.get("choices") or []
            text = str(choices[0]["message"]["content"]).strip() if choices else ""
            if not text:
                raise LLMError("上游返回空内容")
            usage = resp.get("usage") or {}
            tin = int(usage.get("prompt_tokens") or 0)
            tout = int(usage.get("completion_tokens") or 0)
            cost = round((tin / 1000.0) * COST_PER_1K_IN + (tout / 1000.0) * COST_PER_1K_OUT, 5)
            switched = idx > 0
            with db.transaction():
                db.execute(
                    "INSERT INTO ai_usage(day, provider, feature, tokens_in, tokens_out, cost_cny, switched, at) "
                    "VALUES(?,?,?,?,?,?,?,?)",
                    (day, p["name"], feature, tin, tout, cost, int(switched), time.time()),
                )
                if use_cache and cache_key:
                    db.execute(
                        "INSERT INTO ai_cache(cache_key, reply, provider, at) VALUES(?,?,?,?) "
                        "ON CONFLICT(cache_key) DO UPDATE SET reply=excluded.reply, provider=excluded.provider, at=excluded.at",
                        (cache_key, text, p["name"], time.time()),
                    )
            return {"text": text, "provider": p["name"], "switched": switched, "cached": False}
        except Exception as e:
            last_err = e
            continue
    raise LLMError(f"所有 LLM 线路均不可用：{last_err}")


# ---------- 儿童 AI 机甲教官（含输入/输出双护栏） ----------

def check_child_input(prompt: str) -> tuple[bool, str, str]:
    """检查孩子提问是否触发安全或隐私护栏；返回 (是否放行, 原因码, 拦截回复)。"""
    text = prompt.strip()
    if not text:
        return False, "empty", "请输入你想问的小问题哦！"
    if SAFETY_PATTERNS.search(text):
        return False, "safety", "这个问题很重要，请马上告诉爸爸妈妈或身边的大人，他们会陪你一起处理！"
    if PII_INPUT_PATTERNS.search(text):
        return False, "pii", "机甲基地要保护隐私哦！不要说出真实姓名、住址、电话或密码，可以问我学习问题！"
    return True, "", ""


def sanitize_coach_reply(reply: str) -> tuple[str, bool, str]:
    """对教官输出执行二次审查与 80 字长度限制；返回 (最终文本, 是否触发拦截, 原因)。"""
    clean = re.sub(r"[#*`>\-\n\r]+", " ", reply).strip()
    clean = re.sub(r"\s{2,}", " ", clean)
    if not clean or SAFETY_PATTERNS.search(clean) or PII_OUTPUT_PATTERNS.search(clean):
        return "这个问题有点复杂，建议找爸爸妈妈一起查一查，你真爱思考！", True, "output_filter"
    if len(clean) > COACH_MAX_CHARS:
        cut = clean[:COACH_MAX_CHARS]
        for sep in ("。", "！", "？", "!", "?"):
            pos = cut.rfind(sep)
            if pos >= COACH_MAX_CHARS // 2:
                cut = cut[: pos + 1]
                break
        else:
            cut = cut[: COACH_MAX_CHARS - 1] + "…"
        clean = cut
    return clean, False, ""


def _offline_coach_reply(prompt: str, lessons: dict[str, Lesson], lesson_id: str | None = None) -> str:
    """未配置云端 LLM 时，基于已上架课程知识卡片给出安全、简短的离线回答。"""
    q = prompt.strip().lower()
    pool = [lessons[lesson_id]] if lesson_id and lesson_id in lessons else list(lessons.values())
    best_score = 0
    best_text = ""
    for lesson in pool:
        for card in lesson.learn:
            corpus = f"{lesson.title} {lesson.subject} {card.title} {card.text}".lower()
            # 统计 2 字及以上连续片段命中与关键词命中
            hits = sum(1 for ch in set(q) if ch.strip() and ch in corpus and not ch.isascii())
            words = [w for w in re.findall(r"[a-z0-9]+", q) if len(w) >= 2]
            hits += sum(3 for w in words if w in corpus)
            if card.title.lower() in q:
                hits += 6
            if hits > best_score:
                best_score = hits
                best_text = f"{card.title}：{card.text}"
    if best_score >= 3 and best_text:
        reply, _, _ = sanitize_coach_reply(best_text)
        return reply
    return "好问题！基地现在是离线练习模式，你可以先去对应板块听课，或把这个问题记下来问爸爸妈妈哦！"


def ask_coach(
    db: Database,
    role: str,
    prompt: str,
    lessons: dict[str, Lesson],
    *,
    lesson_id: str | None = None,
    day: str | None = None,
    transport: TransportFn | None = None,
    providers: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """AI 机甲教官问答入口：执行开关检查、输入护栏、网关调用（或离线兜底）、输出审查与家长日志。"""
    day = day or today_str()
    lim = ai_limits(db)
    if not lim.get("coach_enabled", True):
        raise LLMError("家长暂时关闭了 AI 机甲教官，先去闯关吧！")
    text = prompt.strip()
    if not text:
        raise LLMError("请先输入你的问题")
    if len(text) > 120:
        raise LLMError("问题太长啦，请精简到 120 字以内")
    birth_secret = growth_stage_settings(db).get("birth_date", "")
    if birth_secret and birth_secret in text:
        text = text.replace(birth_secret, "[已脱敏]")

    allowed, reason, block_reply = check_child_input(text)
    if not allowed:
        db.execute(
            "INSERT INTO ai_logs(day, role, prompt, reply, blocked, reason, provider, at) VALUES(?,?,?,?,1,?,?,?)",
            (day, role, text, block_reply, reason, "guardrail", time.time()),
        )
        return {"reply": block_reply, "blocked": True, "provider": "guardrail", "offline_mode": False}

    provs = providers if providers is not None else provider_configs()
    if not provs:
        reply = _offline_coach_reply(text, lessons, lesson_id)
        db.execute(
            "INSERT INTO ai_logs(day, role, prompt, reply, blocked, reason, provider, at) VALUES(?,?,?,?,0,'','offline',?)",
            (day, role, text, reply, time.time()),
        )
        return {"reply": reply, "blocked": False, "provider": "offline", "offline_mode": True}

    ctx = ""
    if lesson_id and lesson_id in lessons:
        L = lessons[lesson_id]
        ctx = f"当前课程：《{L.title}》（{L.subject}），要点：" + "；".join(f"{c.title}-{c.text}" for c in L.learn[:4])
    stg = current_stage(db)
    stg_label = STAGE_NAMES.get(stg, "一年级")
    system = (
        f"你是「言午的星航基地」的星际领航教官小云，面对 {stg_label} 小宇航员。"
        "严格遵守：1) 每次回答不超过 70 字，用孩子能懂的太空探索温暖鼓励语气；"
        "2) 绝不询问姓名、出生日期、学校、住址、电话等隐私；"
        "3) 遇到危险、身体不适或家庭矛盾统一引导去找爸爸妈妈；"
        "4) 不使用 Markdown 符号。"
        + (f"\n{ctx}" if ctx else "")
    )
    res = call_llm(
        db,
        [{"role": "system", "content": system}, {"role": "user", "content": text}],
        "coach",
        temperature=0.4,
        max_tokens=160,
        use_cache=True,
        day=day,
        transport=transport,
        providers=provs,
    )
    final_reply, out_blocked, out_reason = sanitize_coach_reply(res["text"])
    db.execute(
        "INSERT INTO ai_logs(day, role, prompt, reply, blocked, reason, provider, at) VALUES(?,?,?,?,?,?,?,?)",
        (day, role, text, final_reply, int(out_blocked), out_reason, res["provider"], time.time()),
    )
    return {"reply": final_reply, "blocked": out_blocked, "provider": res["provider"], "offline_mode": False}


# ---------- 家长内容工坊（生成 → 自动校验 → 审核 → 上架） ----------

def validate_draft_lesson(
    raw: dict[str, Any] | str,
    existing_lessons: dict[str, Lesson],
    skills: dict[str, str],
) -> Lesson:
    """用 Lesson 模型、能力图谱与唯一性约束校验草稿，不合规时抛 LLMError。"""
    try:
        obj = json.loads(raw) if isinstance(raw, str) else raw
        lesson = Lesson.model_validate(obj)
    except (json.JSONDecodeError, ValidationError, TypeError) as e:
        raise LLMError(f"课程格式校验未通过：{e}") from e

    used_skills = list(lesson.skills) + list(lesson.prereq)
    if lesson.practice.skill:
        used_skills.append(lesson.practice.skill)
    used_skills.extend(q.skill for q in lesson.practice.questions)
    used_skills.extend(q.skill for q in lesson.battle.questions)
    for sk in used_skills:
        if sk not in skills:
            raise LLMError(f"引用了能力图谱中不存在的能力点：{sk}")

    if lesson.id in existing_lessons:
        raise LLMError(f"课程 id 已存在：{lesson.id}")
    for ex in existing_lessons.values():
        if ex.sector == lesson.sector and ex.order == lesson.order:
            raise LLMError(f"板块 {lesson.sector} 的第 {lesson.order} 关已被 {ex.id} 占用")
        if ex.reward.part == lesson.reward.part:
            raise LLMError(f"奖励零件 id 冲突：{lesson.reward.part}")
        if ex.reward.card == lesson.reward.card:
            raise LLMError(f"奖励卡牌 id 冲突：{lesson.reward.card}")
    return lesson


def _extract_json_block(text: str) -> str:
    """从 LLM 输出中提取 JSON 对象文本（兼容 ```json 代码块包裹）。"""
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if m:
        return m.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        return text[start : end + 1]
    return text


def save_draft(
    db: Database,
    raw: dict[str, Any] | str,
    existing_lessons: dict[str, Lesson],
    skills: dict[str, str],
    source: str = "manual",
) -> dict[str, Any]:
    """校验并保存一条待家长审核的课程草稿。"""
    lesson = validate_draft_lesson(raw, existing_lessons, skills)
    payload = json.dumps(lesson.model_dump(), ensure_ascii=False, indent=2)
    did = db.execute(
        "INSERT INTO lesson_drafts(lesson_id, title, sector, subject, content_json, status, source, created_at) "
        "VALUES(?,?,?,?,?,'draft',?,?)",
        (lesson.id, lesson.title, lesson.sector, lesson.subject, payload, source, time.time()),
    )
    return {"id": did, "lesson_id": lesson.id, "title": lesson.title, "sector": lesson.sector,
            "subject": lesson.subject, "status": "draft", "source": source}


def generate_draft(
    db: Database,
    *,
    skill_id: str,
    skill_name: str,
    sector: str,
    subject: str,
    game_type: str,
    topic_hint: str,
    existing_lessons: dict[str, Lesson],
    skills: dict[str, str],
    group: str = "",
    stage: str = "G1A",
    day: str | None = None,
    transport: TransportFn | None = None,
    providers: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """调用 LLM 网关按课标能力点生成一节完整课程草稿，并自动通过 pydantic 校验后入待审队列。"""
    if sector not in SECTORS:
        raise LLMError("未知板块")
    if skill_id not in skills:
        raise LLMError(f"能力点 {skill_id} 不存在")
    if game_type not in ("choice", "listen", "match", "sort", "speed", "scenario"):
        raise LLMError("不支持的游戏类型")
    allowed_groups = SECTOR_GROUPS.get(sector, ("",))
    if not group or group not in allowed_groups:
        group = next((g for g in allowed_groups if g), allowed_groups[0] if allowed_groups else "")
    next_order = max((x.order for x in existing_lessons.values() if x.sector == sector), default=0) + 1
    prefix = {"literacy": "lit", "tech": "tech", "hoops": "hoop", "social": "soc", "family": "fam"}.get(sector, "les")
    suggested_id = f"{prefix}-{next_order:02d}"
    while suggested_id in existing_lessons:
        next_order += 1
        suggested_id = f"{prefix}-{next_order:02d}"

    prompt = (
        f"请为小学阶段孩子设计一节“言午的星航基地 · 太空探索”主题关卡，严格输出单个合法 JSON（不要附加解释）：\n"
        f"- id: \"{suggested_id}\", sector: \"{sector}\", group: \"{group}\", subject: \"{subject}\", stage: \"{stage}\", order: {next_order}\n"
        f"- skills: [\"{skill_id}\"]（能力点：{skill_name}）\n"
        f"- 主题方向：{topic_hint or skill_name}\n"
        f"- learn: 3-4 张卡片，每张含 emoji, title, text（准确、好懂）\n"
        f"- practice: type=\"{game_type}\"，带齐该模板字段及 skill=\"{skill_id}\"（choice/listen 含 3-4 道 questions，每题含 q/options/answer/explain/skill，listen 额外含 say；match 含 >=4 对 pairs；sort 含 >=4 个有序 items；speed 含 mode/max/count）\n"
        f"- battle: time_limit=90，含 4-5 道 questions（每题含 q/options/answer/explain/skill）\n"
        f"- reward: 唯一原创 part/part_name/card/card_name/card_text（id 请带 {suggested_id.replace('-', '_')} 后缀防重复）\n"
        f"- 严禁使用现有商业动画角色名。"
    )
    res = call_llm(
        db,
        [
            {"role": "system", "content": "你是小学一年级课程教研专家，只输出严格合法的 JSON 对象。"},
            {"role": "user", "content": prompt},
        ],
        "workshop",
        temperature=0.6,
        max_tokens=1800,
        day=day,
        transport=transport,
        providers=providers,
    )
    raw = _extract_json_block(res["text"])
    saved = save_draft(db, raw, existing_lessons, skills, source=f"ai:{res['provider']}")
    saved["switched"] = res["switched"]
    return saved


def list_drafts(db: Database) -> list[dict[str, Any]]:
    """列出内容工坊最近的课程草稿。"""
    return db.all(
        "SELECT id, lesson_id, title, sector, subject, status, source, created_at, reviewed_at "
        "FROM lesson_drafts ORDER BY id DESC LIMIT 30"
    )


def publish_draft(
    db: Database,
    draft_id: int,
    content_dir: Path,
    existing_lessons: dict[str, Lesson],
    skills: dict[str, str],
) -> Lesson:
    """家长审核通过后，再次校验草稿并原子写入 content/lessons/，返回新课程供热加载。"""
    row = db.one("SELECT id, lesson_id, content_json, status FROM lesson_drafts WHERE id=?", (draft_id,))
    if not row or row["status"] != "draft":
        raise LLMError("草稿不存在或已处理")
    lesson = validate_draft_lesson(row["content_json"], existing_lessons, skills)
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", lesson.id):
        raise LLMError("课程 id 只能包含字母、数字、下划线和连字符")
    lessons_dir = content_dir / "lessons"
    lessons_dir.mkdir(parents=True, exist_ok=True)
    target = lessons_dir / f"{lesson.id}.json"
    if target.exists():
        raise LLMError(f"课程文件 {target.name} 已存在")
    tmp = lessons_dir / f".{lesson.id}.json.tmp"
    tmp.write_text(json.dumps(lesson.model_dump(exclude_none=True), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(target)
    db.execute("UPDATE lesson_drafts SET status='published', reviewed_at=? WHERE id=?", (time.time(), draft_id))
    return lesson


def reject_draft(db: Database, draft_id: int) -> None:
    """退回/作废待审草稿；不存在或已上架时抛 LLMError。"""
    row = db.one("SELECT status FROM lesson_drafts WHERE id=?", (draft_id,))
    if not row or row["status"] != "draft":
        raise LLMError("草稿不存在或已处理")
    db.execute("UPDATE lesson_drafts SET status='rejected', reviewed_at=? WHERE id=?", (time.time(), draft_id))


def recent_ai_logs(db: Database, limit: int = 20) -> list[dict[str, Any]]:
    """返回最近的孩子端 AI 教官问答记录供家长审阅。"""
    return db.all(
        "SELECT id, day, role, prompt, reply, blocked, reason, provider FROM ai_logs ORDER BY id DESC LIMIT ?",
        (limit,),
    )
