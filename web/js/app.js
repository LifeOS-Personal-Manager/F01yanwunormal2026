// 言午的云学堂 · 前端主程序（v3.5 P1 改版）：
// 1. 顶部五项导航「今日 · 探索 · 训练营 · 任务 · 机库」（390px 手机单行容纳，「试试声音」移至家长端）；
// 2. 「复习」并入「今日」：今日页常驻复习卡片，有到期题（含毕业抽查）时高亮并显示题数；
// 3. 「探索」重组为五大模块：通识素质（四组 50 课）/ 科技特长（即将开放）/ 篮球特长（3 课）/ 社会交际（5 课）/ 家庭探险（即将开放），旧链接自动重定向；
// 4. 学段标签（G1A/G1B…）与五态掌握毕业勋章（已毕业课探索页展示勋章、可自愿重玩不计任务）；
// 5. 家长端：本机出生年月与学段推算/手动覆盖、五模块能力雷达、手动标记毕业与重新学习。

import { api, ApiError } from "./api.js?v=20261217p2lit";
import { brandCloudSVG, xiaoyunSVG, xiaoyunStorySceneSVG, mechaSVG } from "./mecha.js?v=20261217p2lit";
import { speak, stopSpeak, setSpeechErrorHandler, prefetchSpeech } from "./speech.js?v=20261217p2lit";
import { stopAllAudio } from "./audio.js?v=20261217p2lit";
import { runPractice, runBattle, esc } from "./games.js?v=20261217p2lit";
import { playSfx, sfxEnabled, toggleSfx, setSfxErrorHandler } from "./sfx.js?v=20261217p2lit";
import { mountEnglishQuest } from "./english_quest.js?v=20261217p2lit";
import { mountMathGym } from "./math_gym.js?v=20261217p2lit";
import { mountLiteratureHall } from "./literature_hall.js?v=20261217p2lit";
import { mountSoundCheckPanel } from "./sound_check.js?v=20261217p2lit";
import {
  renderLessonVisual,
  bindVisualInteractions,
  renderStarRouteMap,
  renderAchievementBadges,
  renderParentRadarSVG,
  renderTechRoadmapPanel,
} from "./visuals.js?v=20261217p2lit";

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
  mapMode: "compact",
  hangarTab: "badges",
  hangarShowAll: false,
  parentTab: "overview",
  parentDirty: false,
  priorHash: "#/",
  sectorScrollMap: {},
  lessonOrigin: null,
  lastHomeDay: "",
  cache: { home: null, sectors: {}, lessons: {}, eq: null, lit: null, hangar: null, offline: null },
};

const SECTOR_EMOJI = {
  literacy: "📘",
  tech: "🧩",
  hoops: "🏀",
  social: "🤝",
  family: "🏕️",
  general: "🛰️",
  exp: "🛡️",
  pro: "⚡",
  quality: "🌈",
};

const SECTOR_SHORT = {
  literacy: "通识素质",
  tech: "科技特长",
  hoops: "篮球特长",
  social: "社会交际",
  family: "家庭探险",
};

const GAME_NAME = {
  choice: "问答选择",
  listen: "听音辨识",
  match: "翻牌配对",
  sort: "顺序排列",
  speed: "口算闯关",
  scenario: "故事模拟",
};

const MECHA_PRESETS = [
  ["#38b6d6", "晴空青"],
  ["#8fa6bf", "星航银"],
  ["#e05a47", "暖阳红"],
  ["#259b63", "薄荷绿"],
  ["#e09b1b", "杏仁金"],
  ["#8b68d9", "星云紫"],
];

const LEGACY_SECTORS = new Set(["pro", "general", "exp", "quality"]);

/** 将旧版四基地 hash 参数映射为新版五模块链接。 */
export function buildLegacySectorRedirect(oldKey, sub = "") {
  if (oldKey === "pro") {
    if (sub === "数学") return `#/sector/literacy?group=${encodeURIComponent("自然数理")}&sub=${encodeURIComponent("数学")}`;
    if (sub === "语文" || sub === "英语启蒙") {
      return `#/sector/literacy?group=${encodeURIComponent("语言表达")}&sub=${encodeURIComponent(sub)}`;
    }
    return "#/sector/literacy";
  }
  if (oldKey === "general") {
    return `#/sector/literacy?group=${encodeURIComponent("自然&社会")}${sub ? `&sub=${encodeURIComponent(sub)}` : ""}`;
  }
  if (oldKey === "exp") {
    return `#/sector/social${sub ? `?sub=${encodeURIComponent(sub)}` : ""}`;
  }
  if (oldKey === "quality") {
    if (sub === "运动") return "#/sector/hoops";
    return `#/sector/literacy?group=${encodeURIComponent("音乐美术")}${sub ? `&sub=${encodeURIComponent(sub)}` : ""}`;
  }
  return "#/explore";
}

function localDayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function invalidateProgressCache() {
  S.cache.home = null;
  S.cache.sectors = {};
  S.cache.hangar = null;
  S.cache.offline = null;
  S.cache.lessons = {};
}

function resetSessionState() {
  invalidateProgressCache();
  S.cache.eq = null;
  S.cache.lit = null;
  S.role = null;
  S.profile = null;
  S.status = null;
  S.screen = null;
  S.parentDirty = false;
  S.lessonOrigin = null;
  S.sectorScrollMap = {};
  coachHistory.length = 0;
}

function prefetchLesson(id) {
  if (!id || S.cache.lessons[id]) return;
  setTimeout(() => {
    if (S.cache.lessons[id] || !S.role) return;
    api(`/api/lessons/${id}`).then((L) => { S.cache.lessons[id] = L; }).catch(() => {});
  }, 120);
}

// ---------- 统一今日主任务决策函数 ----------
export function selectTodayAction(today, screen) {
  if (screen && screen.allowed === false) {
    return { kind: "locked", reason: screen.reason || "现在是休息时间" };
  }
  const lessons = Array.isArray(today?.lessons) ? today.lessons : [];
  const nextLesson = lessons.find((l) => !l.done) || null;
  const doneLessons = Array.isArray(today?.done_today) && today.done_today.length
    ? today.done_today
    : lessons.filter((l) => l.done);
  const otherUnfinished = lessons.filter((l) => !l.done && (!nextLesson || l.id !== nextLesson.id));
  const reviewDue = Number(today?.review_due) || 0;
  const spotCheckDue = Number(today?.spot_check_due) || 0;
  const offline = today?.offline || null;

  if (nextLesson) {
    return { kind: "lesson", lesson: nextLesson, otherUnfinished, doneLessons, reviewDue, spotCheckDue, offline };
  }
  if (reviewDue > 0) {
    return { kind: "review", reviewDue, spotCheckDue, doneLessons, offline };
  }
  if (offline && (!offline.status || offline.status === "rejected")) {
    return { kind: "offline", reviewDue, spotCheckDue, offline, doneLessons };
  }
  return { kind: "done", reviewDue, spotCheckDue, offline, doneLessons };
}

// ---------- 提示与顶部壳（D31 五项导航） ----------
function toast(msg, ms = 2600) {
  if (!msg) return;
  $toast.textContent = msg;
  $toast.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.add("hidden"), ms);
}
setSpeechErrorHandler((msg) => toast(msg, 3400));
setSfxErrorHandler((msg) => toast(msg, 3000));

const stars = (n) => "★".repeat(n) + "☆".repeat(3 - n);
const go = (hash) => { location.hash = hash; };

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "早上好";
  if (h < 18) return "下午好";
  return "晚上好";
}

function childHeader(activeNav) {
  const sc = S.screen;
  const leftMin = sc ? Math.max(0, Math.round((sc.limit_min - sc.used_min) * 10) / 10) : null;
  const navItems = [
    ["#/", "今日"],
    ["#/explore", "探索"],
    ["#/camp", "训练营"],
    ["#/offline", "任务"],
    ["#/hangar", "机库"],
  ];
  return `<header class="top-header">
    <a class="brand-link" href="#/">${brandCloudSVG()}<span>云学堂</span></a>
    <nav class="top-nav" aria-label="主导航">
      ${navItems.map(([h, label]) => `<a href="${h}" class="${activeNav === h ? "on" : ""}">${label}</a>`).join("")}
    </nav>
    <div class="top-tools">
      ${leftMin !== null && S.role === "child" ? `<span class="time-pill" title="今日剩余学习时间">⏳ 剩 ${leftMin} 分钟</span>` : ""}
      ${S.role === "parent" ? `<a class="btn small orange" href="#/parent">家长总览</a>` : ""}
      <button type="button" class="hud-btn" data-sfx title="切换提示音" aria-label="切换提示音">${sfxEnabled() ? "🔊" : "🔇"}</button>
      <button type="button" class="hud-btn" data-switch title="切换身份">切换</button>
    </div>
  </header>`;
}

function parentHeader() {
  return `<header class="top-header">
    <a class="brand-link" href="#/parent">${brandCloudSVG()}<span>云学堂 · 家长管理</span></a>
    <div class="top-tools">
      <button type="button" class="hud-btn" data-open-sound>♫ 试试声音</button>
      <a class="hud-btn" href="#/" style="text-decoration:none">👀 预览孩子首页</a>
      <button type="button" class="hud-btn" data-switch>退出家长</button>
    </div>
  </header>`;
}

function render(html, activeNav = "#/", { shell = "child", preserveScroll = null } = {}) {
  if (S.cleanup) {
    try { S.cleanup(); } catch { /* 忽略 */ }
    S.cleanup = null;
  }
  stopSpeak();

  $app.classList.toggle("is-parent-shell", shell === "parent");
  $app.classList.toggle("is-classroom-shell", shell === "classroom");

  let topHtml = "";
  if (S.role && shell === "child" && activeNav !== null) topHtml = childHeader(activeNav);
  else if (S.role && shell === "parent") topHtml = parentHeader();

  $app.innerHTML = `${topHtml}<main class="view-enter">${html}</main>`;

  const soundBtn = $app.querySelector(".top-header [data-open-sound]");
  if (soundBtn) {
    soundBtn.onclick = () => {
      if (!location.hash.startsWith("#/sound-check")) {
        S.priorHash = location.hash || "#/parent";
      }
      go("#/sound-check");
    };
  }

  const sfxBtn = $app.querySelector(".top-header [data-sfx]");
  if (sfxBtn) {
    sfxBtn.onclick = () => {
      const on = toggleSfx();
      sfxBtn.textContent = on ? "🔊" : "🔇";
      toast(on ? "答题提示音已开启" : "答题提示音已静音（课程朗读与琴键不受影响）", 1800);
    };
  }

  const swBtn = $app.querySelector(".top-header [data-switch]");
  if (swBtn) {
    swBtn.onclick = async () => {
      if (S.parentDirty && !window.confirm("有尚未保存的家长设置，确定直接退出吗？")) return;
      stopAllAudio("account_switch");
      try { await api("/api/logout", {}); } catch { /* 忽略网络波动 */ }
      clearOverlay();
      resetSessionState();
      go("#/login");
    };
  }

  if (typeof preserveScroll === "number") {
    requestAnimationFrame(() => window.scrollTo(0, preserveScroll));
  } else {
    window.scrollTo(0, 0);
  }
}

function clearOverlay() {
  if (S.restTimer) { clearInterval(S.restTimer); S.restTimer = null; }
  S.restActive = false;
  S.locked = false;
  $overlay.classList.add("hidden");
  $overlay.innerHTML = "";
}

function errorView(e) {
  if (e instanceof ApiError && e.status === 401) {
    stopAllAudio("auth_401");
    clearOverlay();
    resetSessionState();
    go("#/login");
    return;
  }
  if (e instanceof ApiError && e.status === 423) {
    lockScreen(e.message);
    return;
  }
  render(`<div class="panel">
    <h2>刚才连接晃了一下</h2>
    <p class="muted" style="margin:8px 0 14px">${esc(e.message)}</p>
    <div class="row">
      <button type="button" class="btn go" data-retry-route>重新加载</button>
      <a class="btn milk" href="#/">回今日首页</a>
    </div>
  </div>`, "#/");
  const retry = $app.querySelector("[data-retry-route]");
  if (retry) retry.onclick = () => route();
}

// ---------- 使用时长与护眼休息守护 ----------
let restStart = Date.now();

function lockScreen(reason) {
  stopAllAudio("screen_locked");
  if (S.cleanup) { try { S.cleanup(); } catch {} S.cleanup = null; }
  if (S.restTimer) { clearInterval(S.restTimer); S.restTimer = null; }
  S.restActive = false;
  S.locked = true;
  $overlay.innerHTML = `<div class="panel">
    <div style="width:110px;margin:0 auto">${xiaoyunSVG({ mood: "happy" })}</div>
    <h2 style="margin-top:8px">小云去休息啦 🌙</h2>
    <p style="margin:8px 0">${esc(reason)}</p>
    <p class="muted">合上屏幕去活动一下，或者请爸爸妈妈在家长管理页调整时间。</p>
    <button type="button" class="btn milk" data-logout style="margin-top:14px">切换家长或退出</button>
  </div>`;
  $overlay.classList.remove("hidden");
  $overlay.querySelector("[data-logout]").onclick = async () => {
    try { await api("/api/logout", {}); } catch { /* 忽略 */ }
    clearOverlay();
    resetSessionState();
    go("#/login");
  };
}

function restBreak(minutes) {
  if (S.restActive || S.locked) return;
  stopAllAudio("eye_rest");
  S.restActive = true;
  let left = 120;
  $overlay.innerHTML = `<div class="panel">
    <div style="width:96px;margin:0 auto">${xiaoyunSVG({ mood: "curious" })}</div>
    <h2>让眼睛望望远处 👀</h2>
    <p style="margin:8px 0">已经专心学习 ${minutes} 分钟啦，站起来喝口水、看看窗外吧。</p>
    <div class="timer" style="font-size:44px;margin:8px 0">${left}</div>
    <p class="muted">休息结束后会自动回到刚才的位置</p>
  </div>`;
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
  if (!document.hidden && S.role) {
    if (Date.now() - restStart > 10 * 60000 && !S.restActive && !S.locked) restStart = Date.now();
    const nowDay = localDayStr();
    if (nowDay !== S.lastHomeDay || location.hash === "#/" || !location.hash) {
      loadBootstrap().then((d) => {
        if (S.role === "child" && !d.screen.allowed) lockScreen(d.screen.reason);
        else if ((location.hash === "#/" || !location.hash) && !S.locked && !S.restActive) paintHome(d);
      }).catch(() => {});
    }
  }
});

