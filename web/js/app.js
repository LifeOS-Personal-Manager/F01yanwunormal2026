// 云学堂特攻队 · 前端主程序：路由、各页面、使用时长守护。

import { api, ApiError } from "./api.js?v=20261211g";
import { mechaSVG } from "./mecha.js?v=20261211g";
import { speak, stopSpeak, canSpeak, setSpeechErrorHandler, prefetchSpeech } from "./speech.js?v=20261211g";
import { runPractice, runBattle, esc } from "./games.js?v=20261211g";
import { playSfx, sfxEnabled, toggleSfx } from "./sfx.js?v=20261211g";
import { mountEnglishQuest } from "./english_quest.js?v=20261211g";
import { mountMathGym } from "./math_gym.js?v=20261211g";
import {
  renderLessonVisual,
  bindVisualInteractions,
  renderStarRouteMap,
  renderAchievementBadges,
  renderParentRadarSVG,
} from "./visuals.js?v=20261211g";

const $app = document.getElementById("app");
const $overlay = document.getElementById("overlay");
const $toast = document.getElementById("toast");
const S = {
  role: null,
  profile: null,
  status: null,
  screen: null,
  cleanup: null,
  restActive: false,
  locked: false,
  restTimer: null,
  mapMode: "route",
  cache: { home: null, sectors: {}, lessons: {}, eq: null, hangar: null, offline: null },
};

function invalidateProgressCache() {
  S.cache.home = null;
  S.cache.sectors = {};
  S.cache.hangar = null;
  S.cache.offline = null;
}

function prefetchLesson(id) {
  if (!id || S.cache.lessons[id]) return;
  setTimeout(() => {
    if (S.cache.lessons[id] || !S.role) return;
    api(`/api/lessons/${id}`).then((L) => { S.cache.lessons[id] = L; }).catch(() => {});
  }, 100);
}
const SECTOR_EMOJI = { general: "🛰️", exp: "🛡️", pro: "⚡", quality: "🌈" };
const GAME_NAME = { choice: "选择对战", listen: "听音雷达", match: "翻牌配对", sort: "组装线", speed: "速算防线", scenario: "场景模拟" };
const MECHA_PRESETS = [
  ["#38e1ff", "量子蓝"],
  ["#c9d6e8", "机甲银"],
  ["#ff5a4e", "烈焰红"],
  ["#38d97a", "守护绿"],
  ["#ffc83d", "星耀金"],
  ["#a86bff", "星云紫"],
];

// ---------- 工具 ----------
function toast(msg, ms = 2200) {
  $toast.textContent = msg;
  $toast.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.add("hidden"), ms);
}
setSpeechErrorHandler((msg) => toast(msg, 3000));
const stars = (n) => "★".repeat(n) + "☆".repeat(3 - n);
const go = (hash) => { location.hash = hash; };

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "早上好";
  if (h < 18) return "下午好";
  return "晚上好";
}

function hud() {
  const p = S.profile || {}, st = S.status || {};
  const need = st.next_level_parts;
  const pct = need ? Math.min(100, ((st.parts - (st.level - 1) * 4) / 4) * 100) : 100;
  const streak = st.streak_days ? ` · 🔥 连学 ${st.streak_days} 天` : "";
  return `<div class="hud">
    <div class="avatar">${mechaSVG({ color: p.color, level: st.level || 1 })}</div>
    <div class="grow">
      <div class="row spread"><span class="name">${esc(p.nickname)} <span class="muted">${esc(p.en_name || "")}</span></span>
        <span class="energy">⚡ ${st.energy ?? 0}</span></div>
      <div class="lv">LV.${st.level || 1} · ${esc(st.form || "")}${streak}${S.role === "parent" ? " · 家长模式" : ""}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>
    <div class="actions">
      <button class="hud-btn" data-sfx title="切换音效" aria-label="切换音效">${sfxEnabled() ? "🔊" : "🔇"}</button>
      <button class="hud-btn" data-switch title="切换账号">切换</button>
    </div></div>`;
}

function nav(active) {
  const items = [
    ["#/", "🏠", "基地"],
    ["#/review", "🔁", "复习舱"],
    ["#/coach", "🤖", "教官"],
    ["#/hangar", "🛡️", "机库"],
    ["#/offline", "🏃", "线下"],
  ];
  if (S.role === "parent") items.push(["#/parent", "🧭", "指挥"]);
  return `<nav class="nav">${items.map(([h, e, t]) => `<a href="${h}" class="${active === h ? "on" : ""}"><b>${e}</b>${t}</a>`).join("")}</nav>`;
}

function render(html, active) {
  if (S.cleanup) { S.cleanup(); S.cleanup = null; }
  stopSpeak();
  $app.innerHTML = (S.role ? hud() : "") + `<div class="view-enter">${html}</div>` + (S.role && active !== null ? nav(active) : "");
  const sfxBtn = $app.querySelector("[data-sfx]");
  if (sfxBtn) {
    sfxBtn.onclick = () => {
      const on = toggleSfx();
      sfxBtn.textContent = on ? "🔊" : "🔇";
      toast(on ? "音效已开启" : "音效已关闭", 1400);
    };
  }
  const swBtn = $app.querySelector("[data-switch]");
  if (swBtn) {
    swBtn.onclick = async () => {
      try { await api("/api/logout", {}); } catch { /* 忽略网络错误直接切回登录 */ }
      clearOverlay();
      invalidateProgressCache();
      S.role = null;
      go("#/login");
    };
  }
  window.scrollTo(0, 0);
}

function clearOverlay() {
  if (S.restTimer) { clearInterval(S.restTimer); S.restTimer = null; }
  S.restActive = false;
  S.locked = false;
  $overlay.classList.add("hidden");
  $overlay.innerHTML = "";
}

function errorView(e) {
  if (e instanceof ApiError && e.status === 401) { clearOverlay(); S.role = null; go("#/login"); return; }
  if (e instanceof ApiError && e.status === 423) { lockScreen(e.message); return; }
  render(`<div class="panel"><h2>出了点小问题</h2><p>${esc(e.message)}</p><a class="btn" href="#/">返回基地</a></div>`, "#/");
}

// ---------- 使用时长守护 ----------
let restStart = Date.now();
function lockScreen(reason) {
  if (S.restTimer) { clearInterval(S.restTimer); S.restTimer = null; }
  S.restActive = false;
  S.locked = true;
  $overlay.innerHTML = `<div class="panel"><div class="title-hero" style="margin:0">${mechaSVG({ color: S.profile?.color, level: S.status?.level || 1 })}</div>
    <h2>机甲休眠中 💤</h2><p>${esc(reason)}</p>
    <p class="muted">可以去完成一个线下任务，或者请爸爸妈妈在指挥中心加时。</p>
    <button class="btn ghost" data-logout>切换账号</button></div>`;
  $overlay.classList.remove("hidden");
  $overlay.querySelector("[data-logout]").onclick = async () => {
    try { await api("/api/logout", {}); } catch { /* 忽略 */ }
    clearOverlay();
    S.role = null;
    go("#/login");
  };
}
function restBreak(minutes) {
  if (S.restActive) return;
  S.restActive = true;
  let left = 120;
  $overlay.innerHTML = `<div class="panel"><h2>护眼休息时间 👀</h2>
    <p>已经连续学习 ${minutes} 分钟啦！站起来动一动，看看窗外远处的东西。</p>
    <div class="timer" style="font-size:48px">${left}</div><p class="muted">倒计时结束后可以继续</p></div>`;
  $overlay.classList.remove("hidden");
  S.restTimer = setInterval(() => {
    left--;
    const el = $overlay.querySelector(".timer");
    if (el) el.textContent = left;
    if (left <= 0) {
      clearInterval(S.restTimer);
      S.restTimer = null;
      S.restActive = false;
      $overlay.classList.add("hidden");
      restStart = Date.now();
    }
  }, 1000);
}
setInterval(async () => {
  if (S.role !== "child" || document.hidden || S.restActive || S.locked) return;
  try {
    const chk = await api("/api/heartbeat", { seconds: 30 });
    S.screen = chk;
    if (!chk.allowed) lockScreen(chk.reason);
    else if (Date.now() - restStart > chk.rest_every_min * 60000) restBreak(chk.rest_every_min);
  } catch { /* 网络抖动忽略 */ }
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - restStart > 10 * 60000 && !S.restActive && !S.locked) restStart = Date.now();
});

