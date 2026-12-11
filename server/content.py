"""课程内容模型与加载：用 pydantic 校验 content/ 下的 JSON，格式不对时拒绝启动并指出文件。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, model_validator

Sector = Literal["general", "exp", "pro", "quality"]
SECTORS: dict[str, dict[str, str]] = {
    "pro": {"name": "语数英学院", "mecha": "雷霆号", "color": "#ff5a4e", "desc": "数学 · 语文 · 英语核心能力"},
    "general": {"name": "科学百科舱", "mecha": "星图号", "color": "#3aa0ff", "desc": "自然 · 太空 · 身体 · 中华文化"},
    "exp": {"name": "安全与自我营", "mecha": "守护号", "color": "#38d97a", "desc": "安全自护 · 情绪管理 · 文明礼仪"},
    "quality": {"name": "艺体创造馆", "mecha": "彩虹号", "color": "#ffc83d", "desc": "音乐 · 美术 · 运动体能"},
}


class ContentError(Exception):
    """课程内容格式错误。"""


class Card(BaseModel):
    """学习卡片（“学”环节的一页）。"""

    title: str
    text: str
    emoji: str = ""
    speak: str | None = None


class Question(BaseModel):
    """选择题；say 用于“听音选择”（先朗读再选）。"""

    q: str
    options: list[str] = Field(min_length=2, max_length=4)
    answer: int
    explain: str = ""
    skill: str
    say: str | None = None

    @model_validator(mode="after")
    def _check_answer(self) -> "Question":
        """答案下标必须落在选项范围内。"""
        if not 0 <= self.answer < len(self.options):
            raise ValueError(f"答案下标 {self.answer} 超出选项范围：{self.q}")
        return self


class Choice(BaseModel):
    """场景模拟中的一个选项。"""

    text: str
    next: str
    good: bool
    feedback: str


class Node(BaseModel):
    """场景模拟中的一个情节节点；end 为 True 时是结局。"""

    text: str
    emoji: str = ""
    choices: list[Choice] = []
    end: bool = False


class Practice(BaseModel):
    """“练”环节：按 type 使用对应游戏模板。"""

    type: Literal["choice", "listen", "match", "sort", "speed", "scenario"]
    prompt: str = ""
    questions: list[Question] = []
    pairs: list[tuple[str, str]] = []
    items: list[str] = []
    mode: Literal["add", "sub", "mix"] = "add"
    max: int = 10
    count: int = 10
    nodes: dict[str, Node] = {}
    start: str = "start"
    skill: str = ""

    @model_validator(mode="after")
    def _check_type(self) -> "Practice":
        """每种模板必须带齐自己需要的数据。"""
        need = {
            "choice": bool(self.questions),
            "listen": bool(self.questions) and all(q.say for q in self.questions),
            "match": len(self.pairs) >= 3,
            "sort": len(self.items) >= 3,
            "speed": self.count > 0 and self.max > 0,
            "scenario": self.start in self.nodes,
        }
        if not need[self.type]:
            raise ValueError(f"练习类型 {self.type} 缺少必要数据")
        if self.type == "scenario":
            for key, node in self.nodes.items():
                if not node.end and not any(c.good for c in node.choices):
                    raise ValueError(f"场景节点 {key} 缺少正确选项")
                for c in node.choices:
                    if c.next not in self.nodes:
                        raise ValueError(f"场景节点 {key} 指向不存在的节点 {c.next}")
            seen: set[str] = set()
            stack = [self.start]
            has_end = False
            while stack:
                cur = stack.pop()
                if cur in seen:
                    continue
                seen.add(cur)
                n = self.nodes[cur]
                if n.end:
                    has_end = True
                else:
                    for c in n.choices:
                        if c.good:
                            stack.append(c.next)
            if not has_end:
                raise ValueError("场景模拟从起点沿正确选项无法到达结局节点")
        if self.type in ("match", "sort", "speed", "scenario") and not self.skill:
            raise ValueError(f"练习类型 {self.type} 需要 skill 字段")
        return self


class Battle(BaseModel):
    """“战”环节：限时选择题挑战。"""

    time_limit: int = Field(default=90, ge=15, le=600)
    questions: list[Question] = Field(min_length=3)


class Reward(BaseModel):
    """“得”环节：机甲零件和卡牌。"""

    part: str
    part_name: str
    card: str
    card_name: str
    card_text: str


class Lesson(BaseModel):
    """一节课。"""

    id: str
    sector: Sector
    subject: str
    title: str
    order: int
    skills: list[str] = Field(min_length=1)
    intro: str
    learn: list[Card] = Field(min_length=1)
    video: str | None = None
    practice: Practice
    battle: Battle
    reward: Reward

    @model_validator(mode="after")
    def _check_video_url(self) -> "Lesson":
        """视频链接仅允许 https 或本站静态/媒体路径，避免不安全协议。"""
        if self.video is not None and not self.video.startswith(("https://", "/static/", "/media/")):
            raise ValueError(f"课程 {self.id} 的视频地址仅支持 https://、/static/ 或 /media/")
        return self


class OfflineTask(BaseModel):
    """线下任务（家长确认后发奖励）。"""

    id: str
    title: str
    emoji: str
    energy: int = 10


def load_lessons(content_dir: Path) -> dict[str, Lesson]:
    """加载并校验全部课程，返回 id→Lesson；任一文件出错或冲突时抛 ContentError。"""
    lessons: dict[str, Lesson] = {}
    orders: dict[tuple[str, int], str] = {}
    parts: dict[str, str] = {}
    cards: dict[str, str] = {}
    files = sorted((content_dir / "lessons").glob("*.json"))
    if not files:
        raise ContentError(f"{content_dir / 'lessons'} 下没有课程文件")
    for f in files:
        try:
            lesson = Lesson.model_validate(json.loads(f.read_text(encoding="utf-8")))
        except (ValidationError, json.JSONDecodeError) as e:
            raise ContentError(f"课程文件 {f.name} 格式错误：{e}") from e
        if lesson.id in lessons:
            raise ContentError(f"课程 id 重复：{lesson.id}（{f.name}）")
        order_key = (lesson.sector, lesson.order)
        if order_key in orders:
            raise ContentError(f"板块 {lesson.sector} 序号 {lesson.order} 重复：{orders[order_key]} 与 {lesson.id}")
        if lesson.reward.part in parts:
            raise ContentError(f"奖励零件 id 重复：{lesson.reward.part}（{parts[lesson.reward.part]} 与 {lesson.id}）")
        if lesson.reward.card in cards:
            raise ContentError(f"奖励卡牌 id 重复：{lesson.reward.card}（{cards[lesson.reward.card]} 与 {lesson.id}）")
        orders[order_key] = lesson.id
        parts[lesson.reward.part] = lesson.id
        cards[lesson.reward.card] = lesson.id
        lessons[lesson.id] = lesson
    return lessons


def load_json(content_dir: Path, name: str) -> list[dict] | dict:
    """读取 content/ 下的辅助 JSON（能力图谱、线下任务）。"""
    path = content_dir / name
    if not path.exists():
        raise ContentError(f"缺少内容文件 {name}")
    return json.loads(path.read_text(encoding="utf-8"))


def load_offline_tasks(content_dir: Path) -> list[OfflineTask]:
    """加载线下任务列表。"""
    data = load_json(content_dir, "offline_tasks.json")
    try:
        return [OfflineTask.model_validate(x) for x in data]  # type: ignore[union-attr]
    except ValidationError as e:
        raise ContentError(f"offline_tasks.json 格式错误：{e}") from e


def question_bank(lesson: Lesson) -> dict[str, Question]:
    """一节课中所有可复习的题目，键为“p0/b2”这类题目编号。"""
    bank = {f"p{i}": q for i, q in enumerate(lesson.practice.questions)}
    bank.update({f"b{i}": q for i, q in enumerate(lesson.battle.questions)})
    return bank