// ---------- 登录视图 ----------
function loginView() {
  clearOverlay();
  resetSessionState();
  render(`<div class="login-shell">
    <div class="login-hero">
      ${xiaoyunSVG({ mood: "happy" })}
      <h1>言午的云学堂</h1>
      <p class="muted">输入 4 位数字口令，和小云一起翻开今天的故事吧</p>
    </div>
    <div class="panel" style="padding:18px 20px">
      <div class="pindots" aria-label="4位口令输入进度">${"<i></i>".repeat(4)}</div>
      <p class="muted" style="text-align:center;min-height:22px;color:#b84337;font-weight:700" data-msg role="alert"></p>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "⌫", 0, "✓"].map((k) =>
        `<button type="button" data-k="${k}" aria-label="${k === "⌫" ? "退格" : k === "✓" ? "确认登录" : `数字${k}`}">${k}</button>`
      ).join("")}</div>
      <details style="margin-top:8px;border-top:1px solid #e5e1d2;padding-top:8px">
        <summary class="muted" style="cursor:pointer;font-weight:700">家长管理入口</summary>
        <form data-pform style="margin-top:8px">
          <label for="parent-pw-input">家长密码</label>
          <input id="parent-pw-input" type="password" data-pw autocomplete="current-password" placeholder="请输入家长密码">
          <button class="btn orange block" type="submit" style="margin-top:10px">进入家长管理总览</button>
        </form>
      </details>
    </div>
  </div>`, null, { shell: "none" });

  let pin = "", busy = false;
  const dots = $app.querySelectorAll(".pindots i");
  const msg = $app.querySelector("[data-msg]");
  const pwInput = $app.querySelector("[data-pw]");
  const paint = () => dots.forEach((d, i) => d.classList.toggle("on", i < pin.length));

  const submit = async (role, secret) => {
    if (busy || !secret) return;
    busy = true;
    msg.textContent = "正在打开云学堂…";
    try {
      await api("/api/login", { role, secret });
      void playSfx("ok");
      await boot(role === "parent" ? "#/parent" : "#/");
    } catch (e) {
      void playSfx("bad");
      msg.textContent = e.message;
      if (role === "child") {
        pin = "";
        paint();
      }
    } finally {
      busy = false;
    }
  };

  const press = (k) => {
    if (busy) return;
    msg.textContent = "";
    if (k === "⌫") pin = pin.slice(0, -1);
    else if (k === "✓") { if (pin.length === 4) submit("child", pin); }
    else if (/^\d$/.test(k) && pin.length < 4) pin += k;
    paint();
    if (pin.length === 4 && k !== "✓") submit("child", pin);
  };

  $app.querySelectorAll(".pinpad button").forEach((b) => (b.onclick = () => press(b.dataset.k)));
  $app.querySelector("[data-pform]").onsubmit = (ev) => { ev.preventDefault(); submit("parent", pwInput.value); };
  const onKey = (ev) => {
    if (document.activeElement === pwInput) return;
    if (/^\d$/.test(ev.key)) press(ev.key);
    else if (ev.key === "Backspace") press("⌫");
    else if (ev.key === "Enter") press("✓");
  };
  document.addEventListener("keydown", onKey);
  S.cleanup = () => document.removeEventListener("keydown", onKey);
}

// ---------- 一站式数据预加载 ----------
async function loadBootstrap() {
  const b = await api("/api/bootstrap");
  S.cache.home = b.home;
  S.lastHomeDay = localDayStr();
  if (b.sectors_map && Object.keys(b.sectors_map).length) {
    S.cache.sectors = b.sectors_map;
  }
  const d = b.home;
  Object.assign(S, { profile: d.profile, status: d.status, screen: d.screen, role: d.role });
  const decision = selectTodayAction(d.today, d.screen);
  if (decision.kind === "lesson" && decision.lesson) {
    prefetchLesson(decision.lesson.id);
  }
  return d;
}

// ---------- 今日首页（D31：复习并入今日作为常驻卡片，有到期题高亮） ----------
function paintHome(d) {
  Object.assign(S, { profile: d.profile, status: d.status, screen: d.screen, role: d.role });
  const decision = selectTodayAction(d.today, S.role === "child" ? d.screen : null);

  if (S.role === "child" && decision.kind === "locked") {
    render(`<div class="panel"><h2>今天先休息一会儿吧</h2><p class="muted">${esc(decision.reason)}</p></div>`, "#/");
    lockScreen(decision.reason);
    return;
  }

  const nick = d.profile?.nickname || "小朋友";
  const stageTag = d.profile?.stage ? `${d.profile.stage_name || d.profile.stage}（${d.profile.stage}）` : "一年级上（G1A）";
  const reviewDue = Number(d.today?.review_due) || 0;
  const spotDue = Number(d.today?.spot_check_due) || 0;

  let eyebrow = `${greeting()}，${nick}　·　${stageTag}`;
  let headline = "";
  let desc = "";
  let primaryBtnHtml = "";
  let sayLine = "";

  if (decision.kind === "lesson") {
    const L = decision.lesson;
    eyebrow = `今天的${L.subject}故事（${L.stage || "G1A"}）　·　${L.title}`;
    if (L.id === "pro-01") {
      headline = "还差几颗星星？";
      desc = "小云捡到了八颗星星，陪它把十个小口袋装满吧。";
      sayLine = "早上好！今天，我们一起数星星吧。看，这里有八颗星星。还差几颗，就能凑成十呢？";
    } else {
      headline = L.title;
      desc = `小云已经翻开今天的${L.subject}绘本啦，点一下就能开始。`;
      sayLine = `欢迎来到云学堂！今天我们一起翻开《${L.title}》的故事吧。`;
    }
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/lesson/${esc(L.id)}">开始学习　→</a>`;
  } else if (decision.kind === "review") {
    eyebrow = `今日新课已完成　·　温故知新`;
    headline = `再试 ${reviewDue} 道熟悉的小题`;
    desc = spotDue > 0
      ? `包含 ${spotDue} 道毕业长期抽查题，做完今天的学习就轻松收官啦。`
      : "今天的新故事都学完啦！把之前做过的几道题再看一眼，记得更牢。";
    sayLine = `今天的新课都完成啦！去复习里再试${reviewDue}道小题吧。`;
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/review">去复习 ${reviewDue} 题　→</a>`;
  } else if (decision.kind === "offline") {
    const off = decision.offline;
    eyebrow = `屏幕学习完成啦　·　去现实里动一动`;
    headline = "今天学完啦！";
    desc = `合上平板，去试试今天的线下任务：「${off.title}」（完成后有 ⚡+${off.energy} 能量）。`;
    sayLine = `今天学完啦！合上屏幕，去完成${off.title}吧。`;
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/offline">去完成任务：${esc(off.title)}　→</a>`;
  } else {
    const off = decision.offline;
    eyebrow = `今日通关　·　安静收尾`;
    headline = "今天做得真棒！";
    desc = off && off.status === "pending"
      ? `「${off.title}」已提交，等爸爸妈妈确认。现在放下屏幕去玩吧！`
      : "今天的新课、复习和任务都已经完成啦，合上屏幕去休息一会儿吧。";
    sayLine = "今天就到这里啦，放下屏幕去玩或者休息一会儿吧！";
    primaryBtnHtml = `<a class="btn milk" href="#/explore">去探索看看</a>`;
  }

  // 常驻“今日复习”卡片：有到期题时高亮并显示题数
  const reviewCardHtml = `<a class="path-card ${reviewDue > 0 ? "review-due" : ""}" data-home-review-card href="#/review">
    <div class="path-icon">🔁</div>
    <div class="path-body">
      <b>今日复习${reviewDue > 0 ? `<span class="due-pill">${reviewDue} 题到期</span>` : " · 0 题到期"}</b>
      <small>${reviewDue > 0
        ? `${spotDue > 0 ? `含毕业抽查 ${spotDue} 题 · ` : ""}点此进入复习舱巩固熟悉度`
        : "暂无到期复习题（已毕业课在第 30/90/180 天抽查）"}</small>
    </div>
    <span class="path-arrow">›</span>
  </a>`;

  let companionCardHtml = "";
  if (decision.kind === "lesson" && decision.otherUnfinished?.length) {
    const l2 = decision.otherUnfinished[0];
    companionCardHtml = `<a class="path-card mint" href="#/lesson/${esc(l2.id)}">
      <div class="path-icon">${SECTOR_EMOJI[l2.sector] || "📘"}</div>
      <div class="path-body"><b>下一节：${esc(l2.title)}</b><small>${esc(l2.subject)}（${esc(l2.stage || "G1A")}） · 学完第一课再来</small></div>
      <span class="path-arrow">›</span>
    </a>`;
  } else {
    companionCardHtml = `<a class="path-card mint" href="#/camp">
      <div class="path-icon">🎮</div>
      <div class="path-body"><b>训练营小游戏</b><small>数学思维馆 · 英语短语馆自由练熟</small></div>
      <span class="path-arrow">›</span>
    </a>`;
  }

  const doneLessons = decision.doneLessons || [];
  const doneShelfHtml = doneLessons.length
    ? `<details class="done-shelf">
        <summary>今日已完成 ${doneLessons.length} 节课（点击可回看）</summary>
        <div class="chips-wrap" style="margin-top:8px">
          ${doneLessons.map((l) => `<a class="chip-btn" href="#/lesson/${esc(l.id)}">${l.graduated ? "🎓 已毕业" : "✓"} ${esc(l.subject)} · ${esc(l.title)}</a>`).join("")}
        </div>
      </details>`
    : "";

  render(`
    <section class="story-hero">
      <div class="story-copy">
        <span class="story-badge">${esc(eyebrow)}</span>
        <h1>${esc(headline)}</h1>
        <p>${esc(desc)}</p>
        <div class="story-cta">
          ${primaryBtnHtml}
          <button type="button" class="btn milk speech-btn" data-hero-say>▷ 听一听</button>
        </div>
      </div>
      <div class="story-art" data-tap-xiaoyun title="点小云打招呼">
        ${xiaoyunStorySceneSVG()}
      </div>
    </section>

    <div class="home-paths">
      ${reviewCardHtml}
      ${companionCardHtml}
    </div>

    ${doneShelfHtml}

    <div class="chips-wrap" style="margin-top:14px;justify-content:space-between">
      <div class="row" style="gap:8px">
        <a class="chip-btn" href="#/explore">🗺️ 探索五模块</a>
        <a class="chip-btn" href="#/offline">🏃 现实任务${d.today?.offline?.status === "pending" ? "（待家长确认）" : ""}</a>
        <a class="chip-btn" href="#/coach">💬 问问小云教官</a>
      </div>
      <span class="muted" style="font-size:14px">今日已用 ${d.screen.used_min} / ${d.screen.limit_min} 分钟 · 🎓 已毕业 ${d.status.graduated_lessons || 0} 课 · 机甲 LV.${d.status.level}</span>
    </div>
  `, "#/");

  const sayBtn = $app.querySelector("[data-hero-say]");
  if (sayBtn) sayBtn.onclick = () => speak(sayLine);

  const art = $app.querySelector("[data-tap-xiaoyun]");
  if (art) {
    art.onclick = () => {
      void playSfx("ok");
      speak(sayLine);
    };
  }

  $app.querySelectorAll('a[href^="#/lesson/"]').forEach((a) => {
    a.addEventListener("click", () => {
      S.lessonOrigin = { hash: "#/", scrollY: window.scrollY };
    });
  });
}

async function homeView() {
  if (S.cache.home && S.lastHomeDay === localDayStr()) {
    paintHome(S.cache.home);
    loadBootstrap().then((fresh) => {
      if (S.role === "child" && !fresh.screen.allowed) lockScreen(fresh.screen.reason);
    }).catch(() => {});
    return;
  }
  const d = await loadBootstrap();
  paintHome(d);
}

// ---------- 训练营页（D31 新增导航入口：汇集数学思维馆、英语短语馆与文思文学馆） ----------
async function campView() {
  let d = S.cache.home;
  if (!d) d = await loadBootstrap();
  const stageLabel = d.profile?.stage ? `${d.profile.stage_name || d.profile.stage}（${d.profile.stage}）` : "一年级上（G1A）";

  render(`
    <section class="panel">
      <div class="row spread">
        <div class="row" style="gap:12px">
          <div style="width:64px">${xiaoyunSVG({ mood: "cheer" })}</div>
          <div>
            <span class="story-badge">自由练习游乐场 · 当前学段 ${esc(stageLabel)}</span>
            <h2 style="margin:6px 0 2px">训练营 · 想玩哪一个？</h2>
            <p class="muted">不教新课、不限顺序、只记最好成绩，每次通关都能赚取机甲能量 ⚡</p>
          </div>
        </div>
      </div>
    </section>

    <div class="camp-grid">
      <section class="panel camp-card" style="background:#f6fbf8;border-top:5px solid #2374c7">
        <div class="row spread">
          <span class="story-badge">6 种动手益智棋盘</span>
          <span class="chip">⚡ 通关奖能量</span>
        </div>
        <h2 style="margin:8px 0 4px">🧠 数学思维馆</h2>
        <p class="muted" style="margin-bottom:12px">舒尔特专注方格、七巧板旋转拼图、数感算式翻牌、星际规律迷宫、找规律侦探社与能量汉诺塔。</p>
        <div class="chips-wrap" style="margin-bottom:14px">
          <a class="chip-btn" href="#/math-gym/schulte">🔢 舒尔特方格</a>
          <a class="chip-btn" href="#/math-gym/tangram">📐 七巧板工坊</a>
          <a class="chip-btn" href="#/math-gym/match">🃏 算式翻牌</a>
          <a class="chip-btn" href="#/math-gym/maze">🧭 数字迷宫</a>
          <a class="chip-btn" href="#/math-gym/pattern">🔍 找规律</a>
          <a class="chip-btn" href="#/math-gym/hanoi">🗼 汉诺塔</a>
        </div>
        <a class="btn go camp-cta" href="#/math-gym">进入数学思维馆　→</a>
      </section>

      <section class="panel camp-card" style="background:#fdf9ed;border-top:5px solid #d48a17">
        <div class="row spread">
          <span class="story-badge">48 句日常口语 + 111 词卡</span>
          <span class="chip">⚡ 听读拼练合一</span>
        </div>
        <h2 style="margin:8px 0 4px">🃏 英语短语与卡牌馆</h2>
        <p class="muted" style="margin-bottom:12px">6 大生活主题日常短语点读闯关、单词卡牌对战、拼句子追奶酪、38 个情景世界对话与开口跟读。</p>
        <div class="chips-wrap" style="margin-bottom:14px">
          <a class="chip-btn" href="#/english-quest/phrases">💬 48句日常短语</a>
          <a class="chip-btn" href="#/english-quest/battle">⚔️ 单词对战</a>
          <a class="chip-btn" href="#/english-quest/chase">🧀 拼句子</a>
          <a class="chip-btn" href="#/english-quest/talk">🎭 情景对话</a>
          <a class="chip-btn" href="#/english-quest/speak">🎤 跟我说</a>
          <a class="chip-btn" href="#/english-quest/album">📒 词卡收藏册</a>
        </div>
        <a class="btn go camp-cta" href="#/english-quest">进入英语短语馆　→</a>
      </section>

      <section class="panel camp-card" style="background:#fff7f4;border-top:5px solid #c95f49">
        <div class="row spread">
          <span class="story-badge">古诗对决 · 看图说话 · 字谜</span>
          <span class="chip">⚡ 吟诗表达闯关</span>
        </div>
        <h2 style="margin:8px 0 4px">📖 文思文学馆</h2>
        <p class="muted" style="margin-bottom:12px">8 大令字飞花令与古诗上下句对答、6 幅绘本看图说话（附填空参考模板与范文朗读）、26 道趣味简单猜字谜。</p>
        <div class="chips-wrap" style="margin-bottom:14px">
          <a class="chip-btn" href="#/literature-hall/feihua">🌸 飞花令对决</a>
          <a class="chip-btn" href="#/literature-hall/couplet">🎭 古诗对答</a>
          <a class="chip-btn" href="#/literature-hall/picture">🖼️ 给你一幅图</a>
          <a class="chip-btn" href="#/literature-hall/riddle">🏮 猜字谜</a>
        </div>
        <a class="btn go camp-cta" href="#/literature-hall">进入文思文学馆　→</a>
      </section>
    </div>
  `, "#/camp");
}