// ---------- 登录 ----------
function loginView() {
  clearOverlay();
  S.role = null;
  render(`<div class="title-hero">${mechaSVG({ color: "#38e1ff", level: 5, cls: "glow" })}
    <h1>云学堂特攻队</h1><p class="muted">驾驶员，请输入出动口令</p></div>
    <div class="panel" style="max-width:420px;margin:0 auto">
      <div class="pindots">${"<i></i>".repeat(4)}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "⌫", 0, "✔"].map((k) => `<button type="button" data-k="${k}">${k}</button>`).join("")}</div>
      <p class="muted" style="text-align:center" data-msg></p>
      <details><summary class="muted">家长入口</summary>
        <form data-pform>
          <label>家长密码</label><input type="password" data-pw autocomplete="current-password">
          <button class="btn orange block" type="submit" style="margin-top:10px">进入指挥中心</button>
        </form></details>
    </div>`, null);
  let pin = "", busy = false;
  const dots = $app.querySelectorAll(".pindots i");
  const msg = $app.querySelector("[data-msg]");
  const pwInput = $app.querySelector("[data-pw]");
  const paint = () => dots.forEach((d, i) => d.classList.toggle("on", i < pin.length));
  const submit = async (role, secret) => {
    if (busy || !secret) return;
    busy = true;
    msg.textContent = "正在验证…";
    try {
      await api("/api/login", { role, secret });
      playSfx("ok");
      await boot(role === "parent" ? "#/parent" : "#/");
    } catch (e) {
      playSfx("bad");
      msg.textContent = e.message;
      pin = "";
      paint();
    } finally {
      busy = false;
    }
  };
  const press = (k) => {
    if (busy) return;
    if (k === "⌫") pin = pin.slice(0, -1);
    else if (k === "✔") { if (pin.length === 4) submit("child", pin); }
    else if (/^\d$/.test(k) && pin.length < 4) pin += k;
    paint();
    if (pin.length === 4 && k !== "✔") submit("child", pin);
  };
  $app.querySelectorAll(".pinpad button").forEach((b) => (b.onclick = () => press(b.dataset.k)));
  $app.querySelector("[data-pform]").onsubmit = (ev) => { ev.preventDefault(); submit("parent", pwInput.value); };
  const onKey = (ev) => {
    if (document.activeElement === pwInput) return;
    if (/^\d$/.test(ev.key)) press(ev.key);
    else if (ev.key === "Backspace") press("⌫");
    else if (ev.key === "Enter") press("✔");
  };
  document.addEventListener("keydown", onKey);
  S.cleanup = () => document.removeEventListener("keydown", onKey);
}

// ---------- 一站式极速预热 ----------
async function loadBootstrap() {
  const b = await api("/api/bootstrap");
  S.cache.home = b.home;
  if (b.sectors_map && Object.keys(b.sectors_map).length) {
    S.cache.sectors = b.sectors_map;
  }
  const d = b.home;
  Object.assign(S, { profile: d.profile, status: d.status, screen: d.screen, role: d.role });
  const firstLesson = d.today?.lessons?.find((l) => !l.done) || d.today?.lessons?.[0];
  if (firstLesson) prefetchLesson(firstLesson.id);
  return d;
}

// ---------- 基地首页（星际座舱英雄舞台 + 星球基地） ----------
function paintHome(d) {
  Object.assign(S, { profile: d.profile, status: d.status, screen: d.screen, role: d.role });
  const t = d.today;
  const offline = t.offline;
  const nextL = t.lessons.find((l) => !l.done) || t.lessons[0];
  const totalDone = d.sectors.reduce((a, s) => a + s.done, 0);
  const totalAll = d.sectors.reduce((a, s) => a + s.total, 0);
  const totalStars = d.sectors.reduce((a, s) => a + (s.stars ?? 0), 0);
  const leftMin = Math.max(0, d.screen.limit_min - d.screen.used_min);

  const primaryCta = nextL
    ? `<a class="btn orange" href="#/lesson/${nextL.id}">🚀 立即出动：${esc(nextL.title)}</a>`
    : (t.review_due
      ? `<a class="btn orange" href="#/review">🔁 前往复习舱（${t.review_due} 题）</a>`
      : `<a class="btn orange" href="#/sector/pro">🗺️ 自由探索星际航线</a>`);

  const lessonCards = t.lessons.map((l) => `<a class="card ${l.done ? "done" : ""}" style="--c:var(--${l.sector})" href="#/lesson/${l.id}">
      <div class="row spread"><span class="chip">${esc(l.subject)}</span><span class="muted">${l.done ? "已完成" : "今日推荐"}</span></div>
      <div class="t" style="margin-top:6px">${SECTOR_EMOJI[l.sector]} ${esc(l.title)}</div></a>`).join("");

  render(`
    <div class="panel cockpit-hero">
      <div class="mecha-stage" data-tap-mecha title="点击机甲互动">
        ${mechaSVG({ color: d.profile.color, level: d.status.level })}
        <div class="holo-ring"></div>
        <div class="mecha-tap-hint">👆 点我语音报到</div>
      </div>
      <div>
        <div class="mission-headline">${greeting()}，${esc(d.profile.nickname)}驾驶员！</div>
        <div class="muted">${d.profile.goal ? `🎯 阶段目标：${esc(d.profile.goal)}` : `当前形态：LV.${d.status.level} ${esc(d.status.form)} · 点击下方任一星球基地即可闯关`}</div>
        <div class="mission-kpis">
          <span class="kpi-pill">通关 <b>${totalDone}/${totalAll}</b></span>
          <span class="kpi-pill">星章 <b>★ ${totalStars}</b></span>
          <span class="kpi-pill">今日护眼余量 <b>${leftMin}</b> 分钟</span>
        </div>
        <div class="row">${primaryCta}<a class="btn ghost small" href="#/math-gym">🧠 思维特训营</a><a class="btn ghost small" href="#/hangar">🛡️ 机库勋章</a></div>
      </div>
    </div>
    <div class="panel">
      <div class="row spread"><h2>今日出动任务单</h2><span class="chip">已学 ${d.screen.used_min} / ${d.screen.limit_min} 分钟</span></div>
      <div class="grid">
        ${lessonCards || `<div class="card"><div class="big">🏅</div><div class="t">今日新课全部拿下！</div><div class="muted">去复习舱或英语大冒险逛逛吧</div></div>`}
        <a class="card" style="--c:var(--orange)" href="#/review"><div class="row spread"><span class="chip">间隔记忆</span><span>🔁</span></div>
          <div class="t" style="margin-top:6px">复习舱</div>
          <div class="muted">${t.review_due ? `${t.review_due} 道错题病毒待清理` : "今日错题已清零，保持超棒状态"}</div></a>
        ${offline ? `<a class="card ${offline.status === "approved" ? "done" : ""}" style="--c:var(--good)" href="#/offline"><div class="row spread"><span class="chip">⚡ +${offline.energy}</span><span>${esc(offline.emoji)}</span></div>
          <div class="t" style="margin-top:6px">${esc(offline.title)}</div><div class="muted">线下活力任务${offline.status === "pending" ? " · 等家长确认" : ""}</div></a>` : ""}
      </div>
    </div>
    <div class="panel"><h2>四大星球成长基地</h2><div class="grid2">
      ${d.sectors.map((s) => {
        const pct = Math.round((s.done / Math.max(1, s.total)) * 100);
        return `<a class="card planet-card" style="--c:${s.color}" href="#/sector/${s.key}">
          <div class="planet-orb">${mechaSVG({ variant: s.key, color: s.color })}</div>
          <div style="flex:1;min-width:0">
            <div class="row spread"><div class="t" style="margin:0">${esc(s.name)}</div><span class="stars" style="font-size:13px">★ ${s.stars ?? 0}</span></div>
            <div class="muted">${esc(s.mecha)} · 已通 ${s.done}/${s.total} 关（${pct}%）</div>
            ${s.desc ? `<div class="muted" style="font-size:12.5px;margin-top:2px">${esc(s.desc)}</div>` : ""}
            <div class="bar" style="margin-top:7px"><i style="width:${pct}%"></i></div>
          </div></a>`;
      }).join("")}
    </div></div>`, "#/");

  const stage = $app.querySelector("[data-tap-mecha]");
  if (stage) {
    const lines = [
      `${d.profile.nickname}驾驶员你好！机甲能量充沛，随时准备出动！`,
      `当前是${d.status.form}，集齐零件就能进化下一形态哦！`,
      "遇到听不清的题目，点一下蓝色小喇叭就能听标准朗读啦！",
    ];
    let idx = 0;
    stage.onclick = () => {
      playSfx("ok");
      speak(lines[idx++ % lines.length]);
    };
  }
  if (S.role === "child" && !d.screen.allowed) lockScreen(d.screen.reason);
}

