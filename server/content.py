"""课程内容模型与加载：用 pydantic 校验 content/ 下的 JSON，格式不对时拒绝启动并指出文件。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, model_validator

Sector = Literal["literacy", "tech", "hoops", "social", "family"]
Stage = Literal["K", "G1A", "G1B", "G2A", "G2B", "G3A", "G3B", "G4A", "G4B", "G5A", "G5B", "G6A", "G6B"]

STAGES: tuple[str, ...] = (
    "K",
    "G1A", "G1B",
    "G2A", "G2B",
    "G3A", "G3B",
    "G4A", "G4B",
    "G5A", "G5B",
    "G6A", "G6B",
)

STAGE_NAMES: dict[str, str] = {
    "K": "学前启蒙",
    "G1A": "一年级上",
    "G1B": "一年级下",
    "G2A": "二年级上",
    "G2B": "二年级下",
    "G3A": "三年级上",
    "G3B": "三年级下",
    "G4A": "四年级上",
    "G4B": "四年级下",
    "G5A": "五年级上",
    "G5B": "五年级下",
    "G6A": "六年级上",
    "G6B": "六年级下",
}

SECTORS: dict[str, dict[str, str]] = {
    "literacy": {
        "name": "求知如渴·通识素质",
        "mecha": "星图号",
        "color": "#2374c7",
        "desc": "语言表达 · 自然数理 · 音乐美术 · 自然&社会",
    },
    "tech": {
        "name": "解构世界·科技特长",
        "mecha": "创构号",
        "color": "#6c5ce7",
        "desc": "结构搭建 · 编程思维 · 机器人",
    },
    "hoops": {
        "name": "奔赴热爱·篮球特长",
        "mecha": "疾风号",
        "color": "#e06236",
        "desc": "身体素质 · 球性与技术 · 规则与比赛",
    },
    "social": {
        "name": "社会交际·生活力",
        "mecha": "守护号",
        "color": "#1f8f5a",
        "desc": "交往与自护 · 情商管理 · 逆商抗挫 · 儿童财商",
    },
    "family": {
        "name": "愉快假期·家庭探险",
        "mecha": "远航号",
        "color": "#d48a17",
        "desc": "出游前小课 · 亲子任务 · 假期计划",
    },
}

# 各模块合法分组定义（通识素质、科技特长、篮球特长、社会交际·生活力必填组名；家庭探险无子分组，允许空串或模块同名）
SECTOR_GROUPS: dict[str, tuple[str, ...]] = {
    "literacy": ("语言表达", "自然数理", "音乐美术", "自然&社会"),
    "tech": ("结构搭建", "编程思维", "机器人"),
    "hoops": ("身体素质", "球性与技术", "规则与比赛"),
    "social": ("交往与自护", "情商管理", "逆商抗挫", "儿童财商"),
    "family": ("", "家庭探险"),
}

# 旧版四基地到新版五模块的兼容映射（供旧链接与 API 参数重定向）
LEGACY_SECTOR_MAP: dict[str, str] = {
    "pro": "literacy",
    "general": "literacy",
    "exp": "social",
    "quality": "literacy",
}


def resolve_legacy_sector(sector: str) -> str | None:
    """将旧版板块编码映射为新版五模块编码；非旧版编码返回 None。"""
    return LEGACY_SECTOR_MAP.get(sector)


def stage_index(stage: str) -> int:
    """返回学段在递进序列中的下标；未知学段抛 ValueError。"""
    if stage not in STAGES:
        raise ValueError(f"未知学段编码：{stage}")
    return STAGES.index(stage)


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
    group: str = ""
    subject: str
    stage: Stage
    prereq: list[str] = Field(default_factory=list)
    sync_open: bool = False
    en_stage: int = Field(default=0, ge=0, le=6)
    en_role: Literal["", "backbone", "textbook", "topic"] = ""
    track_chain: str = ""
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
    def _check_group_and_video(self) -> "Lesson":
        """校验模块内分组归属合法性，以及视频链接安全协议。"""
        allowed_groups = SECTOR_GROUPS.get(self.sector, ())
        if self.group not in allowed_groups:
            raise ValueError(
                f"课程 {self.id} 的 group={self.group!r} 不属于模块 {self.sector} 允许的分组 {allowed_groups}"
            )
        if self.video is not None and not self.video.startswith(("https://", "/static/", "/media/")):
            raise ValueError(f"课程 {self.id} 的视频地址仅支持 https://、/static/ 或 /media/")
        return self


class OfflineTask(BaseModel):
    """线下任务（家长确认后发奖励）。"""

    id: str
    title: str
    emoji: str
    energy: int = 10


class FeihuaQuestion(BaseModel):
    """飞花令单回合题目：支持关键词飞花接句（keyword）与上下句对答（couplet）。"""

    kind: Literal["keyword", "couplet"] = "keyword"
    bot_line: str
    bot_poem: str
    prompt: str
    options: list[str] = Field(min_length=3, max_length=4)
    answer: int
    poem: str
    full_couplet: str
    explain: str

    @model_validator(mode="after")
    def _check_answer(self) -> "FeihuaQuestion":
        """答案下标必须落在选项范围内。"""
        if not 0 <= self.answer < len(self.options):
            raise ValueError(f"飞花令答案下标 {self.answer} 超出选项范围：{self.prompt}")
        return self


class FeihuaTheme(BaseModel):
    """飞花令主题令字（如月、花、春、风、山、水、日、云）。"""

    id: str
    token: str = Field(min_length=1, max_length=2)
    title: str
    icon: str
    color: str
    intro: str
    rounds: list[FeihuaQuestion] = Field(min_length=4)

    @model_validator(mode="after")
    def _check_token_in_keyword_rounds(self) -> "FeihuaTheme":
        """关键词飞花题的正确诗句必须且只能有唯一正确项包含本局令字，避免多解歧义。"""
        for idx, rd in enumerate(self.rounds):
            if rd.kind == "keyword":
                ans_text = rd.options[rd.answer]
                if self.token not in ans_text:
                    raise ValueError(f"飞花令主题 {self.id} 第 {idx + 1} 题正确选项不含令字「{self.token}」：{ans_text}")
                hits = [opt for opt in rd.options if self.token in opt]
                if len(hits) != 1:
                    raise ValueError(f"飞花令主题 {self.id} 第 {idx + 1} 题存在多个含「{self.token}」的选项：{hits}")
        return self


class CoupletDrill(BaseModel):
    """古诗上下句专项对答题目。"""

    id: str
    direction: Literal["next", "prev"] = "next"
    given: str
    options: list[str] = Field(min_length=3, max_length=4)
    answer: int
    poem: str
    full_couplet: str
    explain: str

    @model_validator(mode="after")
    def _check_answer(self) -> "CoupletDrill":
        """答案下标必须落在选项范围内。"""
        if not 0 <= self.answer < len(self.options):
            raise ValueError(f"古诗对答答案下标 {self.answer} 超出选项范围：{self.id}")
        return self


class PicturePromptStep(BaseModel):
    """看图说话四步观察引导线索。"""

    label: str
    question: str
    chips: list[str] = Field(min_length=2, max_length=4)


class PictureScene(BaseModel):
    """看图说话绘本场景、观察线索与参考句式范文。"""

    id: str
    scene_key: str
    title: str
    tag: str
    steps: list[PicturePromptStep] = Field(min_length=4, max_length=4)
    template: str
    good_words: list[str] = Field(min_length=4)
    sample_title: str
    sample_text: str = Field(min_length=20, max_length=260)


class CharRiddle(BaseModel):
    """儿童简单汉字字谜题目。"""

    id: str
    level: Literal["easy", "fun"] = "easy"
    rhyme: str = Field(min_length=6, max_length=120)
    hint: str
    options: list[str] = Field(min_length=4, max_length=4)
    pinyins: list[str] = Field(min_length=4, max_length=4)
    answer: int
    formula: str
    words: str
    explain: str

    @model_validator(mode="after")
    def _check_riddle(self) -> "CharRiddle":
        """答案下标合法且四个候选字互不重复。"""
        if not 0 <= self.answer < len(self.options):
            raise ValueError(f"字谜 {self.id} 答案下标 {self.answer} 超出范围")
        if len(set(self.options)) != len(self.options):
            raise ValueError(f"字谜 {self.id} 存在重复选项：{self.options}")
        return self


class LiteratureHall(BaseModel):
    """文思文学馆完整题库模型（飞花令、古诗对答、看图说话、简单猜字谜）。"""

    feihua_themes: list[FeihuaTheme] = Field(min_length=6)
    couplet_drills: list[CoupletDrill] = Field(min_length=12)
    pictures: list[PictureScene] = Field(min_length=6)
    riddles: list[CharRiddle] = Field(min_length=20)


class ShuowenComponent(BaseModel):
    """《说文解字》单字构字部件说明。"""

    part: str = Field(min_length=1, max_length=24)
    role: str = Field(min_length=1, max_length=24)
    meaning: str = Field(min_length=2, max_length=120)


class ShuowenEvolution(BaseModel):
    """汉字五体（甲骨文→金文→小篆→隶书→楷书）形体演化说明。"""

    oracle: str = Field(min_length=4, max_length=100)
    bronze: str = Field(min_length=4, max_length=100)
    seal: str = Field(min_length=4, max_length=100)
    clerical: str = Field(min_length=4, max_length=100)
    regular: str = Field(min_length=4, max_length=100)


class ShuowenChar(BaseModel):
    """《说文解字》单字条目：读音、笔顺与间架要诀、六书构成、字源故事与五体演化。"""

    char: str = Field(min_length=1, max_length=1)
    pinyin: str = Field(min_length=1, max_length=16)
    radical: str = Field(min_length=1, max_length=24)
    structure: str = Field(min_length=2, max_length=20)
    stroke_count: int = Field(ge=1, le=36)
    strokes: list[str] = Field(min_length=1, max_length=36)
    method: Literal["象形", "指事", "会意", "形声", "形声兼会意", "会意兼形声", "象形兼会意"]
    formula: str = Field(min_length=4, max_length=100)
    components: list[ShuowenComponent] = Field(min_length=1, max_length=5)
    classic_quote: str = Field(min_length=6, max_length=120)
    origin_story: str = Field(min_length=20, max_length=260)
    evolution: ShuowenEvolution
    write_tips: list[str] = Field(min_length=2, max_length=4)
    words: list[str] = Field(min_length=2, max_length=6)
    sentence: str = Field(min_length=6, max_length=100)
    family_chars: str = Field(min_length=4, max_length=120)
    glyph_key: str = Field(min_length=1, max_length=32)

    @model_validator(mode="after")
    def _check_stroke_count(self) -> "ShuowenChar":
        """笔顺列表长度必须与标注的总笔画数严格一致。"""
        if len(self.strokes) != self.stroke_count:
            raise ValueError(
                f"说文解字汉字「{self.char}」笔画数 {self.stroke_count} 与笔顺列表长度 {len(self.strokes)} 不一致"
            )
        return self


class ShuowenQuiz(BaseModel):
    """《说文解字》每期拆字辨源快问快答题目。"""

    q: str = Field(min_length=6, max_length=120)
    options: list[str] = Field(min_length=3, max_length=4)
    answer: int
    explain: str = Field(min_length=4, max_length=140)

    @model_validator(mode="after")
    def _check_answer(self) -> "ShuowenQuiz":
        if not 0 <= self.answer < len(self.options):
            raise ValueError(f"说文解字小测答案下标 {self.answer} 超出选项范围：{self.q}")
        return self


class ShuowenStage(BaseModel):
    """7–10岁汉字字源与练字四阶梯度定义。"""

    id: Literal["T1", "T2", "T3", "T4"]
    order: int = Field(ge=1, le=4)
    name: str
    age_band: str
    stage_code: Stage
    icon: str
    color: str
    goal: str
    calligraphy_rule: str


class ShuowenIssue(BaseModel):
    """《说文解字》单期讲堂（一期4字 + 练字核心技法 + 拆字小测）。"""

    id: str = Field(pattern=r"^sw-\d{2}$")
    issue_no: int = Field(ge=1, le=60)
    stage_id: Literal["T1", "T2", "T3", "T4"]
    age_band: str
    title: str
    subtitle: str
    lesson_id: str = ""
    calligraphy_focus: str
    chars: list[ShuowenChar] = Field(min_length=4, max_length=4)
    quiz: list[ShuowenQuiz] = Field(min_length=2, max_length=4)


class ShuowenCatalog(BaseModel):
    """《说文解字》完整四阶分期字库模型。"""

    version: str = "1.0"
    title: str
    stages: list[ShuowenStage] = Field(min_length=4, max_length=4)
    issues: list[ShuowenIssue] = Field(min_length=12)

    @model_validator(mode="after")
    def _check_unique_issues_and_chars(self) -> "ShuowenCatalog":
        """校验分期编号连续唯一、阶梯引用有效且全部单字与古文字键不重复。"""
        stage_ids = {s.id for s in self.stages}
        seen_issues: set[str] = set()
        seen_nos: set[int] = set()
        seen_chars: set[str] = set()
        seen_glyphs: set[str] = set()
        for iss in self.issues:
            if iss.stage_id not in stage_ids:
                raise ValueError(f"说文解字期次 {iss.id} 引用了未知阶梯 {iss.stage_id}")
            if iss.id in seen_issues or iss.issue_no in seen_nos:
                raise ValueError(f"说文解字期次重复：{iss.id} / #{iss.issue_no}")
            seen_issues.add(iss.id)
            seen_nos.add(iss.issue_no)
            for c in iss.chars:
                if c.char in seen_chars:
                    raise ValueError(f"说文解字出现重复汉字：「{c.char}」（{iss.id}）")
                if c.glyph_key in seen_glyphs:
                    raise ValueError(f"说文解字出现重复古文字键：{c.glyph_key}（{iss.id}）")
                seen_chars.add(c.char)
                seen_glyphs.add(c.glyph_key)
        return self


def load_lessons(content_dir: Path) -> dict[str, Lesson]:
    """加载并校验全部课程，返回 id→Lesson；任一文件出错或冲突时抛 ContentError 并指出文件名。"""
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
            raise ContentError(f"模块 {lesson.sector} 序号 {lesson.order} 重复：{orders[order_key]} 与 {lesson.id}（{f.name}）")
        if lesson.reward.part in parts:
            raise ContentError(f"奖励零件 id 重复：{lesson.reward.part}（{parts[lesson.reward.part]} 与 {lesson.id}，{f.name}）")
        if lesson.reward.card in cards:
            raise ContentError(f"奖励卡牌 id 重复：{lesson.reward.card}（{cards[lesson.reward.card]} 与 {lesson.id}，{f.name}）")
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


def load_literature_hall(content_dir: Path) -> LiteratureHall:
    """加载并校验文思文学馆题库（literature_hall.json），格式错误时抛 ContentError。"""
    data = load_json(content_dir, "literature_hall.json")
    try:
        return LiteratureHall.model_validate(data)
    except ValidationError as e:
        raise ContentError(f"literature_hall.json 格式错误：{e}") from e


def load_shuowen(content_dir: Path) -> ShuowenCatalog:
    """加载并校验语文《说文解字》四阶分期字库（shuowen.json），格式错误时抛 ContentError。"""
    data = load_json(content_dir, "shuowen.json")
    try:
        return ShuowenCatalog.model_validate(data)
    except ValidationError as e:
        raise ContentError(f"shuowen.json 格式错误：{e}") from e


def question_bank(lesson: Lesson) -> dict[str, Question]:
    """一节课中所有可复习的题目，键为“p0/b2”这类题目编号。"""
    bank = {f"p{i}": q for i, q in enumerate(lesson.practice.questions)}
    bank.update({f"b{i}": q for i, q in enumerate(lesson.battle.questions)})
    return bank
