// 安迪英语卡牌大冒险（移植自 card-quest-english 并扩充日常短语特训，100% CSP 合规原生模块）
// 包含：9 大词组 111 词卡牌对战、6 大主题 48 条日常短语互动、36 句奶酪大追逐、7 大情景世界 38 场对话、跟我说、111 张词卡册。

import { api } from "./api.js?v=20261225sla6";
import { speak, speakAsync, stopSpeak, prefetchSpeech } from "./speech.js?v=20261225sla6";
import { playSfx } from "./sfx.js?v=20261225sla6";
import { esc } from "./games.js?v=20261225sla6";
import { playNativeMedia, onAudioInterrupt } from "./audio.js?v=20261225sla6";

const STORE_KEY = "ys_english_quest_v1";
const DEF_SAVE = { cards: {}, wrongMap: {}, scenes: {}, phrases: {}, daily: {}, zh: true, spoken: 0, chase: 0 };
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

const shuffle = (a) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && typeof raw === "object") {
      return { ...structuredClone(DEF_SAVE), ...raw, phrases: { ...(raw.phrases || {}) } };
    }
  } catch { /* 忽略损坏存档 */ }
  return structuredClone(DEF_SAVE);
}
function persist(st) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch { /* 忽略隐私模式 */ }
}

function rarity(word) {
  let h = 7;
  for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = h % 100;
  return r < 12 ? "legend" : r < 37 ? "rare" : "common";
}
const RNAME = { common: "普通", rare: "稀有 ✦", legend: "传说 ★" };

