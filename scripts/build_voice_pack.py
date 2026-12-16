"""A 组自然语音包（C1 晓晓 + E3 Jenny）缺失台词清单导出与授权离线构建脚本。

设计边界：
1. 默认模式（`--export-missing`）：纯本地只读扫描课程与英语词库，对照 `content/audio/voice_manifest.json`
   输出尚未配备预生成自然语音的固定台词清单（按第一批示范课与其余课程分组），零网络请求、零费用。
2. 授权构建模式（`--synthesize-azure`）：仅在用户显式配置官方 Azure Speech 环境变量
   `AZURE_SPEECH_KEY` 与 `AZURE_SPEECH_REGION` 时才可运行，按固定参数合成：
   - 中文：`zh-CN-XiaoxiaoNeural`，语速 `-7%`，音高 `+0Hz`
   - 英文：`en-US-JennyNeural`，语速 `-12%`，音高 `+0Hz`
   绝不调用非官方试听接口，绝不上传任何用户个人信息或学习记录。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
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
    """收集全站固定课程与英语词库的全部标准朗读台词（不含任何用户动态数据）。"""
    seen: set[str] = set()
    rows: list[dict[str, str]] = []

    def push(raw: str, lang_hint: str, group: str, ref: str) -> None:
        try:
            cleaned = tts.clean_text(raw)
        except tts.TTSError:
            return
        resolved = tts.resolve_lang(cleaned, lang_hint)
        key = f"{resolved}|{cleaned}"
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

    lessons = load_lessons(content_dir)
    for lid, lesson in sorted(lessons.items(), key=lambda kv: (0 if kv[0] in BATCH1_DEMO_IDS else 1, kv[1].sector, kv[1].order)):
        grp = "batch1_demo" if lid in BATCH1_DEMO_IDS else "remaining_lessons"
        for idx, card in enumerate(lesson.learn):
            push(card.speak or f"{card.title}。{card.text}", "auto", grp, f"{lid}#learn-{idx}")
        for idx, q in enumerate(lesson.practice.questions):
            if q.say:
                push(q.say, "auto", grp, f"{lid}#practice-{idx}")
        for idx, q in enumerate(lesson.battle.questions):
            if q.say:
                push(q.say, "auto", grp, f"{lid}#battle-{idx}")

    eq = load_json(content_dir, "english_quest.json")
    if isinstance(eq, dict):
        for pack in eq.get("phrase_packs", []):
            for it in pack.get("items", []):
                push(it["en"], "en-US", "english_quest_phrases", f"phrase:{pack.get('id', '')}")
        for cat in eq.get("categories", []):
            for w in cat.get("words", []):
                push(w["w"], "en-US", "english_quest_words", f"word:{cat.get('id', '')}")
        for idx, s in enumerate(eq.get("sentences", [])):
            push(s["en"], "en-US", "english_quest_sentences", f"sent:{idx}")

    return rows


def build_missing_report(content_dir: Path) -> dict[str, Any]:
    """对比当前 `voice_manifest.json`，生成缺失台词与覆盖统计报告。"""
    manifest_path = content_dir / "audio" / "voice_manifest.json"
    existing_keys: set[str] = set()
    if manifest_path.is_file():
        raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        for it in raw.get("items", []):
            if isinstance(it, dict) and it.get("text"):
                lang = tts.resolve_lang(str(it["text"]), str(it.get("lang", "auto")))
                existing_keys.add(f"{lang}|{tts.clean_text(str(it['text']))}")

    catalog = collect_fixed_catalog(content_dir)
    missing = [r for r in catalog if f"{r['lang']}|{r['text']}" not in existing_keys]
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
        "fallback_policy": "未导入正式授权 C1/E3 音频前，服务端自动使用本机离线 SAPI 合成（响应头 X-TTS-Fallback: 1），前端同步保留设备音色与文字兜底。",
        "missing_items": missing,
    }


def synthesize_with_official_azure(content_dir: Path, limit: int = 50) -> int:
    """使用官方授权的 Azure Speech REST API 离线批量合成固定课程音频包。"""
    key = os.environ.get("AZURE_SPEECH_KEY", "").strip()
    region = os.environ.get("AZURE_SPEECH_REGION", "").strip()
    if not key or not region:
        raise RuntimeError("未检测到 AZURE_SPEECH_KEY / AZURE_SPEECH_REGION，已拒绝联网合成。")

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
    parser = argparse.ArgumentParser(description="导出或构建 C1/E3 自然语音资源清单")
    parser.add_argument("--export-missing", type=Path, help="输出缺失台词 JSON 清单路径")
    parser.add_argument("--synthesize-azure", action="store_true", help="使用已授权的官方 Azure Speech 离线生成音频包")
    parser.add_argument("--limit", type=int, default=50, help="单次最多合成条数")
    args = parser.parse_args()

    content_dir = ROOT / "content"
    if args.export_missing:
        rep = build_missing_report(content_dir)
        args.export_missing.parent.mkdir(parents=True, exist_ok=True)
        args.export_missing.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已导出缺失清单：{args.export_missing}（就绪 {rep['ready_in_manifest']} 条，待导入 {rep['missing_total']} 条）")
        return 0

    if args.synthesize_azure:
        n = synthesize_with_official_azure(content_dir, limit=args.limit)
        print(f"已生成并写入 {n} 条官方授权自然语音。")
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
