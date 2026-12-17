"""A 组自然语音包（C1 晓晓 + E3 Jenny）全量固定台词扫描与本地离线语音包生成脚本。

设计边界：
1. `--export-missing`：纯本地只读扫描全站 58 节课（精讲、练习/挑战题干与听音、情景节点）、
   英语大冒险（111 词、36 句、48 条日常短语与情境、38 场情景对话）、互动教具与通用界面鼓励台词，
   对照 `content/audio/voice_manifest.json` 输出待生成清单，零网络请求。
2. `--synthesize-edge`：经用户明确授权后，调用本机 `edge_tts` 按 A 组固定参数并发合成落盘：
   - 中文：`zh-CN-XiaoxiaoNeural`，语速 `-7%`，音高 `+0Hz`
   - 英文：`en-US-JennyNeural`，语速 `-12%`，音高 `+0Hz`
   仅合成通用公开教学文本（自动将 `{name}` 替换为 `friend`），绝不读取或外发任何个人学习数据。
3. `--synthesize-azure`：可选官方 Azure Speech REST API 构建入口（需配置 `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION`）。
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape as xml_escape

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import tts  # noqa: E402
from server.content import load_json, load_lessons  # noqa: E402

BATCH1_DEMO_IDS = {"pro-01", "pro-29", "pro-30", "pro-05", "gen-01"}


def collect_fixed_catalog(content_dir: Path) -> list[dict[str, str]]:
    """收集全站 58 节课、英语大冒险、互动教具与通用引导的全部固定朗读台词（零个人隐私信息）。"""
    seen: set[str] = set()
    rows: list[dict[str, str]] = []

    def push(raw: str, lang_hint: str, group: str, ref: str) -> None:
        if not raw:
            return
        sanitized = str(raw).replace("{name}", "friend")
        try:
            cleaned = tts.clean_text(sanitized)
        except tts.TTSError:
            return
        resolved = tts.resolve_lang(cleaned, lang_hint)
        norm_text = re.sub(r"[’`]", "'", cleaned)
        key = f"{resolved}|{norm_text}"
        if key in seen:
            return
        seen.add(key)
        tv = tts.TARGET_VOICES[resolved]
        spoken = tts.normalize_for_speech(cleaned, resolved)
        rows.append({
            "id": hashlib.sha256(key.encode("utf-8")).hexdigest()[:16],
            "group": group,
            "ref": ref,
            "lang": resolved,
            "target_voice": tv["id"],
            "rate": tv["rate"],
            "pitch": tv["pitch"],
            "text": cleaned,
            "spoken_text": spoken,
        })

    # 1. 全部 58 节主线课（首页欢迎语 + 精讲卡 + 练习听音/题干/算式/情景故事 + 挑战听音/题干）
    lessons = load_lessons(content_dir)
    for lid, lesson in sorted(lessons.items(), key=lambda kv: (0 if kv[0] in BATCH1_DEMO_IDS else 1, kv[1].sector, kv[1].order)):
        grp = "batch1_demo" if lid in BATCH1_DEMO_IDS else "remaining_lessons"
        push(f"欢迎来到云学堂！今天我们一起翻开《{lesson.title}》的故事吧。", "zh-CN", grp, f"{lid}#home-welcome")
        for idx, card in enumerate(lesson.learn):
            push(card.speak or f"{card.title}。{card.text}", "auto", grp, f"{lid}#learn-{idx}")
        for idx, q in enumerate(lesson.practice.questions):
            if q.say:
                push(q.say, "auto", grp, f"{lid}#practice-say-{idx}")
            if q.q:
                push(q.q, "auto", grp, f"{lid}#practice-q-{idx}")
        for nid, node in (lesson.practice.nodes or {}).items():
            if node.text:
                push(node.text, "zh-CN", grp, f"{lid}#scenario-{nid}")
        for idx, q in enumerate(lesson.battle.questions):
            if q.say:
                push(q.say, "auto", grp, f"{lid}#battle-say-{idx}")
            if q.q:
                push(q.q, "auto", grp, f"{lid}#battle-q-{idx}")

    # 2. 英语大冒险全量词库、短语、情境、句子、多轮情景对话与鼓励语
    eq = load_json(content_dir, "english_quest.json")
    if isinstance(eq, dict):
        for pack in eq.get("phrase_packs", []):
            pid = pack.get("id", "")
            for it in pack.get("items", []):
                push(it.get("en", ""), "en-US", "english_quest_phrases", f"phrase:{pid}")
                if it.get("sit"):
                    push(it["sit"], "zh-CN", "english_quest_phrases", f"phrase-sit:{pid}")
                for wd in re.findall(r"[A-Za-z']+", it.get("en", "")):
                    push(wd, "en-US", "english_quest_words", f"phrase-word:{wd}")
        for cat in eq.get("categories", []):
            cid = cat.get("id", "")
            for w in cat.get("words", []):
                word_str = w.get("w", "")
                push(word_str, "en-US", "english_quest_words", f"word:{cid}")
        for idx, s in enumerate(eq.get("sentences", [])):
            push(s.get("en", ""), "en-US", "english_quest_sentences", f"sent:{idx}")
        for w in eq.get("worlds", []):
            wid = w.get("id", "")
            for sc in w.get("scenes", []):
                for idx, line in enumerate(sc.get("lines", [])):
                    push(line.get("en", ""), "en-US", "english_quest_dialogs", f"dlg:{wid}:{sc.get('id','')}:{idx}")
                    for opt in line.get("options", []):
                        push(opt.get("en", ""), "en-US", "english_quest_dialogs", f"dlg-opt:{wid}:{sc.get('id','')}:{idx}")

    # 3. 学科互动教具（凑十好朋友、凑十拆分、四季树、声调、田字格、急救电话、整点/半点钟表）与通用界面台词
    for n in range(1, 10):
        push(f"{n}加{10 - n}等于10，装满啦！", "zh-CN", "interactive_aids", f"pair10:{n}")
    for a in (9, 8, 7, 6):
        for b in range(11 - a, 10):
            need = 10 - a
            rem = a + b - 10
            push(f"{a}加{need}等于10，10加{rem}等于{a + b}！", "zh-CN", "interactive_aids", f"split10:{a}+{b}")

    fixed_ui_and_aids: list[tuple[str, str, str]] = [
        ("早上好！今天，我们一起数星星吧。看，这里有八颗星星。还差几颗，就能凑成十呢？", "zh-CN", "ui_samples"),
        ("8 + 2 = 10，八和二是一对凑十好朋友。", "zh-CN", "ui_samples"),
        ("Good morning! Let's count the stars together. I can see eight stars. How many more do we need to make ten?", "en-US", "ui_samples"),
        ("Thank you so much! You're welcome!", "en-US", "ui_samples"),
        ("Thank you so much!", "en-US", "ui_samples"),
        ("You're welcome!", "en-US", "ui_samples"),
        ("Excuse me, please.", "en-US", "ui_samples"),
        ("I'm sorry. That's okay!", "en-US", "ui_samples"),
        ("Good morning! How are you?", "en-US", "ui_samples"),
        ("Good morning!", "en-US", "ui_samples"),
        ("How are you?", "en-US", "ui_samples"),
        ("Good morning! See you tomorrow!", "en-US", "ui_samples"),
        ("See you tomorrow!", "en-US", "ui_samples"),
        ("Let's play together! Great idea!", "en-US", "ui_samples"),
        ("Good job!", "en-US", "ui_cheers"),
        ("Excellent!", "en-US", "ui_cheers"),
        ("What is this?", "en-US", "ui_cheers"),
        ("Yummy cheese! You did it!", "en-US", "ui_cheers"),
        ("Oh no! Run, Pip, run!", "en-US", "ui_cheers"),
        ("Try again!", "en-US", "ui_cheers"),
        ("Great talking! Well done!", "en-US", "ui_cheers"),
        ("Hmm, try again!", "en-US", "ui_cheers"),
        ("Wonderful speaking!", "en-US", "ui_cheers"),
        ("Awesome! You mastered daily phrases!", "en-US", "ui_cheers"),
        ("春天暖和了，树枝冒出嫩绿的新芽和粉红小花，小燕子飞回来啦！", "zh-CN", "interactive_aids"),
        ("夏天太阳亮堂堂，树叶变得又大又绿，知了在树上唱歌。", "zh-CN", "interactive_aids"),
        ("秋天凉快啦，树叶变成金黄色和橘红色，一片片飘下来。", "zh-CN", "interactive_aids"),
        ("冬天冷飕飕，树叶落光了，树枝披上了白白的雪花。", "zh-CN", "interactive_aids"),
        ("一声平，阿", "zh-CN", "interactive_aids"),
        ("二声扬，昂", "zh-CN", "interactive_aids"),
        ("三声拐弯，袄", "zh-CN", "interactive_aids"),
        ("四声降，爱", "zh-CN", "interactive_aids"),
        ("110，报警求助", "zh-CN", "interactive_aids"),
        ("119，火警救援", "zh-CN", "interactive_aids"),
        ("120，急救医疗", "zh-CN", "interactive_aids"),
        ("四角框没有斜梁，轻轻一推就歪成平行四边形啦。", "zh-CN", "interactive_aids"),
        ("加上对角斜梁变成两个三角形，怎么推都稳如泰山！", "zh-CN", "interactive_aids"),
        ("小齿轮带大齿轮，虽然转得慢，但是爬坡力气放大了三倍！", "zh-CN", "interactive_aids"),
        ("大齿轮带小齿轮，小轮转速翻了三倍，像小旋风一样快！", "zh-CN", "interactive_aids"),
        ("启动双轮表情小车：遇到黄线减速，发现前方水瓶自动急停绕行，稳稳到达红线终点！", "zh-CN", "interactive_aids"),
        ("做完啦！今天学得真清楚，去休息一会儿吧。", "zh-CN", "ui_cheers"),
        ("今天这一课完成啦，下次我们再一起看看！", "zh-CN", "ui_cheers"),
        ("今天就到这里啦，放下屏幕去玩或者休息一会儿吧！", "zh-CN", "ui_cheers"),
        ("全部配对成功！心算又快又准！", "zh-CN", "ui_cheers"),
        ("迷宫突围成功！路线规划太聪明了！", "zh-CN", "ui_cheers"),
        ("太厉害了，三星通关！", "zh-CN", "ui_cheers"),
        ("任务完成，继续加油！", "zh-CN", "ui_cheers"),
    ]
    for txt, lg, grp in fixed_ui_and_aids:
        push(txt, lg, grp, f"fixed:{grp}")

    for ch in ("日", "月", "水", "火", "山", "石", "田", "禾", "木", "林", "人", "口", "手", "足", "目", "耳"):
        push(ch, "zh-CN", "interactive_aids", f"hanzi:{ch}")
    for h in range(1, 13):
        push(f"{h}点整", "zh-CN", "interactive_aids", f"clock:{h}:00")
        push(f"{h}点半", "zh-CN", "interactive_aids", f"clock:{h}:30")

    return rows


def _norm_key(lang: str, text: str) -> str:
    return f"{lang}|{re.sub(r'[’`]', chr(39), tts.clean_text(text))}"


def build_missing_report(content_dir: Path) -> dict[str, Any]:
    """对比当前 `voice_manifest.json`，生成缺失台词与覆盖统计报告。"""
    manifest_path = content_dir / "audio" / "voice_manifest.json"
    existing_keys: set[str] = set()
    if manifest_path.is_file():
        raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        for it in raw.get("items", []):
            if isinstance(it, dict) and it.get("text"):
                f_rel = str(it.get("file", "")).replace("\\", "/").lstrip("/")
                f_abs = content_dir / "audio" / f_rel
                if not f_abs.is_file() or f_abs.stat().st_size < 44:
                    continue
                lang = tts.resolve_lang(str(it["text"]), str(it.get("lang", "auto")))
                existing_keys.add(_norm_key(lang, str(it["text"])))

    catalog = collect_fixed_catalog(content_dir)
    missing = [r for r in catalog if _norm_key(r["lang"], r["text"]) not in existing_keys]
    by_group: dict[str, int] = {}
    for r in missing:
        by_group[r["group"]] = by_group.get(r["group"], 0) + 1

    return {
        "asset_version": tts.ASSET_VERSION,
        "target_voices": tts.TARGET_VOICES,
        "ready_in_manifest": len(existing_keys),
        "catalog_total": len(catalog),
        "missing_total": len(missing),
        "missing_by_group": by_group,
        "fallback_policy": "固定台词命中本地预生成 C1/E3 语音包；动态新句经隐私脱敏后合成 C1/E3 并落盘缓存，断网时回退本机离线 SAPI。",
        "missing_items": missing,
    }


async def _run_edge_batch(content_dir: Path, concurrency: int = 6, limit: int = 0) -> int:
    import edge_tts  # type: ignore[import-not-found]

    pack_dir = content_dir / "audio" / "pack"
    pack_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = content_dir / "audio" / "voice_manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {"items": []}
    manifest["asset_version"] = tts.ASSET_VERSION
    manifest["profile_name"] = "A组温暖老师型（C1晓晓 -7% + E3 Jenny -12%）"
    manifest.setdefault("items", [])

    existing_map: dict[str, dict[str, Any]] = {}
    for it in manifest["items"]:
        if isinstance(it, dict) and it.get("text") and it.get("file"):
            f_rel = str(it["file"]).replace("\\", "/").lstrip("/")
            f_abs = content_dir / "audio" / f_rel
            if f_abs.is_file() and f_abs.stat().st_size >= 44:
                lg = tts.resolve_lang(str(it["text"]), str(it.get("lang", "auto")))
                existing_map[_norm_key(lg, str(it["text"]))] = it

    # 先自动纳管磁盘上已生成完毕但尚未登记进 manifest 的 pack/*.mp3（断点续传零重跑）
    catalog = collect_fixed_catalog(content_dir)
    reconciled = 0
    for it in catalog:
        nk = _norm_key(it["lang"], it["text"])
        if nk in existing_map:
            continue
        out_rel = f"pack/{it['lang']}_{it['id']}.mp3"
        out_abs = content_dir / "audio" / out_rel
        if out_abs.is_file() and out_abs.stat().st_size >= 128:
            existing_map[nk] = {
                "id": it["id"],
                "lang": it["lang"],
                "voice": it["target_voice"],
                "rate": it["rate"],
                "text": it["text"],
                "file": out_rel,
                "tier": "neural-pack-c1e3",
            }
            reconciled += 1

    def flush_manifest() -> None:
        manifest["items"] = list(existing_map.values())
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if reconciled:
        flush_manifest()
        print(f"断点续传：已自动纳管磁盘现有 {reconciled} 条自然语音 MP3。", flush=True)

    items = [r for r in catalog if _norm_key(r["lang"], r["text"]) not in existing_map]
    if limit > 0:
        items = items[:limit]
    if not items:
        flush_manifest()
        return reconciled

    sem = asyncio.Semaphore(max(1, concurrency))
    t0 = time.perf_counter()
    done_count = 0
    newly_added = 0

    async def worker(it: dict[str, str]) -> None:
        nonlocal done_count, newly_added
        out_rel = f"pack/{it['lang']}_{it['id']}.mp3"
        out_abs = content_dir / "audio" / out_rel
        async with sem:
            for attempt in range(4):
                try:
                    comm = edge_tts.Communicate(
                        it["spoken_text"],
                        it["target_voice"],
                        rate=it["rate"],
                        pitch=it["pitch"],
                    )
                    await comm.save(str(out_abs))
                    if out_abs.is_file() and out_abs.stat().st_size >= 128:
                        break
                except Exception as exc:
                    out_abs.unlink(missing_ok=True)
                    if attempt == 3:
                        raise RuntimeError(f"合成失败 [{it['ref']}] {it['spoken_text']!r}: {exc}") from exc
                    await asyncio.sleep(0.8 * (attempt + 1))

            nk = _norm_key(it["lang"], it["text"])
            existing_map[nk] = {
                "id": it["id"],
                "lang": it["lang"],
                "voice": it["target_voice"],
                "rate": it["rate"],
                "text": it["text"],
                "file": out_rel,
                "tier": "neural-pack-c1e3",
            }
            done_count += 1
            newly_added += 1
            if done_count % 80 == 0 or done_count == len(items):
                flush_manifest()
                dt = time.perf_counter() - t0
                print(f"[{done_count}/{len(items)}] 已生成 A 组自然语音 ({dt:.1f}s)", flush=True)

    await asyncio.gather(*(worker(it) for it in items))
    flush_manifest()
    return reconciled + newly_added


def synthesize_with_official_azure(content_dir: Path, limit: int = 50) -> int:
    """使用官方授权的 Azure Speech REST API 离线批量合成固定课程音频包。"""
    key = os.environ.get("AZURE_SPEECH_KEY", "").strip()
    region = os.environ.get("AZURE_SPEECH_REGION", "").strip()
    if not key or not region:
        raise RuntimeError("未检测到 AZURE_SPEECH_KEY / AZURE_SPEECH_REGION，已拒绝调用 Azure 接口。")

    report = build_missing_report(content_dir)
    items = report["missing_items"][: max(1, limit)]
    pack_dir = content_dir / "audio" / "pack"
    pack_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = content_dir / "audio" / "voice_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.is_file() else {
        "asset_version": tts.ASSET_VERSION,
        "profile_name": "A组温暖老师型（C1晓晓 + E3 Jenny）",
        "items": [],
    }

    endpoint = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    added = 0
    for it in items:
        ssml = (
            f"<speak version='1.0' xml:lang='{it['lang']}'>"
            f"<voice name='{it['target_voice']}'>"
            f"<prosody rate='{it['rate']}' pitch='{it['pitch']}'>{xml_escape(it['spoken_text'])}</prosody>"
            f"</voice></speak>"
        ).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=ssml,
            method="POST",
            headers={
                "Ocp-Apim-Subscription-Key": key,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
                "User-Agent": "YanwuStudyOfflinePackBuilder/3.4",
            },
        )
        out_rel = f"pack/{it['lang']}_{it['id']}.mp3"
        out_abs = content_dir / "audio" / out_rel
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                audio_bytes = resp.read()
        except urllib.error.URLError as e:
            raise RuntimeError(f"Azure Speech 请求失败：{e}") from e
        if len(audio_bytes) < 128:
            continue
        out_abs.write_bytes(audio_bytes)
        manifest["items"].append({
            "id": it["id"],
            "lang": it["lang"],
            "voice": it["target_voice"],
            "rate": it["rate"],
            "text": it["text"],
            "file": out_rel,
            "tier": "official-azure-pack",
        })
        added += 1

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return added


def main() -> int:
    parser = argparse.ArgumentParser(description="导出或构建 C1/E3 自然语音资源包")
    parser.add_argument("--export-missing", type=Path, help="输出缺失台词 JSON 清单路径")
    parser.add_argument("--synthesize-edge", action="store_true", help="使用本机已授权的 edge-tts 并发生成全量固定语音包")
    parser.add_argument("--synthesize-azure", action="store_true", help="使用官方 Azure Speech 生成音频包")
    parser.add_argument("--concurrency", type=int, default=8, help="并发合成路数（默认 8）")
    parser.add_argument("--limit", type=int, default=0, help="单次最多合成条数（0 表示全部）")
    args = parser.parse_args()

    content_dir = ROOT / "content"
    if args.export_missing:
        rep = build_missing_report(content_dir)
        args.export_missing.parent.mkdir(parents=True, exist_ok=True)
        args.export_missing.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已导出清单：{args.export_missing}（总计 {rep['catalog_total']} 条，已就绪 {rep['ready_in_manifest']} 条，待生成 {rep['missing_total']} 条）")
        return 0

    if args.synthesize_edge:
        n = asyncio.run(_run_edge_batch(content_dir, concurrency=args.concurrency, limit=args.limit))
        rep_after = build_missing_report(content_dir)
        print(f"构建完成：新增 {n} 条，当前总就绪 {rep_after['ready_in_manifest']} / {rep_after['catalog_total']} 条（缺失 {rep_after['missing_total']} 条）。")
        return 0

    if args.synthesize_azure:
        n = synthesize_with_official_azure(content_dir, limit=args.limit or 50)
        print(f"已生成并写入 {n} 条官方授权自然语音。")
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
