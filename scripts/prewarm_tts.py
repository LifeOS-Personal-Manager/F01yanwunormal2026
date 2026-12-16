"""一键预热全站核心课程精讲与英语 111 词的本地离线 WAV 语音缓存。

用法：uv run python scripts/prewarm_tts.py
利用常驻 PowerShell TTS 工作进程，数秒内把常用语音全部预生成到 data/tts_cache/，
使手机与平板首次点击小喇叭也能毫秒级瞬响。
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import tts  # noqa: E402
from server.content import load_json, load_lessons  # noqa: E402


def collect_phrases(content_dir: Path) -> list[tuple[str, str]]:
    """收集 53 课精讲/听音题与英语卡牌核心词汇。"""
    seen: set[str] = set()
    items: list[tuple[str, str]] = []

    def add(raw: str, lang: str = "auto") -> None:
        try:
            cleaned = tts.clean_text(raw)
        except tts.TTSError:
            return
        resolved = tts.resolve_lang(cleaned, lang)
        key = f"{resolved}|{cleaned}"
        if key not in seen:
            seen.add(key)
            items.append((cleaned, resolved))

    lessons = load_lessons(content_dir)
    for lesson in sorted(lessons.values(), key=lambda x: (x.sector, x.order)):
        for card in lesson.learn:
            add(card.speak or f"{card.title}。{card.text}")
        for q in lesson.practice.questions:
            if q.say:
                add(q.say)
        for q in lesson.battle.questions:
            if q.say:
                add(q.say)

    eq = load_json(content_dir, "english_quest.json")
    for cat in eq.get("categories", []):  # type: ignore[union-attr]
        for w in cat.get("words", []):
            add(w["w"], "en-US")
    for s in eq.get("sentences", []):  # type: ignore[union-attr]
        add(s["en"], "en-US")
    for pack in eq.get("phrase_packs", []):  # type: ignore[union-attr]
        for it in pack.get("items", []):
            add(it["en"], "en-US")

    add("太厉害了，三星通关！", "zh-CN")
    add("任务完成，继续加油！", "zh-CN")
    add("Good job!", "en-US")
    return items


def main() -> int:
    if not tts.backend_engine():
        print("当前环境未检测到本机 TTS 引擎，跳过预热。")
        return 0
    data_dir = ROOT / "data"
    content_dir = ROOT / "content"
    phrases = collect_phrases(content_dir)
    t0 = time.perf_counter()
    ok = 0
    try:
        for idx, (text, lang) in enumerate(phrases, 1):
            tts.synthesize_audio(data_dir, text, lang, content_dir)
            ok += 1
            if idx % 40 == 0 or idx == len(phrases):
                elapsed = time.perf_counter() - t0
                print(f"[{idx}/{len(phrases)}] 已预热语音缓存 ({elapsed:.1f}s)")
    finally:
        tts.shutdown_worker()
    print(f"预热完成：共 {ok} 条语音已就绪于 {data_dir / 'tts_cache'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