// ---------- 探索页（D32/D37 五大模块 + D33 学段标签 + D34 毕业统计） ----------
async function exploreView() {
  let d = S.cache.home;
  if (!d) d = await loadBootstrap();
  const sectors = d.sectors || [];
  const totalLessons = sectors.reduce((a, s) => a + s.total, 0);
  const totalDone = sectors.reduce((a, s) => a + s.done, 0);
  const totalGrad = sectors.reduce((a, s) => a + (s.graduated || 0), 0);
  const stageCode = d.profile?.stage || "G1A";
  const stageName = d.profile?.stage_name || "一年级上";

  const literacyGroups = [
    ["语言表达", "📖 语言表达（语文·英语 17 课）"],
    ["自然数理", "🔢 自然数理（数学·思维 13 课）"],
    ["音乐美术", "🎨 音乐美术（音乐·美术 6 课）"],
    ["自然&社会", "🌳 自然&社会（科学·文化·自护 14 课）"],
  ];

  render(`
    <section class="panel">
      <div class="row spread">
        <div>
          <div class="row" style="gap:8px;margin-bottom:4px">
            <span class="story-badge">五大成长探索模块</span>
            <span class="stage-pill">当前学段：${esc(stageName)}（${esc(stageCode)}）</span>
          </div>
          <h2>今天想去哪个模块探索新知识？</h2>
        </div>
        <div class="row" style="gap:6px">
          <span class="chip">已学 ${totalDone} / ${totalLessons} 课</span>
          <span class="grad-pill">🎓 已毕业 ${totalGrad} 课</span>
        </div>
      </div>

      <div class="grid2" style="margin-top:14px">
        ${sectors.map((s) => {
          const isSoon = s.total === 0 || s.coming_soon;
          const pct = isSoon ? 0 : Math.round((s.done / Math.max(1, s.total)) * 100);
          return `<a class="planet-card" style="--c:${s.color}" href="#/sector/${s.key}">
            <div class="planet-orb">${mechaSVG({ variant: s.key, color: s.color })}</div>
            <div style="flex:1;min-width:0">
              <div class="row spread">
                <b style="font-size:18.5px">${esc(s.name)}</b>
                ${isSoon
                  ? `<span class="coming-soon-pill">即将开放</span>`
                  : `<span class="stars">★ ${s.stars ?? 0}</span>`}
              </div>
              <div class="muted" style="font-size:14px">${esc(s.mecha ? `${s.mecha} · ` : "")}${esc(s.desc || "")}</div>
              <div class="muted" style="font-size:13.5px;margin-top:3px">
                ${isSoon
                  ? "新课程筹备中 · 点击查看模块规划"
                  : `已学 ${s.done} / ${s.total} 课${s.graduated ? ` · 🎓 已毕业 ${s.graduated} 课` : ""}`}
              </div>
              ${isSoon ? "" : `<div class="bar" style="margin-top:6px"><i style="width:${pct}%"></i></div>`}
            </div>
          </a>`;
        }).join("")}
      </div>

      <h3 style="margin-top:18px">求知如渴·通识素质 · 四大分组直达</h3>
      <div class="chips-wrap">
        ${literacyGroups.map(([grp, label]) =>
          `<a class="chip-btn" href="#/sector/literacy?group=${encodeURIComponent(grp)}">${esc(label)}</a>`
        ).join("")}
      </div>

      <h3 style="margin-top:14px">解构世界·科技特长 · 三大分组与每周实操指南直达</h3>
      <div class="chips-wrap">
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("结构搭建")}">🧱 结构搭建（梁销·桁架·齿轮·吊桥 6 课）</a>
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("编程思维")}">💻 编程思维（图标·词语模块·Python 6 课）</a>
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("机器人")}">🤖 机器人（双轮表情避障车·C1巡线 6 课）</a>
        <a class="chip-btn" href="#/sector/tech?group=ALL&guide=1">🗺️ 全学段周实操表</a>
      </div>
    </section>

    <div class="home-paths" style="grid-template-columns:1fr">
      <a class="path-card mint" href="#/camp">
        <div class="path-icon">🎮</div>
        <div class="path-body"><b>去训练营练本领</b><small>数学思维馆 6 大棋盘 · 英语短语与词卡冒险 · 文思文学馆诗词看图字谜</small></div>
        <span class="path-arrow">›</span>
      </a>
    </div>
  `, "#/explore");
}

// ---------- 模块目录（支持四分组切换、“即将开放”空状态、学段标签与毕业勋章） ----------
async function sectorView(key, initSub = "", initGroup = "", initGuide = "") {
  let d = S.cache.sectors[key];
  if (!d) {
    d = await api(`/api/sectors/${key}`);
    S.cache.sectors[key] = d;
    if (d.sector?.key && d.sector.key !== key) {
      key = d.sector.key;
      S.cache.sectors[key] = d;
    }
  }
  const s = d.sector;
  const isParent = S.role === "parent";
  const stageCode = d.stage || S.profile?.stage || "G1A";
  const stageName = d.stage_name || S.profile?.stage_name || "一年级上";

  // 暂无课程模块（科技特长、家庭探险）：展示“即将开放”友好空状态，不报错
  if (!d.lessons || d.lessons.length === 0) {
    const plannedGroups = (d.groups && d.groups.length) ? d.groups : [];
    render(`
      <section class="panel" style="padding:18px 22px">
        <div class="row spread">
          <div class="row">
            <a class="btn small ghost" href="${isParent ? "#/parent?tab=courses" : "#/explore"}">‹ ${isParent ? "回家长目录" : "回探索"}</a>
            <div>
              <div class="row" style="gap:8px">
                <h2 style="margin:0">${esc(s.name)}</h2>
                <span class="coming-soon-pill">即将开放</span>
                <span class="stage-pill">当前学段：${esc(stageName)}（${esc(stageCode)}）</span>
              </div>
              <div class="muted" style="font-size:14px">${esc(s.mecha)} · ${esc(s.desc || "")}</div>
            </div>
          </div>
        </div>
      </section>
      <section class="panel" style="text-align:center;padding:34px 24px">
        <div class="row" style="justify-content:center;gap:18px">
          <div style="width:94px">${mechaSVG({ variant: s.key, color: s.color })}</div>
          <div style="width:88px">${xiaoyunSVG({ mood: "curious" })}</div>
        </div>
        <span class="coming-soon-pill" style="margin-top:10px">即将开放 · 敬请期待</span>
        <h2 style="margin-top:10px">「${esc(s.name)}」课程正在筹备中</h2>
        <p class="muted" style="max-width:520px;margin:8px auto 14px">
          ${s.key === "tech"
            ? "小云和创构号正在准备大颗粒结构搭建、图形化指令编程与机器人探索课；平时在家搭积木可以先去「任务」板块记录哦！"
            : "小云和远航号正在准备家庭出游前小课、博物馆观察卡与假期探险计划，出发前和爸爸妈妈一起开启！"}
        </p>
        ${plannedGroups.length ? `<div class="chips-wrap" style="justify-content:center;margin-bottom:16px">
          ${plannedGroups.map((g) => `<span class="chip">📌 规划方向：${esc(g)}</span>`).join("")}
        </div>` : ""}
        <div class="row" style="justify-content:center;gap:10px">
          <a class="btn go" href="#/explore">‹ 去其他探索模块看看</a>
          <a class="btn milk" href="#/offline">去任务板块打卡</a>
        </div>
      </section>
    `, "#/explore");
    return;
  }

  // 判断该模块按分组（通识素质、科技特长）还是按学科组织
  const validGroups = (d.groups || []).filter((g) => d.lessons.some((l) => l.group === g));
  const useGroups = (key === "literacy" || key === "tech") && validGroups.length > 1;
  const tabsList = useGroups
    ? validGroups
    : (d.subjects && d.subjects.length ? d.subjects : [...new Set(d.lessons.map((l) => l.subject))]);

  let activeTab = tabsList[0];
  if (useGroups) {
    if (initGroup && tabsList.includes(initGroup)) {
      activeTab = initGroup;
    } else if (initGroup === "ALL" || initSub === "ALL") {
      activeTab = "ALL";
    } else if (initSub) {
      const matched = d.lessons.find((l) => l.subject === initSub && tabsList.includes(l.group));
      if (matched) activeTab = matched.group;
    }
  } else {
    if (initSub && tabsList.includes(initSub)) activeTab = initSub;
    else if (initSub === "ALL") activeTab = "ALL";
  }

  let activeSubFilter = (useGroups && initSub && d.lessons.some((l) => l.subject === initSub)) ? initSub : "ALL";
  let showFullCatalog = false;
  let techGuideTab = initGuide === "yearly" || initGuide === "stages" ? initGuide : "sop";
  let techGuideOpen = Boolean(initGuide);

  const currentSectorHash = () => {
    const params = new URLSearchParams();
    if (useGroups) {
      params.set("group", activeTab);
      if (activeSubFilter !== "ALL") params.set("sub", activeSubFilter);
    } else {
      params.set("sub", activeTab);
    }
    return `#/sector/${key}?${params.toString()}`;
  };

  const nextOpen = d.lessons.find((l) =>
    (activeTab === "ALL" || (useGroups ? l.group === activeTab : l.subject === activeTab)) &&
    l.unlocked && !l.graduated && l.stars === 0
  ) || d.lessons.find((l) => l.unlocked && !l.graduated && l.stars === 0) || d.lessons[0];
  if (nextOpen) prefetchLesson(nextOpen.id);

  const paint = (restoreScroll = null) => {
    const sections = activeTab === "ALL" ? tabsList : [activeTab];
    const originQuery = `?from=${encodeURIComponent(currentSectorHash())}`;

    const body = sections.map((secTab) => {
      const rawList = d.lessons.filter((l) => (useGroups ? l.group === secTab : l.subject === secTab));
      const subOptions = useGroups ? [...new Set(rawList.map((l) => l.subject))] : [];
      const list = (useGroups && activeTab !== "ALL" && activeSubFilter !== "ALL" && subOptions.includes(activeSubFilter))
        ? rawList.filter((l) => l.subject === activeSubFilter)
        : rawList;

      const doneCnt = rawList.filter((l) => l.stars > 0 || l.graduated).length;
      const gradCnt = rawList.filter((l) => l.graduated).length;
      const curIdx = list.findIndex((l) => l.unlocked && !l.graduated && l.stars === 0);
      const focusIdx = curIdx >= 0 ? curIdx : Math.max(0, list.findIndex((l) => !l.graduated));
      const currentLesson = list[focusIdx >= 0 ? focusIdx : 0];

      let displayList = list.map((l, idx) => ({ l, idx }));
      const canTrim = S.mapMode === "compact" && !showFullCatalog && list.length > 6 && activeTab !== "ALL";
      if (canTrim) {
        const anchor = focusIdx >= 0 ? focusIdx : 0;
        const start = Math.max(0, anchor - 1);
        const end = Math.min(list.length, start + 6);
        displayList = list.slice(start, end).map((l, offset) => ({ l, idx: start + offset }));
      }

      const subFilterHtml = (useGroups && activeTab !== "ALL" && subOptions.length > 1)
        ? `<div class="chips-wrap" style="margin:8px 0 4px">
            <button type="button" class="chip-btn ${activeSubFilter === "ALL" ? "on" : ""}" data-sub-inner="ALL">本组全部（${rawList.length}）</button>
            ${subOptions.map((sb) => `<button type="button" class="chip-btn ${activeSubFilter === sb ? "on" : ""}" data-sub-inner="${esc(sb)}">${esc(sb)}（${rawList.filter((x) => x.subject === sb).length}）</button>`).join("")}
          </div>`
        : "";

      const spotlightHtml = currentLesson && (currentLesson.unlocked || isParent)
        ? `<div class="spotlight-lesson">
            <div>
              <div class="row" style="gap:6px">
                <span class="story-badge">${isParent
                  ? "家长预览直达"
                  : currentLesson.graduated
                    ? "🎓 已毕业 · 可自愿重玩（不计任务）"
                    : currentLesson.stars === 0
                      ? "当前推荐关卡"
                      : "本组进阶巩固"}</span>
                <span class="stage-pill ${currentLesson.stage === "G1B" ? "g1b" : ""}">${esc(currentLesson.stage)}${currentLesson.early_unlocked ? " · 提前解锁" : ""}</span>
              </div>
              <h3 style="margin:6px 0 2px;font-size:21px">${esc(currentLesson.title)}</h3>
              <div class="muted">${esc(currentLesson.subject)} · ${esc(currentLesson.intro)}</div>
            </div>
            <a class="btn go" data-lesson-link="${esc(currentLesson.id)}" href="#/lesson/${esc(currentLesson.id)}${originQuery}">
              ${currentLesson.graduated ? "自愿重玩 →" : currentLesson.stars > 0 ? "再冲三星 →" : "开始这一课 →"}
            </a>
          </div>`
        : "";

      const cardsHtml = S.mapMode === "route"
        ? renderStarRouteMap(list, s.color, isParent, GAME_NAME, originQuery)
        : `<div class="grid">${displayList.map(({ l, idx }) => {
            const stBadge = `<span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}${l.early_unlocked ? " · 提前解锁" : ""}</span>`;
            if (l.unlocked || isParent) {
              const cls = l.graduated ? "graduated" : (l.stars > 0 ? "done" : "");
              return `<a class="card ${cls}" data-lesson-link="${esc(l.id)}" style="--c:${s.color}" href="#/lesson/${esc(l.id)}${originQuery}">
                <div class="row" style="gap:6px;padding-right:${l.graduated || l.stars > 0 ? "76px" : "0"}">
                  <span class="chip">第 ${idx + 1} 课</span>
                  ${stBadge}
                </div>
                <div class="t" style="margin-top:6px">${esc(l.title)}</div>
                <div class="row spread" style="margin-top:4px">
                  <span class="muted">${esc(l.subject)} · ${GAME_NAME[l.game] || ""}</span>
                  <span class="stars">${stars(l.stars)}</span>
                </div>
                ${l.graduated ? `<div class="muted" style="font-size:12.5px;margin-top:4px;color:#7c4a05">可自愿重玩 · 不计每日任务</div>` : ""}
              </a>`;
            }
            const lockReason = (l.prereq && l.prereq.length && l.stage !== stageCode)
              ? `掌握前置能力（${l.prereq.join("、")}）后可提前解锁`
              : "学完同科上一课后解锁";
            return `<div class="card locked">
              <div class="row spread">
                <div class="row" style="gap:6px"><span class="chip">第 ${idx + 1} 课</span>${stBadge}</div>
                <span>🔒</span>
              </div>
              <div class="t" style="margin-top:6px">${esc(l.title)}</div>
              <div class="muted">${esc(l.subject)} · ${esc(lockReason)}</div>
            </div>`;
          }).join("")}</div>
          ${canTrim ? `<div style="text-align:center;margin-top:12px">
            <button type="button" class="btn small milk" data-expand-all>展开本组全部 ${list.length} 节课目录</button>
          </div>` : ""}`;

      return `<section class="panel">
        <div class="row spread">
          <h3 style="margin:0">${esc(secTab)} · 已学 ${doneCnt} / ${rawList.length} 课${gradCnt ? `（🎓 已毕业 ${gradCnt} 课）` : ""}</h3>
          <span class="chip">★ ${rawList.reduce((a, x) => a + x.stars, 0)} / ${rawList.length * 3}</span>
        </div>
        ${subFilterHtml}
        ${spotlightHtml}
        ${cardsHtml}
      </section>`;
    }).join("");

    render(`
      <section class="panel" style="padding:16px 20px">
        <div class="row spread">
          <div class="row">
            <a class="btn small ghost" href="${isParent ? "#/parent?tab=courses" : "#/explore"}">‹ ${isParent ? "回家长目录" : "回探索"}</a>
            <div>
              <div class="row" style="gap:8px">
                <h2 style="margin:0">${esc(s.name)}</h2>
                <span class="stage-pill">当前学段：${esc(stageName)}（${esc(stageCode)}）</span>
              </div>
              <div class="muted" style="font-size:14px">${isParent ? "家长只读预览：所有关卡直接可进，不记入孩子成绩" : `${esc(s.mecha)} · ${esc(s.desc || "")}`}</div>
            </div>
          </div>
          <button type="button" class="chip-btn" data-toggle-map>${S.mapMode === "route" ? "📋 切换卡片目录" : "🗺️ 切换闯关航线图"}</button>
        </div>
        ${tabsList.length > 1 ? `<div class="chips-wrap" style="margin-top:10px">
          ${tabsList.map((tb) => {
            const cnt = d.lessons.filter((l) => (useGroups ? l.group === tb : l.subject === tb)).length;
            return `<button type="button" class="chip-btn ${activeTab === tb ? "on" : ""}" data-sec-tab="${esc(tb)}">${esc(tb)}（${cnt}）</button>`;
          }).join("")}
          <button type="button" class="chip-btn ${activeTab === "ALL" ? "on" : ""}" data-sec-tab="ALL">全部（${d.lessons.length}）</button>
        </div>` : ""}
      </section>
      ${key === "tech" ? renderTechRoadmapPanel(techGuideTab, techGuideOpen, originQuery) : ""}
      ${body}
    `, "#/explore", { preserveScroll: restoreScroll });

    const guideDetails = $app.querySelector("[data-tech-guide]");
    if (guideDetails) {
      guideDetails.addEventListener("toggle", () => {
        techGuideOpen = guideDetails.open;
      });
      guideDetails.querySelectorAll("[data-tech-gtab]").forEach((btn) => {
        btn.onclick = () => {
          techGuideTab = btn.dataset.techGtab;
          techGuideOpen = true;
          paint(window.scrollY);
        };
      });
    }

    $app.querySelectorAll("[data-sec-tab]").forEach((b) => {
      b.onclick = () => {
        activeTab = b.dataset.secTab;
        activeSubFilter = "ALL";
        showFullCatalog = false;
        const newHash = currentSectorHash();
        if (location.hash !== newHash) history.replaceState(null, "", newHash);
        paint(0);
      };
    });

    $app.querySelectorAll("[data-sub-inner]").forEach((b) => {
      b.onclick = () => {
        activeSubFilter = b.dataset.subInner;
        showFullCatalog = false;
        const newHash = currentSectorHash();
        if (location.hash !== newHash) history.replaceState(null, "", newHash);
        paint(0);
      };
    });

    const expandBtn = $app.querySelector("[data-expand-all]");
    if (expandBtn) expandBtn.onclick = () => { showFullCatalog = true; paint(window.scrollY); };

    const modeBtn = $app.querySelector("[data-toggle-map]");
    if (modeBtn) modeBtn.onclick = () => { S.mapMode = S.mapMode === "route" ? "compact" : "route"; paint(window.scrollY); };

    $app.querySelectorAll("[data-lesson-link]").forEach((a) => {
      a.addEventListener("click", () => {
        const h = currentSectorHash();
        S.sectorScrollMap[h] = window.scrollY;
        S.lessonOrigin = { hash: h, scrollY: window.scrollY, lessonId: a.dataset.lessonLink };
      });
    });
  };

  const targetHash = currentSectorHash();
  if (location.hash !== targetHash && location.hash.startsWith(`#/sector/${key}`)) {
    history.replaceState(null, "", targetHash);
  }
  const savedScroll = S.sectorScrollMap[targetHash] ?? null;
  paint(savedScroll);
}

