"""FastAPI 应用：API 路由、权限校验、静态前端。

运行：uv run uvicorn server.app:app --host 127.0.0.1 --port 18780
环境变量：YS_DATA_DIR（默认 data/）、YS_CONTENT_DIR（默认 content/）
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator
from urllib.parse import unquote

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import auth, learning, llm, tts, video
from .content import (
    SECTOR_GROUPS,
    SECTORS,
    STAGE_NAMES,
    ContentError,
    Lesson,
    load_json,
    load_lessons,
    load_literature_hall,
    load_offline_tasks,
    load_shuowen,
    resolve_legacy_sector,
)
from .db import Database

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
MEDIA = ROOT / "media"
COOKIE = "ys_session"
VERSION = "4.3.0"


class State:
    """应用运行期状态：数据库与已加载的内容。"""

    def __init__(self, data_dir: Path, content_dir: Path) -> None:
        """加载内容并打开数据库；内容不合法时抛 ContentError。"""
        self.data_dir = data_dir
        self.content_dir = content_dir
        self.lessons: dict[str, Lesson] = load_lessons(content_dir)
        self.offline = load_offline_tasks(content_dir)
        self.offline_map = {t.id: t for t in self.offline}
        self.english_quest = load_json(content_dir, "english_quest.json")
        self.literature_hall = load_literature_hall(content_dir)
        self.shuowen = load_shuowen(content_dir)
        skills_data = load_json(content_dir, "skills.json")
        self.skills: dict[str, str] = {s["id"]: s["name"] for g in skills_data for s in g["skills"]}  # type: ignore[union-attr]
        self.skill_meta: dict[str, dict[str, str]] = {
            s["id"]: {
                "name": s["name"],
                "sector": g["sector"],
                "group": g.get("group", ""),
                "subject": g["subject"],
                "stage": s.get("stage", "G1A"),
            }
            for g in skills_data
            for s in g["skills"]  # type: ignore[union-attr]
        }
        self.skill_groups = skills_data
        for lesson in self.lessons.values():
            used_skills = list(lesson.skills) + list(lesson.prereq)
            if lesson.practice.skill:
                used_skills.append(lesson.practice.skill)
            used_skills.extend(q.skill for q in lesson.practice.questions)
            used_skills.extend(q.skill for q in lesson.battle.questions)
            for sk in used_skills:
                if sk not in self.skills:
                    raise ContentError(f"课程 {lesson.id} 引用了能力图谱中不存在的能力点 {sk}")
        self.db = Database(data_dir / "yanwustudy.db")
        auth.ensure_credentials(self.db, data_dir)


class LoginIn(BaseModel):
    """登录请求。"""

    role: str
    secret: str = Field(max_length=64)


class ResultsIn(BaseModel):
    """答题结果提交。"""

    results: list[dict[str, Any]] = Field(max_length=100)


class HeartbeatIn(BaseModel):
    """使用时长心跳。"""

    seconds: int


class SettingsIn(BaseModel):
    """家长设置。"""

    daily_limit_min: int = Field(ge=5, le=240)
    night_lock_hour: int = Field(ge=17, le=24)
    morning_open_hour: int = Field(ge=0, le=12)
    rest_every_min: int = Field(ge=5, le=60)
    bonus_today: int = Field(default=0, ge=0, le=120)


class ProfileIn(BaseModel):
    """驾驶员档案与家长端出生年月/学段设置。"""

    nickname: str = Field(min_length=1, max_length=12)
    en_name: str = Field(default="", max_length=20)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    interests: str = Field(default="", max_length=100)
    goal: str = Field(default="", max_length=100)
    birth_date: str = Field(default="", max_length=16)
    stage_override: str = Field(default="", max_length=8)


class GraduationIn(BaseModel):
    """家长端手动标记课程毕业或重新学习。"""

    action: str = Field(pattern=r"^(graduate|relearn)$")


class GrowthIn(BaseModel):
    """成长记录。"""

    height_cm: float | None = Field(default=None, ge=50, le=200)
    weight_kg: float | None = Field(default=None, ge=5, le=100)
    note: str = Field(default="", max_length=200)


class OfflineReviewIn(BaseModel):
    """家长确认线下任务。"""

    approve: bool


class SecretIn(BaseModel):
    """修改口令。"""

    role: str
    secret: str = Field(max_length=64)


class CoachIn(BaseModel):
    """AI 机甲教官提问。"""

    prompt: str = Field(min_length=1, max_length=120)
    lesson_id: str | None = Field(default=None, max_length=40)


class AISettingsIn(BaseModel):
    """AI 用量上限与开关设置。"""

    daily_calls: int = Field(ge=1, le=500)
    daily_budget_cny: float = Field(ge=0.1, le=100.0)
    coach_enabled: bool = True


class ManualDraftIn(BaseModel):
    """手动导入课程草稿 JSON。"""

    content_json: str = Field(min_length=2, max_length=40_000)


class GenerateDraftIn(BaseModel):
    """AI 内容工坊出课请求。"""

    skill_id: str = Field(min_length=1, max_length=20)
    game_type: str = Field(default="choice", max_length=20)
    topic_hint: str = Field(default="", max_length=100)


class QuestRewardIn(BaseModel):
    """英语卡牌大冒险通关奖励同步。"""

    mode: str = Field(pattern=r"^(battle|chase|talk|speak|phrases|chest)$")
    energy: int = Field(ge=1, le=15)
    label: str = Field(default="", max_length=40)


class MathGymRewardIn(BaseModel):
    """数学思维特训营 6 大挑战通关奖励同步。"""

    mode: str = Field(pattern=r"^(schulte|tangram|match|maze|pattern|hanoi)$")
    energy: int = Field(ge=1, le=15)
    label: str = Field(default="", max_length=40)


class LiteratureRewardIn(BaseModel):
    """文思文学馆 3 大互动游戏通关奖励同步。"""

    mode: str = Field(pattern=r"^(feihua|picture|riddle)$")
    energy: int = Field(ge=1, le=15)
    label: str = Field(default="", max_length=40)


class ShuowenRewardIn(BaseModel):
    """语文《说文解字》讲堂单字描红练字或分期辨源小测奖励同步。"""

    mode: str = Field(pattern=r"^(char|issue|quiz)$")
    energy: int = Field(ge=1, le=15)
    label: str = Field(default="", max_length=40)


class LessonVideoIn(BaseModel):
    """家长端绑定或重置课程视频（白名单教育直链 / 恢复内置微课 / 关闭视频）。"""

    action: str = Field(default="bind", pattern=r"^(bind|reset|mute)$")
    url: str = Field(default="", max_length=600)
    title: str = Field(default="", max_length=80)


class VideoWhitelistIn(BaseModel):
    """家长端配置扩展无广告教育视频域名白名单。"""

    domains: list[str] = Field(default_factory=list, max_length=30)


class SupplyClaimIn(BaseModel):
    """孩子端拆开星航补给箱请求（单个 claim_key 或 'ALL'）。"""

    claim_key: str = Field(min_length=1, max_length=80)


class ReactorActionIn(BaseModel):
    """机库反应堆注能、章节跃迁点火或切换出战形态请求。"""

    action: str = Field(pattern=r"^(inject|ignite|equip)$")
    amount: int = Field(default=100, ge=1, le=5000)
    target_level: int = Field(default=0, ge=0, le=20)


def create_app(data_dir: Path | None = None, content_dir: Path | None = None) -> FastAPI:
    """创建应用实例（测试时可传入临时目录）。"""
    data_dir = data_dir or Path(os.environ.get("YS_DATA_DIR", ROOT / "data"))
    content_dir = content_dir or Path(os.environ.get("YS_CONTENT_DIR", ROOT / "content"))
    st = State(data_dir, content_dir)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        tts.shutdown_worker()
        st.db.close()

    app = FastAPI(title="言午的星航基地", version=VERSION, lifespan=lifespan, docs_url=None, redoc_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=500)
    app.state.ys = st

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        resp = await call_next(request)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
            "media-src 'self' https: blob: data:; frame-src https:; connect-src 'self'"
        )
        if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/tts"):
            resp.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/static/"):
            if request.query_params.get("v"):
                resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            else:
                resp.headers["Cache-Control"] = "no-store, max-age=0"
        return resp

    # ---------- 权限依赖 ----------
    def role_of(request: Request) -> str | None:
        return auth.session_role(st.db, request.cookies.get(COOKIE))

    def need_login(request: Request) -> str:
        role = role_of(request)
        if not role:
            raise HTTPException(401, "请先登录")
        return role

    def need_parent(request: Request) -> str:
        role = need_login(request)
        if role != "parent":
            raise HTTPException(403, "需要家长权限")
        return role

    def need_open(role: str = Depends(need_login)) -> str:
        """孩子在夜间锁定或超时后不能进入学习内容；家长不受限。"""
        if role == "child":
            chk = learning.screen_check(st.db)
            if not chk["allowed"]:
                raise HTTPException(423, chk["reason"])
        return role

    def get_lesson(lesson_id: str) -> Lesson:
        lesson = st.lessons.get(lesson_id)
        if not lesson:
            raise HTTPException(404, "没有这节课")
        return lesson

    def bad(e: Exception) -> HTTPException:
        return HTTPException(400, str(e))

    # ---------- 登录 ----------
    @app.post("/api/login")
    def api_login(body: LoginIn, request: Request, response: Response) -> dict[str, Any]:
        try:
            token = auth.login(st.db, body.role, body.secret)
        except auth.AuthError as e:
            raise HTTPException(401, str(e)) from e
        secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
        response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure,
                            max_age=auth.SESSION_DAYS[body.role] * 86400)
        return {"role": body.role}

    @app.post("/api/logout")
    def api_logout(request: Request, response: Response) -> dict[str, bool]:
        auth.logout(st.db, request.cookies.get(COOKIE))
        secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
        response.delete_cookie(COOKIE, httponly=True, samesite="lax", secure=secure)
        return {"ok": True}

    @app.get("/api/me")
    def api_me(request: Request) -> dict[str, Any]:
        role = role_of(request)
        return {
            "role": role,
            "version": VERSION,
            "profile": learning.profile(st.db) if role else None,
        }

    def _build_home_payload(
        role: str,
        progress: dict[str, Any],
        unlock_map: dict[str, dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        umap = unlock_map if unlock_map is not None else learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        grads = learning.lesson_graduations(st.db)
        sectors = []
        for key, meta in SECTORS.items():
            ids = [x.id for x in st.lessons.values() if x.sector == key]
            stars_sum = sum(
                (3 if (i in grads and i not in progress) else int(progress[i]["best_stars"]))
                for i in ids
                if (i in progress or i in grads)
            )
            groups_list = [g for g in SECTOR_GROUPS.get(key, ()) if g]
            group_counts = [
                {
                    "name": g,
                    "total": sum(1 for x in st.lessons.values() if x.sector == key and x.group == g),
                    "done": sum(
                        1
                        for x in st.lessons.values()
                        if x.sector == key and x.group == g and (x.id in progress or x.id in grads)
                    ),
                }
                for g in groups_list
            ]
            sectors.append({
                "key": key,
                **meta,
                "groups": group_counts,
                "coming_soon": len(ids) == 0,
                "total": len(ids),
                "done": sum(1 for i in ids if i in progress or i in grads),
                "graduated": sum(1 for i in ids if umap.get(i, {}).get("graduated")),
                "stars": stars_sum,
                "max_stars": len(ids) * 3,
            })
        return {
            "role": role,
            "profile": learning.profile(st.db),
            "status": learning.status(st.db),
            "screen": learning.screen_check(st.db),
            "today": learning.today_tasks(st.db, st.lessons, st.offline, skills=st.skills),
            "english_sla": learning.compute_english_sla_progress(st.lessons, umap),
            "sectors": sectors,
        }

    def _build_sector_payload(
        sector: str,
        progress: dict[str, Any],
        unlock_map: dict[str, dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        umap = unlock_map if unlock_map is not None else learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        cur_stg = learning.current_stage(st.db)
        items = sorted((x for x in st.lessons.values() if x.sector == sector), key=lambda x: x.order)
        subjects: list[str] = []
        out = []
        for x in items:
            if x.subject not in subjects:
                subjects.append(x.subject)
            uinfo = umap.get(x.id, {})
            p = progress.get(x.id)
            vinfo = video.effective_lesson_video(st.db, x, MEDIA, st.data_dir / "media", WEB)
            out.append({
                "id": x.id,
                "title": x.title,
                "group": x.group,
                "subject": x.subject,
                "stage": x.stage,
                "stage_name": STAGE_NAMES.get(x.stage, x.stage),
                "en_stage": x.en_stage,
                "en_role": x.en_role,
                "track_chain": x.track_chain,
                "prereq": x.prereq,
                "intro": x.intro,
                "game": x.practice.type,
                "stars": uinfo.get("stars", int(p["best_stars"]) if p else 0),
                "unlocked": bool(uinfo.get("unlocked", False)),
                "early_unlocked": bool(uinfo.get("early_unlocked", False)),
                "state": uinfo.get("state", "not_started"),
                "state_label": uinfo.get("state_label", "未开始"),
                "graduated": bool(uinfo.get("graduated", False)),
                "has_video": bool(vinfo["has_video"]),
                "video_source": vinfo["video_source"],
            })
        groups = [g for g in SECTOR_GROUPS.get(sector, ()) if g]
        return {
            "sector": {"key": sector, **SECTORS[sector], "coming_soon": len(items) == 0},
            "stage": cur_stg,
            "stage_name": STAGE_NAMES.get(cur_stg, cur_stg),
            "english_sla": learning.compute_english_sla_progress(st.lessons, umap) if sector == "literacy" else None,
            "groups": groups,
            "subjects": subjects,
            "lessons": out,
        }

    # ---------- 孩子端 ----------
    @app.get("/api/home")
    def api_home(role: str = Depends(need_login)) -> dict[str, Any]:
        progress = learning.lesson_progress(st.db)
        umap = learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        return _build_home_payload(role, progress, unlock_map=umap)

    @app.get("/api/bootstrap")
    def api_bootstrap(role: str = Depends(need_login)) -> dict[str, Any]:
        """一站式极速预加载：单次请求返回首页状态与五大探索模块完整关卡航线。"""
        progress = learning.lesson_progress(st.db)
        umap = learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        home = _build_home_payload(role, progress, unlock_map=umap)
        can_open = role == "parent" or bool(home["screen"]["allowed"])
        sectors_map = {k: _build_sector_payload(k, progress, unlock_map=umap) for k in SECTORS} if can_open else {}
        return {"home": home, "sectors_map": sectors_map}

    @app.get("/api/sectors/{sector}", response_model=None)
    def api_sector(sector: str, _: str = Depends(need_open)) -> dict[str, Any] | RedirectResponse:
        legacy_target = resolve_legacy_sector(sector)
        if legacy_target:
            return RedirectResponse(url=f"/api/sectors/{legacy_target}", status_code=307)
        if sector not in SECTORS:
            raise HTTPException(404, "没有这个板块")
        progress = learning.lesson_progress(st.db)
        umap = learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        return _build_sector_payload(sector, progress, unlock_map=umap)

    @app.get("/api/lessons/{lesson_id}")
    def api_lesson(lesson_id: str, _: str = Depends(need_open)) -> dict[str, Any]:
        lesson = get_lesson(lesson_id)
        l_state = learning.lesson_states(st.db, {lesson.id: lesson}).get(lesson.id, "not_started")
        umap = learning.compute_unlock_map(st.db, st.lessons, skills=st.skills)
        en_sla = learning.compute_english_sla_progress(st.lessons, umap)
        vinfo = video.effective_lesson_video(st.db, lesson, MEDIA, st.data_dir / "media", WEB)
        return {
            **lesson.model_dump(),
            "video": vinfo["video"],
            "video_title": vinfo["video_title"],
            "video_source": vinfo["video_source"],
            "has_video": vinfo["has_video"],
            "stage_name": STAGE_NAMES.get(lesson.stage, lesson.stage),
            "english_current_stage": en_sla["current_stage"],
            "state": l_state,
            "state_label": learning.STATE_LABELS.get(l_state, "未开始"),
            "graduated": l_state == "graduated",
        }

    @app.post("/api/lessons/{lesson_id}/complete")
    def api_complete(lesson_id: str, body: ResultsIn, role: str = Depends(need_login)) -> dict[str, Any]:
        lesson = get_lesson(lesson_id)
        try:
            if role == "parent":
                return learning.preview_lesson(st.db, lesson, body.results)
            return learning.complete_lesson(st.db, lesson, body.results)
        except learning.LearningError as e:
            raise bad(e) from e

    @app.get("/api/review")
    def api_review(_: str = Depends(need_open)) -> dict[str, Any]:
        return {"items": learning.due_reviews(st.db, st.lessons)}

    @app.post("/api/review")
    def api_review_submit(body: ResultsIn, role: str = Depends(need_login)) -> dict[str, Any]:
        try:
            if role == "parent":
                return learning.preview_reviews(body.results)
            return learning.submit_reviews(st.db, body.results, lessons=st.lessons)
        except learning.LearningError as e:
            raise bad(e) from e

    @app.get("/api/hangar")
    def api_hangar(_: str = Depends(need_login)) -> dict[str, Any]:
        owned = {(r["kind"], r["item_id"]) for r in st.db.all("SELECT kind, item_id FROM rewards")}
        grads = learning.lesson_graduations(st.db)
        items = sorted(st.lessons.values(), key=lambda x: (list(SECTORS).index(x.sector), x.order))
        cur_status = learning.status(st.db)
        max_unlocked = max(int(cur_status["level"]), int(cur_status["ignited_level"]))
        return {
            "profile": learning.profile(st.db),
            "status": cur_status,
            "chapters": [
                {
                    **ch,
                    "unlocked": int(ch["level"]) <= max_unlocked,
                    "ignited": int(ch["level"]) <= int(cur_status["ignited_level"]),
                }
                for ch in learning.ODYSSEY_CHAPTERS
            ],
            "point_rules": list(learning.POINT_RULES),
            "supplies": learning.build_supply_pods(st.db),
            "parts": [
                {
                    "id": x.reward.part,
                    "name": x.reward.part_name,
                    "sector": x.sector,
                    "lesson_id": x.id,
                    "lesson_title": x.title,
                    "graduated": x.id in grads,
                    "owned": ("part", x.reward.part) in owned,
                }
                for x in items
            ],
            "cards": [
                {
                    "id": x.reward.card,
                    "name": x.reward.card_name,
                    "text": x.reward.card_text,
                    "sector": x.sector,
                    "lesson_id": x.id,
                    "lesson_title": x.title,
                    "graduated": x.id in grads,
                    "owned": ("card", x.reward.card) in owned,
                }
                for x in items
            ],
        }

    @app.post("/api/hangar/claim")
    def api_hangar_claim(body: SupplyClaimIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {
                "ok": True,
                "preview": True,
                "claimed_count": 0,
                "claimed_titles": [],
                "energy_gained": 0,
                "status": learning.status(st.db),
                "supplies": learning.build_supply_pods(st.db),
            }
        try:
            return {**learning.claim_supply_pod(st.db, body.claim_key), "preview": False}
        except learning.LearningError as e:
            raise bad(e) from e

    @app.post("/api/hangar/reactor")
    def api_hangar_reactor(body: ReactorActionIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {
                "ok": True,
                "preview": True,
                "action": body.action,
                "injected_delta": 0,
                "ignited_chapter": None,
                "status": learning.status(st.db),
            }
        try:
            return {
                **learning.operate_odyssey_reactor(
                    st.db,
                    action=body.action,
                    amount=body.amount,
                    target_level=body.target_level,
                ),
                "preview": False,
            }
        except learning.LearningError as e:
            raise bad(e) from e

    @app.post("/api/heartbeat")
    def api_heartbeat(body: HeartbeatIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "child":
            learning.add_screen_time(st.db, body.seconds)
        return learning.screen_check(st.db)

    @app.get("/api/offline")
    def api_offline(_: str = Depends(need_login)) -> dict[str, Any]:
        day = learning.today_str()
        logs = {
            r["task_id"]: r["status"]
            for r in st.db.all("SELECT task_id, status FROM offline_log WHERE day=? ORDER BY id", (day,))
        }
        return {"tasks": [{**t.model_dump(), "status": logs.get(t.id)} for t in st.offline]}

    @app.post("/api/offline/{task_id}")
    def api_offline_submit(task_id: str, _: str = Depends(need_login)) -> dict[str, str]:
        task = st.offline_map.get(task_id)
        if not task:
            raise HTTPException(404, "没有这个线下任务")
        return {"status": learning.submit_offline(st.db, task)}

    @app.post("/api/coach/ask")
    def api_coach_ask(body: CoachIn, role: str = Depends(need_open)) -> dict[str, Any]:
        try:
            return llm.ask_coach(st.db, role, body.prompt, st.lessons, lesson_id=body.lesson_id)
        except llm.QuotaExceededError as e:
            raise HTTPException(429, str(e)) from e
        except llm.LLMError as e:
            raise bad(e) from e

    @app.get("/api/english-quest")
    def api_english_quest(_: str = Depends(need_open)) -> dict[str, Any]:
        p = learning.profile(st.db)
        return {
            "en_name": p.get("en_name") or p.get("nickname") or "Andy",
            **(st.english_quest if isinstance(st.english_quest, dict) else {}),
        }

    @app.post("/api/english-quest/reward")
    def api_english_quest_reward(body: QuestRewardIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {"preview": True, "energy_gained": 0, "status": learning.status(st.db)}
        reason = f"英语卡牌大冒险 · {body.label or body.mode}"
        st.db.execute("INSERT INTO energy_log(amount, reason, at) VALUES(?,?,?)", (body.energy, reason, learning.time.time()))
        return {"preview": False, "energy_gained": body.energy, "status": learning.status(st.db)}

    @app.post("/api/math-gym/reward")
    def api_math_gym_reward(body: MathGymRewardIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {"preview": True, "energy_gained": 0, "status": learning.status(st.db)}
        reason = f"数学思维特训营 · {body.label or body.mode}"
        st.db.execute("INSERT INTO energy_log(amount, reason, at) VALUES(?,?,?)", (body.energy, reason, learning.time.time()))
        return {"preview": False, "energy_gained": body.energy, "status": learning.status(st.db)}

    @app.get("/api/literature-hall")
    def api_literature_hall(_: str = Depends(need_open)) -> dict[str, Any]:
        cur_stg = learning.current_stage(st.db)
        return {
            "stage": cur_stg,
            "stage_name": STAGE_NAMES.get(cur_stg, cur_stg),
            **st.literature_hall.model_dump(),
        }

    @app.post("/api/literature-hall/reward")
    def api_literature_hall_reward(body: LiteratureRewardIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {"preview": True, "energy_gained": 0, "status": learning.status(st.db)}
        reason = f"文思文学馆 · {body.label or body.mode}"
        st.db.execute("INSERT INTO energy_log(amount, reason, at) VALUES(?,?,?)", (body.energy, reason, learning.time.time()))
        return {"preview": False, "energy_gained": body.energy, "status": learning.status(st.db)}

    @app.get("/api/shuowen")
    def api_shuowen(_: str = Depends(need_open)) -> dict[str, Any]:
        cur_stg = learning.current_stage(st.db)
        return {
            "stage": cur_stg,
            "stage_name": STAGE_NAMES.get(cur_stg, cur_stg),
            **st.shuowen.model_dump(),
        }

    @app.post("/api/shuowen/reward")
    def api_shuowen_reward(body: ShuowenRewardIn, role: str = Depends(need_login)) -> dict[str, Any]:
        if role == "parent":
            return {"preview": True, "energy_gained": 0, "status": learning.status(st.db)}
        reason = f"说文解字讲堂 · {body.label or body.mode}"
        st.db.execute("INSERT INTO energy_log(amount, reason, at) VALUES(?,?,?)", (body.energy, reason, learning.time.time()))
        return {"preview": False, "energy_gained": body.energy, "status": learning.status(st.db)}

    # ---------- 家长端 ----------
    @app.get("/api/parent/overview")
    def api_parent(_: str = Depends(need_parent)) -> dict[str, Any]:
        data = learning.parent_overview(st.db, st.lessons, st.skills, st.offline_map)
        l_states = data.get("lesson_states", {})
        prog = learning.lesson_progress(st.db)
        grads = learning.lesson_graduations(st.db)
        data["skill_groups"] = st.skill_groups
        data["covered_skills"] = sorted({sk for x in st.lessons.values() for sk in x.skills})
        data["active_shares"] = auth.active_share_count(st.db)
        data["has_initial_password_file"] = auth.initial_password_exists(st.data_dir)
        data["ai"] = {
            "status": llm.provider_status(),
            "limits": llm.ai_limits(st.db),
            "usage": llm.usage_today(st.db),
            "logs": llm.recent_ai_logs(st.db),
            "drafts": llm.list_drafts(st.db),
        }
        data["video_policy"] = video.video_policy_summary(st.db)
        data["lessons"] = [
            {
                "id": x.id,
                "title": x.title,
                "sector": x.sector,
                "group": x.group,
                "subject": x.subject,
                "stage": x.stage,
                "stage_name": STAGE_NAMES.get(x.stage, x.stage),
                "en_stage": x.en_stage,
                "en_role": x.en_role,
                "track_chain": x.track_chain,
                "prereq": x.prereq,
                "game": x.practice.type,
                "stars": 3 if (x.id in grads and x.id not in prog) else (int(prog[x.id]["best_stars"]) if x.id in prog else 0),
                "state": l_states.get(x.id, "not_started"),
                "state_label": learning.STATE_LABELS.get(l_states.get(x.id, "not_started"), "未开始"),
                "graduated": l_states.get(x.id) == "graduated",
                **video.effective_lesson_video(st.db, x, MEDIA, st.data_dir / "media", WEB),
            }
            for x in sorted(st.lessons.values(), key=lambda x: (list(SECTORS).index(x.sector), x.order))
        ]
        return data

    @app.post("/api/parent/settings")
    def api_settings(body: SettingsIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        data = body.model_dump()
        bonus = data.pop("bonus_today")
        st.db.set_setting("limits", data)
        st.db.set_setting(f"bonus_{learning.today_str()}", bonus)
        return {"limits": learning.limits(st.db), "bonus_today": bonus}

    @app.post("/api/parent/profile")
    def api_profile(body: ProfileIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        try:
            return learning.save_parent_profile(st.db, body.model_dump())
        except learning.LearningError as e:
            raise bad(e) from e

    @app.post("/api/parent/lessons/{lesson_id}/graduation")
    def api_parent_graduation(lesson_id: str, body: GraduationIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        lesson = get_lesson(lesson_id)
        try:
            return learning.set_lesson_graduation(st.db, lesson, body.action)
        except learning.LearningError as e:
            raise bad(e) from e

    @app.post("/api/parent/lessons/{lesson_id}/video")
    def api_parent_lesson_video(lesson_id: str, body: LessonVideoIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        lesson = get_lesson(lesson_id)
        try:
            res = video.set_lesson_video_binding(st.db, lesson, action=body.action, url=body.url, title=body.title)
            return {**res, **video.effective_lesson_video(st.db, lesson, MEDIA, st.data_dir / "media", WEB)}
        except video.VideoError as e:
            raise bad(e) from e

    @app.post("/api/parent/lessons/{lesson_id}/video-upload")
    async def api_parent_lesson_video_upload(lesson_id: str, request: Request, _: str = Depends(need_parent)) -> dict[str, Any]:
        lesson = get_lesson(lesson_id)
        clen = int(request.headers.get("content-length") or 0)
        if clen > video.MAX_UPLOAD_BYTES:
            raise HTTPException(413, "单个视频文件请控制在 80MB 以内（单段 ≤ 3 分钟）")
        raw = await request.body()
        fname = unquote(request.headers.get("x-video-filename", "lesson.mp4"))
        vtitle = unquote(request.headers.get("x-video-title", ""))
        try:
            res = video.save_uploaded_lesson_video(st.db, st.data_dir, lesson, fname, raw, title=vtitle)
            return {**res, **video.effective_lesson_video(st.db, lesson, MEDIA, st.data_dir / "media", WEB)}
        except video.VideoError as e:
            raise bad(e) from e

    @app.post("/api/parent/videos/whitelist")
    def api_parent_video_whitelist(body: VideoWhitelistIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        try:
            extra = video.save_extra_whitelist_domains(st.db, body.domains)
            return {"ok": True, "extra_whitelist": extra, "policy": video.video_policy_summary(st.db)}
        except video.VideoError as e:
            raise bad(e) from e

    @app.post("/api/parent/growth")
    def api_growth(body: GrowthIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        if body.height_cm is None and body.weight_kg is None and not body.note:
            raise HTTPException(400, "至少填写一项")
        rid = st.db.execute(
            "INSERT INTO growth_records(day, height_cm, weight_kg, note) VALUES(?,?,?,?)",
            (learning.today_str(), body.height_cm, body.weight_kg, body.note),
        )
        return {"ok": True, "id": rid}

    @app.delete("/api/parent/growth/{record_id}")
    def api_growth_delete(record_id: int, _: str = Depends(need_parent)) -> dict[str, bool]:
        try:
            learning.delete_growth_record(st.db, record_id)
        except learning.LearningError as e:
            raise HTTPException(404, str(e)) from e
        return {"ok": True}

    @app.post("/api/parent/offline/{log_id}")
    def api_offline_review(log_id: int, body: OfflineReviewIn, _: str = Depends(need_parent)) -> dict[str, str]:
        try:
            return {"status": learning.review_offline(st.db, log_id, body.approve, st.offline_map)}
        except learning.LearningError as e:
            raise bad(e) from e

    @app.post("/api/parent/secret")
    def api_secret(body: SecretIn, request: Request, _: str = Depends(need_parent)) -> dict[str, bool]:
        try:
            keep = request.cookies.get(COOKIE) if body.role == "parent" else None
            auth.set_secret(st.db, body.role, body.secret, keep_token=keep)
        except auth.AuthError as e:
            raise bad(e) from e
        return {"ok": True}

    @app.post("/api/parent/share")
    def api_share(_: str = Depends(need_parent)) -> dict[str, str]:
        return {"token": auth.create_share_token(st.db)}

    @app.post("/api/parent/share/revoke")
    def api_share_revoke(_: str = Depends(need_parent)) -> dict[str, int]:
        return {"revoked": auth.revoke_all_shares(st.db)}

    @app.post("/api/parent/ai/settings")
    def api_ai_settings(body: AISettingsIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        st.db.set_setting("ai_limits", body.model_dump())
        return llm.ai_limits(st.db)

    @app.get("/api/parent/drafts/{draft_id}")
    def api_draft_detail(draft_id: int, _: str = Depends(need_parent)) -> dict[str, Any]:
        row = st.db.one("SELECT * FROM lesson_drafts WHERE id=?", (draft_id,))
        if not row:
            raise HTTPException(404, "草稿不存在")
        return row

    @app.post("/api/parent/drafts")
    def api_draft_manual(body: ManualDraftIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        try:
            return llm.save_draft(st.db, body.content_json, st.lessons, st.skills, source="manual")
        except llm.LLMError as e:
            raise bad(e) from e

    @app.post("/api/parent/drafts/generate")
    def api_draft_generate(body: GenerateDraftIn, _: str = Depends(need_parent)) -> dict[str, Any]:
        meta = st.skill_meta.get(body.skill_id)
        if not meta:
            raise HTTPException(400, f"能力点 {body.skill_id} 不存在")
        try:
            return llm.generate_draft(
                st.db,
                skill_id=body.skill_id,
                skill_name=meta["name"],
                sector=meta["sector"],
                group=meta.get("group", ""),
                subject=meta["subject"],
                stage=meta.get("stage", "G1A"),
                game_type=body.game_type,
                topic_hint=body.topic_hint,
                existing_lessons=st.lessons,
                skills=st.skills,
            )
        except llm.QuotaExceededError as e:
            raise HTTPException(429, str(e)) from e
        except llm.LLMError as e:
            raise bad(e) from e

    @app.post("/api/parent/drafts/{draft_id}/publish")
    def api_draft_publish(draft_id: int, _: str = Depends(need_parent)) -> dict[str, Any]:
        try:
            lesson = llm.publish_draft(st.db, draft_id, st.content_dir, st.lessons, st.skills)
            st.lessons[lesson.id] = lesson
            return {"ok": True, "lesson_id": lesson.id, "title": lesson.title, "total_lessons": len(st.lessons)}
        except llm.LLMError as e:
            raise bad(e) from e

    @app.post("/api/parent/drafts/{draft_id}/reject")
    def api_draft_reject(draft_id: int, _: str = Depends(need_parent)) -> dict[str, bool]:
        try:
            llm.reject_draft(st.db, draft_id)
            return {"ok": True}
        except llm.LLMError as e:
            raise bad(e) from e

    # ---------- 只读分享 ----------
    @app.get("/api/share/{token}")
    def api_share_view(token: str) -> dict[str, Any]:
        if not auth.share_valid(st.db, token):
            raise HTTPException(404, "分享链接无效或已过期")
        p = learning.profile(st.db)
        progress = learning.lesson_progress(st.db)
        grads = learning.lesson_graduations(st.db)
        all_done = set(progress.keys()) | set(grads.keys())
        stars_sum = sum(
            (3 if (i in grads and i not in progress) else int(progress[i]["best_stars"]))
            for i in all_done
        )
        return {
            "nickname": p["nickname"],
            "color": p["color"],
            "status": learning.status(st.db),
            "lessons_done": len(all_done),
            "lessons_total": len(st.lessons),
            "stars": stars_sum,
        }

    @app.get("/api/tts/meta")
    def api_tts_meta(_: str = Depends(need_login)) -> dict[str, Any]:
        return tts.voice_pack_status(st.content_dir)

    @app.get("/api/tts")
    def api_tts(text: str, lang: str = "auto", v: str = "", _: str = Depends(need_login)) -> FileResponse:
        _ = v  # 客户端缓存版本标识参数
        prof = learning.profile(st.db)
        birth_secret = learning.growth_stage_settings(st.db).get("birth_date", "")
        redact = [str(prof.get("nickname") or ""), str(prof.get("en_name") or ""), birth_secret]
        try:
            res = tts.synthesize_audio(st.data_dir, text, lang, content_dir=st.content_dir, redact_names=redact)
        except tts.TTSError as e:
            raise bad(e) from e
        except tts.TTSUnavailableError as e:
            raise HTTPException(503, str(e)) from e
        return FileResponse(
            res.path,
            media_type=res.media_type,
            headers={
                "Cache-Control": "private, max-age=604800",
                "Vary": "Cookie",
                "X-TTS-Source": res.source,
                "X-TTS-Voice": res.actual_voice,
                "X-TTS-Target": f"{res.target_voice}@{res.target_rate}",
                "X-TTS-Fallback": "1" if res.is_fallback else "0",
                "X-TTS-Version": tts.ASSET_VERSION,
            },
        )

    @app.get("/api/health")
    def api_health() -> dict[str, Any]:
        return {
            "ok": True,
            "version": VERSION,
            "lessons": len(st.lessons),
            "tts_backend": bool(tts.backend_engine()),
        }

    # ---------- 受登录与护眼时长保护的教学媒体流（原创有声动画微课与家长实拍） ----------
    @app.get("/media/{subpath:path}")
    def serve_protected_media(subpath: str, _: str = Depends(need_open)) -> FileResponse:
        try:
            mpath = video.resolve_media_file(subpath, MEDIA, st.data_dir / "media")
        except video.VideoError as e:
            raise bad(e) from e
        except FileNotFoundError as e:
            raise HTTPException(404, "没有找到该教学视频") from e
        return FileResponse(
            mpath,
            media_type=video.media_content_type(mpath),
            headers={"Cache-Control": "private, max-age=86400", "Vary": "Cookie"},
        )

    # ---------- 前端 ----------
    app.mount("/static", StaticFiles(directory=WEB), name="static")

    @app.get("/manifest.webmanifest")
    def manifest() -> FileResponse:
        return FileResponse(WEB / "manifest.webmanifest", media_type="application/manifest+json")

    @app.get("/")
    def index() -> FileResponse:
        return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-store, max-age=0"})

    @app.exception_handler(404)
    async def not_found(request: Request, exc: Exception) -> Response:
        if request.url.path.startswith(("/api/", "/static/", "/media/")):
            detail = getattr(exc, "detail", "没有找到")
            return JSONResponse({"detail": detail}, status_code=404)
        return FileResponse(WEB / "index.html", status_code=200, headers={"Cache-Control": "no-store, max-age=0"})

    return app


app = create_app() if os.environ.get("YS_NO_AUTOAPP") != "1" else None  # type: ignore[assignment]