const NUMS = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten" };
const CONTR = { okay: "ok", "i'm": "i am", "it's": "it is", "let's": "let us", "you're": "you are", "what's": "what is", "he's": "he is", "that's": "that is" };
function normWords(s) {
  return String(s).toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean)
    .map((w) => CONTR[w] || NUMS[w] || w).join(" ").split(" ").map((w) => w.replace(/'/g, ""));
}
function speechScore(target, alts) {
  const t = normWords(target);
  if (!t.length) return 0;
  let best = 0;
  for (const a of alts) {
    const g = normWords(a);
    const hit = t.filter((w) => g.includes(w)).length;
    best = Math.max(best, hit / t.length);
  }
  return best;
}

/**
 * 挂载安迪英语卡牌大冒险到指定容器，返回清理函数 cleanup()。
 * @param {HTMLElement} root
 * @param {object} data  来自 /api/english-quest 的完整题库
 * @param {{ initialMode?: string, onReward?: (res: object) => void, onToast?: (msg: string) => void }} opts
 */
export function mountEnglishQuest(root, data, {
  initialMode = "hub",
  initialCat = "",
  initialPack = "",
  initialWorld = "",
  initialScene = "",
  preview = false,
  onReward = () => {},
  onToast = () => {},
} = {}) {
  const isPreview = Boolean(preview);
  const S = loadSave();
  const persist = (st) => {
    if (isPreview) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch { /* 忽略隐私模式 */ }
  };
  const name = data.en_name || "Andy";
  const N = (s) => String(s || "").replace(/\{N\}/g, name);
  const CATS = data.categories || [];
  const WORDS = CATS.flatMap((c) => c.words.map((w) => ({ ...w, cat: c.id })));
  const SENTS = data.sentences || [];
  const WORLDS = data.worlds || [];
  const PHRASE_PACKS = data.phrase_packs || [];
  const ALL_PHRASES = PHRASE_PACKS.flatMap((p) => p.items.map((it) => ({ ...it, packId: p.id, packName: p.name })));
  const MONSTERS = data.monsters || [{ n: "Space Bug", e: "👾" }];
  const totalScenes = WORLDS.reduce((acc, w) => acc + w.scenes.length, 0);

  let disposed = false;
  let curRec = null;
  let mediaRec = null;
  let myClipBlob = null;
  let myClipMime = "audio/webm";
  const timers = new Set();

  const after = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms);
    timers.add(id);
  };
  const stopAudioAll = () => {
    stopSpeak();
    if (curRec) { try { curRec.abort(); } catch {} curRec = null; }
    if (mediaRec && mediaRec.state === "recording") {
      mediaRec.onstop = null;
      try { mediaRec.stop(); mediaRec.stream?.getTracks().forEach((t) => t.stop()); } catch {}
    }
    mediaRec = null;
  };
  const offInterrupt = onAudioInterrupt(() => {
    if (curRec) { try { curRec.abort(); } catch {} curRec = null; }
    if (mediaRec && mediaRec.state === "recording") {
      mediaRec.onstop = null;
      try { mediaRec.stop(); mediaRec.stream?.getTracks().forEach((t) => t.stop()); } catch {}
    }
    mediaRec = null;
  });
  const cleanup = () => {
    disposed = true;
    offInterrupt();
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    stopAudioAll();
    myClipBlob = null;
  };

  const daily = () => {
    const t = todayKey();
    if (S.daily.date !== t) S.daily = { date: t, battle: 0, chase: 0, talk: 0, speak: 0, phrases: 0, chest: false };
    return S.daily;
  };
  const cardCount = () => Object.keys(S.cards).length;
  const phraseCount = () => Object.keys(S.phrases || {}).length;
  const grantCard = (wordObj) => {
    const c = S.cards[wordObj.w];
    if (c) { c.lv = Math.min(3, c.lv + 1); persist(S); return false; }
    S.cards[wordObj.w] = { lv: 1, t: Date.now() };
    persist(S);
    return true;
  };
  const syncEnergy = async (mode, energy, label) => {
    if (isPreview) return;
    try {
      const r = await api("/api/english-quest/reward", { mode, energy, label });
      onReward(r);
      if (r.energy_gained > 0) onToast(`⚡ 获得基地能量 +${r.energy_gained}！`);
    } catch { /* 网络抖动忽略 */ }
  };

  const weightedPick = (list) => {
    const ws = list.map((o) => 1 + (S.wrongMap[o.w] || 0) * 2 + (S.cards[o.w] ? 0 : 1));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r <= 0) return list[i]; }
    return list[0];
  };

  const cardTile = (o, forceOpen = false) => {
    const owned = S.cards[o.w];
    if (!owned && !forceOpen) {
      return `<div class="eq-card locked"><div class="eq-emo">❔</div><div class="eq-w">???</div><div class="muted">对战收集</div></div>`;
    }
    const r = rarity(o.w), lv = owned ? owned.lv : 1;
    return `<button type="button" class="eq-card r-${r}" data-card="${esc(o.w)}">
      <div class="eq-emo">${esc(o.e)}</div><div class="eq-w">${esc(o.w)}</div>
      <div class="muted">${esc(o.z)}</div><div class="eq-r">${RNAME[r]} ${"★".repeat(lv)}</div></button>`;
  };

  // ---------- 通用跟读 / 录音面板 ----------
  const renderMicBox = (box, text, onDone, skipLabel = "下一句 ▶") => {
    const canRec = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    box.innerHTML = `<div class="eq-mic">
      <div class="eq-mic-t">🗣️ ${esc(text)}</div>
      <div class="row" style="justify-content:center">
        <button type="button" class="btn small ghost" data-hear>🔊 听标准音</button>
        <button type="button" class="btn small orange" data-say>🎤 ${SR ? "我来说" : (canRec ? "录下我说的" : "我说完了")}</button>
        <button type="button" class="btn small ghost" data-skip>${esc(skipLabel)}</button>
      </div>
      <div class="muted" style="text-align:center;margin-top:6px" data-mstat>点 🎤 大声读出来吧！</div>
    </div>`;
    let doneFlag = false;
    const finish = (ok) => {
      if (doneFlag || disposed) return;
      doneFlag = true;
      stopAudioAll();
      if (ok) { S.spoken++; persist(S); }
      onDone(ok);
    };
    const stat = box.querySelector("[data-mstat]");
    const sayBtn = box.querySelector("[data-say]");
    box.querySelector("[data-hear]").onclick = () => speak(text);
    box.querySelector("[data-skip]").onclick = () => finish(false);

    const showJudge = (hasClip) => {
      stat.innerHTML = `${hasClip ? `<button type="button" class="btn small milk" data-mine>▶ 听我的录音</button> ` : ""}
        <button type="button" class="btn small go" data-ok>👍 说得好</button>`;
      const mine = stat.querySelector("[data-mine]");
      if (mine) {
        mine.onclick = async () => {
          if (!myClipBlob) return;
          const res = await playNativeMedia(myClipBlob, { mimeType: myClipMime, channel: "recording" });
          if (!res.ok && !disposed && box.isConnected) {
            onToast(res.reason || "录音回放未启动，请再点一次试试");
          }
        };
      }
      stat.querySelector("[data-ok]").onclick = () => { playSfx("ok"); speak("Good job!"); finish(true); };
    };

    const startRecord = async () => {
      if (!canRec) { showJudge(false); return; }
      if (mediaRec && mediaRec.state === "recording") { mediaRec.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream), chunks = [];
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          mediaRec = null;
          myClipMime = rec.mimeType || "audio/webm";
          myClipBlob = chunks.length ? new Blob(chunks, { type: myClipMime }) : null;
          if (!disposed && box.isConnected) { sayBtn.textContent = "🎤 再录一次"; showJudge(Boolean(myClipBlob)); }
        };
        stopSpeak();
        rec.start();
        mediaRec = rec;
        sayBtn.textContent = "⏹ 说完点我";
        stat.textContent = "🔴 正在录音，说完点 ⏹ 与标准音对比";
        after(() => { if (rec.state === "recording") rec.stop(); }, 6000);
      } catch {
        stat.textContent = "未获得麦克风权限也没关系，大声读完后点 👍 同样完成！";
        showJudge(false);
      }
    };

    sayBtn.onclick = () => {
      if (!SR) { startRecord(); return; }
      stopAudioAll();
      let rec;
      try { rec = new SR(); } catch { startRecord(); return; }
      curRec = rec;
      rec.lang = "en-US"; rec.interimResults = false; rec.maxAlternatives = 5;
      let alts = [], fatal = false;
      sayBtn.disabled = true;
      stat.textContent = "👂 正在听你说… Listening…";
      rec.onresult = (e) => { alts = [...e.results[0]].map((a) => a.transcript); };
      rec.onerror = (e) => { if (["not-allowed", "service-not-allowed", "network", "audio-capture"].includes(e.error)) fatal = true; };
      rec.onend = () => {
        if (curRec === rec) curRec = null;
        if (disposed || !box.isConnected) return;
        sayBtn.disabled = false;
        if (fatal) { startRecord(); return; }
        if (!alts.length) { stat.textContent = "😮 没听清，大声一点再试一次吧！"; return; }
        const sc = speechScore(text, alts);
        if (sc >= 0.5) {
          playSfx("ok");
          stat.textContent = `我听到：“${alts[0]}” ⭐⭐ 太棒了！`;
          speak(sc >= 0.8 ? "Excellent!" : "Good job!");
          after(() => finish(true), 1200);
        } else {
          playSfx("bad");
          stat.textContent = `我听到：“${alts[0]}”，先听一遍再试试吧！`;
        }
      };
      try { rec.start(); after(() => { try { rec.stop(); } catch {} }, 6500); } catch { startRecord(); }
    };
  };

  // ---------- 顶部栏 ----------
  const header = (title, backFn) => `
    <div class="row spread" style="margin-bottom:10px">
      <div class="row">
        ${backFn ? `<button type="button" class="btn small ghost" data-eq-back>◀ 返回</button>` : `<a class="btn small ghost" href="${isPreview ? "#/parent" : "#/camp"}">◀ ${isPreview ? "回家长页" : "回训练营"}</a>`}
        <h2 style="margin:0">${esc(title)}</h2>
      </div>
      <div class="row">
        <span class="chip">🃏 ${cardCount()}/${WORDS.length} 词卡</span>
        <button type="button" class="hud-btn" data-toggle-zh>${S.zh ? "中文提示：开" : "纯英语模式"}</button>
      </div>
    </div>
    ${isPreview ? `<div class="preview-bar">🧭 家长预览模式：本次试玩仅在内存运行，不会改写浏览器本机词卡存档或孩子能量。</div>` : ""}`;

  const bindHeader = (backFn, reRender) => {
    const b = root.querySelector("[data-eq-back]");
    if (b && backFn) b.onclick = () => { stopAudioAll(); backFn(); };
    const zh = root.querySelector("[data-toggle-zh]");
    if (zh) zh.onclick = () => { S.zh = !S.zh; persist(S); reRender(); };
  };

  // ---------- 1. 总入口 Hub ----------
  const showHub = () => {
    stopAudioAll();
    const d = daily();
    const missions = [["battle", "⚔️ 赢1场对战"], ["chase", "🧀 抢1次奶酪"], ["talk", "🎭 完成1个对话"], ["speak", "🎤 跟读1轮"]];
    const allDone = missions.every(([k]) => d[k] > 0);
    root.innerHTML = `<div class="panel" style="border-color:var(--pro)">
      ${header("安迪英语卡牌大冒险 · Card Quest", null)}
      <p class="muted">👋 Hello, <b>${esc(name)}</b>! ${WORDS.length} 个英语词卡、<b>${ALL_PHRASES.length} 条日常高频短语互动</b>、${SENTS.length} 句拼句追逐、${WORLDS.length} 大情景世界 ${totalScenes} 场英语对话，通关直接赚取机甲基地能量 ⚡！</p>
      <div class="vis-box" style="margin:10px 0 12px;text-align:left;border-color:#f0b47a;background:#fffaf1">
        <div class="row spread" style="gap:8px">
          <span class="vis-tag" style="background:#ffe8cc;color:#9c4206">🧥 课本同步专练 · Unit 8 Put on your coat & 衣物服饰 20 词</span>
          <a class="chip-btn" href="#/lesson/pro-31">📘 学 Unit 8 主线课 ▶</a>
        </div>
        <div class="chips-wrap" style="margin-top:8px">
          <button type="button" class="btn small go" data-clothes-battle>⚔️ 衣物 20 词对战</button>
          <button type="button" class="btn small milk" data-clothes-speak>🎤 衣物开口跟读</button>
          <button type="button" class="btn small milk" data-clothes-phrases>💬 穿衣短语闯关</button>
          <button type="button" class="btn small milk" data-clothes-snow>❄️ 下雪穿衣对话</button>
          <button type="button" class="chip-btn" data-clothes-rain>🌧️ 雨天换鞋对话</button>
          <button type="button" class="chip-btn" data-clothes-shop>🛍️ 服装店挑新衣</button>
          <button type="button" class="chip-btn" data-clothes-album>📒 衣物词卡图鉴</button>
        </div>
      </div>
      <div class="eq-missions">
        ${missions.map(([k, t]) => `<span class="chip" style="${d[k] > 0 ? "border-color:var(--good);color:var(--good)" : ""}">${d[k] > 0 ? "✅" : "⬜"} ${t}</span>`).join("")}
        <span class="chip" style="${(d.phrases || 0) > 0 ? "border-color:var(--good);color:var(--good)" : ""}">${(d.phrases || 0) > 0 ? "✅" : "⬜"} 💬 练1组日常短语</span>
        <button type="button" class="btn small ${allDone && !d.chest ? "orange" : "ghost"}" data-chest>${d.chest ? "🎉 今日宝箱已领" : "🎁 领今日宝箱"}</button>
      </div>
      <div class="grid2" style="margin-top:12px">
        <button type="button" class="card eq-tile" style="--c:#38e1ff" data-mode="phrases">
          <div class="row spread"><span class="big">💬</span><span class="chip" style="border-color:var(--cyan);color:var(--cyan)">已掌握 ${phraseCount()}/${ALL_PHRASES.length}</span></div>
          <div class="t" style="color:var(--cyan)">日常短语互动特训</div>
          <div class="muted">${PHRASE_PACKS.length} 大生活主题 · 听音辨义 + 真实情景应答 + 积木拼词跟读</div></button>
        <button type="button" class="card eq-tile" style="--c:#ff5a4e" data-mode="battle">
          <div class="big">⚔️</div><div class="t">单词卡牌对战</div>
          <div class="muted">${CATS.length} 大卡组 · ${WORDS.length} 个词卡 · 错题加权复习</div></button>
        <button type="button" class="card eq-tile" style="--c:#ffc83d" data-mode="chase">
          <div class="big">🐭🧀</div><div class="t">奶酪大追逐</div>
          <div class="muted">Cheese Chase · ${SENTS.length} 句拼句子 + 跟读</div></button>
        <button type="button" class="card eq-tile" style="--c:#38d97a" data-mode="talk">
          <div class="big">🌍🎭</div><div class="t">情景世界对话</div>
          <div class="muted">${WORLDS.length} 个世界 · ${totalScenes} 个生活与故事场景</div></button>
        <button type="button" class="card eq-tile" style="--c:#3aa0ff" data-mode="speak">
          <div class="big">🎤</div><div class="t">跟我说 Say It!</div>
          <div class="muted">听音跟读 · 支持语音识别 / 录音回放对比</div></button>
        <button type="button" class="card eq-tile" style="--c:#a86bff" data-mode="album">
          <div class="big">📒</div><div class="t">${WORDS.length} 张词卡收藏册</div>
          <div class="muted">点击词卡点读发音 · 已收集 ${cardCount()} / ${WORDS.length}</div></button>
      </div>
    </div>`;
    bindHeader(null, showHub);
    root.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => openMode(b.dataset.mode)));
    root.querySelector("[data-clothes-battle]").onclick = () => startBattle("clothes");
    root.querySelector("[data-clothes-speak]").onclick = () => startSpeak("clothes");
    root.querySelector("[data-clothes-phrases]").onclick = () => showPhrasesMenu("dressing");
    root.querySelector("[data-clothes-album]").onclick = () => showAlbum("clothes");
    const launchScene = (wid, sid) => {
      const w = WORLDS.find((x) => x.id === wid);
      if (!w) { showWorlds(); return; }
      const idx = w.scenes.findIndex((sc) => sc.id === sid);
      if (idx >= 0) startTalk(w, idx);
      else showScenes(wid);
    };
    root.querySelector("[data-clothes-snow]").onclick = () => launchScene("home", "snowcoat");
    root.querySelector("[data-clothes-rain]").onclick = () => launchScene("home", "rainyday");
    root.querySelector("[data-clothes-shop]").onclick = () => launchScene("out", "clothesshop");
    root.querySelector("[data-chest]").onclick = () => {
      if (d.chest) { onToast("今天的英语宝箱已经领过啦！"); return; }
      if (!allDone) { onToast("完成上面 4 个英语小任务即可打开宝箱！"); return; }
      d.chest = true;
      const pool = WORDS.filter((o) => !S.cards[o.w]);
      const card = pick(pool.length ? pool : WORDS);
      const isNew = grantCard(card);
      playSfx("win");
      speak(`Wow! Treasure! ${card.w}`);
      syncEnergy("chest", 10, "今日英语宝箱");
      onToast(`🎁 打开宝箱！获得${isNew ? "新" : "升级"}词卡「${card.w} ${card.z}」`);
      showHub();
    };
  };

  // ---------- 2. 单词卡牌对战 ----------
  const showBattleMenu = () => {
    stopAudioAll();
    root.innerHTML = `<div class="panel" style="border-color:#ff5a4e">
      ${header("⚔️ 选择单词卡组", showHub)}
      <div class="grid">${CATS.map((c) => {
        const got = c.words.filter((o) => S.cards[o.w]).length;
        return `<button type="button" class="card eq-tile" style="--c:${c.color}" data-cat="${esc(c.id)}">
          <div class="big">${esc(c.icon)}</div><div class="t">${esc(c.name)} · ${esc(c.en)}</div>
          <div class="muted">已收集 ${got} / ${c.words.length}</div></button>`;
      }).join("")}</div></div>`;
    bindHeader(showHub, showBattleMenu);
    root.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => startBattle(b.dataset.cat)));
  };

  const startBattle = (catId) => {
    const cat = CATS.find((c) => c.id === catId) || CATS[0];
    const mon = pick(MONSTERS);
    let hp = 5, maxHp = 5, n = 0, last = null;

    const nextQ = () => {
      if (disposed) return;
      if (hp <= 0) {
        const d = daily(); d.battle++;
        const pool = cat.words.filter((o) => !S.cards[o.w]);
        const won = pool.length ? pick(pool) : weightedPick(cat.words);
        const isNew = grantCard(won);
        playSfx("win");
        speak(`You win! ${won.w}`);
        syncEnergy("battle", 8, `单词对战 ${cat.name}`);
        root.innerHTML = `<div class="panel" style="border-color:var(--good);text-align:center">
          ${header("🏆 对战胜利！", showBattleMenu)}
          <p>打败了 ${esc(mon.e)} ${esc(mon.n)}！${isNew ? "🎉 获得新词卡！" : "⬆️ 词卡升星！"}</p>
          <div style="max-width:200px;margin:12px auto">${cardTile(won, true)}</div>
          <div class="grid2"><button type="button" class="btn orange" data-again>⚔️ 再战一场</button>
            <button type="button" class="btn ghost" data-decks>换卡组</button></div></div>`;
        bindHeader(showBattleMenu, showBattleMenu);
        const cEl = root.querySelector("[data-card]");
        if (cEl) cEl.onclick = () => speak(won.w);
        root.querySelector("[data-again]").onclick = () => startBattle(catId);
        root.querySelector("[data-decks]").onclick = showBattleMenu;
        return;
      }

      let t;
      do { t = weightedPick(cat.words); } while (t === last && cat.words.length > 1);
      last = t;
      const opts = shuffle([t, ...shuffle(cat.words.filter((x) => x !== t)).slice(0, 3)]);
      const mode = (n % 3 === 2) ? "read" : "listen";
      n++;
      let tries = 0, locked = false;

      root.innerHTML = `<div class="panel" style="border-color:${cat.color}">
        ${header(`⚔️ ${cat.name} · ${cat.en}`, showBattleMenu)}
        <div class="battle-top" style="margin-bottom:10px">
          <div class="fighter"><div style="font-size:44px">🦸</div><div>${esc(name)}</div></div>
          <div class="timer">VS</div>
          <div class="fighter"><div style="font-size:44px">${esc(mon.e)}</div>
            <div class="bar red"><i style="width:${(hp / maxHp) * 100}%"></i></div><div>${esc(mon.n)} (${hp}/${maxHp})</div></div>
        </div>
        <div class="learn-card" style="min-height:130px">
          ${mode === "listen"
            ? `<p class="muted">👂 听一听，选出正确的单词卡！</p><div><button type="button" class="speak" data-say>🔊</button></div>`
            : `<p class="muted">👀 这是什么？选出对应的英语单词！</p><div class="emoji">${esc(t.e)}</div>${S.zh ? `<div class="muted">${esc(t.z)}</div>` : ""}`}
        </div>
        <div class="opts">${opts.map((o, i) => `<button type="button" class="opt" style="text-align:center;font-size:${mode === "listen" ? "34px" : "22px"}" data-k="${i}">
          ${mode === "listen" ? `${esc(o.e)}${S.zh ? ` <span class="muted" style="font-size:15px">${esc(o.z)}</span>` : ""}` : esc(o.w)}</button>`).join("")}</div>
        <div class="fb"></div></div>`;
      bindHeader(showBattleMenu, () => startBattle(catId));
      const sayBtn = root.querySelector("[data-say]");
      if (sayBtn) sayBtn.onclick = () => speak(t.w);
      prefetchSpeech([t.w, "Good job!", ...opts.slice(0, 2).map((x) => x.w)]);
      speak(mode === "listen" ? t.w : "What is this?");

      root.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
        if (locked || disposed) return;
        const idx = +b.dataset.k, chosen = opts[idx];
        if (chosen === t) {
          locked = true;
          b.classList.add("right");
          playSfx("ok");
          if (S.wrongMap[t.w]) S.wrongMap[t.w]--;
          persist(S);
          hp--;
          root.querySelector(".fb").innerHTML = `<div class="feedback">💥 命中！<b>${esc(t.w)}</b> · ${esc(t.z)}</div>`;
          speak(t.w);
          after(nextQ, 900);
        } else {
          tries++;
          b.classList.add("wrong");
          b.disabled = true;
          playSfx("bad");
          S.wrongMap[t.w] = (S.wrongMap[t.w] || 0) + 1;
          persist(S);
          speak(mode === "listen" ? t.w : chosen.w);
          if (tries >= 2) root.querySelectorAll(".opt")[opts.indexOf(t)].classList.add("right");
          root.querySelector(".fb").innerHTML = `<div class="feedback bad">再听一次试试看！</div>`;
        }
      }));
    };
    nextQ();
  };

  // ---------- 3. 奶酪大追逐（36 句拼句子） ----------
  const startChase = () => {
    stopAudioAll();
    const list = shuffle(SENTS).slice(0, 5);
    let pos = 0, gap = 3, idx = 0;

    const showSentence = () => {
      if (disposed) return;
      if (idx >= list.length) {
        const d = daily(); d.chase++; S.chase++; persist(S);
        playSfx("win");
        speak("Yummy cheese! You did it!");
        syncEnergy("chase", 8, "奶酪大追逐");
        root.innerHTML = `<div class="panel" style="border-color:var(--gold);text-align:center">
          ${header("🧀 抢到奶酪啦！", showHub)}
          <div style="font-size:64px">🐭🧀🎉</div>
          <p>Pip 说：Thank you, <b>${esc(name)}</b>! 成功拼出 5 句英语！</p>
          <div class="grid2"><button type="button" class="btn orange" data-again>🔁 再玩一次</button>
            <button type="button" class="btn ghost" data-hub>返回英语乐园</button></div></div>`;
        bindHeader(showHub, showHub);
        root.querySelector("[data-again]").onclick = startChase;
        root.querySelector("[data-hub]").onclick = showHub;
        return;
      }
      const s = list[idx];
      const words = s.en.replace(/[.!?,]/g, "").split(" ");
      const tiles = shuffle(words.map((w, i) => ({ w, id: i, used: false })));
      let next = 0;

      const draw = () => {
        const mLeft = 8 + pos * 16;
        const cLeft = Math.max(0, mLeft - gap * 7 - 6);
        root.innerHTML = `<div class="panel" style="border-color:var(--gold)">
          ${header("🐭 奶酪大追逐 · 拼句子", showHub)}
          <div class="eq-track">
            <span class="chip" style="position:absolute;left:8px;top:6px">🧀 ${pos} / ${list.length}</span>
            <span class="eq-run" style="left:${cLeft}%">🐈</span>
            <span class="eq-run" style="left:${mLeft}%">🐁</span>
            <span class="eq-cheese">🧀</span>
          </div>
          <div style="text-align:center;margin:8px 0">
            <div style="font-size:48px">${esc(s.e)}</div>
            ${S.zh ? `<div class="muted" style="font-size:17px">${esc(s.zh)}</div>` : ""}
            <button type="button" class="speak" data-say style="margin-top:6px">🔊</button>
          </div>
          <div class="slots">${words.map((w, i) => `<div class="slot ${i < next ? "fill" : ""}">${i < next ? esc(w) : i + 1}</div>`).join("")}</div>
          <div class="chips-wrap" style="justify-content:center" data-tiles>
            ${tiles.map((t, k) => `<button type="button" class="btn small ${t.used ? "ghost" : "orange"}" data-tk="${k}" ${t.used ? "disabled" : ""}>${esc(t.w)}</button>`).join("")}
          </div>
          <div data-cmic></div></div>`;
        bindHeader(showHub, draw);
        root.querySelector("[data-say]").onclick = () => speak(s.en);
        if (next === words.length) {
          renderMicBox(root.querySelector("[data-cmic]"), s.en, () => { idx++; showSentence(); }, "下一句 ▶");
          return;
        }
        root.querySelectorAll("[data-tk]").forEach((b) => (b.onclick = () => {
          const t = tiles[+b.dataset.tk];
          if (t.used) return;
          if (t.w === words[next]) {
            t.used = true;
            next++;
            playSfx("ok");
            if (next === words.length) {
              pos++;
              speak(s.en);
            } else {
              speak(t.w);
            }
            draw();
          } else {
            playSfx("bad");
            gap--;
            if (gap <= 0) {
              gap = 2;
              onToast("😼 差点被大猫抓到！Pip 钻洞逃走了，继续加油！");
              speak("Oh no! Run, Pip, run!");
            } else {
              speak("Try again!");
            }
            draw();
          }
        }));
      };
      speak(s.en);
      draw();
    };
    showSentence();
  };

  // ---------- 4. 情景世界（7 个世界 38 个场景） ----------
  const showWorlds = () => {
    stopAudioAll();
    root.innerHTML = `<div class="panel" style="border-color:var(--good)">
      ${header(`🌍 情景世界（${WORLDS.length} 世界 · ${totalScenes} 场景）`, showHub)}
      <div class="grid">${WORLDS.map((w) => {
        const done = w.scenes.filter((sc) => S.scenes[sc.id]).length;
        return `<button type="button" class="card eq-tile" style="--c:${w.color}" data-wid="${esc(w.id)}">
          <div class="big">${esc(w.icon)}</div><div class="t">${esc(w.name)} · ${esc(w.en)}</div>
          <div class="muted">${esc(w.desc)}</div>
          <div class="muted" style="margin-top:4px">已完成 ${done} / ${w.scenes.length}</div></button>`;
      }).join("")}</div></div>`;
    bindHeader(showHub, showWorlds);
    root.querySelectorAll("[data-wid]").forEach((b) => (b.onclick = () => showScenes(b.dataset.wid)));
  };

  const showScenes = (wid) => {
    stopAudioAll();
    const w = WORLDS.find((x) => x.id === wid) || WORLDS[0];
    root.innerHTML = `<div class="panel" style="border-color:${w.color}">
      ${header(`${w.icon} ${w.name} · ${w.en}`, showWorlds)}
      <p class="muted">${esc(w.desc)}</p>
      <div class="grid">${w.scenes.map((sc, idx) => `
        <button type="button" class="card eq-tile ${S.scenes[sc.id] ? "done" : ""}" style="--c:${w.color}" data-si="${idx}">
          <div class="big">${esc(sc.bg)}</div><div class="t">${esc(sc.zh)}</div>
          <div class="muted">${esc(sc.title)} · 和 ${esc(sc.who)} ${esc(sc.whoName)} (${sc.lines.length} 句)</div></button>`).join("")}
      </div></div>`;
    bindHeader(showWorlds, () => showScenes(wid));
    root.querySelectorAll("[data-si]").forEach((b) => (b.onclick = () => startTalk(w, +b.dataset.si)));
  };

  const startTalk = (world, sIdx) => {
    stopAudioAll();
    const sc = world.scenes[sIdx];
    let li = 0;

    const showLine = () => {
      if (disposed) return;
      if (li >= sc.lines.length) {
        const d = daily(); d.talk++; S.scenes[sc.id] = (S.scenes[sc.id] || 0) + 1; persist(S);
        playSfx("win");
        speak("Great talking! Well done!");
        syncEnergy("talk", 8, `情景对话 ${sc.zh}`);
        const nextIdx = (sIdx + 1) % world.scenes.length;
        root.innerHTML = `<div class="panel" style="border-color:var(--good);text-align:center">
          ${header(`🎭 ${sc.zh} 通关！`, () => showScenes(world.id))}
          <div style="font-size:56px">${esc(sc.bg)}</div>
          <p>太棒了！完成了「${esc(sc.title)}」全部 ${sc.lines.length} 句英语对话！</p>
          <div class="grid2"><button type="button" class="btn orange" data-nxt>下一个场景 ▶</button>
            <button type="button" class="btn ghost" data-backw>回到 ${esc(world.name)}</button></div></div>`;
        bindHeader(() => showScenes(world.id), () => showScenes(world.id));
        root.querySelector("[data-nxt]").onclick = () => startTalk(world, nextIdx);
        root.querySelector("[data-backw]").onclick = () => showScenes(world.id);
        return;
      }

      const line = sc.lines[li];
      const opts = shuffle(line.options);
      const who = line.who || sc.who, whoName = line.whoName || sc.whoName;
      const lineEn = N(line.en), lineZh = N(line.zh);
      let tries = 0, locked = false;

      root.innerHTML = `<div class="panel" style="border-color:${world.color}">
        ${header(`${sc.bg} ${sc.zh} (${li + 1}/${sc.lines.length})`, () => showScenes(world.id))}
        <div class="bubble bot" style="max-width:100%">
          <div class="row spread">
            <b>${esc(who)} ${esc(whoName)}</b>
            <button type="button" class="hud-btn" data-say-line>🔊 听</button>
          </div>
          <div style="font-size:20px;font-weight:700;margin-top:4px">${esc(lineEn)}</div>
          ${S.zh ? `<div class="muted">${esc(lineZh)}</div>` : ""}
        </div>
        <p class="muted" style="margin:10px 0 6px">你要怎么回答？点 🔊 可以先试听每一句：</p>
        <div data-reply>
          <div class="opts" style="grid-template-columns:1fr">
            ${opts.map((o, k) => `<div class="eq-ropt" data-row="${k}">
              <button type="button" class="hud-btn" data-hear="${k}" aria-label="试听">🔊</button>
              <button type="button" class="eq-rpick" data-pick="${k}">
                <div><b>${esc(N(o.en))}</b></div>${S.zh ? `<div class="muted">${esc(N(o.zh))}</div>` : ""}
              </button></div>`).join("")}
          </div>
        </div></div>`;
      bindHeader(() => showScenes(world.id), showLine);
      root.querySelector("[data-say-line]").onclick = () => speak(lineEn);
      root.querySelectorAll("[data-hear]").forEach((b) => (b.onclick = () => speak(N(opts[+b.dataset.hear].en))));
      speak(lineEn);

      root.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => {
        if (locked || disposed) return;
        const k = +b.dataset.pick, o = opts[k];
        if (o.good) {
          locked = true;
          playSfx("ok");
          const repEn = N(o.en), repZh = N(o.zh);
          speak(repEn);
          const box = root.querySelector("[data-reply]");
          box.innerHTML = `<div class="bubble me" style="max-width:100%;margin-bottom:10px">
            <b>🦸 ${esc(name)}</b>：${esc(repEn)}${S.zh ? `<div class="muted">${esc(repZh)}</div>` : ""}</div><div data-tmic></div>`;
          renderMicBox(box.querySelector("[data-tmic]"), repEn, () => { li++; showLine(); }, "下一句 ▶");
        } else {
          tries++;
          playSfx("bad");
          const row = root.querySelector(`[data-row="${k}"]`);
          if (row) row.classList.add("wrong");
          speak("Hmm, try again!");
          if (tries >= 2) {
            opts.forEach((x, j) => { if (x.good) root.querySelector(`[data-row="${j}"]`)?.classList.add("right"); });
          }
        }
      }));
    };
    showLine();
  };

  // ---------- 5. 跟我说 Say It! ----------
  const startSpeak = (focusCatId = "") => {
    stopAudioAll();
    const catObj = focusCatId ? CATS.find((c) => c.id === focusCatId) : null;
    const baseWords = catObj ? catObj.words.map((o) => ({ ...o, cat: catObj.id })) : WORDS;
    const weak = baseWords.filter((o) => S.wrongMap[o.w] > 0).map((o) => ({ en: o.w, e: o.e, zh: o.z }));
    const extraSents = focusCatId === "clothes"
      ? (PHRASE_PACKS.find((p) => p.id === "dressing")?.items || []).map((it) => ({ en: it.en, e: it.e, zh: it.zh }))
      : (catObj ? [] : SENTS.map((s) => ({ en: s.en, e: s.e, zh: s.zh })));
    const pool = [...baseWords.map((o) => ({ en: o.w, e: o.e, zh: o.z })), ...extraSents];
    const roundSize = catObj ? 6 : 5;
    const list = shuffle([...shuffle(weak).slice(0, 2), ...shuffle(pool)]).slice(0, roundSize);
    let i = 0, passed = 0;

    const showItem = () => {
      if (disposed) return;
      if (i >= list.length) {
        const d = daily(); d.speak++; persist(S);
        playSfx("win");
        speak("Wonderful speaking!");
        syncEnergy("speak", 6, catObj ? `英语跟读 ${catObj.name}` : "英语跟我说");
        root.innerHTML = `<div class="panel" style="border-color:var(--cyan);text-align:center">
          ${header("🎤 跟读完成！", showHub)}
          <div style="font-size:56px">🗣️✨</div>
          <p>完成 ${list.length} 轮大声跟读（达标 ${passed} / ${list.length}）！</p>
          <div class="grid2"><button type="button" class="btn orange" data-again>🔁 再来一轮</button>
            <button type="button" class="btn ghost" data-hub>返回英语乐园</button></div></div>`;
        bindHeader(showHub, showHub);
        root.querySelector("[data-again]").onclick = () => startSpeak(focusCatId);
        root.querySelector("[data-hub]").onclick = showHub;
        return;
      }
      const it = list[i];
      root.innerHTML = `<div class="panel" style="border-color:#3aa0ff;text-align:center">
        ${header(`🎤 跟我说 (${i + 1}/${list.length})`, showHub)}
        <div style="font-size:64px">${esc(it.e)}</div>
        ${S.zh ? `<p class="muted" style="font-size:18px">${esc(it.zh)}</p>` : ""}
        <div data-pmic></div></div>`;
      bindHeader(showHub, showItem);
      speak(it.en);
      renderMicBox(root.querySelector("[data-pmic]"), it.en, (ok) => { if (ok) passed++; i++; showItem(); }, "下一个 ▶");
    };
    showItem();
  };

  // ---------- 6. 卡牌收藏册 ----------
  const showAlbum = (catId) => {
    stopAudioAll();
    const cat = CATS.find((c) => c.id === catId) || CATS[0];
    root.innerHTML = `<div class="panel" style="border-color:#a86bff">
      ${header(`📒 英语卡牌收藏册 (${cardCount()}/${WORDS.length})`, showHub)}
      <p class="muted">点击已收集的词卡听标准发音，重复通关可升至 ★★★。</p>
      <div class="chips-wrap">${CATS.map((c) => {
        const got = c.words.filter((o) => S.cards[o.w]).length;
        const on = c.id === cat.id;
        return `<button type="button" class="chip-btn" data-acat="${esc(c.id)}" style="${on ? `border-color:${c.color};color:${c.color}` : ""}">
          ${esc(c.icon)} ${esc(c.name)} ${got}/${c.words.length}</button>`;
      }).join("")}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr));margin-top:10px">
        ${cat.words.map((o) => cardTile(o, false)).join("")}
      </div></div>`;
    bindHeader(showHub, () => showAlbum(cat.id));
    root.querySelectorAll("[data-acat]").forEach((b) => (b.onclick = () => showAlbum(b.dataset.acat)));
    root.querySelectorAll("[data-card]").forEach((b) => (b.onclick = () => { playSfx("ok"); speak(b.dataset.card); }));
  };

  // ---------- 6.5 日常短语互动特训（听音辨义 + 真实情景应答 + 积木拼词跟读 + 点读图鉴） ----------
  const showPhrasesMenu = (activePackId = "routine") => {
    stopAudioAll();
    if (!PHRASE_PACKS.length) { showHub(); return; }
    const pack = PHRASE_PACKS.find((p) => p.id === activePackId) || PHRASE_PACKS[0];
    prefetchSpeech(pack.items.slice(0, 3).map((x) => x.en));

    root.innerHTML = `<div class="panel" style="border-color:var(--cyan)">
      ${header(`💬 日常短语互动特训（已点亮 ${phraseCount()}/${ALL_PHRASES.length}）`, showHub)}
      <p class="muted">每天在家和学校都能开口说的 ${ALL_PHRASES.length} 条地道短语！先选一个主题点读热身，或直接开始三种互动闯关：</p>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(155px,1fr));margin:10px 0">
        ${PHRASE_PACKS.map((p) => {
          const got = p.items.filter((it) => S.phrases[it.en]).length;
          const isCur = p.id === pack.id;
          return `<div class="card" style="--c:${p.color};${isCur ? `outline:2px solid ${p.color}` : ""}" data-sel-pack="${esc(p.id)}">
            <div class="row spread"><span style="font-size:28px">${esc(p.icon)}</span><span class="chip">${got}/${p.items.length}</span></div>
            <div class="t" style="font-size:16.5px;color:${p.color}">${esc(p.name)}</div>
            <div class="muted" style="font-size:12.5px">${esc(p.en)}</div>
            <button type="button" class="btn small orange block" style="margin-top:8px" data-go-pack="${esc(p.id)}">开始互动 ▶</button>
          </div>`;
        }).join("")}
      </div>
      <div class="row spread" style="margin-top:12px">
        <h3 style="margin:0;color:${pack.color}">${esc(pack.icon)} ${esc(pack.name)} · 点读预习卡（点击即可发音）</h3>
        <button type="button" class="btn small" data-go-mix>🎲 全主题综合随机闯关</button>
      </div>
      <div class="grid2" style="margin-top:10px">
        ${pack.items.map((it) => {
          const starsCnt = Math.min(3, S.phrases[it.en] || 0);
          return `<button type="button" class="card eq-tile" style="--c:${pack.color};padding:12px" data-say-ph="${esc(it.en)}">
            <div class="row spread">
              <span style="font-size:24px">${esc(it.e)} <b style="font-size:18px;color:var(--text)">${esc(it.en)}</b></span>
              <span class="stars" style="font-size:13px">${starsCnt ? "★".repeat(starsCnt) : "🔊"}</span>
            </div>
            <div style="color:${pack.color};font-weight:700;margin-top:3px">${esc(it.zh)}</div>
            <div class="muted" style="font-size:12.5px;margin-top:2px">情境：${esc(it.sit.replace(/[:：]$/, ""))}</div>
          </button>`;
        }).join("")}
      </div>
    </div>`;

    bindHeader(showHub, () => showPhrasesMenu(pack.id));
    root.querySelectorAll("[data-sel-pack]").forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target.closest("[data-go-pack]")) return;
        showPhrasesMenu(el.dataset.selPack);
      };
    });
    root.querySelectorAll("[data-go-pack]").forEach((b) => {
      b.onclick = (ev) => { ev.stopPropagation(); startPhrases(b.dataset.goPack, "mix"); };
    });
    root.querySelector("[data-go-mix]").onclick = () => startPhrases("ALL", "mix");
    root.querySelectorAll("[data-say-ph]").forEach((b) => {
      b.onclick = () => { playSfx("ok"); speak(b.dataset.sayPh); };
    });
  };

  const startPhrases = (packId = "ALL", drill = "mix") => {
    stopAudioAll();
    const pack = PHRASE_PACKS.find((p) => p.id === packId);
    const sourcePool = pack ? pack.items : ALL_PHRASES;
    if (!sourcePool.length) { showPhrasesMenu(); return; }
    const titleLabel = pack ? `${pack.icon} ${pack.name}` : "🎲 全主题日常短语";
    const color = pack ? pack.color : "var(--cyan)";

    // 优先抽取掌握次数少的短语，每轮 6 题
    const sorted = [...shuffle(sourcePool)].sort((a, b) => (S.phrases[a.en] || 0) - (S.phrases[b.en] || 0));
    const queue = sorted.slice(0, Math.min(6, sorted.length));
    let idx = 0;
    let score = 0;

    const nextStep = (ok, phraseEn) => {
      if (ok) {
        score++;
        S.phrases[phraseEn] = (S.phrases[phraseEn] || 0) + 1;
        persist(S);
      }
      idx++;
      showQ();
    };

    const showQ = () => {
      if (disposed) return;
      stopAudioAll();
      if (idx >= queue.length) {
        const d = daily();
        d.phrases = (d.phrases || 0) + 1;
        persist(S);
        playSfx("win");
        speak("Awesome! You mastered daily phrases!");
        syncEnergy("phrases", 9, `日常短语 ${pack ? pack.name : "综合特训"}`);
        root.innerHTML = `<div class="panel" style="border-color:var(--good);text-align:center">
          ${header("🏆 日常短语特训完成！", () => showPhrasesMenu(pack ? pack.id : "routine"))}
          <div style="font-size:58px">💬🌟</div>
          <h3>本轮答对 ${score} / ${queue.length} 题 · 已累计掌握 ${phraseCount()} / ${ALL_PHRASES.length} 条日常短语！</h3>
          <div class="row" style="justify-content:center;margin-top:12px">
            <button type="button" class="btn orange" data-again>🔄 再练一轮</button>
            <button type="button" class="btn ghost" data-menu>📚 换其他主题</button>
          </div>
        </div>`;
        bindHeader(() => showPhrasesMenu(pack ? pack.id : "routine"), () => showPhrasesMenu(pack ? pack.id : "routine"));
        root.querySelector("[data-again]").onclick = () => startPhrases(packId, drill);
        root.querySelector("[data-menu]").onclick = () => showPhrasesMenu(pack ? pack.id : "routine");
        return;
      }

      const item = queue[idx];
      const nextItem = queue[idx + 1];
      prefetchSpeech([item.en, nextItem?.en].filter(Boolean));
      const others = shuffle(ALL_PHRASES.filter((x) => x.en !== item.en)).slice(0, 3);
      const qType = drill === "mix" ? ["listen", "situation", "build"][idx % 3] : drill;

      const drillBar = `<div class="chips-wrap" style="margin-bottom:8px">
        ${[
          ["mix", "🎯 三合一闯关"],
          ["listen", "👂 专练听音辨义"],
          ["situation", "🎭 专练情景应答"],
          ["build", "🧩 专练拼词+跟读"],
        ].map(([k, lb]) => `<button type="button" class="chip-btn" data-drill="${k}" style="${drill === k ? `border-color:${color};color:${color}` : ""}">${lb}</button>`).join("")}
        <span class="chip">进度 ${idx + 1} / ${queue.length}</span>
      </div>`;

      // -------- 玩法 A：听音选中文与情景图标 --------
      if (qType === "listen") {
        const opts = shuffle([item, ...others]);
        let locked = false;
        root.innerHTML = `<div class="panel" style="border-color:${color}">
          ${header(`💬 ${titleLabel}`, () => showPhrasesMenu(pack ? pack.id : "routine"))}
          ${drillBar}
          <div class="learn-card" style="min-height:150px">
            <p class="muted">👂 仔细听英语短语，选出它对应的意思！</p>
            <div class="row" style="justify-content:center">
              <button type="button" class="speak" data-say title="再听一遍">🔊</button>
              <button type="button" class="chip-btn" data-ph-text>📖 看文字练习</button>
            </div>
            <div class="q hidden" data-ph-word style="margin-top:6px">“${esc(item.en)}”</div>
            ${S.zh ? `<div class="muted" style="font-size:13px;margin-top:6px">提示图标：${esc(item.e)}</div>` : ""}
          </div>
          <div class="opts">
            ${opts.map((o, k) => `<button type="button" class="opt" data-k="${k}">${esc(o.e)} ${esc(o.zh)}</button>`).join("")}
          </div>
          <div class="fb"></div>
        </div>`;
        bindHeader(() => showPhrasesMenu(pack ? pack.id : "routine"), showQ);
        root.querySelectorAll("[data-drill]").forEach((b) => (b.onclick = () => startPhrases(packId, b.dataset.drill)));
        const phWord = root.querySelector("[data-ph-word]");
        const phTextBtn = root.querySelector("[data-ph-text]");
        if (phTextBtn && phWord) phTextBtn.onclick = () => { phWord.classList.remove("hidden"); phTextBtn.classList.add("hidden"); };
        root.querySelector("[data-say]").onclick = () => speak(item.en);
        void speakAsync(item.en).then((r) => {
          if (!r.ok && r.code !== "superseded" && phWord && !disposed) phWord.classList.remove("hidden");
        });

        root.querySelectorAll(".opt").forEach((b) => {
          b.onclick = () => {
            if (locked) return;
            locked = true;
            const picked = opts[+b.dataset.k];
            const ok = picked.en === item.en;
            playSfx(ok ? "ok" : "bad");
            b.classList.add(ok ? "right" : "wrong");
            if (!ok) opts.forEach((o, j) => { if (o.en === item.en) root.querySelectorAll(".opt")[j].classList.add("right"); });
            speak(item.en);
            root.querySelector(".fb").innerHTML = `
              <div class="feedback ${ok ? "" : "bad"}">${ok ? "✅ 听得真准！" : "💡 记住这句："} <b>${esc(item.en)}</b> = ${esc(item.zh)}</div>
              <button type="button" class="btn block" data-next>下一题 ▶</button>`;
            root.querySelector("[data-next]").onclick = () => nextStep(ok, item.en);
          };
        });
        return;
      }

      // -------- 玩法 B：真实生活情境应答 --------
      if (qType === "situation") {
        const opts = shuffle([item, ...others]);
        let locked = false;
        root.innerHTML = `<div class="panel" style="border-color:${color}">
          ${header(`💬 ${titleLabel}`, () => showPhrasesMenu(pack ? pack.id : "routine"))}
          ${drillBar}
          <div class="learn-card" style="min-height:150px">
            <div class="emoji" style="font-size:50px">${esc(item.e)}</div>
            <p style="font-size:19px">${esc(item.sit)}</p>
            <div><button type="button" class="speak" data-read-sit title="朗读情境">🔊</button></div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${opts.map((o, k) => `<div class="eq-ropt" data-row="${k}">
              <button type="button" class="hud-btn" data-hear="${k}" title="试听发音">🔊</button>
              <button type="button" class="eq-rpick" data-pick="${k}">
                <div style="font-weight:700;font-size:18px">${esc(o.en)}</div>
                ${S.zh ? `<div class="muted">${esc(o.zh)}</div>` : ""}
              </button>
            </div>`).join("")}
          </div>
          <div class="fb"></div>
        </div>`;
        bindHeader(() => showPhrasesMenu(pack ? pack.id : "routine"), showQ);
        root.querySelectorAll("[data-drill]").forEach((b) => (b.onclick = () => startPhrases(packId, b.dataset.drill)));
        root.querySelector("[data-read-sit]").onclick = () => speak(item.sit);
        root.querySelectorAll("[data-hear]").forEach((b) => (b.onclick = () => speak(opts[+b.dataset.hear].en)));

        root.querySelectorAll("[data-pick]").forEach((b) => {
          b.onclick = () => {
            if (locked) return;
            locked = true;
            const k = +b.dataset.pick;
            const picked = opts[k];
            const ok = picked.en === item.en;
            playSfx(ok ? "ok" : "bad");
            root.querySelector(`[data-row="${k}"]`)?.classList.add(ok ? "right" : "wrong");
            if (!ok) {
              opts.forEach((o, j) => { if (o.en === item.en) root.querySelector(`[data-row="${j}"]`)?.classList.add("right"); });
            }
            speak(item.en);
            root.querySelector(".fb").innerHTML = `
              <div class="feedback ${ok ? "" : "bad"}">${ok ? "🎭 情境对答满分！" : "💡 这时最地道的是："} <b>${esc(item.en)}</b>（${esc(item.zh)}）</div>
              <button type="button" class="btn block" data-next>下一题 ▶</button>`;
            root.querySelector("[data-next]").onclick = () => nextStep(ok, item.en);
          };
        });
        return;
      }

      // -------- 玩法 C：短语单词积木拼装 + 开口跟读 --------
      const words = item.en.split(/\s+/);
      const extraWords = others.flatMap((o) => o.en.split(/\s+/)).filter((w) => !words.includes(w));
      const tileList = shuffle([
        ...words.map((w, i) => ({ w, idx: i, real: true })),
        ...(extraWords.length ? [{ w: extraWords[0], idx: -1, real: false }] : []),
      ]);
      let step = 0;
      let mistakes = 0;

      root.innerHTML = `<div class="panel" style="border-color:${color}">
        ${header(`💬 ${titleLabel}`, () => showPhrasesMenu(pack ? pack.id : "routine"))}
        ${drillBar}
        <div class="learn-card" style="min-height:130px">
          <div style="font-size:46px">${esc(item.e)}</div>
          <div class="t" style="font-size:21px">${esc(item.zh)}</div>
          <div class="muted">${esc(item.sit)}</div>
          <div style="margin-top:6px"><button type="button" class="speak" data-say title="听示范发音">🔊</button></div>
        </div>
        <div class="slots" style="justify-content:center">
          ${words.map((_, i) => `<div class="slot" data-pslot="${i}">第 ${i + 1} 词</div>`).join("")}
        </div>
        <div class="chips-wrap" style="justify-content:center" data-ptiles>
          ${tileList.map((t, k) => `<button type="button" class="btn small ghost" data-pt="${k}" style="text-transform:none;font-size:18px">${esc(t.w)}</button>`).join("")}
        </div>
        <div data-pmic></div>
      </div>`;

      bindHeader(() => showPhrasesMenu(pack ? pack.id : "routine"), showQ);
      root.querySelectorAll("[data-drill]").forEach((b) => (b.onclick = () => startPhrases(packId, b.dataset.drill)));
      root.querySelector("[data-say]").onclick = () => speak(item.en);
      speak(item.en);

      root.querySelectorAll("[data-pt]").forEach((btn) => {
        btn.onclick = () => {
          if (step >= words.length) return;
          const tile = tileList[+btn.dataset.pt];
          if (tile.w.toLowerCase() === words[step].toLowerCase()) {
            playSfx("ok");
            speak(words[step].replace(/[!?,]/g, ""));
            const sl = root.querySelector(`[data-pslot="${step}"]`);
            if (sl) { sl.textContent = words[step]; sl.classList.add("fill"); }
            btn.disabled = true;
            btn.style.opacity = "0.28";
            step++;
            if (step === words.length) {
              after(() => speak(item.en), 280);
              const tilesWrap = root.querySelector("[data-ptiles]");
              if (tilesWrap) tilesWrap.innerHTML = "";
              renderMicBox(root.querySelector("[data-pmic]"), item.en, () => nextStep(mistakes <= 1, item.en), "下一题 ▶");
            }
          } else {
            mistakes++;
            playSfx("bad");
            btn.classList.remove("wrong");
            void btn.offsetWidth;
            btn.classList.add("wrong");
          }
        };
      });
    };

    showQ();
  };

  const openMode = (mode) => {
    if (mode === "battle") {
      if (initialCat && CATS.some((c) => c.id === initialCat)) startBattle(initialCat);
      else showBattleMenu();
    } else if (mode === "phrases") {
      showPhrasesMenu(initialPack || "routine");
    } else if (mode === "chase") {
      startChase();
    } else if (mode === "talk") {
      if (initialWorld) {
        const w = WORLDS.find((x) => x.id === initialWorld);
        const sIdx = w && initialScene ? w.scenes.findIndex((sc) => sc.id === initialScene) : -1;
        if (w && sIdx >= 0) startTalk(w, sIdx);
        else if (w) showScenes(w.id);
        else showWorlds();
      } else {
        showWorlds();
      }
    } else if (mode === "speak") {
      startSpeak(initialCat || "");
    } else if (mode === "album") {
      showAlbum(initialCat || (CATS[0]?.id ?? ""));
    } else {
      showHub();
    }
  };

  openMode(initialMode);
  return cleanup;
}