// ---------- 绘本课堂：学 → 练 → 挑战 → 收获 ----------
async function lessonView(id, fromParam = "") {
  let L = S.cache.lessons[id];
  if (!L) {
    L = await api(`/api/lessons/${id}`);
    S.cache.lessons[id] = L;
  }
  const isParent = S.role === "parent";
  const defaultExit = isParent
    ? "#/parent?tab=courses"
    : (L.sector === "literacy" || L.sector === "tech") && L.group
      ? `#/sector/${L.sector}?group=${encodeURIComponent(L.group)}&sub=${encodeURIComponent(L.subject)}`
      : `#/sector/${L.sector}?sub=${encodeURIComponent(L.subject)}`;
  const exitHash = fromParam || S.lessonOrigin?.hash || defaultExit;

  const results = [];
  let visualCleanup = null;
  let submitting = false;

  const tabs = (on) => `<div class="stage-tabs">${["1 听故事", "2 动手练", "3 小挑战", "4 今日收获"].map((t, i) => {
    const cls = i === on ? "on" : i < on ? "ok" : "";
    return isParent && i < 3
      ? `<button type="button" class="${cls}" data-jump="${i}">${t}</button>`
      : `<span class="${cls}">${t}</span>`;
  }).join("")}</div>`;

  const frame = (on, inner, topRightHtml = "") => {
    if (visualCleanup) { try { visualCleanup(); } catch {} visualCleanup = null; }
    render(`<section class="classroom-card">
      <div class="classroom-top">
        <a class="btn small milk" data-exit-lesson href="${esc(exitHash)}">‹ 退出课堂</a>
        <span class="classroom-crumb">${esc(L.subject)}（${esc(L.stage || "G1A")}）　/　${esc(L.title)}</span>
        <div class="row" style="gap:6px">
          ${topRightHtml}
          <button type="button" class="hud-btn" data-sfx title="切换提示音">${sfxEnabled() ? "🔊" : "🔇"}</button>
        </div>
      </div>
      ${isParent
        ? `<div class="preview-bar">🧭 家长只读预览：可点击上方步骤自由跳步，所有作答不会写入孩子的成绩、能量或错题本。</div>`
        : L.graduated
          ? `<div class="preview-bar">🎓 本课已达成掌握毕业！本次为自愿重玩，不计入今日任务。</div>`
          : ""}
      ${tabs(on)}
      <div data-stage>${inner}</div>
    </section>`, null, { shell: "classroom" });

    const sfxInner = $app.querySelector(".classroom-top [data-sfx]");
    if (sfxInner) {
      sfxInner.onclick = () => {
        const onSfx = toggleSfx();
        sfxInner.textContent = onSfx ? "🔊" : "🔇";
        toast(onSfx ? "答题提示音已开启" : "答题提示音已静音", 1800);
      };
    }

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

    const videoToggleHtml = (k === 0 && L.video)
      ? `<details class="done-shelf" style="margin-top:8px">
          <summary>🎬 点此展开本课拓展短片</summary>
          <div style="margin-top:8px">${videoBlock(L.video)}</div>
        </details>`
      : "";

    frame(
      0,
      `<div class="learn-split ${visualHtml ? "" : "no-visual"}">
        <div class="learn-ask">
          <div class="learn-companion">
            ${xiaoyunSVG({ mood: k === L.learn.length - 1 ? "cheer" : "happy" })}
            <span class="story-badge">第 ${k + 1} / ${L.learn.length} 页</span>
          </div>
          <div class="t">${esc(c.emoji ? `${c.emoji} ` : "")}${esc(c.title)}</div>
          <p>${esc(c.text)}</p>
          <div class="row" style="margin-top:4px">
            <button type="button" class="btn small milk speech-btn" data-say aria-label="听小云讲解本页">▷ 听小云讲</button>
          </div>
        </div>
        ${visualHtml ? `<div class="learn-visual">${visualHtml}</div>` : ""}
      </div>
      ${videoToggleHtml}
      <div class="learn-nav">
        <button type="button" class="btn milk" data-prev ${k === 0 ? "disabled" : ""}>‹ 上一页</button>
        <span class="chip">${k + 1} / ${L.learn.length}</span>
        <button type="button" class="btn go" data-next>${k + 1 < L.learn.length ? "下一页 ›" : "去动手练一练 →"}</button>
      </div>`
    );

    visualCleanup = bindVisualInteractions($app);
    $app.querySelector("[data-say]").onclick = () => speak(cardSpeechText(c));
    $app.querySelector("[data-prev]").onclick = () => { if (k > 0) learn(k - 1); };
    $app.querySelector("[data-next]").onclick = () => (k + 1 < L.learn.length ? learn(k + 1) : practice());

    const onArrow = (ev) => {
      if (ev.target && /INPUT|TEXTAREA|SELECT|BUTTON/.test(ev.target.tagName)) return;
      if (ev.key === "ArrowLeft" && k > 0) learn(k - 1);
      else if (ev.key === "ArrowRight") { if (k + 1 < L.learn.length) learn(k + 1); else practice(); }
    };
    window.addEventListener("keydown", onArrow);
    S.cleanup = () => {
      window.removeEventListener("keydown", onArrow);
      if (visualCleanup) { try { visualCleanup(); } catch {} visualCleanup = null; }
    };
  };

  const practice = () => {
    frame(1, `<p class="muted" style="margin-bottom:8px"><span class="chip">${esc(GAME_NAME[L.practice.type])}</span> ${esc(L.practice.prompt)}</p><div data-game></div>`);
    S.cleanup = runPractice($app.querySelector("[data-game]"), L.practice, (r) => {
      results.splice(0, results.length, ...r);
      battleIntro();
    });
  };

  const battleIntro = () => {
    frame(2, `<div class="learn-card">
      <div style="width:92px;margin:0 auto">${xiaoyunSVG({ mood: "curious" })}</div>
      <div class="t">准备好了吗？来试 ${L.battle.questions.length} 道小挑战</div>
      <p>一共有 ${L.battle.time_limit} 秒。看解释的时候会自动暂停计时，不用着急，看清楚再选。</p>
      <div style="margin-top:14px">
        <button type="button" class="btn go" data-go>开始小挑战　→</button>
      </div>
    </div>`);
    $app.querySelector("[data-go]").onclick = battle;
  };

  const battle = () => {
    frame(2, `<div data-battle></div>`);
    const practiceSnapshot = [...results];
    S.cleanup = runBattle(
      $app.querySelector("[data-battle]"),
      L.battle,
      { color: S.profile?.color, level: S.status?.level || 1 },
      (r) => {
        results.splice(0, results.length, ...practiceSnapshot, ...r);
        finish();
      }
    );
  };

  const finish = async () => {
    if (submitting) return;
    submitting = true;
    frame(3, `<div class="learn-card"><div class="emoji">☁️</div><p>小云正在整理今天的学习收获…</p></div>`);
    let res;
    try {
      res = await api(`/api/lessons/${L.id}/complete`, { results });
    } catch (e) {
      submitting = false;
      if (e instanceof ApiError && (e.status === 401 || e.status === 423)) { errorView(e); return; }
      frame(3, `<div class="learn-card">
        <div class="t">保存学习记录时网络没连上</div>
        <p class="muted">${esc(e.message)} · 刚才的答题结果还保留在本页，点下方按钮即可重新保存。</p>
        <div class="row" style="justify-content:center;margin-top:12px">
          <button type="button" class="btn go" data-retry-save>重新保存本次收获</button>
          <a class="btn milk" href="${esc(exitHash)}">返回目录</a>
        </div>
      </div>`);
      const rb = $app.querySelector("[data-retry-save]");
      if (rb) rb.onclick = () => finish();
      return;
    }

    S.status = res.status;
    invalidateProgressCache();
    if (res.stars === 3 || res.level_up || res.newly_graduated) void playSfx("win");

    frame(3, `<div class="reward">
      ${res.preview ? `<div class="preview-bar">家长预览完成：本次模拟得分未写入孩子的星级、零件、能量或复习题库。</div>` : ""}
      ${res.newly_graduated ? `<div class="grad-pill pop" style="font-size:15px;padding:5px 14px;margin-bottom:8px">🎓 恭喜本课达成「已毕业」！</div>` : ""}
      ${res.replayed_graduated ? `<div class="preview-bar">🎓 已毕业课程自愿重温完成（不计入今日必做任务）。</div>` : ""}
      <span class="story-badge">今天学会了什么</span>
      <h2 style="margin-top:8px">${esc(L.title)}</h2>
      <p style="max-width:540px;margin:6px auto 12px;font-size:18px;color:#235057">${esc(L.reward.card_text || L.intro)}</p>
      <div class="stars pop">${stars(res.stars)}</div>
      <p style="font-size:17.5px;font-weight:700;margin:4px 0 10px">答对 ${res.correct} / ${res.total} 题${res.preview || res.replayed_graduated ? "" : ` · 机甲能量 +⚡${res.energy_gained}`}</p>
      ${mechaSVG({ color: S.profile?.color, level: res.status.level })}
      ${res.level_up ? `<h3 class="pop" style="color:var(--good)">🎉 机库里的机甲升级啦！解锁「${esc(res.status.form)}」</h3>` : ""}
      <div class="grid2" style="max-width:560px;margin:10px auto;text-align:left">
        ${res.new_part ? `<div class="tcard pop">🔩 收入机库新零件：<b>${esc(res.new_part)}</b></div>` : ""}
        ${res.new_card ? `<div class="tcard pop" style="--c:#d9911a">🃏 点亮知识卡：<b>${esc(res.new_card)}</b><div class="muted">${esc(L.reward.card_text)}</div></div>` : ""}
      </div>
      ${!res.preview && !res.replayed_graduated && res.correct < res.total ? `<p class="muted">没答对的题小云已经收进「今日 → 复习」里，过几天再陪你温习一遍。</p>` : ""}
      ${res.newly_graduated ? `<p class="muted">已毕业的课不再每天重复占用时间，只会在第 30、90、180 天抽查 1 题哦。</p>` : ""}
      <div class="row" style="justify-content:center;margin-top:16px">
        <a class="btn go" href="${isParent ? "#/parent?tab=courses" : "#/"}">${isParent ? "返回家长课程目录" : "回今日首页"}</a>
        <a class="btn milk" href="${esc(exitHash)}">回模块目录</a>
      </div>
    </div>`);

    if (!res.preview) {
      speak(res.stars === 3 ? "做完啦！今天学得真清楚，去休息一会儿吧。" : "今天这一课完成啦，下次我们再一起看看！");
    }
  };

  learn(0);
}