async function homeView() {
  if (S.cache.home) {
    paintHome(S.cache.home);
    loadBootstrap().catch(() => {});
    return;
  }
  const d = await loadBootstrap();
  paintHome(d);
}

// ---------- 板块地图（星际闯关航线图 + 紧凑网格双视图秒切） ----------
async function sectorView(key, initSub = "ALL") {
  let d = S.cache.sectors[key];
  if (!d) {
    d = await api(`/api/sectors/${key}`);
    S.cache.sectors[key] = d;
  }
  const s = d.sector;
  const isParent = S.role === "parent";
  const subjects = d.subjects && d.subjects.length ? d.subjects : [...new Set(d.lessons.map((l) => l.subject))];
  let activeSubj = subjects.includes(initSub) ? initSub : "ALL";

  // 静默预加载当前板块第一个待闯关卡，做到点击关卡 0ms 秒进
  const nextOpen = d.lessons.find((l) => l.unlocked && l.stars === 0) || d.lessons[0];
  if (nextOpen) prefetchLesson(nextOpen.id);

  const cardHtml = (l, idx) => (l.unlocked || isParent)
    ? `<a class="card" style="--c:${s.color}" href="#/lesson/${l.id}"><div class="row spread"><span class="chip">第 ${idx + 1} 关</span><span class="stars">${stars(l.stars)}</span></div>
        <div class="t">${esc(l.title)}</div><div class="muted">${esc(l.subject)} · ${GAME_NAME[l.game] || ""}</div><p class="muted">${esc(l.intro)}</p></a>`
    : `<div class="card locked"><div class="row spread"><span class="chip">第 ${idx + 1} 关</span><span>🔒</span></div><div class="t">${esc(l.title)}</div><div class="muted">完成本学科上一关解锁</div></div>`;

  const paint = () => {
    const groups = activeSubj === "ALL" ? subjects : [activeSubj];
    const englishQuestCard = `
      <div class="panel" style="border-color:var(--gold);margin:8px 0 12px">
        <div class="row spread">
          <div><h3 style="margin:0;color:var(--gold)">🃏 安迪英语卡牌大冒险 & 日常短语特训</h3>
            <p class="muted" style="margin:4px 0 0">6 大主题 48 条日常短语互动 · 9 大词组 111 个单词卡对战 · 36 句拼句追逐 · 38 场情景对话</p></div>
          <a class="btn orange small" href="#/english-quest">开始冒险 ▶</a>
        </div>
        <div class="chips-wrap" style="margin-top:8px">
          <a class="chip-btn" href="#/english-quest/phrases" style="text-decoration:none;border-color:var(--cyan);color:var(--cyan)">💬 日常短语互动(48句)</a>
          <a class="chip-btn" href="#/english-quest/battle" style="text-decoration:none">⚔️ 单词卡牌对战</a>
          <a class="chip-btn" href="#/english-quest/chase" style="text-decoration:none">🐭🧀 奶酪大追逐</a>
          <a class="chip-btn" href="#/english-quest/talk" style="text-decoration:none">🌍🎭 情景世界(38场景)</a>
          <a class="chip-btn" href="#/english-quest/speak" style="text-decoration:none">🎤 跟我说</a>
          <a class="chip-btn" href="#/english-quest/album" style="text-decoration:none">📒 111张词卡册</a>
        </div>
      </div>`;
    const mathGymCard = `
      <div class="panel" style="border-color:var(--cyan);margin:8px 0 12px">
        <div class="row spread">
          <div><h3 style="margin:0;color:var(--cyan)">🧠 言午数学思维特训营（6 大真互动益智舱）</h3>
            <p class="muted" style="margin:4px 0 0">舒尔特专注方格 · 七巧板拼图 · 数感配对翻牌 · 星际数字迷宫 · 找规律侦探 · 能量汉诺塔</p></div>
          <a class="btn orange small" href="#/math-gym">进入特训 ▶</a>
        </div>
        <div class="chips-wrap" style="margin-top:8px">
          <a class="chip-btn" href="#/math-gym/schulte" style="text-decoration:none">🔢 舒尔特方格</a>
          <a class="chip-btn" href="#/math-gym/tangram" style="text-decoration:none">📐 七巧板工坊</a>
          <a class="chip-btn" href="#/math-gym/match" style="text-decoration:none">🃏 算式配对翻牌</a>
          <a class="chip-btn" href="#/math-gym/maze" style="text-decoration:none">🧭 星际数字迷宫</a>
          <a class="chip-btn" href="#/math-gym/pattern" style="text-decoration:none">🔍 找规律侦探</a>
          <a class="chip-btn" href="#/math-gym/hanoi" style="text-decoration:none">🗼 能量汉诺塔</a>
        </div>
      </div>`;
    const body = groups.map((sub) => {
      const list = d.lessons.filter((l) => l.subject === sub);
      const doneCnt = list.filter((l) => l.stars > 0).length;
      const extraTag = sub === "英语启蒙" ? " + 卡牌大冒险" : sub === "数学" ? " + 思维特训营" : "";
      const stageListHtml = S.mapMode === "route"
        ? renderStarRouteMap(list, s.color, isParent, GAME_NAME)
        : `<div class="grid">${list.map((l, i) => cardHtml(l, i)).join("")}</div>`;
      return `<div class="panel" style="border-color:${s.color}">
        <div class="row spread">
          <h3 style="margin:0;color:${s.color}">${esc(sub)} · 已通 ${doneCnt}/${list.length} 关${extraTag}</h3>
          <span class="chip">★ ${list.reduce((a, x) => a + x.stars, 0)} / ${list.length * 3}</span>
        </div>
        ${key === "pro" && sub === "数学" ? mathGymCard : ""}
        ${key === "pro" && sub === "英语启蒙" ? englishQuestCard : ""}
        ${stageListHtml}
      </div>`;
    }).join("");

    render(`<div class="panel" style="border-color:${s.color}">
        <div class="row spread">
          <div class="row">
            <div class="planet-orb" style="--c:${s.color};width:72px;height:72px">${mechaSVG({ variant: key, color: s.color })}</div>
            <div><h2 style="color:${s.color};margin:0">${esc(s.name)}</h2>
              <div class="muted">${esc(s.mecha)} 带队${s.desc ? ` · ${esc(s.desc)}` : ""}</div>
              <div class="muted" style="font-size:12.5px">${isParent ? "家长预览模式：全关卡直通不记分" : "各学科首关同步开启，点脉冲节点即可出动"}</div>
            </div>
          </div>
          <div class="row">
            <button type="button" class="chip-btn" data-toggle-map>${S.mapMode === "route" ? "📋 切换紧凑目录" : "🗺️ 切换星际航线"}</button>
            <a class="btn small ghost" href="#/">◀ 返回座舱</a>
          </div>
        </div>
        ${subjects.length > 1 ? `<div class="chips-wrap" style="margin-top:10px">
          <button type="button" class="chip-btn" data-sub="ALL" style="${activeSubj === "ALL" ? `border-color:${s.color};color:${s.color}` : ""}">全部学科（${d.lessons.length}）</button>
          ${subjects.map((sub) => `<button type="button" class="chip-btn" data-sub="${esc(sub)}" style="${activeSubj === sub ? `border-color:${s.color};color:${s.color}` : ""}">${esc(sub)}</button>`).join("")}
        </div>` : ""}</div>
      ${body}`, "#/");
    $app.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { activeSubj = b.dataset.sub; paint(); }));
    const modeBtn = $app.querySelector("[data-toggle-map]");
    if (modeBtn) modeBtn.onclick = () => { S.mapMode = S.mapMode === "route" ? "grid" : "route"; paint(); };
  };
  paint();
}

