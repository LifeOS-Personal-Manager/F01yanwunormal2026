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

from server import learning, tts  # noqa: E402
from server.content import load_json, load_lessons, load_shuowen  # noqa: E402

BATCH1_DEMO_IDS = {"pro-01", "pro-29", "pro-30", "pro-05", "gen-01"}


def collect_fixed_catalog(content_dir: Path) -> list[dict[str, str]]:
    """收集全站 58 节课、英语大冒险、互动教具与通用引导的全部固定朗读台词（零个人隐私信息）。"""
    seen: set[str] = set()
    rows: list[dict[str, str]] = []

    def push(raw: str, lang_hint: str, group: str, ref: str) -> None:
        if not raw:
            return
        sanitized = str(raw).replace("{N}", "friend").replace("{name}", "friend")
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
        push(f"欢迎来到星航基地！今天我们一起开启《{lesson.title}》的星球探索吧。", "zh-CN", grp, f"{lid}#home-welcome")
        for idx, card in enumerate(lesson.learn):
            push(card.speak or f"{card.title}。{card.text}", "auto", grp, f"{lid}#learn-{idx}")
            if lesson.subject == "英语启蒙":
                for qm in re.finditer(r'[“"]([^”"A-Za-z]*[A-Za-z][^”"]*)[”"]', card.text or ""):
                    push(qm.group(1).strip(), "en-US", grp, f"{lid}#learn-quote-{idx}")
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
        ("Look, Mum! Oh, it's cold. Put on your coat and scarf!", "en-US", "interactive_aids"),
        ("It's raining! Put on your raincoat, jeans and boots.", "en-US", "interactive_aids"),
        ("It's sunny and hot! Put on your T-shirt, shorts and sandals.", "en-US", "interactive_aids"),
        ("Put on your jacket and sneakers! At home, put on your slippers.", "en-US", "interactive_aids"),
        ("a coat", "en-US", "interactive_aids"),
        ("a scarf", "en-US", "interactive_aids"),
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
        ("经典五四一分配法：每周存五元进储蓄罐，四元放消费罐，一元放分享罐，六周就能攒够三十元心愿绘本！", "zh-CN", "interactive_aids"),
        ("心愿冲刺法：每周多存一元进储蓄罐，只要五周就能提前抱回三十元的心愿绘本啦！", "zh-CN", "interactive_aids"),
        ("节日爱心法：每周留两元放进分享罐，给家人准备生日惊喜或捐助爱心图书角，快乐翻倍！", "zh-CN", "interactive_aids"),
        ("手机扫码不是免费变魔术，扣掉的是爸爸妈妈辛勤工作存进银行卡里的真钱。", "zh-CN", "interactive_aids"),
        ("先保生活学习必需的需要，把一时冲动的想要放进睡一觉心愿单！", "zh-CN", "interactive_aids"),
        ("货比三家先算单价和保质期，绝不为了凑满减买一堆用不着的东西！", "zh-CN", "interactive_aids"),
        ("不赌隐藏款盲盒，凡是网上免费送礼索要家长付款码和验证码的，百分百是骗子！", "zh-CN", "interactive_aids"),
        ("闻花吸气四秒，吹蜡烛呼气四秒，心静下来再用我句式好好说！", "zh-CN", "interactive_aids"),
        ("我感到有点着急，因为积木被碰倒了，我希望我们一起拼回来好吗？", "zh-CN", "interactive_aids"),
        ("换双鞋子想一想，好朋友没考好一定很难受，我温和陪陪他吧！", "zh-CN", "interactive_aids"),
        ("不说我太笨学不会，改说我暂时还没练熟，每次练习大脑都在长出新连线！", "zh-CN", "interactive_aids"),
        ("胜不骄败不馁，大方祝贺对手，找出一个下次能改进的小动作！", "zh-CN", "interactive_aids"),
        ("大怪兽切成三小步，自己先试五分钟，再带着具体卡点去请教！", "zh-CN", "interactive_aids"),
        ("第一拍：屈膝压低重心，体前双变向啪啪两下快速晃动启动！", "zh-CN", "interactive_aids"),
        ("第二拍：架起护球手，眼睛抬头观察防守，稳健向前推进运球！", "zh-CN", "interactive_aids"),
        ("第三拍：遇防守贴近不抱死球，用左手稳定拍球小碎步往后退，拉开突破空间！", "zh-CN", "interactive_aids"),
        ("第四拍：面对防守向左侧横向侧拉一步，把防守人的重心彻底吸引到左边！", "zh-CN", "interactive_aids"),
        ("第五拍：趁防守左移瞬间迅速回正体前变向，加速切入空当甩开防守！", "zh-CN", "interactive_aids"),
        ("第六拍：靠近篮筐收球瞄准篮板小方框稳稳投篮命中！接着点反方向镜像再来一次！", "zh-CN", "interactive_aids"),
        ("反方向第三拍：换右手稳定拍球小碎步往后退，左右手均衡不偏科！", "zh-CN", "interactive_aids"),
        ("反方向第四拍：面对防守向右侧横向侧拉，把防守重心吸引到右边！", "zh-CN", "interactive_aids"),
        ("反方向第五拍：迅速回正变向切入左侧空当过人，稳稳投篮得分！", "zh-CN", "interactive_aids"),
        ("第六拍：靠近篮筐收球瞄准篮板小方框稳稳投篮命中！正反两个方向全部打通！", "zh-CN", "interactive_aids"),
        ("切换到反方向镜像连招：双变向启动，右手拍球往后退，右侧侧拉，回正变向过人投篮！", "zh-CN", "interactive_aids"),
        ("切换到正方向连招：双变向启动，左手拍球往后退，左侧侧拉，回正变向过人投篮！", "zh-CN", "interactive_aids"),
        ("做完啦！今天学得真清楚，去休息一会儿吧。", "zh-CN", "ui_cheers"),
        ("本站探索完成啦，下次我们继续星际巡航！", "zh-CN", "ui_cheers"),
        ("今天这一课完成啦，下次我们再一起看看！", "zh-CN", "ui_cheers"),
        ("今天就到这里啦，放下屏幕去玩或者休息一会儿吧！", "zh-CN", "ui_cheers"),
        ("全部配对成功！心算又快又准！", "zh-CN", "ui_cheers"),
        ("迷宫突围成功！路线规划太聪明了！", "zh-CN", "ui_cheers"),
        ("太厉害了，三星通关！", "zh-CN", "ui_cheers"),
        ("任务完成，继续加油！", "zh-CN", "ui_cheers"),
    ]
    for txt, lg, grp in fixed_ui_and_aids:
        push(txt, lg, grp, f"fixed:{grp}")

    # 4. 十章深空远征（LV.1～LV.10）有声星际航海故事日志
    for ch in learning.ODYSSEY_CHAPTERS:
        push(str(ch["story"]), "zh-CN", "odyssey_stories", f"odyssey:lv{ch['level']}")

    # 5. 译林版一年级上下册 16 单元五拍伴学台全部可点读词卡与金句
    yilin_inline_words = (
        "Hello!", "Hi!", "I'm", "Miss Li", "Liu Tao", "Yang Ling",
        "Good morning!", "Good afternoon!", "Good evening!", "Good night!", "class", "Woof!",
        "This is...", "Mr Green", "mum", "dad", "Goodbye!",
        "a teddy", "a puppy", "a box", "a bag", "Yes!", "No!",
        "a cherry", "a peach", "a banana", "a grape", "please", "Thank you.",
        "balloon", "Look at...", "pink", "red", "blue", "green", "It's nice!",
        "sing", "dance", "draw", "cook", "robot", "Great!",
        "a coat", "a scarf", "a sweater", "a beanie", "raincoat", "sneakers",
        "marbles", "Let's count!", "How many...?", "yellow", "a green tree", "sticks",
        "pencil", "book", "ruler", "rubber", "I'm sorry.", "That's OK.",
        "carrots", "peas", "peppers", "onions", "Me too!", "No, thanks.",
        "spring", "trees", "flowers", "beautiful", "birds", "colourful",
        "a ladybird", "a butterfly", "a dragonfly", "a cicada", "What's this?", "cute",
        "Are you ready?", "run", "jump", "hop", "walk", "Well done!",
        "a pig", "a lamb", "a duck", "a cow", "Shh!", "What's that?",
        "a bottle", "a hankie", "stickers", "a yo-yo", "What's in your bag?",
    )
    for yw in yilin_inline_words:
        push(yw, "en-US", "yilin_flashcards", f"yilin-word:{yw}")

    # 6. 英语科学习得六阶互动教具（26字母四线三格台、自然拼读滑块台、音标对比台）与全通识 39 课 CLIL 双语能量角
    sla_and_clil_lines = (
        "A. apple", "B. bag", "C. cat", "D. dog", "E. egg", "F. fish", "G. green", "H. hat",
        "I. in", "J. jump", "K. kite", "L. ladybird", "M. mum", "N. nose", "O. orange", "P. pig",
        "Q. Quack!", "R. red", "S. star", "T. tree", "U. umbrella", "V. van", "W. water", "X. box", "Y. yellow", "Z. zoo",
        "I am", "This is", "They are", "Look at the trees.",
        "sheep", "ship", "boots", "book", "bed", "coat", "cow", "cake", "banana", "carrot",
        "big", "goat", "six", "zoo", "three", "shirt", "skirt", "mouth", "mouse", "sing", "spring", "lamb", "walk",
        "Put on your coat.", "Look at my balloon!",
        # CLIL 单词与学科金句
        "star", "ten", "count", "Eight plus two equals ten! Let's count!",
        "clock", "morning", "night", "What time is it? It's seven o'clock!",
        "A big pig and a cute dog!",
        "sun", "moon", "Look at the sun, the moon and the green tree!",
        "five", "Ten minus two equals eight!",
        "circle", "square", "triangle", "I see a circle, a square and a triangle!",
        "flower", "bird", "Look at the bright moon and happy birds!",
        "money", "How much is it? Ten yuan, please!",
        "blue", "next", "Red, blue, red, blue — what comes next?",
        "A, E, I, O, U — every word needs a vowel!",
        "a cow", "a cat", "two books", "A cow, a cat and two nice books!",
        "hot", "cold", "Big and small, hot and cold, stand up and sit down!",
        "up", "four", "Let's count the blocks! Four blocks!",
        "look", "How many triangles can you see?",
        "equal", "One big melon equals two pineapples!",
        "one", "two", "One, two, three, four — every row has four numbers!",
        "I can make a cat and a rocket with seven shapes!",
        "eyes", "nine", "Are you ready? Find one to nine — go!",
        "small", "seven", "Small disk on the big disk — seven steps, well done!",
        "summer", "autumn", "winter", "Spring is warm and winter is cold!",
        "Earth", "Eight planets go around the hot sun!",
        "panda", "Birds live in the green trees and fish swim in water!",
        "hands", "teeth", "Wash your hands and brush your teeth!",
        "dragon", "Happy Spring Festival! Look at the bright full moon!",
        "cloud", "rain", "snow", "Water drops go up into the white cloud and fall as rain!",
        "bone", "Look at the dinosaur! It is very big!",
        "seed", "Seeds need water and sun to grow!",
        "China", "I love China! Look at the Great Wall!",
        "stop", "Watch out!", "Watch out! It's hot — don't touch!",
        "swim", "Help!", "Don't swim alone! Call an adult for help!",
        "safe", "Stay calm and keep your head safe!",
        "pencil", "bottle", "What's in your bag? Books, a pencil and a bottle!",
        "happy", "angry", "breath", "When I feel angry, I take a deep breath!",
        "dance", "music", "I can sing and play sweet music!",
        "Red and yellow make orange! Blue and yellow make green!",
        "clap", "fast", "slow", "Clap your hands — one, two, three, four!",
        "warm", "cool", "colourful", "Look at my picture! It's colourful and nice!",
        "butterfly", "cut", "draw", "Look! A cute butterfly — left and right are the same!",
        "song", "drum", "Great!", "Listen to the Chinese music. It's beautiful!",
        "Look! A cute bird is singing in the bamboo!",
        "child", "home", "A happy child in a warm and safe home!",
        "Look at the green trees! Listen to the birds!",
        "clear", "sunny", "think", "It's a sunny day! Let's think and be honest!",
        "Spring is warm! Let's walk far along the road!",
        "learn", "fly", "Learn and practice every day like a little bird!",
        "pen", "I love China! Read good books and be brave!",
        "Let's explore and learn together! Well done!",
    )
    for cl in sla_and_clil_lines:
        push(cl, "en-US", "sla_and_clil", f"clil:{cl[:24]}")

    # 7. 语文《说文解字》四阶 16 期 64 字读音组词、字源故事、五体演变与笔顺要诀全量语音
    sw_catalog = load_shuowen(content_dir)
    for iss in sw_catalog.issues:
        for c in iss.chars:
            push(c.char, "zh-CN", "shuowen_chars", f"sw-char:{c.char}")
            for w in c.words:
                push(w, "zh-CN", "shuowen_words", f"sw-word:{w}")
            push(
                f"{c.char}，拼音 {c.pinyin}，{c.structure}，共{c.stroke_count}画。组词：{'、'.join(c.words)}。{c.sentence}",
                "zh-CN",
                "shuowen_read",
                f"sw-read:{c.char}",
            )
            push(
                f"{c.char}字是怎么来的呢？{c.origin_story}",
                "zh-CN",
                "shuowen_origin",
                f"sw-origin:{c.char}",
            )
            push(
                f"{c.char}字共{c.stroke_count}画，笔顺依次是：{'、'.join(c.strokes)}。练字秘诀：{c.write_tips[0]}。",
                "zh-CN",
                "shuowen_strokes",
                f"sw-strokes:{c.char}",
            )
            push(
                f"{c.char}字的演化过程：商代甲骨文，{c.evolution.oracle}；周代金文，{c.evolution.bronze}；秦代小篆，{c.evolution.seal}；汉代隶书，{c.evolution.clerical}；一直变到今天我们写的规范楷书。",
                "zh-CN",
                "shuowen_evo",
                f"sw-evo:{c.char}",
            )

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