function videoBlock(url) {
  if (!/^(https:\/\/|\/static\/|\/media\/)/i.test(url)) return "";
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return `<video src="${esc(url)}" controls playsinline style="width:100%;border-radius:16px"></video>`;
  return `<div style="position:relative;padding-top:56%;border-radius:16px;overflow:hidden"><iframe src="${esc(url)}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allowfullscreen></iframe></div>`;
}

// ---------- 试试声音视图（家长端入口） ----------
function soundCheckView() {
  const backTarget = S.priorHash && S.priorHash !== "#/sound-check"
    ? S.priorHash
    : (S.role === "parent" ? "#/parent" : "#/");
  render(`<div data-sc-mount></div>`, S.role === "parent" ? null : "#/", {
    shell: S.role === "parent" ? "parent" : "child",
  });
  S.cleanup = mountSoundCheckPanel($app.querySelector("[data-sc-mount]"), {
    showBack: true,
    onBack: () => go(backTarget),
  });
}

// ---------- 复习视图（页面保留，归属「今日」入口，兼容长期稀疏抽查） ----------
async function reviewView() {
  const d = await api("/api/review");
  if (!d.items.length) {
    render(`<section class="panel" style="text-align:center;padding:30px 24px">
      <div style="width:96px;margin:0 auto">${xiaoyunSVG({ mood: "happy" })}</div>
      <h2 style="margin-top:10px">今天没有需要复习的题</h2>
      <p class="muted" style="max-width:440px;margin:8px auto 18px">已学会并毕业的内容不会天天重复，只会在第 30、90、180 天抽查 1 道题保住记忆。</p>
      <a class="btn go" href="#/">回今日首页</a>
    </section>`, "#/");
    return;
  }
  const isParent = S.role === "parent";
  const spotCount = d.items.filter((it) => it.spot_check).length;
  let submitting = false;
  render(`<section class="panel">
    <div class="row spread">
      <h2>温故知新 · 共 ${d.items.length} 道题${spotCount ? `（含 ${spotCount} 道毕业抽查）` : ""}</h2>
      <a class="btn small milk" href="#/">‹ 回今日</a>
    </div>
    ${isParent ? `<div class="preview-bar">🧭 家长预览模式：复习作答不会修改孩子的间隔复习轮次或毕业状态。</div>` : ""}
    <p class="muted" style="margin-bottom:10px">常规错题按 1、2、4、7、15 天复习满 5 轮即掌握；已毕业课程在第 30/90/180 天抽查，答错会退回复习第 1 轮。</p>
    <div data-game></div>
  </section>`, "#/");

  const qs = d.items.map((it) => it.question);
  const meta = d.items.map((it) => ({
    lesson_title: it.lesson_title,
    stage: it.stage,
    spot_check: Boolean(it.spot_check),
    spot_days: it.spot_days || 30,
  }));
  const el = $app.querySelector("[data-game]");
  S.cleanup = runPractice(el, { type: "choice", questions: qs, meta }, async (r) => {
    if (submitting) return;
    submitting = true;
    const results = r.map((x, i) => ({ lesson_id: d.items[i].lesson_id, qkey: d.items[i].qkey, correct: x.correct }));
    try {
      const res = await api("/api/review", { results });
      invalidateProgressCache();
      if (res.correct === res.total) void playSfx("win");
      el.innerHTML = `<div class="learn-card">
        <div style="width:88px;margin:0 auto">${xiaoyunSVG({ mood: "cheer" })}</div>
        <div class="t" style="margin-top:8px">${res.preview ? "预览完成" : "今天的复习完成啦！"}</div>
        <p>答对 ${res.correct} / ${res.total} 题${res.preview ? "（未改动孩子复习记录）" : ` · 能量 +⚡${res.energy_gained}${res.mastered ? ` · 彻底掌握 ${res.mastered} 题` : ""}${res.graduated ? ` · 🎓 新毕业 ${res.graduated} 课` : ""}`}</p>
        ${!res.preview && res.demoted ? `<p class="muted" style="margin-top:6px">有 ${res.demoted} 道毕业抽查题没答对，已退回「复习中」第 1 轮，明天小云再陪你巩固一遍。</p>` : ""}
        <div style="margin-top:14px"><a class="btn go" href="#/">回今日首页</a></div>
      </div>`;
    } catch (e) {
      submitting = false;
      errorView(e);
    }
  });
}