// ---------- 课程：学（含可视化互动教具） → 练 → 战 → 得 ----------
async function lessonView(id) {
  let L = S.cache.lessons[id];
  if (!L) {
    L = await api(`/api/lessons/${id}`);
    S.cache.lessons[id] = L;
  }
  const isParent = S.role === "parent";
  const color = `var(--${L.sector})`;
  const results = [];
  const tabs = (on) => `<div class="stage-tabs">${["学·精讲", "练·互动", "战·Boss", "得·勋章"].map((t, i) => {
    const cls = i === on ? "on" : i < on ? "ok" : "";
    const label = `${["📘", "🎮", "⚔️", "🏆"][i]} ${t}`;
    return isParent && i < 3 ? `<button type="button" class="${cls}" data-jump="${i}">${label}</button>` : `<span class="${cls}">${label}</span>`;
  }).join("")}</div>`;
  const frame = (on, inner) => {
    render(`<div class="panel" style="border-color:${color}">
      <div class="row spread"><h2 style="color:${color};margin:0">${esc(L.title)}</h2><a class="btn small ghost" href="${isParent ? "#/parent" : `#/sector/${L.sector}`}">退出</a></div>
      ${isParent ? `<div class="preview-bar">🧭 家长预览模式：可点击上方「学 / 练 / 战」自由跳转，答题结果不会写入孩子记录。</div>` : ""}
      ${tabs(on)}<div data-stage>${inner}</div></div>`, null);
    if (isParent) {
      $app.querySelectorAll("[data-jump]").forEach((b) => (b.onclick = () => {
        const idx = +b.dataset.jump;
        if (idx === 0) learn(0);
        else if (idx === 1) practice();
        else if (idx === 2) battleIntro();
      }));
    }
  };

  const cardSpeechText = (card) => (card ? (card.speak || `${card.title}。${card.text}`) : "");

  const learn = (k = 0) => {
    const c = L.learn[k];
    const visualHtml = renderLessonVisual(L, k);
    prefetchSpeech([cardSpeechText(c), cardSpeechText(L.learn[k + 1])].filter(Boolean));
    frame(0, `<div class="learn-card"><div class="emoji pop">${esc(c.emoji)}</div><div class="t">${esc(c.title)}</div>
        <p>${esc(c.text)}</p>
        ${visualHtml}
        <div style="margin-top:6px"><button class="speak" data-say title="朗读本页" aria-label="朗读本页">🔊</button></div></div>
      ${k === 0 && L.video ? videoBlock(L.video) : ""}
      <div class="row spread"><button class="btn ghost" data-prev ${k === 0 ? "disabled" : ""}>◀ 上一页</button>
        <span class="chip">${k + 1} / ${L.learn.length}</span>
        <button class="btn" data-next>${k + 1 < L.learn.length ? "下一页 ▶" : "开始练习 🎮"}</button></div>`);
    bindVisualInteractions($app);
    $app.querySelector("[data-say]").onclick = () => speak(cardSpeechText(c));
    $app.querySelector("[data-prev]").onclick = () => learn(k - 1);
    $app.querySelector("[data-next]").onclick = () => (k + 1 < L.learn.length ? learn(k + 1) : practice());
  };
  const practice = () => {
    frame(1, `<p class="muted"><span class="chip">${esc(GAME_NAME[L.practice.type])}</span> ${esc(L.practice.prompt)}</p><div data-game></div>`);
    S.cleanup = runPractice($app.querySelector("[data-game]"), L.practice, (r) => { results.push(...r); battleIntro(); });
  };
  const battleIntro = () => {
    frame(2, `<div class="learn-card"><div class="emoji pop">⚔️</div><div class="t">Boss 战：决战错题病毒</div>
      <p>限时 ${L.battle.time_limit} 秒！答对发射激光重创病毒，答错能量护盾格挡，看解析时自动暂停倒计时。</p></div>
      <button class="btn orange block" data-go>⚡ 全功率出动！</button>`);
    $app.querySelector("[data-go]").onclick = battle;
  };
  const battle = () => {
    frame(2, `<div data-battle></div>`);
    S.cleanup = runBattle($app.querySelector("[data-battle]"), L.battle,
      { color: S.profile?.color, level: S.status?.level || 1 }, (r) => { results.push(...r); finish(); });
  };
  const finish = async () => {
    frame(3, `<div class="learn-card"><div class="emoji">📡</div><p>正在同步星际战报…</p></div>`);
    let res;
    try { res = await api(`/api/lessons/${L.id}/complete`, { results }); }
    catch (e) { errorView(e); return; }
    S.status = res.status;
    invalidateProgressCache();
    if (res.stars === 3 || res.level_up) playSfx("win");
    frame(3, `<div class="reward">
        ${res.preview ? `<div class="preview-bar">预览完成：本次模拟得分不会影响孩子的星级、零件或复习舱。</div>` : ""}
        <div class="stars pop">${stars(res.stars)}</div>
        <p style="font-size:18px;font-weight:700">答对 ${res.correct} / ${res.total}${res.preview ? "" : ` · 能量 +⚡${res.energy_gained}`}</p>
        ${mechaSVG({ color: S.profile?.color, level: res.status.level, cls: "glow" })}
        ${res.level_up ? `<h2 class="pop">🎉 机甲进化！解锁 ${esc(res.status.form)}</h2>` : ""}
        ${res.new_part ? `<div class="tcard pop" style="--c:${color};margin:8px 0">🔩 获得新零件：<b>${esc(res.new_part)}</b></div>` : ""}
        ${res.new_card ? `<div class="tcard pop" style="--c:var(--gold);margin:8px 0">🃏 点亮知识卡：<b>${esc(res.new_card)}</b><div class="muted">${esc(L.reward.card_text)}</div></div>` : ""}
        ${!res.preview && res.correct < res.total ? `<p class="muted">答错的题已收入复习舱，按记忆曲线巩固就能彻底消灭！</p>` : ""}
      </div>
      <div class="grid2"><a class="btn ghost" href="${isParent ? "#/parent" : `#/sector/${L.sector}`}">${isParent ? "返回指挥中心" : "🗺️ 继续星际航线"}</a><a class="btn" href="#/">🏠 回到座舱</a></div>`);
    if (!res.preview) speak(res.stars === 3 ? "太厉害了，三星通关！" : "任务完成，继续加油！");
  };
  learn(0);
}

function videoBlock(url) {
  if (!/^(https:\/\/|\/static\/|\/media\/)/i.test(url)) return "";
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return `<video src="${esc(url)}" controls playsinline style="width:100%;margin:8px 0"></video>`;
  return `<div style="position:relative;padding-top:56%;margin:8px 0"><iframe src="${esc(url)}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allowfullscreen></iframe></div>`;
}

// ---------- 复习舱 ----------
async function reviewView() {
  const d = await api("/api/review");
  if (!d.items.length) {
    render(`<div class="panel"><h2>复习舱</h2><div class="learn-card"><div class="emoji">✨</div><p>今天没有需要复习的题目，干得漂亮！</p></div>
      <a class="btn block" href="#/">回到基地</a></div>`, "#/review");
    return;
  }
  const isParent = S.role === "parent";
  render(`<div class="panel"><h2>复习舱 · ${d.items.length} 道题</h2>
    ${isParent ? `<div class="preview-bar">🧭 家长预览模式：复习结果不会修改孩子的间隔复习进度。</div>` : ""}
    <p class="muted">以前答错的题会按 1、2、4、7、15 天的间隔回来，连续答对 5 轮就彻底掌握。</p><div data-game></div></div>`, "#/review");
  const qs = d.items.map((it) => it.question);
  const meta = d.items.map((it) => ({ lesson_title: it.lesson_title, stage: it.stage }));
  const el = $app.querySelector("[data-game]");
  S.cleanup = runPractice(el, { type: "choice", questions: qs, meta }, async (r) => {
    const results = r.map((x, i) => ({ lesson_id: d.items[i].lesson_id, qkey: d.items[i].qkey, correct: x.correct }));
    try {
      const res = await api("/api/review", { results });
      invalidateProgressCache();
      if (res.correct === res.total) playSfx("win");
      el.innerHTML = `<div class="learn-card"><div class="emoji pop">🔁</div>
        <p>${res.preview ? "预览完成：" : ""}答对 ${res.correct} / ${res.total}${res.preview ? "（未修改孩子复习进度）" : `，获得能量 ⚡${res.energy_gained}${res.mastered ? `，彻底掌握 ${res.mastered} 题` : ""}`}！</p></div>
        <a class="btn block" href="#/">回到基地</a>`;
    } catch (e) { errorView(e); }
  });
}

// ---------- 机库（含荣誉成就勋章馆） ----------
async function hangarView() {
  let d = S.cache.hangar;
  if (!d) {
    d = await api("/api/hangar");
    S.cache.hangar = d;
  }
  S.status = d.status; S.profile = d.profile;
  const st = d.status;
  const ownedParts = d.parts.filter((p) => p.owned).length;
  const ownedCards = d.cards.filter((c) => c.owned).length;
  render(`<div class="panel" style="text-align:center"><h2>机甲机库</h2>
      <div class="mecha-stage" style="max-width:220px;margin:0 auto">${mechaSVG({ color: d.profile.color, level: st.level, cls: "glow" })}<div class="holo-ring"></div></div>
      <h3>${esc(d.profile.nickname)}号 · LV.${st.level} ${esc(st.form)}</h3>
      <p class="muted">零件 ${st.parts} / ${d.parts.length}${st.next_level_parts ? ` · 再集齐 ${st.next_level_parts - st.parts} 个零件升到下一级` : " · 已进化至终极形态！"}</p>
      <div class="row" style="justify-content:center">${["见习", "战斗", "强化", "飞翼", "终极"].map((n, i) =>
        `<span class="chip" style="${i + 1 <= st.level ? "border-color:var(--cyan);color:var(--cyan)" : ""}">${i + 1}·${n}</span>`).join("")}</div></div>
    ${renderAchievementBadges(st, ownedParts, ownedCards)}
    <div class="panel"><h2>零件仓库（${ownedParts} / ${d.parts.length}）</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
      ${d.parts.map((p) => `<div class="part ${p.owned ? "" : "off"}" style="border-color:var(--${p.sector})">
        <b>${p.owned ? "🔩" : "❔"}</b>
        <div>${esc(p.owned ? p.name : "未获得")}</div>
        ${p.owned ? "" : `<div class="muted" style="font-size:12px">${esc(p.lesson_title)}</div>`}
      </div>`).join("")}
    </div></div>
    <div class="panel"><h2>知识荣誉卡图鉴（${ownedCards} / ${d.cards.length}）</h2><div class="grid">
      ${d.cards.map((c) => `<div class="tcard ${c.owned ? "" : "off"}" style="--c:var(--${c.sector})"><div class="t">🃏 ${esc(c.owned ? c.name : "？？？")}</div>
        <div class="muted">${esc(c.owned ? c.text : `完成「${c.lesson_title}」解锁`)}</div></div>`).join("")}
    </div></div>`, "#/hangar");
}

// ---------- 线下任务 ----------
async function offlineView() {
  let d = S.cache.offline;
  if (!d) {
    d = await api("/api/offline");
    S.cache.offline = d;
  }
  const label = { pending: "⏳ 等家长确认", approved: "✅ 已获得能量", rejected: "↩️ 家长退回了，再试试" };
  render(`<div class="panel"><h2>线下活力任务</h2><p class="muted">放下屏幕去运动、阅读或整理房间，完成后点“我完成了”，爸爸妈妈确认即发能量！</p>
    <div class="grid">${d.tasks.map((t) => `<div class="card" style="--c:var(--good);cursor:default">
      <div class="big">${esc(t.emoji)}</div><div class="t">${esc(t.title)}</div><div class="muted">奖励 ⚡ ${t.energy}</div>
      ${t.status && t.status !== "rejected" ? `<p>${label[t.status]}</p>` : `${t.status ? `<p>${label[t.status]}</p>` : ""}<button class="btn small" data-t="${esc(t.id)}">我完成了</button>`}
    </div>`).join("")}</div></div>`, "#/offline");
  $app.querySelectorAll("[data-t]").forEach((b) => (b.onclick = async () => {
    try { await api(`/api/offline/${b.dataset.t}`, {}); invalidateProgressCache(); playSfx("ok"); toast("已提交，等爸爸妈妈确认！"); offlineView(); }
    catch (e) { errorView(e); }
  }));
}

// ---------- 安迪英语卡牌大冒险 ----------
async function englishQuestView(mode = "hub") {
  let data = S.cache.eq;
  if (!data) {
    data = await api("/api/english-quest");
    S.cache.eq = data;
  }
  render(`<div data-eq-root></div>`, "#/");
  S.cleanup = mountEnglishQuest($app.querySelector("[data-eq-root]"), data, {
    initialMode: mode,
    onReward: (r) => {
      if (r.status) {
        S.status = r.status;
        invalidateProgressCache();
        const el = $app.querySelector(".hud .energy");
        if (el) el.textContent = `⚡ ${r.status.energy}`;
      }
    },
    onToast: (msg) => toast(msg, 2600),
  });
}

// ---------- 言午数学思维特训营 ----------
async function mathGymView(mode = "hub") {
  render(`<div data-mg-root></div>`, "#/");
  S.cleanup = mountMathGym($app.querySelector("[data-mg-root]"), {
    initialMode: mode,
    onReward: (r) => {
      if (r.status) {
        S.status = r.status;
        invalidateProgressCache();
        const el = $app.querySelector(".hud .energy");
        if (el) el.textContent = `⚡ ${r.status.energy}`;
      }
    },
    onToast: (msg) => toast(msg, 2600),
  });
}

// ---------- AI 机甲教官 ----------
const COACH_STARTERS = [
  "破十法怎么算退位减法？",
  "太阳系有哪八大行星？",
  "遇到陌生人敲门怎么办？",
  "生气的时候怎么冷静下来？",
];
const coachHistory = [];

async function coachView() {
  const renderChat = () => {
    const box = $app.querySelector("[data-chat]");
    if (!box) return;
    if (!coachHistory.length) {
      box.innerHTML = `<div class="bubble bot">你好，驾驶员！学习上有什么好奇的问题，都可以问我哦。</div>`;
      return;
    }
    box.innerHTML = coachHistory.map((m, idx) => m.who === "me"
      ? `<div class="bubble me">${esc(m.text)}</div>`
      : `<div class="bubble bot ${m.blocked ? "blocked" : ""}">
          <div>${esc(m.text)}</div>
          <div class="row spread" style="margin-top:6px">
            <span class="muted" style="font-size:12px">${m.blocked ? "🛡️ 安全守护" : m.offline ? "📘 离线知识库" : "🤖 机甲教官"}</span>
            <button type="button" class="hud-btn" data-say-idx="${idx}" aria-label="朗读回答">🔊</button>
          </div></div>`).join("");
    box.querySelectorAll("[data-say-idx]").forEach((b) => (b.onclick = () => speak(coachHistory[+b.dataset.sayIdx].text)));
    box.scrollTop = box.scrollHeight;
  };

  render(`<div class="panel">
      <div class="row"><div style="width:72px">${mechaSVG({ variant: "general", color: "#38e1ff" })}</div>
        <div><h2 style="margin:0">AI 机甲教官</h2><p class="muted" style="margin:4px 0 0">简短好懂、专心学习；涉及安全或隐私会提醒你找爸爸妈妈。</p></div></div>
      <div class="chips-wrap">${COACH_STARTERS.map((q) => `<button type="button" class="chip-btn" data-quick="${esc(q)}">${esc(q)}</button>`).join("")}</div>
      <div class="chat-box" data-chat></div>
      <form data-cform class="row">
        <input data-q maxlength="120" placeholder="输入你的小问题…" style="flex:1;min-width:180px">
        <button class="btn" type="submit" data-send>发送</button>
      </form>
    </div>`, "#/coach");
  renderChat();

  let busy = false;
  const input = $app.querySelector("[data-q]");
  const sendBtn = $app.querySelector("[data-send]");
  const ask = async (text) => {
    const q = text.trim();
    if (!q || busy) return;
    busy = true;
    sendBtn.disabled = true;
    coachHistory.push({ who: "me", text: q });
    input.value = "";
    renderChat();
    try {
      const res = await api("/api/coach/ask", { prompt: q });
      playSfx(res.blocked ? "bad" : "ok");
      coachHistory.push({ who: "bot", text: res.reply, blocked: res.blocked, offline: res.offline_mode });
      renderChat();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 423)) { errorView(e); return; }
      toast(e.message, 3200);
    } finally {
      busy = false;
      sendBtn.disabled = false;
    }
  };
  $app.querySelector("[data-cform]").onsubmit = (ev) => { ev.preventDefault(); ask(input.value); };
  $app.querySelectorAll("[data-quick]").forEach((b) => (b.onclick = () => ask(b.dataset.quick)));
}