// ---------- 机库 ----------
async function hangarView() {
  let d = S.cache.hangar;
  if (!d) {
    d = await api("/api/hangar");
    S.cache.hangar = d;
  }
  S.status = d.status;
  S.profile = d.profile;
  const st = d.status;
  const ownedPartsList = d.parts.filter((p) => p.owned);
  const lockedPartsList = d.parts.filter((p) => !p.owned);
  const ownedCardsList = d.cards.filter((c) => c.owned);
  const lockedCardsList = d.cards.filter((c) => !c.owned);

  const paint = () => {
    let tabBody = "";
    if (S.hangarTab === "badges") {
      tabBody = renderAchievementBadges(st, ownedPartsList.length, ownedCardsList.length);
    } else if (S.hangarTab === "parts") {
      const lockedShown = S.hangarShowAll ? lockedPartsList : lockedPartsList.slice(0, 12);
      tabBody = `<section class="panel">
        <div class="row spread">
          <h2>机甲零件册（已收集 ${ownedPartsList.length} / ${d.parts.length}）</h2>
          <span class="muted">每集齐 4 个零件，机甲进化下一形态</span>
        </div>
        ${ownedPartsList.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr));margin-top:10px">
          ${ownedPartsList.map((p) => `<div class="part" style="border-color:var(--${p.sector})">
            <b>🔩</b><div style="font-weight:700">${esc(p.name)}</div>
            <div class="muted" style="font-size:12px">${esc(p.lesson_title)}${p.graduated ? " · 🎓" : ""}</div>
          </div>`).join("")}
        </div>` : `<p class="muted" style="margin:10px 0">还没有零件哦，完成任意一节课的小挑战就能拿到第 1 个机甲零件！</p>`}
        ${lockedPartsList.length ? `<details class="done-shelf" ${ownedPartsList.length === 0 ? "open" : ""}>
          <summary>查看待收集零件（还有 ${lockedPartsList.length} 个）</summary>
          <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr));margin-top:10px">
            ${lockedShown.map((p) => `<a class="part off" href="#/lesson/${esc(p.lesson_id)}" style="text-decoration:none;color:inherit">
              <b>❔</b><div>待解锁</div><div class="muted" style="font-size:12px">${esc(p.lesson_title)}</div>
            </a>`).join("")}
          </div>
          ${!S.hangarShowAll && lockedPartsList.length > 12 ? `<div style="text-align:center;margin-top:10px">
            <button type="button" class="btn small milk" data-more-hangar>展开其余 ${lockedPartsList.length - 12} 个待收集零件</button>
          </div>` : ""}
        </details>` : ""}
      </section>`;
    } else {
      const lockedShown = S.hangarShowAll ? lockedCardsList : lockedCardsList.slice(0, 12);
      tabBody = `<section class="panel">
        <div class="row spread">
          <h2>知识收藏卡册（已点亮 ${ownedCardsList.length} / ${d.cards.length}）</h2>
          <span class="muted">每学完一课点亮一张专属知识卡</span>
        </div>
        ${ownedCardsList.length ? `<div class="grid" style="margin-top:10px">
          ${ownedCardsList.map((c) => `<div class="tcard" style="--c:var(--${c.sector})">
            <div class="t">🃏 ${esc(c.name)}${c.graduated ? " 🎓" : ""}</div>
            <div class="muted" style="margin-top:4px">${esc(c.text)}</div>
          </div>`).join("")}
        </div>` : `<p class="muted" style="margin:10px 0">完成第一节课后，第一张知识卡就会亮起来啦！</p>`}
        ${lockedCardsList.length ? `<details class="done-shelf" ${ownedCardsList.length === 0 ? "open" : ""}>
          <summary>查看未点亮的知识卡（还有 ${lockedCardsList.length} 张）</summary>
          <div class="grid" style="margin-top:10px">
            ${lockedShown.map((c) => `<a class="tcard off" href="#/lesson/${esc(c.lesson_id)}" style="--c:var(--${c.sector});text-decoration:none;color:inherit">
              <div class="t">🃏 待点亮</div>
              <div class="muted">完成「${esc(c.lesson_title)}」获得</div>
            </a>`).join("")}
          </div>
          ${!S.hangarShowAll && lockedCardsList.length > 12 ? `<div style="text-align:center;margin-top:10px">
            <button type="button" class="btn small milk" data-more-hangar>展开其余 ${lockedCardsList.length - 12} 张待点亮卡片</button>
          </div>` : ""}
        </details>` : ""}
      </section>`;
    }

    render(`
      <section class="panel" style="text-align:center">
        <div class="row" style="justify-content:center;gap:24px">
          <div style="width:150px">${mechaSVG({ color: d.profile.color, level: st.level })}</div>
          <div style="text-align:left;max-width:440px">
            <div class="row" style="gap:6px">
              <span class="story-badge">成长机甲收藏室 · ⚡ 能量 ${st.energy ?? 0}</span>
              <span class="grad-pill">🎓 已毕业 ${st.graduated_lessons ?? 0} 课</span>
            </div>
            <h2 style="margin-top:6px">${esc(d.profile.nickname)}号 · LV.${st.level} ${esc(st.form)}</h2>
            <p class="muted">${st.next_level_parts
              ? `已收集 ${st.parts} 个零件，再集齐 ${st.next_level_parts - st.parts} 个即可进化下一形态！`
              : "已集齐进化至最高终极形态！"}</p>
            <div class="chips-wrap" style="margin-top:8px">
              ${["见习", "战斗", "强化", "飞翼", "终极"].map((n, i) =>
                `<span class="chip" style="${i + 1 <= st.level ? "background:#d9efe3;color:#0b5d53;border-color:#8ec5b4" : ""}">${i + 1}·${n}</span>`
              ).join("")}
            </div>
          </div>
        </div>
        <div class="chips-wrap" style="justify-content:center;margin-top:14px">
          <button type="button" class="chip-btn ${S.hangarTab === "badges" ? "on" : ""}" data-htab="badges">🏅 荣誉勋章册</button>
          <button type="button" class="chip-btn ${S.hangarTab === "parts" ? "on" : ""}" data-htab="parts">🔩 机甲零件（${ownedPartsList.length}/${d.parts.length}）</button>
          <button type="button" class="chip-btn ${S.hangarTab === "cards" ? "on" : ""}" data-htab="cards">🃏 知识卡（${ownedCardsList.length}/${d.cards.length}）</button>
        </div>
      </section>
      ${tabBody}
    `, "#/hangar");

    $app.querySelectorAll("[data-htab]").forEach((b) => {
      b.onclick = () => {
        S.hangarTab = b.dataset.htab;
        S.hangarShowAll = false;
        paint();
      };
    });
    const moreBtn = $app.querySelector("[data-more-hangar]");
    if (moreBtn) moreBtn.onclick = () => { S.hangarShowAll = true; paint(); };
  };

  paint();
}

// ---------- 任务（线下活力任务，D31 顶级导航入口） ----------
async function offlineView() {
  let d = S.cache.offline;
  if (!d) {
    d = await api("/api/offline");
    S.cache.offline = d;
  }
  const label = {
    pending: "⏳ 已提交，等爸爸妈妈确认",
    approved: "✓ 已完成并获得能量",
    rejected: "↩️ 爸爸妈妈退回了，做好可以再提交一次",
  };
  const sorted = [...d.tasks].sort((a, b) => {
    const rank = (s) => (s === "pending" ? 0 : !s || s === "rejected" ? 1 : 2);
    return rank(a.status) - rank(b.status);
  });

  render(`<section class="panel">
    <div class="row spread">
      <div>
        <span class="story-badge">屏幕内外同样算数</span>
        <h2 style="margin-top:6px">现实生活小任务</h2>
      </div>
      <a class="btn small milk" href="#/">‹ 回今日</a>
    </div>
    <p class="muted" style="margin-bottom:12px">放下平板去运动、搭积木、练球、共读或整理房间，做完点「我完成了」，爸爸妈妈确认后发放机甲能量 ⚡。</p>
    <div class="grid">${sorted.map((t) => `<div class="card" style="--c:var(--good);cursor:default">
      <div class="row spread"><span class="big">${esc(t.emoji)}</span><span class="chip">⚡ +${t.energy}</span></div>
      <div class="t" style="margin-top:6px">${esc(t.title)}</div>
      ${t.status && t.status !== "rejected"
        ? `<p class="muted" style="margin-top:8px;font-weight:700">${label[t.status]}</p>`
        : `${t.status ? `<p class="muted" style="margin:6px 0">${label[t.status]}</p>` : ""}<button type="button" class="btn small go" style="margin-top:10px" data-t="${esc(t.id)}">我完成了</button>`}
    </div>`).join("")}</div>
  </section>`, "#/offline");

  $app.querySelectorAll("[data-t]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      await api(`/api/offline/${b.dataset.t}`, {});
      invalidateProgressCache();
      void playSfx("ok");
      toast("已提交，快去告诉爸爸妈妈确认吧！");
      offlineView();
    } catch (e) {
      b.disabled = false;
      errorView(e);
    }
  }));
}

// ---------- 英语卡牌大冒险 & 数学思维特训营 ----------
async function englishQuestView(mode = "hub") {
  let data = S.cache.eq;
  if (!data) {
    data = await api("/api/english-quest");
    S.cache.eq = data;
  }
  const isParent = S.role === "parent";
  render(`<div data-eq-root></div>`, null, { shell: "classroom" });
  S.cleanup = mountEnglishQuest($app.querySelector("[data-eq-root]"), data, {
    initialMode: mode,
    preview: isParent,
    onReward: (r) => {
      if (!isParent && r.status) {
        S.status = r.status;
        invalidateProgressCache();
      }
    },
    onToast: (msg) => toast(msg, 2600),
  });
}

async function mathGymView(mode = "hub") {
  const isParent = S.role === "parent";
  render(`<div data-mg-root></div>`, null, { shell: "classroom" });
  S.cleanup = mountMathGym($app.querySelector("[data-mg-root]"), {
    initialMode: mode,
    preview: isParent,
    onReward: (r) => {
      if (!isParent && r.status) {
        S.status = r.status;
        invalidateProgressCache();
      }
    },
    onToast: (msg) => toast(msg, 2600),
  });
}

async function literatureHallView(mode = "hub") {
  let data = S.cache.lit;
  if (!data) {
    data = await api("/api/literature-hall");
    S.cache.lit = data;
  }
  const isParent = S.role === "parent";
  render(`<div data-lh-root></div>`, null, { shell: "classroom" });
  S.cleanup = mountLiteratureHall($app.querySelector("[data-lh-root]"), data, {
    initialMode: mode,
    preview: isParent,
    onReward: (r) => {
      if (!isParent && r.status) {
        S.status = r.status;
        invalidateProgressCache();
      }
    },
    onToast: (msg) => toast(msg, 2600),
  });
}

// ---------- 小云问答教官（本期按任务单保持不变） ----------
const COACH_STARTERS = [
  "破十法怎么算退位减法？",
  "太阳系有哪八大行星？",
  "遇到陌生人敲门怎么办？",
];
const coachHistory = [];

async function coachView() {
  const renderChat = () => {
    const box = $app.querySelector("[data-chat]");
    if (!box) return;
    if (!coachHistory.length) {
      box.innerHTML = `<div class="bubble bot">你好呀！学习或生活里有什么好奇的小问题，都可以点上面的卡片或写下来问小云哦。</div>`;
      return;
    }
    box.innerHTML = coachHistory.map((m, idx) => m.who === "me"
      ? `<div class="bubble me">${esc(m.text)}</div>`
      : `<div class="bubble bot ${m.blocked ? "blocked" : ""}">
          <div>${esc(m.text)}</div>
          <div class="row spread" style="margin-top:6px">
            <span class="muted" style="font-size:12.5px">${m.blocked ? "🛡️ 安全提醒" : m.offline ? "📘 课内知识卡" : "☁️ 小云教官"}</span>
            <button type="button" class="hud-btn speech-btn" data-say-idx="${idx}" aria-label="朗读回答">▷ 听</button>
          </div></div>`).join("");
    box.querySelectorAll("[data-say-idx]").forEach((b) => (b.onclick = () => speak(coachHistory[+b.dataset.sayIdx].text)));
    box.scrollTop = box.scrollHeight;
  };

  render(`<section class="panel">
    <div class="row spread">
      <div class="row">
        <div style="width:60px">${xiaoyunSVG({ mood: "curious" })}</div>
        <div>
          <h2 style="margin:0">小云问答教官</h2>
          <p class="muted" style="margin:2px 0 0">简短好懂；遇到身体不舒服或安全问题一定要先找爸爸妈妈。</p>
        </div>
      </div>
      <a class="btn small milk" href="#/explore">‹ 回探索</a>
    </div>
    <div class="chips-wrap" style="margin-top:10px">${COACH_STARTERS.map((q) => `<button type="button" class="chip-btn" data-quick="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <div class="chat-box" data-chat></div>
    <form data-cform class="row">
      <input data-q maxlength="120" placeholder="输入你想问的小问题…" style="flex:1;min-width:180px">
      <button class="btn go" type="submit" data-send>提问</button>
    </form>
  </section>`, "#/explore");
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
      void playSfx(res.blocked ? "bad" : "ok");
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

// ---------- 家长独立管理总览（五模块统计 + 出生年月/学段设置 + 手动毕业/重新学习） ----------
async function parentView(initTab = "") {
  if (S.role !== "parent") {
    render(`<div class="panel"><h2>需要家长登录</h2><a class="btn go" href="#/login">去登录</a></div>`, null, { shell: "none" });
    return;
  }
  const validTabs = ["overview", "report", "courses", "schedule", "account", "sound"];
  if (validTabs.includes(initTab)) S.parentTab = initTab;

  const d = await api("/api/parent/overview");
  const lim = d.limits, p = d.profile;
  const ai = d.ai || { status: {}, limits: {}, usage: {}, logs: [], drafts: [] };
  const todayUsed = d.screen.length ? d.screen[d.screen.length - 1].minutes : 0;
  const todayLimit = lim.daily_limit_min + (d.bonus_today || 0);
  const pendingDrafts = (ai.drafts || []).filter((dr) => dr.status === "draft");
  const todoCount = d.pending_offline.length + pendingDrafts.length;

  let courseQuery = "";
  let courseSector = "ALL";

  const paintParent = () => {
    S.parentDirty = false;
    if (S.cleanup) { try { S.cleanup(); } catch {} S.cleanup = null; }

    const navDefs = [
      ["overview", "📋 总览与待办", todoCount],
      ["report", "📊 学习报告", 0],
      ["courses", "📚 课程与毕业", pendingDrafts.length],
      ["schedule", "⏰ 作息与时长", 0],
      ["account", "🔐 档案与隐私", d.has_initial_password_file ? 1 : 0],
      ["sound", "♫ 试试声音", 0],
    ];

    let sectionHtml = "";

    if (S.parentTab === "overview") {
      const pendingPanelHtml = `
        <section class="panel parent-todo-panel">
          <div class="row spread">
            <h3>待确认的线下任务（${d.pending_offline.length}）</h3>
            ${d.pending_offline.length ? `<span class="chip">待处理</span>` : ""}
          </div>
          ${d.pending_offline.length ? d.pending_offline.map((o) => `
            <div class="sc-row" style="margin:6px 0 2px">
              <div><b>${esc(o.title)}</b><small style="display:block;color:var(--muted)">${esc(o.day)} · 孩子已提交完成申请</small></div>
              <div class="row" style="gap:6px">
                <button type="button" class="btn small go" data-ok="${o.id}">✓ 确认并发能量</button>
                <button type="button" class="btn small ghost" data-no="${o.id}">退回</button>
              </div>
            </div>`).join("") : `<p class="muted" style="margin-top:4px">暂无待确认的线下任务。</p>`}
        </section>`;

      const kpisHtml = `
        <div class="parent-kpis">
          <div class="pkpi-card">
            <small>今日已用屏幕时长</small>
            <b>${todayUsed} / ${todayLimit} 分钟</b>
            <div class="row" style="margin-top:6px;gap:6px">
              <button type="button" class="chip-btn" data-quick-bonus="10">+10 分钟</button>
              <button type="button" class="chip-btn" data-go-ptab="schedule">作息</button>
            </div>
          </div>
          <div class="pkpi-card">
            <small>当前学段 / 已毕业</small>
            <b>${esc(p.stage || "G1A")} · ${d.graduated_count || 0} 课</b>
            <button type="button" class="chip-btn" data-go-ptab="account" style="margin-top:6px">${esc(p.stage_name || "一年级上")} · 档案设置</button>
          </div>
          <div class="pkpi-card">
            <small>待复习题 / 连学</small>
            <b>${d.review_items} 题 · ${d.status.streak_days || 0} 天</b>
            <span class="muted" style="font-size:12.5px">待审任务 ${d.pending_offline.length} · 草稿 ${pendingDrafts.length}</span>
          </div>
        </div>`;

      sectionHtml = `
        ${kpisHtml}
        ${pendingPanelHtml}
        ${d.has_initial_password_file ? `<div class="notice-bar">
          🔐 <b>首次安全提醒：</b>检测到本机仍保留明文 <code>data/初始密码.txt</code>，建议修改口令后删除。
          <button type="button" class="chip-btn" data-go-ptab="account" style="margin-left:6px">去修改口令 ›</button>
        </div>` : ""}

        <div class="grid2">
          <section class="panel">
            <h3>快速预览示范课与训练营（只读零污染）</h3>
            <p class="muted" style="margin-bottom:10px">在家长模式下体验课程或训练营不会写入孩子成绩，也不会改动本机最佳纪录。</p>
            <div class="chips-wrap">
              <a class="chip-btn" href="#/lesson/pro-01?from=%23%2Fparent">⭐ 数学：凑十法全课</a>
              <a class="chip-btn" href="#/lesson/pro-29?from=%23%2Fparent">🗣️ 英语：跟读口语课</a>
              <a class="chip-btn" href="#/lesson/gen-01?from=%23%2Fparent">🌳 科学：四季里的树</a>
              <a class="chip-btn" href="#/lesson/tech-04?from=%23%2Fparent">🧱 科技：三角稳固塔</a>
              <a class="chip-btn" href="#/lesson/tech-13?from=%23%2Fparent">🤖 科技：双轮智能车</a>
              <a class="chip-btn" href="#/math-gym">🧠 数学思维馆</a>
              <a class="chip-btn" href="#/english-quest">🃏 英语短语馆</a>
              <a class="chip-btn" href="#/literature-hall">📖 文思文学馆</a>
            </div>
          </section>
          <section class="panel">
            <h3>设备声音与 iPad 播放自检</h3>
            <p class="muted" style="margin-bottom:10px">排障工具已集中至家长端：可逐项测试静态短音、合成琴音、C1/E3 样音、本机朗读与跟读回放。</p>
            <button type="button" class="btn small milk" data-go-ptab="sound">♫ 打开五路声音诊断面板</button>
          </section>
        </div>`;
    } else if (S.parentTab === "report") {
      const maxMin = Math.max(lim.daily_limit_min, ...d.screen.map((x) => x.minutes), 10);
      const skillAcc = Object.fromEntries(d.skills.map((s) => [s.id, s]));
      const skStates = d.skill_states || {};
      const stateZh = { not_started: "未开始", learning: "学习中", reviewing: "复习中", mastered: "已掌握", graduated: "已毕业" };
      const covered = new Set(d.covered_skills || []);
      const skillMapHtml = (d.skill_groups || []).map((g) => `
        <div style="margin-bottom:8px">
          <div class="muted"><b>${esc(SECTOR_SHORT[g.sector] || g.sector)}${g.group ? ` · ${esc(g.group)}` : ""} · ${esc(g.subject)}</b>（${esc(g.basis)}）</div>
          <div class="skill-grid">${g.skills.map((sk) => {
            const rec = skillAcc[sk.id];
            const stCode = skStates[sk.id] || "not_started";
            const hasLesson = covered.has(sk.id);
            let cls = "", tag = stateZh[stCode] || "未开始";
            if (!hasLesson) { cls = "planned"; tag = "规划中"; }
            else if (stCode === "graduated" || stCode === "mastered") { cls = "mastered"; tag = `${stateZh[stCode]}${rec ? ` · ${rec.accuracy}%` : ""}`; }
            else if (stCode === "reviewing" || (rec && rec.accuracy < 80)) { cls = "weak"; tag = `${stateZh[stCode]}${rec ? ` · ${rec.accuracy}%（${rec.n}题）` : ""}`; }
            else if (rec) { tag = `${stateZh[stCode]} · ${rec.accuracy}%（${rec.n}题）`; }
            return `<span class="skill-pill ${cls}">${esc(sk.id)} ${esc(sk.name)}（${esc(sk.stage || "G1A")}）· ${tag}</span>`;
          }).join("")}</div>
        </div>`).join("");

      sectionHtml = `
        <section class="panel">
          <h3>五大探索模块学习概况</h3>
          ${renderParentRadarSVG(d)}
          <div class="grid2" style="margin-top:14px">
            <div>
              <h3>近 7 天使用时长（分钟）</h3>
              <div class="bars">${d.screen.map((x) => `<div><span>${x.minutes}</span><i style="height:${(x.minutes / maxMin) * 90}%"></i>${x.day.slice(5)}</div>`).join("")}</div>
            </div>
            <div>
              <h3>五大探索模块进度与历史正确率</h3>
              <div class="table-wrap"><table>
                <tr><th>探索模块</th><th>已学/总课</th><th>已毕业</th><th>正确率</th></tr>
                ${d.sectors.map((s) => `<tr>
                  <td>${esc(s.name)}</td>
                  <td>${s.total === 0 ? "即将开放" : `${s.done} / ${s.total}`}</td>
                  <td>${s.total === 0 ? "—" : `${s.graduated || 0} 课`}</td>
                  <td>${s.accuracy === null ? "未作答" : `${s.accuracy}%`}</td>
                </tr>`).join("")}
              </table></div>
            </div>
          </div>
        </section>

        <section class="panel">
          <h3>已作答能力点五态明细（同时标注题量）</h3>
          ${d.skills.length
            ? `<div class="table-wrap"><table>
                <tr><th>能力点</th><th>状态</th><th style="width:32%">掌握度</th><th>正确率与题量</th></tr>
                ${d.skills.map((s) => `<tr>
                  <td>${esc(s.id)} ${esc(s.name)}</td>
                  <td><span class="state-pill st-${esc(s.state || "learning")}">${esc(s.state_label || "学习中")}</span></td>
                  <td><div class="bar ${s.accuracy < 70 ? "orange" : ""}"><i style="width:${s.accuracy}%"></i></div></td>
                  <td>${s.accuracy}%（共 ${s.n} 题）</td>
                </tr>`).join("")}
              </table></div>`
            : `<p class="muted">目前还没有答题记录，零数据不做能力强弱推断。</p>`}
          <details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-weight:700">展开全部 ${(d.skill_groups || []).reduce((acc, g) => acc + (g.skills ? g.skills.length : 0), 0)} 项课标能力点五态覆盖表</summary><div style="margin-top:8px">${skillMapHtml}</div></details>
        </section>

        <section class="panel">
          <h3>身高体重成长档案</h3>
          <div class="grid2">
            <div><label>身高（cm）</label><input type="number" step="0.1" data-g="height_cm"></div>
            <div><label>体重（kg）</label><input type="number" step="0.1" data-g="weight_kg"></div>
          </div>
          <label>成长备注</label>
          <input data-g="note" maxlength="200" placeholder="例如：新学期体检记录">
          <button type="button" class="btn small go" data-save-g style="margin-top:10px">添加成长记录</button>
          ${d.growth.length ? `<div class="table-wrap" style="margin-top:12px"><table>
            <tr><th>日期</th><th>身高(cm)</th><th>体重(kg)</th><th>备注</th><th>操作</th></tr>
            ${d.growth.map((g) => `<tr><td>${esc(g.day)}</td><td>${g.height_cm ?? "—"}</td><td>${g.weight_kg ?? "—"}</td><td>${esc(g.note)}</td><td><button type="button" class="btn small ghost" data-del-g="${g.id}">删除</button></td></tr>`).join("")}
          </table></div>` : ""}
        </section>`;
    } else if (S.parentTab === "courses") {
      const skillOpts = (d.skill_groups || []).flatMap((g) => g.skills.map((s) =>
        `<option value="${esc(s.id)}">${esc(SECTOR_SHORT[g.sector] || g.sector)} · ${esc(g.subject)} · ${esc(s.id)} ${esc(s.name)}</option>`
      )).join("");
      const draftRows = (ai.drafts || []).map((dr) => `
        <tr>
          <td><b>${esc(dr.lesson_id)}</b> ${esc(dr.title)}<div class="muted" style="font-size:12.5px">${esc(dr.subject)} · ${esc(dr.source)}</div></td>
          <td>${dr.status === "draft" ? "⏳ 待审核" : dr.status === "published" ? "✓ 已上架" : "已退回"}</td>
          <td>
            <button type="button" class="btn small ghost" data-view-draft="${dr.id}">查看 JSON</button>
            ${dr.status === "draft" ? `<button type="button" class="btn small go" data-pub-draft="${dr.id}">审核上架</button> <button type="button" class="btn small ghost" data-rej-draft="${dr.id}">退回</button>` : ""}
          </td>
        </tr>`).join("");

      sectionHtml = `
        <section class="panel">
          <h3>内容工坊（生成 → 自动校验 → 家长审核热上架）</h3>
          <div class="grid2">
            <div><label>挂接课标能力点</label><select data-ws="skill_id">${skillOpts}</select></div>
            <div><label>互动练习模板</label><select data-ws="game_type">${Object.entries(GAME_NAME).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
          </div>
          <label>故事场景提示（可选）</label>
          <input data-ws="topic_hint" maxlength="100" placeholder="例如：用小云果园分苹果讲 20 以内退位减法">
          <div class="row" style="margin-top:10px">
            <button type="button" class="btn small orange" data-gen-draft>✨ AI 生成待审课程草稿</button>
          </div>
          <details style="margin-top:10px"><summary class="muted" style="cursor:pointer;font-weight:700">或手动粘贴课程 JSON 导入草稿</summary>
            <textarea data-manual-json rows="5" placeholder="粘贴符合 Lesson 模型的 JSON（含 sector / group / stage）…" style="margin-top:6px"></textarea>
            <button type="button" class="btn small milk" data-save-manual style="margin-top:8px">校验并保存草稿</button>
          </details>
          <div data-draft-preview></div>
          ${draftRows ? `<div class="table-wrap" style="margin-top:10px"><table><tr><th>课程草稿</th><th>状态</th><th>操作</th></tr>${draftRows}</table></div>` : `<p class="muted" style="margin-top:10px">当前没有待审草稿。</p>`}
        </section>

        <section class="panel">
          <div class="row spread">
            <div>
              <h3>全部课程目录、毕业状态管理与只读预览（共 ${d.lessons.length} 节）</h3>
              <p class="muted" style="font-size:13.5px">孩子在学校已学会的课程可手动「标记毕业」（不再进今日必做，仅按 30/90/180 天稀疏抽查），也可随时点「重新学习」。</p>
            </div>
            <div class="row" style="gap:6px">
              <a class="chip-btn" href="#/math-gym">预览数学馆</a>
              <a class="chip-btn" href="#/english-quest">预览英语馆</a>
              <a class="chip-btn" href="#/literature-hall">预览文学馆</a>
            </div>
          </div>
          <div class="grid2" style="margin:8px 0 12px">
            <input data-course-q placeholder="搜索课名、分组或编号（如：凑十、自然数理、G1B、pro-01）…" value="${esc(courseQuery)}">
            <select data-course-sec>
              <option value="ALL">全部探索模块（${d.lessons.length} 节）</option>
              ${d.sectors.map((sec) => `<option value="${esc(sec.key)}" ${courseSector === sec.key ? "selected" : ""}>${esc(sec.name)}（${sec.total} 节）</option>`).join("")}
            </select>
          </div>
          <div class="table-wrap" data-course-table></div>
        </section>`;
    } else if (S.parentTab === "schedule") {
      sectionHtml = `
        <section class="panel" data-dirty-scope>
          <h3>每日时长与护眼作息设置</h3>
          <p class="muted" style="margin-bottom:10px">到达上限或夜间休眠时间后，孩子端会自动停止声音并进入休息锁屏。</p>
          <div class="grid2">
            <div><label>每日学习上限（分钟，5–240）</label><input type="number" data-f="daily_limit_min" value="${lim.daily_limit_min}" min="5" max="240"></div>
            <div><label>今日临时额外加时（分钟，0–120）</label><input type="number" data-f="bonus_today" value="${d.bonus_today}" min="0" max="120"></div>
            <div><label>晚上几点后进入休眠（17–24）</label><input type="number" data-f="night_lock_hour" value="${lim.night_lock_hour}" min="17" max="24"></div>
            <div><label>早上几点后开放（0–12）</label><input type="number" data-f="morning_open_hour" value="${lim.morning_open_hour}" min="0" max="12"></div>
            <div><label>连续学习几分钟提醒远眺休息（5–60）</label><input type="number" data-f="rest_every_min" value="${lim.rest_every_min}" min="5" max="60"></div>
          </div>
          <button type="button" class="btn go" data-save-lim style="margin-top:14px">保存作息设置</button>
        </section>`;
    } else if (S.parentTab === "account") {
      const st = ai.status || {}, alim = ai.limits || {}, u = ai.usage || {};
      const stageOpts = (d.stages || []).map((sg) =>
        `<option value="${esc(sg.code)}" ${p.stage_override === sg.code ? "selected" : ""}>手动指定：${esc(sg.name)}（${esc(sg.code)}）</option>`
      ).join("");
      const logRows = (ai.logs || []).map((l) => `
        <tr><td>${esc(l.day)}</td><td>${esc(l.prompt)}</td><td>${esc(l.reply)}</td>
          <td>${l.blocked ? "🛡️ 护栏拦截" : esc(l.provider || "正常")}</td></tr>`).join("");

      sectionHtml = `
        ${d.has_initial_password_file ? `<div class="notice-bar">🔐 本机 <code>data/初始密码.txt</code> 尚未删除。请在下方修改口令后手动删除该明文文件。</div>` : ""}

        <section class="panel" data-dirty-scope>
          <div class="row spread">
            <h3>孩子成长档案与学段设置（D33）</h3>
            <span class="stage-pill">当前生效学段：${esc(p.stage_name || "一年级上")}（${esc(p.stage || "G1A")}）</span>
          </div>
          <p class="muted" style="margin-bottom:8px">隐私保护：出生年月仅保存在本机 <code>data/yanwustudy.db</code>，绝不写入日志、外发接口或返回给孩子端。学段规则：9 月 1 日前满 6 周岁入一年级，每年 9 月升学年、2 月切换下学期。</p>
          <div class="grid2">
            <div><label>昵称</label><input data-p="nickname" value="${esc(p.nickname)}" maxlength="12"></div>
            <div><label>英文名</label><input data-p="en_name" value="${esc(p.en_name)}" maxlength="20"></div>
            <div>
              <label>出生年月（仅存本机，如 YYYY-MM）</label>
              <input type="month" data-p="birth_date" value="${esc((p.birth_date || "").slice(0, 7))}" placeholder="YYYY-MM">
            </div>
            <div>
              <label>学段模式（自动推算 / 家长手动覆盖）</label>
              <select data-p="stage_override">
                <option value="" ${!p.stage_override ? "selected" : ""}>按出生年月自动推算（推算值：${esc(p.auto_stage_name || "一年级上")} ${esc(p.auto_stage || "G1A")}）</option>
                ${stageOpts}
              </select>
            </div>
            <div>
              <label>机库机甲主色</label>
              <input type="color" data-p="color" value="${esc(p.color)}">
              <div class="swatches">${MECHA_PRESETS.map(([hex, name]) =>
                `<button type="button" class="swatch ${p.color.toLowerCase() === hex ? "on" : ""}" style="background:${hex}" data-swatch="${hex}" title="${name}" aria-label="${name}"></button>`
              ).join("")}</div>
            </div>
            <div><label>兴趣爱好</label><input data-p="interests" value="${esc(p.interests)}" maxlength="100"></div>
          </div>
          <label>阶段小目标（展示在机库）</label>
          <input data-p="goal" value="${esc(p.goal)}" maxlength="100">
          <button type="button" class="btn small go" data-save-p style="margin-top:12px">保存档案与学段设置</button>
        </section>

        <section class="panel">
          <h3>修改登录口令（自动踢出旧设备会话）</h3>
          <div class="grid2">
            <div>
              <label>新的孩子 4 位数字口令</label>
              <input data-pin inputmode="numeric" maxlength="4" placeholder="4 位纯数字">
              <button type="button" class="btn small milk" data-save-pin style="margin-top:8px">更新孩子 PIN</button>
            </div>
            <div>
              <label>新的家长密码（至少 8 位）</label>
              <input type="password" data-ppw autocomplete="new-password" placeholder="至少 8 位字符">
              <button type="button" class="btn small milk" data-save-ppw style="margin-top:8px">更新家长密码</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <h3>只读成就分享卡</h3>
          <p class="muted">生成 7 天有效的只读页面，仅展示昵称、机甲等级与通关星数，不含任何个人档案与出生年月。当前有效链接：<b>${d.active_shares ?? 0}</b> 条。</p>
          <div class="row" style="margin-top:10px">
            <button type="button" class="btn small orange" data-share>生成分享链接</button>
            ${d.active_shares ? `<button type="button" class="btn small ghost" data-revoke-share>作废全部已发链接</button>` : ""}
          </div>
          <p data-share-out style="word-break:break-all;margin-top:8px"></p>
        </section>

        <section class="panel" data-dirty-scope>
          <h3>AI 问答护栏与每日预算</h3>
          <div class="chips-wrap">
            <span class="chip">主线路：${st.primary_configured ? "✓ 已配置" : "未配置（使用离线知识卡）"}</span>
            <span class="chip">备线路：${st.backup_configured ? "✓ 已配置" : "未配置"}</span>
            <span class="chip">今日调用：${u.calls ?? 0} / ${alim.daily_calls ?? 20}</span>
            <span class="chip">今日费用：¥${u.cost_cny ?? 0} / ¥${alim.daily_budget_cny ?? 2}</span>
          </div>
          <div class="grid2">
            <div><label>每日调用上限（1–500）</label><input type="number" data-ai="daily_calls" value="${alim.daily_calls ?? 20}" min="1" max="500"></div>
            <div><label>每日预算上限（元，0.1–100）</label><input type="number" step="0.1" data-ai="daily_budget_cny" value="${alim.daily_budget_cny ?? 2}" min="0.1" max="100"></div>
          </div>
          <label class="check-row"><input type="checkbox" data-ai-en ${alim.coach_enabled !== false ? "checked" : ""}> 允许孩子使用小云问答教官</label>
          <button type="button" class="btn small go" data-save-ai style="margin-top:10px">保存 AI 护栏设置</button>
          <details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-weight:700">查看近期提问审计记录（${(ai.logs || []).length} 条）</summary>
            ${logRows ? `<div class="table-wrap" style="margin-top:8px"><table><tr><th>日期</th><th>孩子提问</th><th>教官回复</th><th>状态</th></tr>${logRows}</table></div>` : `<p class="muted" style="margin-top:6px">暂无提问记录</p>`}
          </details>
        </section>`;
    } else if (S.parentTab === "sound") {
      sectionHtml = `<div data-parent-sound></div>`;
    }

    render(`
      <div class="parent-layout">
        <aside class="parent-nav" aria-label="家长管理分区">
          ${navDefs.map(([k, label, badge]) => `
            <button type="button" class="${S.parentTab === k ? "on" : ""}" data-ptab="${k}">
              <span>${label}</span>
              ${badge > 0 ? `<span class="parent-badge">${badge}</span>` : ""}
            </button>`).join("")}
        </aside>
        <div class="parent-main">${sectionHtml}</div>
      </div>
    `, null, { shell: "parent" });

    $app.querySelectorAll("[data-dirty-scope] input, [data-dirty-scope] select, [data-dirty-scope] textarea").forEach((inp) => {
      inp.addEventListener("input", () => { S.parentDirty = true; });
      inp.addEventListener("change", () => { S.parentDirty = true; });
    });

    const switchTab = (nextTab) => {
      if (nextTab === S.parentTab) return;
      if (S.parentDirty && !window.confirm("当前分区有尚未保存的修改，确定离开吗？")) return;
      S.parentTab = nextTab;
      history.replaceState(null, "", `#/parent?tab=${encodeURIComponent(nextTab)}`);
      paintParent();
    };

    $app.querySelectorAll("[data-ptab]").forEach((b) => { b.onclick = () => switchTab(b.dataset.ptab); });
    $app.querySelectorAll("[data-go-ptab]").forEach((b) => { b.onclick = () => switchTab(b.dataset.goPtab); });

    const val = (sel) => [...$app.querySelectorAll(sel)];
    const act = async (fn, okMsg) => {
      try {
        await fn();
        S.parentDirty = false;
        invalidateProgressCache();
        toast(okMsg);
        parentView(S.parentTab);
      } catch (e) {
        toast(e.message, 3500);
      }
    };

    if (S.parentTab === "sound") {
      S.cleanup = mountSoundCheckPanel($app.querySelector("[data-parent-sound]"), { showBack: false });
    }

    const bonusBtn = $app.querySelector("[data-quick-bonus]");
    if (bonusBtn) {
      bonusBtn.onclick = () => act(() => api("/api/parent/settings", {
        ...lim,
        bonus_today: Math.min(120, (d.bonus_today || 0) + Number(bonusBtn.dataset.quickBonus)),
      }), "已为今天临时延长 10 分钟");
    }

    $app.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = () => act(() => api(`/api/parent/offline/${b.dataset.ok}`, { approve: true }), "已确认并发放能量")));
    $app.querySelectorAll("[data-no]").forEach((b) => (b.onclick = () => act(() => api(`/api/parent/offline/${b.dataset.no}`, { approve: false }), "已退回该项任务")));

    const saveLimBtn = $app.querySelector("[data-save-lim]");
    if (saveLimBtn) {
      saveLimBtn.onclick = () => {
        const inputs = val("[data-f]");
        if (inputs.some((i) => i.value === "" || Number.isNaN(+i.value))) { toast("请填全所有时长数字", 3000); return; }
        act(() => api("/api/parent/settings", Object.fromEntries(inputs.map((i) => [i.dataset.f, +i.value]))), "作息设置已保存");
      };
    }

    const saveG = $app.querySelector("[data-save-g]");
    if (saveG) {
      saveG.onclick = () => act(() => api("/api/parent/growth", Object.fromEntries(val("[data-g]").map((i) =>
        [i.dataset.g, i.dataset.g === "note" ? i.value.trim() : (i.value === "" ? null : +i.value)]
      ))), "成长记录已添加");
    }
    $app.querySelectorAll("[data-del-g]").forEach((b) => {
      b.onclick = () => {
        if (!window.confirm("确定删除这条成长记录吗？")) return;
        act(() => api(`/api/parent/growth/${b.dataset.delG}`, undefined, "DELETE"), "记录已删除");
      };
    });

    if (S.parentTab === "courses") {
      const renderCourseRows = () => {
        const q = courseQuery.trim().toLowerCase();
        const filtered = d.lessons.filter((l) => {
          if (courseSector !== "ALL" && l.sector !== courseSector) return false;
          if (!q) return true;
          return `${l.id} ${l.title} ${l.subject} ${l.group || ""} ${l.stage || ""}`.toLowerCase().includes(q);
        });
        const tbl = $app.querySelector("[data-course-table]");
        if (!tbl) return;
        tbl.innerHTML = filtered.length
          ? `<table>
              <tr><th>模块与分组</th><th>课名与学段</th><th>状态</th><th>管理与预览</th></tr>
              ${filtered.map((l) => `<tr>
                <td>${SECTOR_EMOJI[l.sector] || "📘"} ${esc(SECTOR_SHORT[l.sector] || l.sector)}${l.group ? `<div class="muted" style="font-size:12px">${esc(l.group)} · ${esc(l.subject)}</div>` : `<div class="muted" style="font-size:12px">${esc(l.subject)}</div>`}</td>
                <td>
                  <b>${esc(l.title)}</b>
                  <span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}</span>
                  <div class="muted" style="font-size:12.5px">${esc(l.id)} · ${esc(GAME_NAME[l.game] || l.game)}</div>
                </td>
                <td><span class="state-pill st-${esc(l.state || "not_started")}">${l.graduated ? "🎓 " : ""}${esc(l.state_label || "未开始")}</span></td>
                <td>
                  <div class="row" style="gap:6px">
                    <a class="chip-btn" href="#/lesson/${esc(l.id)}?from=${encodeURIComponent("#/parent?tab=courses")}">只读预览</a>
                    ${l.graduated
                      ? `<button type="button" class="chip-btn" data-grad-act="relearn" data-grad-id="${esc(l.id)}">↺ 重新学习</button>`
                      : `<button type="button" class="chip-btn" data-grad-act="graduate" data-grad-id="${esc(l.id)}">🎓 标记毕业</button>`}
                    ${!l.graduated && l.state !== "not_started"
                      ? `<button type="button" class="chip-btn" data-grad-act="relearn" data-grad-id="${esc(l.id)}">重置</button>`
                      : ""}
                  </div>
                </td>
              </tr>`).join("")}
            </table>`
          : `<p class="muted">没有找到匹配的课程。</p>`;

        tbl.querySelectorAll("[data-grad-act]").forEach((btn) => {
          btn.onclick = () => {
            const lid = btn.dataset.gradId;
            const action = btn.dataset.gradAct;
            if (action === "relearn" && !window.confirm("重新学习将清除该课的已毕业标记与进度，让课程重新回到孩子可学列表，确定吗？")) {
              return;
            }
            act(
              () => api(`/api/parent/lessons/${encodeURIComponent(lid)}/graduation`, { action }),
              action === "graduate" ? "已标记为毕业，不再占用今日必做" : "已重置为重新学习状态"
            );
          };
        });
      };
      renderCourseRows();
      const qInp = $app.querySelector("[data-course-q]");
      const secSel = $app.querySelector("[data-course-sec]");
      if (qInp) qInp.oninput = () => { courseQuery = qInp.value; renderCourseRows(); };
      if (secSel) secSel.onchange = () => { courseSector = secSel.value; renderCourseRows(); };
      bindParentWorkshopHandlers(act);
    }

    if (S.parentTab === "account") {
      $app.querySelectorAll("[data-swatch]").forEach((b) => (b.onclick = () => {
        const colorInput = $app.querySelector('[data-p="color"]');
        colorInput.value = b.dataset.swatch;
        S.parentDirty = true;
        $app.querySelectorAll("[data-swatch]").forEach((x) => x.classList.toggle("on", x === b));
      }));
      $app.querySelector("[data-save-p]").onclick = () => act(() => api(
        "/api/parent/profile",
        Object.fromEntries(val("[data-p]").map((i) => [i.dataset.p, i.value.trim()]))
      ), "档案与学段设置已保存");
      $app.querySelector("[data-save-pin]").onclick = () => {
        const secret = $app.querySelector("[data-pin]").value.trim();
        if (!/^\d{4}$/.test(secret)) { toast("请输入 4 位数字口令"); return; }
        if (!window.confirm("修改孩子口令后，已登录的孩子设备需要用新口令重新登录，确定修改吗？")) return;
        act(() => api("/api/parent/secret", { role: "child", secret }), "孩子 PIN 已更新");
      };
      $app.querySelector("[data-save-ppw]").onclick = () => {
        const secret = $app.querySelector("[data-ppw]").value;
        if (secret.length < 8) { toast("家长密码至少需要 8 位"); return; }
        if (!window.confirm("修改家长密码后，其他设备上的家长登录态将立即失效，确定修改吗？")) return;
        act(() => api("/api/parent/secret", { role: "parent", secret }), "家长密码已更新");
      };
      $app.querySelector("[data-share]").onclick = async () => {
        try {
          const r = await api("/api/parent/share", {});
          const url = `${location.origin}/#/share/${r.token}`;
          $app.querySelector("[data-share-out]").innerHTML = `只读链接：<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>`;
          if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast("分享链接已复制"), () => {});
        } catch (e) { toast(e.message); }
      };
      const revokeBtn = $app.querySelector("[data-revoke-share]");
      if (revokeBtn) {
        revokeBtn.onclick = () => {
          if (!window.confirm("作废后此前发给家人的分享链接将立即无法访问，确定全部作废吗？")) return;
          act(() => api("/api/parent/share/revoke", {}), "已作废全部分享链接");
        };
      }
      $app.querySelector("[data-save-ai]").onclick = () => {
        const calls = +$app.querySelector('[data-ai="daily_calls"]').value;
        const budget = +$app.querySelector('[data-ai="daily_budget_cny"]').value;
        const enabled = $app.querySelector("[data-ai-en]").checked;
        if (Number.isNaN(calls) || Number.isNaN(budget)) { toast("请填写有效数字", 2500); return; }
        act(() => api("/api/parent/ai/settings", { daily_calls: calls, daily_budget_cny: budget, coach_enabled: enabled }), "AI 护栏设置已保存");
      };
    }
  };

  paintParent();
}

function bindParentWorkshopHandlers(act) {
  const genBtn = $app.querySelector("[data-gen-draft]");
  if (genBtn) {
    genBtn.onclick = async (ev) => {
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
        parentView("courses");
      } catch (e) {
        toast(e.message, 4000);
        btn.disabled = false;
        btn.textContent = "✨ AI 生成待审课程草稿";
      }
    };
  }
  const manualBtn = $app.querySelector("[data-save-manual]");
  if (manualBtn) {
    manualBtn.onclick = () => act(
      () => api("/api/parent/drafts", { content_json: $app.querySelector("[data-manual-json]").value }),
      "草稿校验通过，已加入待审列表"
    );
  }
  $app.querySelectorAll("[data-view-draft]").forEach((b) => (b.onclick = async () => {
    try {
      const dr = await api(`/api/parent/drafts/${b.dataset.viewDraft}`);
      $app.querySelector("[data-draft-preview]").innerHTML = `<pre class="draft-json">${esc(dr.content_json)}</pre>`;
    } catch (e) { toast(e.message); }
  }));
  $app.querySelectorAll("[data-pub-draft]").forEach((b) => (b.onclick = () => act(
    () => api(`/api/parent/drafts/${b.dataset.pubDraft}/publish`, {}),
    "审核通过，新课程已热上架！"
  )));
  $app.querySelectorAll("[data-rej-draft]").forEach((b) => (b.onclick = () => act(
    () => api(`/api/parent/drafts/${b.dataset.rejDraft}/reject`, {}),
    "草稿已退回"
  )));
}