// ---------- 家长指挥中心 ----------
async function parentView() {
  if (S.role !== "parent") { render(`<div class="panel"><h2>需要家长登录</h2><a class="btn" href="#/login">去登录</a></div>`, null); return; }
  const d = await api("/api/parent/overview");
  const lim = d.limits, p = d.profile;
  const maxMin = Math.max(lim.daily_limit_min, ...d.screen.map((x) => x.minutes));
  const skillAcc = Object.fromEntries(d.skills.map((s) => [s.id, s]));
  const covered = new Set(d.covered_skills || []);
  const skillMapHtml = (d.skill_groups || []).map((g) => `
    <div style="margin-bottom:8px">
      <div class="muted"><b>${esc(g.subject)}</b> · ${esc(g.basis)}</div>
      <div class="skill-grid">${g.skills.map((sk) => {
        const rec = skillAcc[sk.id];
        const hasLesson = covered.has(sk.id);
        let cls = "", tag = "未作答";
        if (!hasLesson) { cls = "planned"; tag = "规划中"; }
        else if (rec) { cls = rec.accuracy >= 80 ? "mastered" : "weak"; tag = `${rec.accuracy}%（${rec.n}题）`; }
        return `<span class="skill-pill ${cls}">${esc(sk.id)} ${esc(sk.name)} · ${tag}</span>`;
      }).join("")}</div>
    </div>`).join("");

  render(`
    <div class="panel"><div class="row spread"><h2>家长指挥中心</h2><button class="btn small ghost" data-logout>退出家长模式</button></div>
      ${d.has_initial_password_file ? `<div class="notice-bar">🔐 安全提示：检测到本机仍保留初始密码文件 <code>data/初始密码.txt</code>。建议在下方修改家长密码和孩子 PIN 后手动删除该文件。</div>` : ""}
      ${renderParentRadarSVG(d)}
      <div class="grid2" style="margin-top:12px">
        <div><h3>近 7 天使用时长（分钟）</h3><div class="bars">${d.screen.map((x) => `<div><span>${x.minutes}</span><i style="height:${(x.minutes / maxMin) * 90}%"></i>${x.day.slice(5)}</div>`).join("")}</div></div>
        <div><h3>四大基地通关与正确率</h3><div class="table-wrap"><table>${d.sectors.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.done}/${s.total}</td><td>${s.accuracy === null ? "—" : s.accuracy + "%"}</td></tr>`).join("")}</table></div>
          <p class="muted">复习舱待巩固：${d.review_items} 题 · 连续出动：${d.status.streak_days || 0} 天</p></div>
      </div></div>
    <div class="panel"><h3>待确认的线下任务</h3>${d.pending_offline.length ? d.pending_offline.map((o) => `<div class="row spread" style="margin:6px 0">
        <span>${esc(o.day)} · ${esc(o.title)}</span><span><button class="btn small" data-ok="${o.id}">确认</button> <button class="btn small ghost" data-no="${o.id}">退回</button></span></div>`).join("") : `<p class="muted">暂无</p>`}</div>
    <div class="panel"><h3>能力点掌握度（正确率从低到高）</h3>${d.skills.length ? `<div class="table-wrap"><table>${d.skills.map((s) => `<tr><td>${esc(s.id)} ${esc(s.name)}</td><td style="width:40%"><div class="bar ${s.accuracy < 70 ? "orange" : ""}"><i style="width:${s.accuracy}%"></i></div></td><td>${s.accuracy}%（${s.n} 题）</td></tr>`).join("")}</table></div>` : `<p class="muted">还没有答题数据</p>`}
      <details style="margin-top:10px"><summary class="muted">查看完整课标能力图谱覆盖情况</summary><div style="margin-top:8px">${skillMapHtml}</div></details></div>
    <div class="panel"><h3>时长与作息</h3><div class="grid2">
      <div><label>每日上限（分钟，5–240）</label><input type="number" data-f="daily_limit_min" value="${lim.daily_limit_min}" min="5" max="240"></div>
      <div><label>今日额外加时（分钟，0–120）</label><input type="number" data-f="bonus_today" value="${d.bonus_today}" min="0" max="120"></div>
      <div><label>晚上几点后锁定（17–24）</label><input type="number" data-f="night_lock_hour" value="${lim.night_lock_hour}" min="17" max="24"></div>
      <div><label>早上几点开放（0–12）</label><input type="number" data-f="morning_open_hour" value="${lim.morning_open_hour}" min="0" max="12"></div>
      <div><label>连续学习多少分钟强制休息（5–60）</label><input type="number" data-f="rest_every_min" value="${lim.rest_every_min}" min="5" max="60"></div>
    </div><button class="btn" data-save-lim style="margin-top:10px">保存设置</button></div>
    <div class="panel"><h3>驾驶员档案</h3><div class="grid2">
      <div><label>昵称</label><input data-p="nickname" value="${esc(p.nickname)}" maxlength="12"></div>
      <div><label>英文名</label><input data-p="en_name" value="${esc(p.en_name)}" maxlength="20"></div>
      <div><label>机甲颜色</label><input type="color" data-p="color" value="${esc(p.color)}">
        <div class="swatches">${MECHA_PRESETS.map(([hex, name]) => `<button type="button" class="swatch ${p.color.toLowerCase() === hex ? "on" : ""}" style="background:${hex}" data-swatch="${hex}" title="${name}" aria-label="${name}"></button>`).join("")}</div></div>
      <div><label>兴趣</label><input data-p="interests" value="${esc(p.interests)}" maxlength="100"></div>
    </div><label>阶段目标</label><input data-p="goal" value="${esc(p.goal)}" maxlength="100">
      <button class="btn" data-save-p style="margin-top:10px">保存档案</button></div>
    <div class="panel"><h3>成长记录</h3><div class="grid2">
      <div><label>身高（cm）</label><input type="number" step="0.1" data-g="height_cm"></div>
      <div><label>体重（kg）</label><input type="number" step="0.1" data-g="weight_kg"></div></div>
      <label>备注</label><input data-g="note" maxlength="200"><button class="btn" data-save-g style="margin-top:10px">添加记录</button>
      ${d.growth.length ? `<div class="table-wrap"><table style="margin-top:10px"><tr><th>日期</th><th>身高</th><th>体重</th><th>备注</th><th></th></tr>${d.growth.map((g) => `<tr><td>${esc(g.day)}</td><td>${g.height_cm ?? ""}</td><td>${g.weight_kg ?? ""}</td><td>${esc(g.note)}</td><td><button class="btn small ghost" data-del-g="${g.id}">删除</button></td></tr>`).join("")}</table></div>` : ""}</div>
    <div class="panel"><h3>分享成就卡</h3><p class="muted">生成一个 7 天有效的只读链接，只显示昵称、等级和通关数，可发给家人。当前有效链接：<b>${d.active_shares ?? 0}</b> 条。</p>
      <div class="row"><button class="btn orange" data-share>生成分享链接</button>
        ${d.active_shares ? `<button class="btn small ghost" data-revoke-share>作废全部链接</button>` : ""}</div>
      <p data-share-out style="word-break:break-all"></p></div>
    <div class="panel"><h3>修改口令</h3><p class="muted">修改后将自动踢出该角色在其他设备上的旧登录会话。</p><div class="grid2">
      <div><label>新的孩子 PIN（4 位数字）</label><input data-pin inputmode="numeric" maxlength="4"><button class="btn small" data-save-pin style="margin-top:8px">修改 PIN</button></div>
      <div><label>新的家长密码（至少 8 位）</label><input type="password" data-ppw autocomplete="new-password"><button class="btn small" data-save-ppw style="margin-top:8px">修改密码</button></div></div></div>
    ${renderParentAISections(d)}
    <div class="panel"><h3>课程目录（${d.lessons.length} 节 · 预览不计入成绩）</h3><div class="table-wrap"><table>${d.lessons.map((l) => `<tr><td>${SECTOR_EMOJI[l.sector]}</td><td>${esc(l.title)}</td><td class="muted">${esc(l.subject)} · ${GAME_NAME[l.game]}</td><td><a href="#/lesson/${l.id}">预览</a></td></tr>`).join("")}</table></div></div>`, "#/parent");

  const val = (sel) => [...$app.querySelectorAll(sel)];
  const act = async (fn, okMsg) => { try { await fn(); invalidateProgressCache(); toast(okMsg); parentView(); } catch (e) { toast(e.message, 3500); } };
  $app.querySelector("[data-logout]").onclick = async () => { await api("/api/logout", {}); clearOverlay(); S.role = null; go("#/login"); };
  $app.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = () => act(() => api(`/api/parent/offline/${b.dataset.ok}`, { approve: true }), "已确认，能量已发放")));
  $app.querySelectorAll("[data-no]").forEach((b) => (b.onclick = () => act(() => api(`/api/parent/offline/${b.dataset.no}`, { approve: false }), "已退回")));
  $app.querySelector("[data-save-lim]").onclick = () => {
    const inputs = val("[data-f]");
    if (inputs.some((i) => i.value === "" || Number.isNaN(+i.value))) { toast("请填全所有时长数字", 3000); return; }
    act(() => api("/api/parent/settings", Object.fromEntries(inputs.map((i) => [i.dataset.f, +i.value]))), "设置已保存");
  };
  $app.querySelectorAll("[data-swatch]").forEach((b) => (b.onclick = () => {
    const colorInput = $app.querySelector('[data-p="color"]');
    colorInput.value = b.dataset.swatch;
    $app.querySelectorAll("[data-swatch]").forEach((x) => x.classList.toggle("on", x === b));
  }));
  $app.querySelector("[data-save-p]").onclick = () => act(() => api("/api/parent/profile",
    Object.fromEntries(val("[data-p]").map((i) => [i.dataset.p, i.value.trim()]))), "档案已保存");
  $app.querySelector("[data-save-g]").onclick = () => act(() => api("/api/parent/growth", Object.fromEntries(val("[data-g]").map((i) =>
    [i.dataset.g, i.dataset.g === "note" ? i.value.trim() : (i.value === "" ? null : +i.value)]))), "成长记录已添加");
  $app.querySelectorAll("[data-del-g]").forEach((b) => (b.onclick = () => act(() => api(`/api/parent/growth/${b.dataset.delG}`, undefined, "DELETE"), "记录已删除")));
  $app.querySelector("[data-save-pin]").onclick = () => act(() => api("/api/parent/secret", { role: "child", secret: $app.querySelector("[data-pin]").value }), "PIN 已修改，旧设备已下线");
  $app.querySelector("[data-save-ppw]").onclick = () => act(() => api("/api/parent/secret", { role: "parent", secret: $app.querySelector("[data-ppw]").value }), "家长密码已修改，其他设备已下线");
  $app.querySelector("[data-share]").onclick = async () => {
    try {
      const r = await api("/api/parent/share", {});
      const url = `${location.origin}/#/share/${r.token}`;
      $app.querySelector("[data-share-out]").innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>`;
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast("链接已复制"), () => {});
    } catch (e) { toast(e.message); }
  };
  const revokeBtn = $app.querySelector("[data-revoke-share]");
  if (revokeBtn) {
    revokeBtn.onclick = () => act(() => api("/api/parent/share/revoke", {}), "已作废全部分享链接");
  }
  bindParentAIHandlers(act);
}

function renderParentAISections(d) {
  const ai = d.ai || { status: {}, limits: {}, usage: {}, logs: [], drafts: [] };
  const st = ai.status || {}, lim = ai.limits || {}, u = ai.usage || {};
  const skillOpts = (d.skill_groups || []).flatMap((g) => g.skills.map((s) =>
    `<option value="${esc(s.id)}">${esc(g.subject)} · ${esc(s.id)} ${esc(s.name)}</option>`)).join("");
  const draftRows = (ai.drafts || []).map((dr) => `
    <tr>
      <td><b>${esc(dr.lesson_id)}</b> ${esc(dr.title)}<div class="muted" style="font-size:12px">${esc(dr.subject)} · ${esc(dr.source)}</div></td>
      <td>${dr.status === "draft" ? "待审核" : dr.status === "published" ? "✅ 已上架" : "已退回"}</td>
      <td>
        <button class="btn small ghost" data-view-draft="${dr.id}">查看</button>
        ${dr.status === "draft" ? `<button class="btn small" data-pub-draft="${dr.id}">上架</button> <button class="btn small ghost" data-rej-draft="${dr.id}">退回</button>` : ""}
      </td>
    </tr>`).join("");
  const logRows = (ai.logs || []).map((l) => `
    <tr><td>${esc(l.day)}</td><td>${esc(l.prompt)}</td><td>${esc(l.reply)}</td>
      <td>${l.blocked ? "🛡️ 拦截" : esc(l.provider || "正常")}</td></tr>`).join("");
  return `
    <div class="panel"><h3>AI 教官与费用护栏</h3>
      <div class="chips-wrap">
        <span class="chip">主线路(Sub2API)：${st.primary_configured ? "✅ 已配置" : "未配置"}</span>
        <span class="chip">备线路(DeepSeek)：${st.backup_configured ? "✅ 已配置" : "未配置"}</span>
        <span class="chip">今日调用：${u.calls ?? 0} / ${lim.daily_calls ?? 20}</span>
        <span class="chip">预估费用：¥${u.cost_cny ?? 0} / ¥${lim.daily_budget_cny ?? 2}</span>
        <span class="chip">主备切换：${u.switches ?? 0} 次</span>
      </div>
      <div class="grid2">
        <div><label>每日调用上限（1–500）</label><input type="number" data-ai="daily_calls" value="${lim.daily_calls ?? 20}" min="1" max="500"></div>
        <div><label>每日费用上限（元，0.1–100）</label><input type="number" step="0.1" data-ai="daily_budget_cny" value="${lim.daily_budget_cny ?? 2}" min="0.1" max="100"></div>
      </div>
      <label class="check-row"><input type="checkbox" data-ai-en ${lim.coach_enabled !== false ? "checked" : ""}> 启用孩子端 AI 机甲教官</label>
      <button class="btn small" data-save-ai style="margin-top:10px">保存 AI 设置</button>
      <details style="margin-top:10px"><summary class="muted">查看孩子近期 AI 提问记录（${(ai.logs || []).length} 条）</summary>
        ${logRows ? `<div class="table-wrap" style="margin-top:8px"><table><tr><th>日期</th><th>提问</th><th>回复</th><th>状态</th></tr>${logRows}</table></div>` : `<p class="muted">暂无提问记录</p>`}
      </details>
    </div>
    <div class="panel"><h3>内容工坊（生成 → 自动校验 → 审核上架）</h3>
      <div class="grid2">
        <div><label>挂接课标能力点</label><select data-ws="skill_id">${skillOpts}</select></div>
        <div><label>互动游戏模板</label><select data-ws="game_type">${Object.entries(GAME_NAME).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
      </div>
      <label>主题提示（可选）</label><input data-ws="topic_hint" maxlength="100" placeholder="例如：结合太空站场景讲 20 以内减法">
      <div class="row" style="margin-top:10px">
        <button class="btn orange small" data-gen-draft>AI 生成课程草稿</button>
      </div>
      <details style="margin-top:10px"><summary class="muted">或手动粘贴课程 JSON 导入待审草稿</summary>
        <textarea data-manual-json rows="6" placeholder="粘贴符合 Lesson 结构的 JSON…"></textarea>
        <button class="btn small" data-save-manual style="margin-top:8px">校验并保存草稿</button>
      </details>
      <div data-draft-preview></div>
      ${draftRows ? `<div class="table-wrap" style="margin-top:10px"><table><tr><th>草稿</th><th>状态</th><th>操作</th></tr>${draftRows}</table></div>` : `<p class="muted" style="margin-top:10px">暂无待审草稿</p>`}
    </div>`;
}

function bindParentAIHandlers(act) {
  $app.querySelector("[data-save-ai]").onclick = () => {
    const calls = +$app.querySelector('[data-ai="daily_calls"]').value;
    const budget = +$app.querySelector('[data-ai="daily_budget_cny"]').value;
    const enabled = $app.querySelector("[data-ai-en]").checked;
    if (Number.isNaN(calls) || Number.isNaN(budget)) { toast("请填写有效数字", 2500); return; }
    act(() => api("/api/parent/ai/settings", { daily_calls: calls, daily_budget_cny: budget, coach_enabled: enabled }), "AI 护栏设置已保存");
  };
  $app.querySelector("[data-gen-draft]").onclick = async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = "正在生成并校验…";
    try {
      const payload = {
        skill_id: $app.querySelector('[data-ws="skill_id"]').value,
        game_type: $app.querySelector('[data-ws="game_type"]').value,
        topic_hint: $app.querySelector('[data-ws="topic_hint"]').value.trim(),
      };
      await api("/api/parent/drafts/generate", payload);
      toast("草稿已生成并通过校验，请审核后上架");
      parentView();
    } catch (e) {
      toast(e.message, 4000);
      btn.disabled = false;
      btn.textContent = "AI 生成课程草稿";
    }
  };
  $app.querySelector("[data-save-manual]").onclick = () => act(
    () => api("/api/parent/drafts", { content_json: $app.querySelector("[data-manual-json]").value }),
    "草稿校验通过，已加入待审队列",
  );
  $app.querySelectorAll("[data-view-draft]").forEach((b) => (b.onclick = async () => {
    try {
      const d = await api(`/api/parent/drafts/${b.dataset.viewDraft}`);
      $app.querySelector("[data-draft-preview]").innerHTML = `<pre class="draft-json">${esc(d.content_json)}</pre>`;
    } catch (e) { toast(e.message); }
  }));
  $app.querySelectorAll("[data-pub-draft]").forEach((b) => (b.onclick = () => act(
    () => api(`/api/parent/drafts/${b.dataset.pubDraft}/publish`, {}),
    "审核通过，新课程已热上架！",
  )));
  $app.querySelectorAll("[data-rej-draft]").forEach((b) => (b.onclick = () => act(
    () => api(`/api/parent/drafts/${b.dataset.rejDraft}/reject`, {}),
    "草稿已退回",
  )));
}

// ---------- 只读分享页 ----------
async function shareView(token) {
  try {
    const d = await api(`/api/share/${encodeURIComponent(token)}`);
    $app.innerHTML = `<div class="title-hero">${mechaSVG({ color: d.color, level: d.status.level, cls: "glow" })}
      <h1>${esc(d.nickname)}号</h1><p>LV.${d.status.level} · ${esc(d.status.form)}</p></div>
      <div class="panel" style="max-width:460px;margin:0 auto;text-align:center">
        <p>🏅 已通关 <b>${d.lessons_done}</b> / ${d.lessons_total} 关 · ⭐ ${d.stars} 颗星</p>
        <p>🔩 零件 ${d.status.parts} 个 · 🃏 卡牌 ${d.status.cards} 张 · ⚡ 能量 ${d.status.energy}</p>
        <p class="muted">来自「云学堂特攻队」的成就卡</p></div>`;
  } catch (e) {
    $app.innerHTML = `<div class="panel"><h2>分享链接无效或已过期</h2></div>`;
  }
}

// ---------- 路由 ----------
async function route() {
  const h = location.hash || "#/";
  const share = h.match(/^#\/share\/(.+)$/);
  if (share) { clearOverlay(); await shareView(share[1]); return; }
  if (h === "#/login") { loginView(); return; }
  if (!S.role) { await boot(h); return; }
  // 护眼休息或休眠锁定期间不允许通过后退/改 hash 绕过
  if (S.restActive || S.locked) return;
  try {
    let m;
    if (h === "#/" || h === "#") await homeView();
    else if ((m = h.match(/^#\/sector\/(\w+)(?:\?sub=(.+))?$/))) await sectorView(m[1], m[2] ? decodeURIComponent(m[2]) : "ALL");
    else if ((m = h.match(/^#\/lesson\/([\w-]+)$/))) await lessonView(m[1]);
    else if ((m = h.match(/^#\/english-quest(?:\/(\w+))?$/))) await englishQuestView(m[1] || "hub");
    else if ((m = h.match(/^#\/math-gym(?:\/(\w+))?$/))) await mathGymView(m[1] || "hub");
    else if (h === "#/review") await reviewView();
    else if (h === "#/coach") await coachView();
    else if (h === "#/hangar") await hangarView();
    else if (h === "#/offline") await offlineView();
    else if (h === "#/parent") await parentView();
    else go("#/");
  } catch (e) { errorView(e); }
}

async function boot(target) {
  try {
    const me = await api("/api/me");
    S.role = me.role; S.profile = me.profile;
    if (!S.role) { if (location.hash !== "#/login") go("#/login"); else loginView(); return; }
    await loadBootstrap();
    // 空闲时静默预热英语冒险题库，进英语页 0ms 秒开
    setTimeout(() => {
      if (S.role && !S.cache.eq) api("/api/english-quest").then((q) => { S.cache.eq = q; }).catch(() => {});
    }, 450);
    restStart = Date.now();
    if (location.hash !== target) go(target); else route();
  } catch (e) {
    $app.innerHTML = `<div class="panel"><h2>连接不上基地</h2><p>${esc(e.message)}</p><button class="btn" data-retry>重试</button></div>`;
    $app.querySelector("[data-retry]").onclick = () => location.reload();
  }
}

window.addEventListener("hashchange", route);
route();