// ---------- 独立只读分享页 ----------
async function shareView(token) {
  try {
    const d = await api(`/api/share/${encodeURIComponent(token)}`);
    render(`<div style="max-width:480px;margin:24px auto;text-align:center">
      <div class="panel">
        <span class="story-badge">言午的云学堂 · 学习纪念卡</span>
        <div style="width:150px;margin:10px auto">${mechaSVG({ color: d.color, level: d.status.level })}</div>
        <h1>${esc(d.nickname)}号</h1>
        <p class="muted">LV.${d.status.level} · ${esc(d.status.form)}</p>
        <p style="margin-top:12px;font-weight:700">已完成 <b>${d.lessons_done}</b> / ${d.lessons_total} 课 · ★ ${d.stars} 颗星</p>
        <p class="muted" style="margin-top:4px">🎓 已毕业 ${d.status.graduated_lessons ?? 0} 课 · 🔩 零件 ${d.status.parts} 个 · 🃏 知识卡 ${d.status.cards} 张 · ⚡ 能量 ${d.status.energy}</p>
      </div>
    </div>`, null, { shell: "none" });
  } catch {
    render(`<div class="panel" style="max-width:460px;margin:32px auto;text-align:center">
      <h2>这张分享卡已过期或已撤销</h2>
      <p class="muted" style="margin-top:6px">如需查看最新学习纪念卡，请让家长重新生成分享链接。</p>
    </div>`, null, { shell: "none" });
  }
}

// ---------- 路由分发（含旧版四基地链接兼容重定向） ----------
function parseQuery(qs = "") {
  const params = new URLSearchParams(qs);
  return Object.fromEntries(params.entries());
}

async function route() {
  const h = location.hash || "#/";
  const share = h.match(/^#\/share\/(.+)$/);
  if (share) { clearOverlay(); await shareView(share[1]); return; }
  if (h === "#/login") { loginView(); return; }
  if (!S.role) { await boot(h); return; }
  if (S.restActive || S.locked) return;

  try {
    const [pathPart, queryPart = ""] = h.split("?");
    const q = parseQuery(queryPart);
    let m;
    if (pathPart === "#/" || pathPart === "#") await homeView();
    else if (pathPart === "#/explore") await exploreView();
    else if (pathPart === "#/camp") await campView();
    else if (pathPart === "#/sound-check") soundCheckView();
    else if ((m = pathPart.match(/^#\/sector\/([\w-]+)$/))) {
      const secKey = m[1];
      if (LEGACY_SECTORS.has(secKey)) {
        const target = buildLegacySectorRedirect(secKey, q.sub || "");
        history.replaceState(null, "", target);
        await route();
        return;
      }
      await sectorView(secKey, q.sub || "", q.group || "", q.guide || "");
    }
    else if ((m = pathPart.match(/^#\/lesson\/([\w-]+)$/))) await lessonView(m[1], q.from || "");
    else if ((m = pathPart.match(/^#\/english-quest(?:\/(\w+))?$/))) await englishQuestView(m[1] || "hub");
    else if ((m = pathPart.match(/^#\/math-gym(?:\/(\w+))?$/))) await mathGymView(m[1] || "hub");
    else if ((m = pathPart.match(/^#\/literature-hall(?:\/(\w+))?$/))) await literatureHallView(m[1] || "hub");
    else if (pathPart === "#/review") await reviewView();
    else if (pathPart === "#/coach") await coachView();
    else if (pathPart === "#/hangar") await hangarView();
    else if (pathPart === "#/offline") await offlineView();
    else if (pathPart === "#/parent") await parentView(q.tab || "");
    else go("#/");
  } catch (e) {
    errorView(e);
  }
}

async function boot(target) {
  try {
    const me = await api("/api/me");
    S.role = me.role;
    S.profile = me.profile;
    if (!S.role) {
      if (location.hash !== "#/login") go("#/login");
      else loginView();
      return;
    }
    await loadBootstrap();
    setTimeout(() => {
      if (S.role && !S.cache.eq) api("/api/english-quest").then((q) => { S.cache.eq = q; }).catch(() => {});
    }, 500);
    restStart = Date.now();
    if (location.hash !== target) go(target);
    else route();
  } catch (e) {
    $app.innerHTML = `<div class="panel" style="max-width:480px;margin:15vh auto;text-align:center">
      <h2>暂时连不上云学堂</h2>
      <p class="muted" style="margin:8px 0 16px">${esc(e.message)}</p>
      <button type="button" class="btn go" data-retry>再试一次</button>
    </div>`;
    $app.querySelector("[data-retry]").onclick = () => location.reload();
  }
}

window.addEventListener("hashchange", route);
route();
