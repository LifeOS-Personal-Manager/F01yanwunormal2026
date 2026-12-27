// 言午的星航基地 · 太空探索前端主程序（v3.9 双模式太空风 & 全面去课堂化改版）：
// 1. 顶部五项导航「今日 · 探索 · 训练营 · 任务 · 机库」+ 双模式太空视觉一键切换（默认「星云漫游」深邃星空+明亮护眼卡片，可切「太空舱浅色」）；
// 2. 「复习」并入「今日」：今日页常驻星际巩固卡片，有到期题（含星标巡检）时高亮并显示题数；
// 3. 「探索」五大星区：通识素质 / 科技特长 / 篮球特长 / 社会交际·生活力 / 家庭探险，旧链接自动重定向；
// 4. 全面去课堂化：课堂→探索舱、第X课→第X站、已毕业→已点亮星标、小云升级为宇航领航员；
// 5. 家长指挥舱：本机出生年月与学段推算/手动覆盖、五维星区能力雷达、手动点亮星标与重新探索。

import { api, ApiError } from "./api.js?v=20261227sw1";
import { brandCloudSVG, xiaoyunSVG, xiaoyunStorySceneSVG, mechaSVG } from "./mecha.js?v=20261227sw1";
import { speak, stopSpeak, setSpeechErrorHandler, prefetchSpeech } from "./speech.js?v=20261227sw1";
import { stopAllAudio } from "./audio.js?v=20261227sw1";
import { runPractice, runBattle, esc } from "./games.js?v=20261227sw1";
import { playSfx, playPianoNote, sfxEnabled, toggleSfx, setSfxErrorHandler } from "./sfx.js?v=20261227sw1";
import { mountEnglishQuest } from "./english_quest.js?v=20261227sw1";
import { mountMathGym } from "./math_gym.js?v=20261227sw1";
import { mountLiteratureHall } from "./literature_hall.js?v=20261227sw1";
import { mountShuowenStudio } from "./shuowen.js?v=20261227sw1";
import { mountSoundCheckPanel } from "./sound_check.js?v=20261227sw1";
import {
  renderLessonVisual,
  bindVisualInteractions,
  renderStarRouteMap,
  renderAchievementBadges,
  renderSupplyPodsPanel,
  renderPointRulesCharter,
  renderParentRadarSVG,
  renderTechRoadmapPanel,
  renderSocialRoadmapPanel,
  renderYilinEnglishMapPanel,
  renderEnglishSlaSpineBoard,
} from "./visuals.js?v=20261227sw1";

const THEME_KEY = "ys_space_theme";

/** 读取当前太空视觉模式：nebula（默认星云漫游）或 cabin（太空舱日间浅色）。 */
export function getSpaceTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "cabin" ? "cabin" : "nebula";
  } catch {
    return "nebula";
  }
}

/** 应用并持久化太空视觉模式。 */
export function applySpaceTheme(mode) {
  const next = mode === "cabin" ? "cabin" : "nebula";
  document.documentElement.dataset.spaceTheme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", next === "cabin" ? "#eaf2fc" : "#0b1630");
  try { localStorage.setItem(THEME_KEY, next); } catch { /* 忽略隐私模式 */ }
  return next;
}

/** 一键切换「星云漫游」与「太空舱日间浅色」模式。 */
export function toggleSpaceTheme() {
  return applySpaceTheme(getSpaceTheme() === "nebula" ? "cabin" : "nebula");
}

applySpaceTheme(getSpaceTheme());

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
  hangarTab: "supplies",
  hangarShowAll: false,
  hangarChapter: 0,
  parentTab: "overview",
  parentDirty: false,
  priorHash: "#/",
  sectorScrollMap: {},
  lessonOrigin: null,
  lastHomeDay: "",
  cache: { home: null, sectors: {}, lessons: {}, eq: null, lit: null, shuowen: null, hangar: null, offline: null },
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
  social: "社会交际·生活力",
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
    return `#/sector/social${sub ? `?group=${encodeURIComponent("交往与自护")}&sub=${encodeURIComponent(sub)}` : ""}`;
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
  S.cache.shuowen = null;
  S.role = null;
  S.profile = null;
  S.status = null;
  S.screen = null;
  S.parentDirty = false;
  S.lessonOrigin = null;
  S.hangarChapter = 0;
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

function themeBtnHtml(withLabel = false) {
  const isNebula = getSpaceTheme() === "nebula";
  const icon = isNebula ? "☀️" : "🌌";
  const tip = isNebula ? "切换太空舱日间浅色模式" : "切换星云漫游星空模式";
  const label = withLabel ? (isNebula ? " 浅色舱" : " 星云舱") : "";
  return `<button type="button" class="hud-btn" data-theme-toggle data-theme-labeled="${withLabel ? "1" : "0"}" title="${tip}" aria-label="${tip}">${icon}${label}</button>`;
}

function childHeader(activeNav) {
  const sc = S.screen;
  const leftMin = sc ? Math.max(0, Math.round((sc.limit_min - sc.used_min) * 10) / 10) : null;
  const hangarAlerts = (Number(S.status?.claimable_pods) || 0) + (S.status?.can_ignite_next ? 1 : 0);
  const navItems = [
    ["#/", "今日", 0],
    ["#/explore", "探索", 0],
    ["#/camp", "训练营", 0],
    ["#/offline", "任务", 0],
    ["#/hangar", "机库", hangarAlerts],
  ];
  return `<header class="top-header">
    <a class="brand-link" href="#/">${brandCloudSVG()}<span>星航基地</span></a>
    <nav class="top-nav" aria-label="主导航">
      ${navItems.map(([h, label, badge]) => `<a href="${h}" class="${activeNav === h ? "on" : ""}">${label}${badge > 0 ? `<span class="nav-alert-dot">${badge}</span>` : ""}</a>`).join("")}
    </nav>
    <div class="top-tools">
      ${leftMin !== null && S.role === "child" ? `<span class="time-pill" title="今日剩余巡航时间">⏳ 剩 ${leftMin} 分钟</span>` : ""}
      ${S.role === "parent" ? `<a class="btn small orange" href="#/parent">指挥舱</a>` : ""}
      ${themeBtnHtml(false)}
      <button type="button" class="hud-btn" data-sfx title="切换提示音" aria-label="切换提示音">${sfxEnabled() ? "🔊" : "🔇"}</button>
      <button type="button" class="hud-btn" data-switch title="切换身份">切换</button>
    </div>
  </header>`;
}

function parentHeader() {
  return `<header class="top-header">
    <a class="brand-link" href="#/parent">${brandCloudSVG()}<span>星航基地 · 家长指挥舱</span></a>
    <div class="top-tools">
      ${themeBtnHtml(true)}
      <button type="button" class="hud-btn" data-open-sound>♫ 试试声音</button>
      <a class="hud-btn" href="#/" style="text-decoration:none">👀 预览星航首页</a>
      <button type="button" class="hud-btn" data-switch>退出指挥舱</button>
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
      toast(on ? "答题提示音已开启" : "答题提示音已静音（探索舱朗读与琴键不受影响）", 1800);
    };
  }

  $app.querySelectorAll("[data-theme-toggle]").forEach((tBtn) => {
    tBtn.onclick = () => {
      const next = toggleSpaceTheme();
      const isNeb = next === "nebula";
      $app.querySelectorAll("[data-theme-toggle]").forEach((b) => {
        const withLb = b.dataset.themeLabeled === "1";
        const tip = isNeb ? "切换太空舱日间浅色模式" : "切换星云漫游星空模式";
        b.textContent = `${isNeb ? "☀️" : "🌌"}${withLb ? (isNeb ? " 浅色舱" : " 星云舱") : ""}`;
        b.title = tip;
        b.setAttribute("aria-label", tip);
      });
      toast(isNeb ? "已切换至「星云漫游」星空模式 🌌" : "已切换至「太空舱日间浅色」模式 ☀️", 1900);
    };
  });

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
    <h2 style="margin-top:8px">飞船进入休眠轨道啦 🌙</h2>
    <p style="margin:8px 0">${esc(reason)}</p>
    <p class="muted">合上舱门去活动一下，或者请爸爸妈妈在家长指挥舱调整巡航时间。</p>
    <button type="button" class="btn milk" data-logout style="margin-top:14px">切换指挥舱或退出</button>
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
    <h2>让眼睛望望远方星河 👀</h2>
    <p style="margin:8px 0">已经在太空连续探索 ${minutes} 分钟啦，站起来喝口水、看看窗外远处吧。</p>
    <div class="timer" style="font-size:44px;margin:8px 0">${left}</div>
    <p class="muted">护眼休整结束后会自动回到刚才的探索坐标</p>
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
    <div style="display:flex;justify-content:flex-end;margin-bottom:4px">${themeBtnHtml(true)}</div>
    <div class="login-hero">
      ${xiaoyunSVG({ mood: "happy" })}
      <h1>言午的星航基地</h1>
      <p class="muted">输入 4 位星航口令，和领航员小云一起出发探索宇宙吧</p>
    </div>
    <div class="panel" style="padding:18px 20px">
      <div class="pindots" aria-label="4位口令输入进度">${"<i></i>".repeat(4)}</div>
      <p class="muted" style="text-align:center;min-height:22px;color:#b84337;font-weight:700" data-msg role="alert"></p>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "⌫", 0, "✓"].map((k) =>
        `<button type="button" data-k="${k}" aria-label="${k === "⌫" ? "退格" : k === "✓" ? "确认登录" : `数字${k}`}">${k}</button>`
      ).join("")}</div>
      <details style="margin-top:8px;border-top:1px solid #d5e2f2;padding-top:8px">
        <summary class="muted" style="cursor:pointer;font-weight:700">家长指挥舱入口</summary>
        <form data-pform style="margin-top:8px">
          <label for="parent-pw-input">家长密码</label>
          <input id="parent-pw-input" type="password" data-pw autocomplete="current-password" placeholder="请输入家长密码">
          <button class="btn orange block" type="submit" style="margin-top:10px">进入家长指挥舱</button>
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
    msg.textContent = "正在对接星航基地…";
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

  const nick = d.profile?.nickname || "小宇航员";
  const stageTag = d.profile?.stage ? `${d.profile.stage_name || d.profile.stage}（${d.profile.stage}）` : "一年级上（G1A）";
  const reviewDue = Number(d.today?.review_due) || 0;
  const spotDue = Number(d.today?.spot_check_due) || 0;

  let eyebrow = `🚀 ${greeting()}，${nick}舰长　·　${stageTag}`;
  let headline = "";
  let desc = "";
  let primaryBtnHtml = "";
  let sayLine = "";

  if (decision.kind === "lesson") {
    const L = decision.lesson;
    eyebrow = `🪐 今日星际航线 · ${L.subject}（${L.stage || "G1A"}）　·　${L.title}`;
    if (L.id === "pro-01") {
      headline = "还差几颗星星？";
      desc = "领航员小云在轨道上收集了八颗星星，陪它把十格能量舱装满吧！";
      sayLine = "早上好！今天，我们一起数星星吧。看，这里有八颗星星。还差几颗，就能凑成十呢？";
    } else {
      headline = L.title;
      desc = `领航员小云已锁定今天的${L.subject}星球坐标，点一下即刻进入探索舱！`;
      sayLine = `欢迎来到星航基地！今天我们一起开启《${L.title}》的星球探索吧。`;
    }
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/lesson/${esc(L.id)}">启动探索　→</a>`;
  } else if (decision.kind === "review") {
    eyebrow = `🛸 今日主航线已抵达　·　星标信号巡检`;
    headline = `校准 ${reviewDue} 个星际信号`;
    desc = spotDue > 0
      ? `包含 ${spotDue} 道已点亮星标的远航巡检题，校准完毕今天的太空任务就圆满收官啦。`
      : "今天的新星球都探索完啦！把之前遇到过的几个信号再校准一遍，印象更牢。";
    sayLine = `今天的新星球都探索完啦！去巡检舱再校准${reviewDue}道小题吧。`;
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/review">去校准 ${reviewDue} 题　→</a>`;
  } else if (decision.kind === "offline") {
    const off = decision.offline;
    eyebrow = `🌍 太空巡航完成啦　·　登陆地球基地行动`;
    headline = "今日轨道巡航圆满完成！";
    desc = `合上平板，去完成今天的现实探索任务：「${off.title}」（完成后有 ⚡+${off.energy} 星核能量）。`;
    sayLine = `今天学完啦！合上屏幕，去完成${off.title}吧。`;
    primaryBtnHtml = `<a class="btn go" data-start-primary href="#/offline">去执行任务：${esc(off.title)}　→</a>`;
  } else {
    const off = decision.offline;
    eyebrow = `🌟 今日全航线通关　·　飞船待命休整`;
    headline = "今天探索得太棒啦！";
    desc = off && off.status === "pending"
      ? `「${off.title}」已发回指挥舱，等爸爸妈妈确认。现在放下屏幕去玩吧！`
      : "今天的新站点、信号巡检和地球任务都已完成，放下屏幕去自由活动吧。";
    sayLine = "今天就到这里啦，放下屏幕去玩或者休息一会儿吧！";
    primaryBtnHtml = `<a class="btn milk" href="#/explore">去星区地图看看</a>`;
  }

  // 常驻“星际巩固巡检”卡片：有到期题时高亮并显示题数
  const reviewCardHtml = `<a class="path-card ${reviewDue > 0 ? "review-due" : ""}" data-home-review-card href="#/review">
    <div class="path-icon">🛰️</div>
    <div class="path-body">
      <b>信号巩固舱${reviewDue > 0 ? `<span class="due-pill">${reviewDue} 题待校准</span>` : " · 信号全绿"}</b>
      <small>${reviewDue > 0
        ? `${spotDue > 0 ? `含星标巡检 ${spotDue} 题 · ` : ""}点此进入巩固舱强化能量记忆`
        : "当前无待校准信号（已点亮星标站点在第 30/90/180 天自动巡检）"}</small>
    </div>
    <span class="path-arrow">›</span>
  </a>`;

  let companionCardHtml = "";
  if (decision.kind === "lesson" && decision.otherUnfinished?.length) {
    const l2 = decision.otherUnfinished[0];
    companionCardHtml = `<a class="path-card mint" href="#/lesson/${esc(l2.id)}">
      <div class="path-icon">${SECTOR_EMOJI[l2.sector] || "🪐"}</div>
      <div class="path-body"><b>下一站航标：${esc(l2.title)}</b><small>${esc(l2.subject)}（${esc(l2.stage || "G1A")}） · 探索完首站再跃迁</small></div>
      <span class="path-arrow">›</span>
    </a>`;
  } else {
    companionCardHtml = `<a class="path-card mint" href="#/camp">
      <div class="path-icon">🕹️</div>
      <div class="path-body"><b>星航模拟训练营</b><small>数学思维舱 · 英语词卡舱 · 文思文学舱自由挑战</small></div>
      <span class="path-arrow">›</span>
    </a>`;
  }

  const doneLessons = decision.doneLessons || [];
  const doneShelfHtml = doneLessons.length
    ? `<details class="done-shelf">
        <summary>今日已通关 ${doneLessons.length} 个探索站（点击可重返）</summary>
        <div class="chips-wrap" style="margin-top:8px">
          ${doneLessons.map((l) => `<a class="chip-btn" href="#/lesson/${esc(l.id)}">${l.graduated ? "🌟 已点亮星标" : "✓"} ${esc(l.subject)} · ${esc(l.title)}</a>`).join("")}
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
          <button type="button" class="btn milk speech-btn" data-hero-say>▷ 领航播报</button>
        </div>
      </div>
      <div class="story-art" data-tap-xiaoyun title="点宇航员小云听播报">
        ${xiaoyunStorySceneSVG()}
      </div>
    </section>

    <div class="home-paths">
      ${reviewCardHtml}
      ${companionCardHtml}
    </div>

    ${(d.status?.claimable_pods > 0 || d.status?.can_ignite_next) ? `<a class="path-card review-due" href="#/hangar" style="margin-top:14px">
      <div class="path-icon">${d.status?.can_ignite_next ? "🔥" : "🎁"}</div>
      <div class="path-body">
        <b>${d.status?.can_ignite_next
          ? `机甲反应堆满格！可点火跃迁第 ${d.status.ignite_next_level} 章「${esc(d.status.ignite_next_form)}」`
          : `星航补给舱有 ${d.status.claimable_pods} 个太空补给箱待拆开！`}</b>
        <small>点击前往母舰机库亲手拆箱领星核能量 ⚡、注入反应堆解锁新一章有声航海故事</small>
      </div>
      <span class="path-arrow">›</span>
    </a>` : ""}

    ${doneShelfHtml}

    <div class="home-telemetry-bar">
      <div class="row" style="gap:8px">
        <a class="chip-btn" href="#/explore">🪐 探索五大星区</a>
        <a class="chip-btn" href="#/offline">🌍 地球任务${d.today?.offline?.status === "pending" ? "（待指挥舱确认）" : ""}</a>
        <a class="chip-btn" href="#/hangar">🛸 远征机库（LV.${d.status.level}/${d.status.max_level || 10}）</a>
        <a class="chip-btn" href="#/coach">📡 呼叫领航员小云</a>
      </div>
      <span class="telemetry-stat">今日巡航 ${d.screen.used_min} / ${d.screen.limit_min} 分钟 · 🌟 已点亮 ${d.status.graduated_lessons || 0} 星标 · ⚡ ${d.status.energy || 0}</span>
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
            <span class="story-badge">星航自由模拟舱 · 当前学段 ${esc(stageLabel)}</span>
            <h2 style="margin:6px 0 2px">星际训练营 · 想进哪座模拟舱？</h2>
            <p class="muted">不设固定航线、不限顺序、只记最高战绩，每次通关都能为机甲充能 ⚡</p>
          </div>
        </div>
      </div>
    </section>

    <div class="camp-grid">
      <section class="panel camp-card" style="background:#f3f8ff;border-top:5px solid #2374c7">
        <div class="row spread">
          <span class="story-badge">6 种星际益智沙盘</span>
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

      <section class="panel camp-card" style="background:#fcf8ee;border-top:5px solid #d48a17">
        <div class="row spread">
          <span class="story-badge">56 句日常口语 + 131 词卡</span>
          <span class="chip">⚡ 听读拼练合一</span>
        </div>
        <h2 style="margin:8px 0 4px">🃏 英语短语与卡牌馆</h2>
        <p class="muted" style="margin-bottom:12px">7 大生活主题日常短语点读闯关（含 Unit 8 穿衣专练）、10 大卡组单词对战、拼句子追奶酪、41 个情景世界对话与开口跟读。</p>
        <div class="chips-wrap" style="margin-bottom:14px">
          <a class="chip-btn" href="#/lesson/pro-31">🧥 Unit 8 穿衣探索站</a>
          <a class="chip-btn" href="#/english-quest/battle?cat=clothes">⚔️ 衣物20词对战</a>
          <a class="chip-btn" href="#/english-quest/talk?world=home&scene=snowcoat">❄️ 穿衣情景对话</a>
          <a class="chip-btn" href="#/english-quest/phrases?pack=dressing">🧣 穿衣短语闯关</a>
          <a class="chip-btn" href="#/english-quest/chase">🧀 拼句子</a>
          <a class="chip-btn" href="#/english-quest/speak?cat=clothes">🎤 跟我说</a>
          <a class="chip-btn" href="#/english-quest/album?cat=clothes">📒 词卡收藏册</a>
        </div>
        <a class="btn go camp-cta" href="#/english-quest">进入英语短语馆　→</a>
      </section>

      <section class="panel camp-card" style="background:#fff7f4;border-top:5px solid #c95f49">
        <div class="row spread">
          <span class="story-badge">说文解字 · 古诗对决 · 看图字谜</span>
          <span class="chip">⚡ 识字练笔闯关</span>
        </div>
        <h2 style="margin:8px 0 4px">📖 文思文学馆 & 说文解字</h2>
        <p class="muted" style="margin-bottom:12px">新增 7–10 岁四阶 16 期《说文解字》字源演化与米字格描红练字板（含“孩”字拆解）、8 大令字飞花令、6 幅看图说话与 26 道猜字谜。</p>
        <div class="chips-wrap" style="margin-bottom:14px">
          <a class="chip-btn on" href="#/shuowen?back=%23%2Fcamp">📜 说文解字·16期练字板</a>
          <a class="chip-btn" href="#/shuowen?char=%E5%AD%A9&back=%23%2Fcamp">👶 “孩”字起源拆解</a>
          <a class="chip-btn" href="#/literature-hall/feihua">🌸 飞花令对决</a>
          <a class="chip-btn" href="#/literature-hall/couplet">🎭 古诗对答</a>
          <a class="chip-btn" href="#/literature-hall/picture">🖼️ 给你一幅图</a>
          <a class="chip-btn" href="#/literature-hall/riddle">🏮 猜字谜</a>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <a class="btn go camp-cta" href="#/shuowen?back=%23%2Fcamp">进入说文解字练字馆　→</a>
          <a class="btn milk camp-cta" href="#/literature-hall">进入文思文学馆　→</a>
        </div>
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

  const enCurStage = d.english_sla?.current_stage || 1;
  const literacyGroups = [
    ["语言表达", "📖 语言表达（语文 14 站［含说文解字］ · 英语六阶 47 站）"],
    ["自然数理", "🔢 自然数理（数学·思维 13 站 · 🌐双语联动）"],
    ["音乐美术", "🎨 音乐美术（音乐·美术 6 站 · 🌐双语联动）"],
    ["自然&社会", "🌳 自然&社会（科学·文化·自护 14 站 · 🌐双语联动）"],
  ];

  render(`
    <section class="panel">
      <div class="row spread">
        <div>
          <div class="row" style="gap:8px;margin-bottom:4px">
            <span class="story-badge">🪐 五大星际探索星区</span>
            <span class="stage-pill">当前学段：${esc(stageName)}（${esc(stageCode)}）</span>
          </div>
          <h2>今天想驾驶机甲飞往哪个星区探险？</h2>
        </div>
        <div class="row" style="gap:6px">
          <span class="chip">已闯 ${totalDone} / ${totalLessons} 站</span>
          <span class="grad-pill">🌟 已点亮 ${totalGrad} 星标</span>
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
                  ? `<span class="coming-soon-pill">即将启航</span>`
                  : `<span class="stars">★ ${s.stars ?? 0}</span>`}
              </div>
              <div class="muted" style="font-size:14px">${esc(s.mecha ? `${s.mecha} · ` : "")}${esc(s.desc || "")}</div>
              <div class="muted" style="font-size:13.5px;margin-top:3px">
                ${isSoon
                  ? "新航线筹备中 · 点击查看星区规划"
                  : `已探索 ${s.done} / ${s.total} 站${s.graduated ? ` · 🌟 已点亮 ${s.graduated} 星标` : ""}`}
              </div>
              ${isSoon ? "" : `<div class="bar" style="margin-top:6px"><i style="width:${pct}%"></i></div>`}
            </div>
          </a>`;
        }).join("")}
      </div>

      <h3 style="margin-top:18px">求知如渴·通识素质星区 · 语文《说文解字》字源练字 & 英语六阶主航道（当前英语第 ${enCurStage} 阶）</h3>
      <div class="chips-wrap">
        <a class="chip-btn on" href="#/sector/literacy?group=${encodeURIComponent("语言表达")}&sub=${encodeURIComponent("语文")}">📜 语文·说文解字（7–10岁字源演化与米字格练字 · 第1–16期）</a>
        <a class="chip-btn" href="#/shuowen?char=${encodeURIComponent("孩")}">👶 第5期直达：“孩”字怎么组成的 & 描红练字</a>
        <a class="chip-btn" href="#/sector/literacy?group=${encodeURIComponent("语言表达")}&sub=${encodeURIComponent("英语启蒙")}">🧭 英语通识·六阶科学习得主航道（47 站）</a>
        ${literacyGroups.map(([grp, label]) =>
          `<a class="chip-btn" href="#/sector/literacy?group=${encodeURIComponent(grp)}">${esc(label)}</a>`
        ).join("")}
        <a class="chip-btn" href="#/sector/literacy?group=${encodeURIComponent("语言表达")}&sub=${encodeURIComponent("英语启蒙")}&guide=1a">📘 辅助速查：译林 1A·1B 课本 16 单元</a>
      </div>

      <h3 style="margin-top:14px">解构世界·科技特长星区 · 三大航线与每周实操蓝图直达</h3>
      <div class="chips-wrap">
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("结构搭建")}">🧱 结构搭建（梁销·桁架·齿轮·吊桥 6 站）</a>
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("编程思维")}">💻 编程思维（图标·词语模块·Python 6 站）</a>
        <a class="chip-btn" href="#/sector/tech?group=${encodeURIComponent("机器人")}">🤖 机器人（双轮表情避障车·C1巡线 6 站）</a>
        <a class="chip-btn" href="#/sector/tech?group=ALL&guide=1">🗺️ 全学段周实操表</a>
      </div>

      <h3 style="margin-top:14px">奔赴热爱·篮球特长星区 · 今日实战连招与身体素质直达</h3>
      <div class="chips-wrap">
        <a class="chip-btn" href="#/lesson/hoops-01">🏀 今日篮球站：双变向·左手后退·左侧拉·回正过人投篮</a>
        <a class="chip-btn" href="#/sector/hoops?group=${encodeURIComponent("球性与技术")}">⚡ 球性与技术（1 站）</a>
        <a class="chip-btn" href="#/sector/hoops?group=${encodeURIComponent("身体素质")}">🏃 身体素质（热身·体能·敏捷 3 站）</a>
        <a class="chip-btn" href="#/offline">🏅 去任务页打卡正反向 5 组连招</a>
      </div>

      <h3 style="margin-top:14px">社会交际·生活力星区 · 四大主题航线与儿童财商发育地图直达</h3>
      <div class="chips-wrap">
        <a class="chip-btn" href="#/sector/social?group=${encodeURIComponent("儿童财商")}">💰 儿童财商（3–12岁启蒙与锻炼 8 站）</a>
        <a class="chip-btn" href="#/sector/social?group=${encodeURIComponent("情商管理")}">💛 情商管理（觉察·我句式·共情·双赢 4 站）</a>
        <a class="chip-btn" href="#/sector/social?group=${encodeURIComponent("逆商抗挫")}">🦁 逆商抗挫（成长脑·输赢·拆台阶·复盘 4 站）</a>
        <a class="chip-btn" href="#/sector/social?group=${encodeURIComponent("交往与自护")}">🛡️ 交往与自护（安全实操·文明合作 5 站）</a>
        <a class="chip-btn" href="#/sector/social?group=${encodeURIComponent("儿童财商")}&guide=fq">🌱 3–12岁财商发育地图</a>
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
async function sectorView(key, initSub = "", initGroup = "", initGuide = "", extraQuery = {}) {
  let d = S.cache.sectors[key];
  if (!d) {
    d = await api(`/api/sectors/${key}`);
    S.cache.sectors[key] = d;
    if (d.sector?.key && d.sector.key !== key) {
      key = d.sector.key;
      S.cache.sectors[key] = d;
    }
  }
  if (key === "literacy" && !S.cache.shuowen) {
    try { S.cache.shuowen = await api("/api/shuowen"); } catch { /* 锁屏或离线时降级 */ }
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
        <span class="coming-soon-pill" style="margin-top:10px">即将启航 · 敬请期待</span>
        <h2 style="margin-top:10px">「${esc(s.name)}」星际航线正在筹备中</h2>
        <p class="muted" style="max-width:520px;margin:8px auto 14px">
          ${s.key === "tech"
            ? "领航员小云和创构号正在装载结构搭建、图形化指令编程与机器人探索站；平时在家搭积木可以先去「任务」板块记录哦！"
            : "领航员小云和远航号正在规划家庭出游前探索站、博物馆观察卡与假期远航计划，出发前和爸爸妈妈一起开启！"}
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

  // 判断该模块按分组（通识素质、科技特长、篮球特长、社会交际·生活力）还是按学科组织
  const validGroups = (d.groups || []).filter((g) => d.lessons.some((l) => l.group === g));
  const useGroups = (key === "literacy" || key === "tech" || key === "social" || key === "hoops") && validGroups.length > 1;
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
  let socialGuideTab = initGuide === "practice" || initGuide === "matrix" ? initGuide : "fq";
  let socialGuideOpen = Boolean(initGuide);
  let yilinGuideTab = initGuide === "1b" || initGuide === "rhythm" ? initGuide : (stageCode === "G1B" ? "1b" : "1a");
  let yilinGuideOpen = Boolean(initGuide === "1a" || initGuide === "1b" || initGuide === "rhythm");
  let enViewMode = (initGuide === "1a" || initGuide === "1b") ? "textbook" : "sla";
  let cnViewMode = initGuide === "lessons" ? "lessons" : "shuowen";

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

      const isEnFocus = key === "literacy" && secTab === "语言表达" && activeSubFilter === "英语启蒙";
      const isCnFocus = key === "literacy" && secTab === "语言表达" && activeSubFilter === "语文";
      const subFilterHtml = (useGroups && activeTab !== "ALL" && subOptions.length > 1)
        ? `<div class="row spread" style="margin:8px 0 6px;gap:8px;flex-wrap:wrap">
            <div class="chips-wrap">
              <button type="button" class="chip-btn ${activeSubFilter === "ALL" ? "on" : ""}" data-sub-inner="ALL">本组全部（${rawList.length}）</button>
              ${subOptions.map((sb) => `<button type="button" class="chip-btn ${activeSubFilter === sb ? "on" : ""}" data-sub-inner="${esc(sb)}">${sb === "英语启蒙" ? "🧭 英语通识·六阶主航道" : sb === "语文" ? "📜 语文·说文解字与识字" : esc(sb)}（${rawList.filter((x) => x.subject === sb).length}）</button>`).join("")}
            </div>
            ${isEnFocus ? `<div class="chips-wrap">
              <button type="button" class="chip-btn ${enViewMode === "sla" ? "on" : ""}" data-en-view="sla">🧭 按六阶科学习得主逻辑（推荐）</button>
              <button type="button" class="chip-btn ${enViewMode === "textbook" ? "on" : ""}" data-en-view="textbook">📘 按译林 1A·1B 课本目录</button>
              <button type="button" class="chip-btn ${enViewMode === "flat" ? "on" : ""}" data-en-view="flat">📋 平铺目录</button>
            </div>` : isCnFocus ? `<div class="chips-wrap">
              <button type="button" class="chip-btn ${cnViewMode === "shuowen" ? "on" : ""}" data-cn-view="shuowen">📜 说文解字·16期练字讲堂 + 探索站（推荐）</button>
              <button type="button" class="chip-btn ${cnViewMode === "lessons" ? "on" : ""}" data-cn-view="lessons">🛸 仅看语文探索站目录（${list.length} 站）</button>
              <a class="chip-btn" href="#/shuowen?char=${encodeURIComponent("孩")}">⛶ 全屏打开练字板</a>
            </div>` : (key === "literacy" && secTab === "语言表达" ? `<div class="chips-wrap">
              <button type="button" class="btn small orange" data-jump-cn-shuowen style="min-height:34px;padding:4px 12px">📜 进入语文·说文解字练字讲堂 ›</button>
              <button type="button" class="btn small go" data-jump-en-sla style="min-height:34px;padding:4px 12px">🧭 进入英语六阶习得主航道 ›</button>
            </div>` : "")}
          </div>`
        : "";

      const spotlightHtml = currentLesson && (currentLesson.unlocked || isParent)
        ? `<div class="spotlight-lesson">
            <div>
              <div class="row" style="gap:6px">
                <span class="story-badge">${isParent
                  ? "指挥舱预览直达"
                  : currentLesson.graduated
                    ? "🌟 已点亮星标 · 可自由巡航重玩（不计任务）"
                    : currentLesson.stars === 0
                      ? "🚀 当前推荐航标"
                      : "🛸 本航线冲星巩固"}</span>
                <span class="stage-pill ${currentLesson.stage === "G1B" ? "g1b" : ""}">${esc(currentLesson.stage)}${currentLesson.early_unlocked ? " · 提前解锁" : ""}</span>
              </div>
              <h3 style="margin:6px 0 2px;font-size:21px">${esc(currentLesson.title)}</h3>
              <div class="muted">${esc(currentLesson.subject)} · ${esc(currentLesson.intro)}</div>
            </div>
            <a class="btn go" data-lesson-link="${esc(currentLesson.id)}" href="#/lesson/${esc(currentLesson.id)}${originQuery}">
              ${currentLesson.graduated ? "自由巡航 →" : currentLesson.stars > 0 ? "再冲三星 →" : "出发探索 →"}
            </a>
          </div>`
        : "";

      const cardsHtml = S.mapMode === "route"
        ? renderStarRouteMap(list, s.color, isParent, GAME_NAME, originQuery)
        : `<div class="grid">${displayList.map(({ l, idx }) => {
            const stBadge = `<span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}${l.early_unlocked ? " · 提前解锁" : ""}</span>`;
            const vidBadge = l.has_video ? `<span class="chip" style="background:#fff3da;color:#8a4f06">🎬 影像</span>` : "";
            if (l.unlocked || isParent) {
              const cls = l.graduated ? "graduated" : (l.stars > 0 ? "done" : "");
              return `<a class="card ${cls}" data-lesson-link="${esc(l.id)}" style="--c:${s.color}" href="#/lesson/${esc(l.id)}${originQuery}">
                <div class="row" style="gap:6px;padding-right:${l.graduated || l.stars > 0 ? "82px" : "0"}">
                  <span class="chip">第 ${idx + 1} 站</span>
                  ${stBadge}${vidBadge}
                </div>
                <div class="t" style="margin-top:6px">${esc(l.title)}</div>
                <div class="row spread" style="margin-top:4px">
                  <span class="muted">${esc(l.subject)} · ${GAME_NAME[l.game] || ""}</span>
                  <span class="stars">${stars(l.stars)}</span>
                </div>
                ${l.graduated ? `<div class="muted" style="font-size:12.5px;margin-top:4px;color:#6b4104">可自由巡航重玩 · 不计每日必做</div>` : ""}
              </a>`;
            }
            const lockReason = (l.prereq && l.prereq.length && l.stage !== stageCode)
              ? `掌握前置能力（${l.prereq.join("、")}）后可提前解锁`
              : "通关同航线上一站后解锁";
            return `<div class="card locked">
              <div class="row spread">
                <div class="row" style="gap:6px"><span class="chip">第 ${idx + 1} 站</span>${stBadge}${vidBadge}</div>
                <span>🔒</span>
              </div>
              <div class="t" style="margin-top:6px">${esc(l.title)}</div>
              <div class="muted">${esc(l.subject)} · ${esc(lockReason)}</div>
            </div>`;
          }).join("")}</div>
          ${canTrim ? `<div style="text-align:center;margin-top:12px">
            <button type="button" class="btn small milk" data-expand-all>展开本航线全部 ${list.length} 个探索站</button>
          </div>` : ""}`;

      if (isEnFocus && enViewMode === "sla" && d.english_sla) {
        if (isCnFocus && cnViewMode === "shuowen" && S.cache.shuowen) {
        return `<section class="panel">
          <div class="row spread">
            <h3 style="margin:0">${esc(secTab)} · 语文与说文解字（已闯 ${list.filter((l) => l.stars > 0 || l.graduated).length} / ${list.length} 站）</h3>
            <span class="chip">★ ${list.reduce((a, x) => a + x.stars, 0)} / ${list.length * 3}</span>
          </div>
          ${subFilterHtml}
        </section>
        <div data-embedded-shuowen style="margin-bottom:14px"></div>
        <section class="panel">
          <div class="row spread" style="margin-bottom:8px">
            <h3 style="margin:0">🛸 语文 · 说文解字四阶闯关站 & 拼音古诗词句探索站（共 ${list.length} 站）</h3>
            <span class="muted" style="font-size:13px">边讲字源练字，边闯关集齐说文解字机甲零件 🔩</span>
          </div>
          ${spotlightHtml}
          ${cardsHtml}
        </section>`;
      }

      return `<section class="panel">
          <div class="row spread">
            <h3 style="margin:0">${esc(secTab)} · 英语通识（已闯 ${list.filter((l) => l.stars > 0 || l.graduated).length} / ${list.length} 站）</h3>
            <span class="chip">★ ${list.reduce((a, x) => a + x.stars, 0)} / ${list.length * 3}</span>
          </div>
          ${subFilterHtml}
          ${spotlightHtml}
        </section>
        ${renderEnglishSlaSpineBoard(d.english_sla, list, originQuery, isParent, GAME_NAME)}`;
      }

      if (isEnFocus && enViewMode === "textbook") {
        if (isCnFocus && cnViewMode === "shuowen" && S.cache.shuowen) {
        return `<section class="panel">
          <div class="row spread">
            <h3 style="margin:0">${esc(secTab)} · 语文与说文解字（已闯 ${list.filter((l) => l.stars > 0 || l.graduated).length} / ${list.length} 站）</h3>
            <span class="chip">★ ${list.reduce((a, x) => a + x.stars, 0)} / ${list.length * 3}</span>
          </div>
          ${subFilterHtml}
        </section>
        <div data-embedded-shuowen style="margin-bottom:14px"></div>
        <section class="panel">
          <div class="row spread" style="margin-bottom:8px">
            <h3 style="margin:0">🛸 语文 · 说文解字四阶闯关站 & 拼音古诗词句探索站（共 ${list.length} 站）</h3>
            <span class="muted" style="font-size:13px">边讲字源练字，边闯关集齐说文解字机甲零件 🔩</span>
          </div>
          ${spotlightHtml}
          ${cardsHtml}
        </section>`;
      }

      return `<section class="panel">
          <div class="row spread">
            <h3 style="margin:0">${esc(secTab)} · 辅助视图：译林 1A·1B 课本单元同步速查</h3>
            <span class="chip">共 16 单元直达</span>
          </div>
          ${subFilterHtml}
        </section>
        ${renderYilinEnglishMapPanel(yilinGuideTab, true, originQuery)}`;
      }

      if (isCnFocus && cnViewMode === "shuowen" && S.cache.shuowen) {
        return `<section class="panel">
          <div class="row spread">
            <h3 style="margin:0">${esc(secTab)} · 语文与说文解字（已闯 ${list.filter((l) => l.stars > 0 || l.graduated).length} / ${list.length} 站）</h3>
            <span class="chip">★ ${list.reduce((a, x) => a + x.stars, 0)} / ${list.length * 3}</span>
          </div>
          ${subFilterHtml}
        </section>
        <div data-embedded-shuowen style="margin-bottom:14px"></div>
        <section class="panel">
          <div class="row spread" style="margin-bottom:8px">
            <h3 style="margin:0">🛸 语文 · 说文解字四阶闯关站 & 拼音古诗词句探索站（共 ${list.length} 站）</h3>
            <span class="muted" style="font-size:13px">边讲字源练字，边闯关集齐说文解字机甲零件 🔩</span>
          </div>
          ${spotlightHtml}
          ${cardsHtml}
        </section>`;
      }

      return `<section class="panel">
        <div class="row spread">
          <h3 style="margin:0">${esc(secTab)} · 已探索 ${doneCnt} / ${rawList.length} 站${gradCnt ? `（🌟 已点亮 ${gradCnt} 星标）` : ""}</h3>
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
      ${key === "literacy" && ((activeTab === "语言表达" && activeSubFilter !== "英语启蒙") || activeTab === "ALL")
        ? renderYilinEnglishMapPanel(yilinGuideTab, yilinGuideOpen, originQuery)
        : ""}
      ${key === "tech" ? renderTechRoadmapPanel(techGuideTab, techGuideOpen, originQuery) : ""}
      ${key === "social" ? renderSocialRoadmapPanel(socialGuideTab, socialGuideOpen, originQuery) : ""}
      ${body}
    `, "#/explore", { preserveScroll: restoreScroll });

    const yilinGuideDetails = $app.querySelector("[data-yilin-guide]");
    if (yilinGuideDetails) {
      yilinGuideDetails.addEventListener("toggle", () => {
        yilinGuideOpen = yilinGuideDetails.open;
      });
      yilinGuideDetails.querySelectorAll("[data-yilin-gtab]").forEach((btn) => {
        btn.onclick = () => {
          yilinGuideTab = btn.dataset.yilinGtab;
          yilinGuideOpen = true;
          paint(window.scrollY);
        };
      });
    }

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

    const socialGuideDetails = $app.querySelector("[data-social-guide]");
    if (socialGuideDetails) {
      socialGuideDetails.addEventListener("toggle", () => {
        socialGuideOpen = socialGuideDetails.open;
      });
      socialGuideDetails.querySelectorAll("[data-social-gtab]").forEach((btn) => {
        btn.onclick = () => {
          socialGuideTab = btn.dataset.socialGtab;
          socialGuideOpen = true;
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
        if (activeSubFilter === "英语启蒙") enViewMode = "sla";
        if (activeSubFilter === "语文") cnViewMode = "shuowen";
        showFullCatalog = false;
        const newHash = currentSectorHash();
        if (location.hash !== newHash) history.replaceState(null, "", newHash);
        paint(0);
      };
    });

    $app.querySelectorAll("[data-en-view]").forEach((b) => {
      b.onclick = () => {
        enViewMode = b.dataset.enView;
        paint(window.scrollY);
      };
    });

    $app.querySelectorAll("[data-cn-view]").forEach((b) => {
      b.onclick = () => {
        cnViewMode = b.dataset.cnView;
        paint(window.scrollY);
      };
    });

    const jumpCnBtn = $app.querySelector("[data-jump-cn-shuowen]");
    if (jumpCnBtn) {
      jumpCnBtn.onclick = () => {
        activeSubFilter = "语文";
        cnViewMode = "shuowen";
        showFullCatalog = false;
        const newHash = currentSectorHash();
        if (location.hash !== newHash) history.replaceState(null, "", newHash);
        paint(0);
      };
    }

    const jumpEnBtn = $app.querySelector("[data-jump-en-sla]");
    if (jumpEnBtn) {
      jumpEnBtn.onclick = () => {
        activeSubFilter = "英语启蒙";
        enViewMode = "sla";
        const newHash = currentSectorHash();
        if (location.hash !== newHash) history.replaceState(null, "", newHash);
        paint(0);
      };
    }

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

    const swEmbedRoot = $app.querySelector("[data-embedded-shuowen]");
    if (swEmbedRoot && S.cache.shuowen) {
      S.cleanup = mountShuowenStudio(swEmbedRoot, S.cache.shuowen, {
        embedded: true,
        preview: isParent,
        initialIssue: extraQuery.issue || "",
        initialChar: extraQuery.char || "",
        initialStage: extraQuery.stage || "ALL",
        onReward: (r) => {
          if (!isParent && r.status) {
            S.status = r.status;
            invalidateProgressCache();
          }
        },
        onToast: (msg) => toast(msg, 2800),
      });
    }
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
    : (L.sector === "literacy" || L.sector === "tech" || L.sector === "social" || L.sector === "hoops") && L.group
      ? `#/sector/${L.sector}?group=${encodeURIComponent(L.group)}&sub=${encodeURIComponent(L.subject)}`
      : `#/sector/${L.sector}?sub=${encodeURIComponent(L.subject)}`;
  const exitHash = fromParam || S.lessonOrigin?.hash || defaultExit;

  const results = [];
  let visualCleanup = null;
  let submitting = false;
  let videoOpen = false;

  const tabs = (on) => `<div class="stage-tabs">${["1 星球情报", "2 模拟演练", "3 星际闯关", "4 探索收获"].map((t, i) => {
    const cls = i === on ? "on" : i < on ? "ok" : "";
    return isParent && i < 3
      ? `<button type="button" class="${cls}" data-jump="${i}">${t}</button>`
      : `<span class="${cls}">${t}</span>`;
  }).join("")}</div>`;

  const frame = (on, inner, topRightHtml = "") => {
    if (visualCleanup) { try { visualCleanup(); } catch {} visualCleanup = null; }
    render(`<section class="classroom-card">
      <div class="classroom-top">
        <a class="btn small milk" data-exit-lesson href="${esc(exitHash)}">‹ 退出探索舱</a>
        <span class="classroom-crumb">🛸 ${esc(L.subject)}（${esc(L.stage || "G1A")}）　/　${esc(L.title)}</span>
        <div class="row" style="gap:6px">
          ${topRightHtml}
          ${themeBtnHtml(false)}
          <button type="button" class="hud-btn" data-sfx title="切换提示音">${sfxEnabled() ? "🔊" : "🔇"}</button>
        </div>
      </div>
      ${isParent
        ? `<div class="preview-bar">🧭 指挥舱只读预览：可点击上方阶段自由跳步，所有作答不会写入孩子的星级、能量或巩固题库。</div>`
        : L.graduated
          ? `<div class="preview-bar">🌟 本站已点亮星标！本次为自由巡航重玩，不计入今日必做航线。</div>`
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

    const vSrcTag = L.video_source === "custom_upload"
      ? "📹 基地实拍示范"
      : L.video_source === "whitelist_url"
        ? "🔗 白名单无广告科普片"
        : "🎬 星航原创动画影像";
    const videoToggleHtml = L.video
      ? `<details class="done-shelf" data-lesson-video-box style="margin-top:10px" ${videoOpen ? "open" : ""}>
          <summary>🎬 ${esc(L.video_title || "点此播放本站有声探索影像")} <span class="chip" style="margin-left:6px">${vSrcTag} · 零广告不连播</span></summary>
          <div style="margin-top:8px">${videoBlock(L.video, L.video_title)}</div>
        </details>`
      : "";
    const topVidBtn = L.video
      ? `<button type="button" class="chip-btn" data-top-video-toggle>${videoOpen ? "收起影像" : "🎬 星航影像"}</button>`
      : "";

    frame(
      0,
      `<div class="learn-split ${visualHtml ? "" : "no-visual"}">
        <div class="learn-ask">
          <div class="learn-companion">
            ${xiaoyunSVG({ mood: k === L.learn.length - 1 ? "cheer" : "happy" })}
            <span class="story-badge">情报卡 ${k + 1} / ${L.learn.length}</span>
          </div>
          <div class="t">${esc(c.emoji ? `${c.emoji} ` : "")}${esc(c.title)}</div>
          <p>${esc(c.text)}</p>
          <div class="row" style="margin-top:4px;gap:8px">
            <button type="button" class="btn small milk speech-btn" data-say aria-label="听领航员小云播报本页">▷ 听领航播报</button>
          </div>
        </div>
        ${visualHtml ? `<div class="learn-visual">${visualHtml}</div>` : ""}
      </div>
      ${videoToggleHtml}
      <div class="learn-nav">
        <button type="button" class="btn milk" data-prev ${k === 0 ? "disabled" : ""}>‹ 上一卡</button>
        <span class="chip">${k + 1} / ${L.learn.length}</span>
        <button type="button" class="btn go" data-next>${k + 1 < L.learn.length ? "下一卡 ›" : "进入模拟演练 →"}</button>
      </div>`,
      topVidBtn
    );

    visualCleanup = bindVisualInteractions($app);
    const vidBox = $app.querySelector("[data-lesson-video-box]");
    const vidEl = $app.querySelector("[data-lesson-video]");
    if (vidEl) {
      vidEl.addEventListener("play", () => {
        stopSpeak();
      });
    }
    if (vidBox) {
      vidBox.addEventListener("toggle", () => {
        videoOpen = vidBox.open;
        if (!vidBox.open && vidEl && !vidEl.paused) vidEl.pause();
        const topBtn = $app.querySelector("[data-top-video-toggle]");
        if (topBtn) topBtn.textContent = videoOpen ? "收起影像" : "🎬 星航影像";
      });
    }
    const topVidToggle = $app.querySelector("[data-top-video-toggle]");
    if (topVidToggle && vidBox) {
      topVidToggle.onclick = () => {
        vidBox.open = !vidBox.open;
        if (vidBox.open) vidBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      };
    }

    $app.querySelector("[data-say]").onclick = () => {
      if (vidEl && !vidEl.paused) vidEl.pause();
      speak(cardSpeechText(c));
    };
    $app.querySelector("[data-prev]").onclick = () => { if (k > 0) learn(k - 1); };
    $app.querySelector("[data-next]").onclick = () => (k + 1 < L.learn.length ? learn(k + 1) : practice());

    const onArrow = (ev) => {
      if (ev.target && /INPUT|TEXTAREA|SELECT|BUTTON|VIDEO/.test(ev.target.tagName)) return;
      if (ev.key === "ArrowLeft" && k > 0) learn(k - 1);
      else if (ev.key === "ArrowRight") { if (k + 1 < L.learn.length) learn(k + 1); else practice(); }
    };
    window.addEventListener("keydown", onArrow);
    S.cleanup = () => {
      window.removeEventListener("keydown", onArrow);
      if (vidEl && !vidEl.paused) { try { vidEl.pause(); } catch {} }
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
      <div class="t">引擎就绪！迎接 ${L.battle.questions.length} 道星际闯关挑战</div>
      <p>护盾计时共 ${L.battle.time_limit} 秒。阅读解析时会自动暂停计时，看准航标再发射激光！</p>
      <div style="margin-top:14px">
        <button type="button" class="btn go" data-go>启动星际闯关　→</button>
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
      { color: S.profile?.color, level: S.status?.equipped_level || S.status?.level || 1 },
      (r) => {
        results.splice(0, results.length, ...practiceSnapshot, ...r);
        finish();
      }
    );
  };

  const finish = async () => {
    if (submitting) return;
    submitting = true;
    frame(3, `<div class="learn-card"><div class="emoji">🚀</div><p>领航员小云正在传回本站探索战果…</p></div>`);
    let res;
    try {
      res = await api(`/api/lessons/${L.id}/complete`, { results });
    } catch (e) {
      submitting = false;
      if (e instanceof ApiError && (e.status === 401 || e.status === 423)) { errorView(e); return; }
      frame(3, `<div class="learn-card">
        <div class="t">传回探索记录时信号晃了一下</div>
        <p class="muted">${esc(e.message)} · 刚才的闯关战果仍保留在舱内，点下方按钮即可重新传回。</p>
        <div class="row" style="justify-content:center;margin-top:12px">
          <button type="button" class="btn go" data-retry-save>重新保存本次收获</button>
          <a class="btn milk" href="${esc(exitHash)}">返回星区航线</a>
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
      ${res.preview ? `<div class="preview-bar">指挥舱预览完成：本次模拟得分未写入孩子的星级、零件、能量或巩固题库。</div>` : ""}
      ${res.newly_graduated ? `<div class="grad-pill pop" style="font-size:15px;padding:5px 14px;margin-bottom:8px">🌟 恭喜本站成功「点亮星标」！</div>` : ""}
      ${res.replayed_graduated ? `<div class="preview-bar">🌟 已点亮星标站点自由巡航完成（不计入今日必做航线）。</div>` : ""}
      <span class="story-badge">🪐 本站探索收获</span>
      <h2 style="margin-top:8px">${esc(L.title)}</h2>
      <p style="max-width:540px;margin:6px auto 12px;font-size:18px;color:#163b60">${esc(L.reward.card_text || L.intro)}</p>
      <div class="stars pop">${stars(res.stars)}</div>
      <p style="font-size:17.5px;font-weight:700;margin:4px 0 10px">击破 ${res.correct} / ${res.total} 关${res.preview || res.replayed_graduated ? "" : ` · 星核能量 +⚡${res.energy_gained}`}</p>
      ${mechaSVG({ color: S.profile?.color, level: res.status.equipped_level || res.status.level })}
      ${res.level_up ? `<h3 class="pop" style="color:var(--good)">🎉 双轨晋升达标！前往母舰机库点火解锁「${esc(res.status.form)}」新星球故事吧！</h3>` : ""}
      <div class="grid2" style="max-width:560px;margin:10px auto;text-align:left">
        ${res.new_part ? `<div class="tcard pop">🔩 收入机库新零件：<b>${esc(res.new_part)}</b></div>` : ""}
        ${res.new_card ? `<div class="tcard pop" style="--c:#d9911a">🃏 点亮星际知识卡：<b>${esc(res.new_card)}</b><div class="muted">${esc(L.reward.card_text)}</div></div>` : ""}
      </div>
      ${!res.preview && !res.replayed_graduated && res.correct < res.total ? `<p class="muted">没命中的信号小云已收进「今日 → 信号巩固舱」，过几天再陪你校准一遍。</p>` : ""}
      ${res.newly_graduated ? `<p class="muted">已点亮星标的站点不再天天重复巡航，只会在第 30、90、180 天发来 1 道远航信号巡检哦。</p>` : ""}
      <div class="row" style="justify-content:center;margin-top:16px">
        <a class="btn go" href="${isParent ? "#/parent?tab=courses" : "#/"}">${isParent ? "返回指挥舱关卡目录" : "回星航首页"}</a>
        <a class="btn milk" href="${esc(exitHash)}">回星区航线</a>
      </div>
    </div>`);

    if (!res.preview) {
      speak(res.stars === 3 ? "做完啦！今天学得真清楚，去休息一会儿吧。" : "本站探索完成啦，下次我们继续星际巡航！");
    }
  };

  learn(0);
}

function videoBlock(url, title = "") {
  if (!/^(https:\/\/|\/static\/|\/media\/)/i.test(url)) return "";
  if (/\.(mp4|webm)(\?|$)/i.test(url)) {
    return `<video data-lesson-video src="${esc(url)}" controls playsinline preload="metadata" controlsList="nodownload" aria-label="${esc(title || "课程教学短片")}" style="width:100%;max-height:430px;background:#132428;border-radius:16px;display:block"></video>`;
  }
  return `<div>
    <div style="position:relative;padding-top:56%;border-radius:16px;overflow:hidden;background:#132428">
      <iframe src="${esc(url)}" title="${esc(title || "白名单教育视频")}" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" style="position:absolute;inset:0;width:100%;height:100%;border:0" allowfullscreen></iframe>
    </div>
    <div class="row spread" style="margin-top:6px;font-size:12.5px">
      <span class="muted">🛡️ 白名单公开教育资源 · 单段观看计入每日护眼时长</span>
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">若平台限制页内播放，点此打开原网页 ↗</a>
    </div>
  </div>`;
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
      <h2 style="margin-top:10px">今日星际信号全部满格</h2>
      <p class="muted" style="max-width:440px;margin:8px auto 18px">已点亮星标的探索站不会天天重复，只会在第 30、90、180 天发来 1 道远航巡检信号保住记忆。</p>
      <a class="btn go" href="#/">回星航首页</a>
    </section>`, "#/");
    return;
  }
  const isParent = S.role === "parent";
  const spotCount = d.items.filter((it) => it.spot_check).length;
  let submitting = false;
  render(`<section class="panel">
    <div class="row spread">
      <h2>🛰️ 信号巩固舱 · 共 ${d.items.length} 道信号${spotCount ? `（含 ${spotCount} 道星标巡检）` : ""}</h2>
      <a class="btn small milk" href="#/">‹ 回今日</a>
    </div>
    ${isParent ? `<div class="preview-bar">🧭 指挥舱预览模式：模拟作答不会修改孩子的巩固轮次或星标状态。</div>` : ""}
    <p class="muted" style="margin-bottom:10px">常规信号按 1、2、4、7、15 天校准满 5 轮即彻底锁定；已点亮星标站点在第 30/90/180 天巡检，答错会退回巩固第 1 轮。</p>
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
        <div class="t" style="margin-top:8px">${res.preview ? "预览完成" : "今日信号校准完成啦！"}</div>
        <p>校准 ${res.correct} / ${res.total} 题${res.preview ? "（未改动孩子记录）" : ` · 星核能量 +⚡${res.energy_gained}${res.mastered ? ` · 彻底锁定 ${res.mastered} 题` : ""}${res.graduated ? ` · 🌟 新点亮 ${res.graduated} 枚星标` : ""}`}</p>
        ${!res.preview && res.demoted ? `<p class="muted" style="margin-top:6px">有 ${res.demoted} 道星标巡检题未命中，已转回巩固舱第 1 轮，明天领航员小云再陪你校准一遍。</p>` : ""}
        <div style="margin-top:14px"><a class="btn go" href="#/">回星航首页</a></div>
      </div>`;
    } catch (e) {
      submitting = false;
      errorView(e);
    }
  });
}

// ---------- 星际跃迁点火庆典弹窗 ----------
function showWarpCelebration(chapter, profileColor, nickname, onClose) {
  if (!chapter) return;
  void playSfx("win");
  $overlay.innerHTML = `<div class="panel" style="max-width:520px;border:2.5px solid #ffb703;background:linear-gradient(180deg,#0f234d 0%,#1a3875 100%);color:#f4f9ff">
    <span class="grad-pill pop" style="font-size:14px;padding:4px 14px">🚀 星核反应堆点火成功 · 跃迁新星区！</span>
    <h2 style="color:#ffffff;margin-top:10px;font-size:25px">${chapter.icon} 第 ${chapter.level} 章 · ${esc(chapter.planet)}</h2>
    <div style="width:176px;margin:6px auto">${mechaSVG({ color: profileColor, level: chapter.level })}</div>
    <div style="font-weight:800;font-size:19px;color:#ffd166">${esc(nickname)}号进化为「${esc(chapter.form)}」！</div>
    <div style="font-size:13.5px;color:#9be7ff;margin-top:4px">⚙️ 新装载武装：${esc(chapter.gear)}</div>
    <div style="margin:12px 0;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,0.1);border:1px solid rgba(130,216,255,0.35);text-align:left;line-height:1.65;font-size:15.5px;color:#eaf4ff">
      🧑‍🚀 <b>领航员小云航海日志：</b><br>${esc(chapter.story)}
    </div>
    <div class="row" style="justify-content:center;gap:10px;margin-top:12px">
      <button type="button" class="btn milk small" data-warp-replay>▷ 再听一遍故事</button>
      <button type="button" class="btn orange" data-warp-ok>🚀 继续深空远征！</button>
    </div>
  </div>`;
  $overlay.classList.remove("hidden");
  speak(chapter.story);
  const replayBtn = $overlay.querySelector("[data-warp-replay]");
  if (replayBtn) replayBtn.onclick = () => speak(chapter.story);
  const okBtn = $overlay.querySelector("[data-warp-ok]");
  if (okBtn) {
    okBtn.onclick = () => {
      stopSpeak();
      $overlay.classList.add("hidden");
      $overlay.innerHTML = "";
      if (onClose) onClose();
    };
  }
}

// ---------- 母舰机库（十章深空远征 · 反应堆互动注能点火 · 统一补给拆箱 · 有声航海故事舱） ----------
async function hangarView() {
  let d = S.cache.hangar;
  if (!d) {
    d = await api("/api/hangar");
    S.cache.hangar = d;
  }
  S.status = d.status;
  S.profile = d.profile;

  const refreshHangarData = async () => {
    d = await api("/api/hangar");
    S.cache.hangar = d;
    S.cache.home = null;
    S.status = d.status;
    S.profile = d.profile;
  };

  if (!S.hangarChapter) {
    S.hangarChapter = d.status.equipped_level || d.status.ignited_level || d.status.level || 1;
  }

  const paint = (preserveY = null) => {
    const st = d.status;
    const chapters = d.chapters || [];
    const supplies = d.supplies || [];
    const pointRules = d.point_rules || [];
    const ownedPartsList = d.parts.filter((p) => p.owned);
    const lockedPartsList = d.parts.filter((p) => !p.owned);
    const ownedCardsList = d.cards.filter((c) => c.owned);
    const lockedCardsList = d.cards.filter((c) => !c.owned);
    const claimablePodsCount = supplies.filter((p) => p.state === "claimable").length;

    const selCh = chapters.find((c) => c.level === S.hangarChapter) || chapters[Math.max(0, (st.level || 1) - 1)] || {
      level: st.level || 1,
      short: "星航",
      form: st.form || "近地启航形态",
      planet: st.planet || "地球同步空间站",
      icon: "🌍",
      req_parts: 0,
      req_energy: 0,
      gear: "星航基础装甲",
      story: "星航机甲已就位，准备向深空出发！",
      unlocked: true,
      ignited: true,
    };

    // 下一阶段目标：优先看下一个待点火章节；若已点火章节追平潜力等级，则看下一级解锁章节
    const nextTargetCh = chapters.find((c) => !c.ignited) || null;
    const targetParts = nextTargetCh ? nextTargetCh.req_parts : (chapters[chapters.length - 1]?.req_parts || 86);
    const targetEnergy = nextTargetCh ? nextTargetCh.req_energy : (chapters[chapters.length - 1]?.req_energy || 3200);
    const partsPct = Math.min(100, Math.round((st.parts / Math.max(1, targetParts)) * 100));
    const energyPct = Math.min(100, Math.round(((st.injected_energy ?? 0) / Math.max(1, targetEnergy)) * 100));

    let tabBody = "";
    if (S.hangarTab === "supplies") {
      tabBody = renderSupplyPodsPanel(supplies);
    } else if (S.hangarTab === "badges") {
      tabBody = renderAchievementBadges(st, ownedPartsList.length, ownedCardsList.length, supplies);
    } else if (S.hangarTab === "rules") {
      tabBody = renderPointRulesCharter(pointRules, chapters, st);
    } else if (S.hangarTab === "parts") {
      const lockedShown = S.hangarShowAll ? lockedPartsList : lockedPartsList.slice(0, 12);
      tabBody = `<section class="panel">
        <div class="row spread">
          <h2>🔩 机甲改装零件库（已收集 ${ownedPartsList.length} / ${d.parts.length}）</h2>
          <span class="muted">每站星区首航必得 1 个专属零件，与星核能量共同解锁十阶机甲形态</span>
        </div>
        ${ownedPartsList.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr));margin-top:10px">
          ${ownedPartsList.map((p) => `<div class="part" style="border-color:var(--${p.sector})">
            <b>🔩</b><div style="font-weight:700">${esc(p.name)}</div>
            <div class="muted" style="font-size:12px">${esc(p.lesson_title)}${p.graduated ? " · 🌟" : ""}</div>
          </div>`).join("")}
        </div>` : `<p class="muted" style="margin:10px 0">还没有零件哦，通关任意一站星际闯关就能拿到第 1 个机甲零件！</p>`}
        ${lockedPartsList.length ? `<details class="done-shelf" ${ownedPartsList.length === 0 ? "open" : ""}>
          <summary>查看待收集零件蓝图（还有 ${lockedPartsList.length} 个，点卡片可直达对应探索站）</summary>
          <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr));margin-top:10px">
            ${lockedShown.map((p) => `<a class="part off" href="#/lesson/${esc(p.lesson_id)}" style="text-decoration:none;color:inherit">
              <b>❔</b><div>待收集</div><div class="muted" style="font-size:12px">${esc(p.lesson_title)}</div>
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
          <h2>🃏 星际知识卡册（已点亮 ${ownedCardsList.length} / ${d.cards.length}）</h2>
          <span class="muted">每通关一站即可点亮一张专属星际知识卡</span>
        </div>
        ${ownedCardsList.length ? `<div class="grid" style="margin-top:10px">
          ${ownedCardsList.map((c) => `<div class="tcard" style="--c:var(--${c.sector})">
            <div class="t">🃏 ${esc(c.name)}${c.graduated ? " 🌟" : ""}</div>
            <div class="muted" style="margin-top:4px">${esc(c.text)}</div>
          </div>`).join("")}
        </div>` : `<p class="muted" style="margin:10px 0">完成第 1 站星际探索后，第一张知识卡就会亮起来啦！</p>`}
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

    const isEquippedSel = (st.equipped_level || st.level) === selCh.level;
    const reserveEnergy = st.reserve_energy ?? 0;

    render(`
      <section class="panel hangar-command-deck">
        <div class="odyssey-cockpit">
          <!-- 左侧：十阶机甲全息变形展台 -->
          <div class="mecha-stage-pod">
            <span class="mecha-stage-tag ${selCh.unlocked ? "" : "bp"}">
              ${selCh.ignited
                ? `🔥 已点火 · 第 ${selCh.level} 章`
                : selCh.unlocked
                  ? `⚡ 待点火 · 第 ${selCh.level} 章`
                  : `🔭 全息蓝图预览 · LV.${selCh.level}`}
            </span>
            ${mechaSVG({ color: d.profile.color, level: selCh.level, blueprint: !selCh.unlocked })}
            <div style="font-weight:800;font-size:17px;color:#ffffff">${selCh.icon} ${esc(selCh.form)}</div>
            <div style="font-size:12.5px;color:#9edfff;margin-top:2px">⚙️ ${esc(selCh.gear)}</div>
            <div style="margin-top:8px">
              ${selCh.unlocked
                ? (isEquippedSel
                    ? `<span class="chip" style="background:rgba(94,242,200,0.2);color:#90f8d8;border-color:rgba(94,242,200,0.45);font-size:12.5px">🛸 当前出战形态</span>`
                    : `<button type="button" class="btn small orange" data-equip-level="${selCh.level}" style="min-height:34px;padding:4px 12px;font-size:12.5px">🛸 切换为此形态出战</button>`)
                : `<span style="font-size:12px;color:#ffd98a;font-weight:700">🔒 需 ${selCh.req_parts} 零件 + ${selCh.req_energy}⚡</span>`}
            </div>
          </div>

          <!-- 右侧：双轨晋升仪表盘 + 反应堆注能点火操控台 + 十章星球轨道 -->
          <div>
            <div class="row" style="gap:6px">
              <span class="story-badge">🛸 十章深空远征总控台 · 已点火 ${st.ignited_level || 1} / ${st.max_level || 10} 章</span>
              <span class="chip">⚡ 累计能量 ${st.energy ?? 0}</span>
              <span class="grad-pill">🌟 已点亮 ${st.graduated_lessons ?? 0} 星标</span>
            </div>
            <h2 style="margin:6px 0 3px;font-size:24px">${esc(d.profile.nickname)}号 · LV.${st.level} ${esc(st.form)}</h2>
            <p class="muted" style="font-size:14.5px">
              ${nextTargetCh
                ? `下一远征目标：<b>${nextTargetCh.icon} 第 ${nextTargetCh.level} 章 · ${esc(nextTargetCh.planet)}（${esc(nextTargetCh.form)}）</b>`
                : "👑 恭喜！已全部点火抵达第十章猎户座银河母舰·传奇形态！"}
            </p>

            <!-- 双轨晋升进度条：机甲零件 + 星核反应堆注能 -->
            <div class="reactor-console">
              <div class="dual-gauges">
                <div class="gauge-box">
                  <div class="gauge-head">
                    <span>🔩 轨道一：机甲改装零件</span>
                    <span>${st.parts} / ${targetParts} 个</span>
                  </div>
                  <div class="bar"><i style="width:${partsPct}%"></i></div>
                  <div class="muted" style="font-size:12px;margin-top:4px">
                    ${st.parts >= targetParts ? "✓ 零件已达标！" : `还差 ${targetParts - st.parts} 个零件（闯新探索站首通获得）`}
                  </div>
                </div>
                <div class="gauge-box">
                  <div class="gauge-head">
                    <span>⚡ 轨道二：反应堆已注能量</span>
                    <span>${st.injected_energy ?? 0} / ${targetEnergy} ⚡</span>
                  </div>
                  <div class="bar gold"><i style="width:${energyPct}%"></i></div>
                  <div class="muted" style="font-size:12px;margin-top:4px">
                    🔋 待注入能量储罐：<b>${reserveEnergy} ⚡</b>${(st.injected_energy ?? 0) >= targetEnergy ? " · ✓ 反应堆已满载！" : ""}
                  </div>
                </div>
              </div>

              <div class="row" style="gap:8px;justify-content:space-between">
                <div class="row" style="gap:8px">
                  <button type="button" class="btn small go" data-reactor-inject="100" ${reserveEnergy <= 0 ? "disabled" : ""}>
                    ⚡ 向反应堆注能 ${reserveEnergy > 0 ? `(+${Math.min(100, reserveEnergy)}⚡)` : "(储罐已空)"}
                  </button>
                  ${nextTargetCh
                    ? (st.can_ignite_next
                        ? `<button type="button" class="btn small ignite-ready" data-reactor-ignite>🔥 点火跃迁第 ${nextTargetCh.level} 章「${esc(nextTargetCh.short)}」！</button>`
                        : `<span class="chip" style="font-size:13px">🔒 集齐 ${nextTargetCh.req_parts} 零件 + ${nextTargetCh.req_energy}⚡ 即可点火跃迁</span>`)
                    : ""}
                </div>
                ${claimablePodsCount > 0
                  ? `<button type="button" class="chip-btn" data-jump-supplies style="background:#fff3cd;border-color:#f0ad4e;color:#663c00">🎁 有 ${claimablePodsCount} 个补给箱可拆 ›</button>`
                  : ""}
              </div>
            </div>

            <!-- 十章太阳系→银河星球选择器（点击切换形态试驾/全息蓝图与有声故事） -->
            <div class="odyssey-track" role="tablist" aria-label="十章深空远征星球航线">
              ${chapters.map((ch) => {
                const stateCls = ch.ignited ? "ignited" : (ch.unlocked ? "unlocked" : "locked");
                const selCls = ch.level === selCh.level ? "selected" : "";
                return `<button type="button" class="odyssey-node ${stateCls} ${selCls}" data-pick-chapter="${ch.level}" title="第 ${ch.level} 章：${esc(ch.planet)}（${esc(ch.form)}）">
                  <span>${ch.ignited ? ch.icon : (ch.unlocked ? "⚡" : "🔒")}</span>
                  <span>${ch.level}·${esc(ch.short)}</span>
                </button>`;
              }).join("")}
            </div>
          </div>
        </div>

        <!-- 选定星球章节：有声星际航海故事舱 -->
        <div class="chapter-story-box">
          <div class="row" style="gap:12px;flex:1;min-width:240px;align-items:flex-start">
            <div style="width:58px;flex:none">${xiaoyunSVG({ mood: selCh.ignited ? "cheer" : "curious" })}</div>
            <div style="flex:1">
              <div style="font-weight:800;font-size:16.5px;color:#ffd166">
                📖 星际航海故事舱 · 第 ${selCh.level} 章《${esc(selCh.planet)} · ${esc(selCh.form)}》
              </div>
              <p>${selCh.ignited
                ? esc(selCh.story)
                : selCh.unlocked
                  ? `⚡ 双轨条件已达成！点击上方「🔥 点火跃迁第 ${selCh.level} 章」，和领航员小云一起飞抵${esc(selCh.planet)}并揭晓本章故事吧！`
                  : `📡 深空加密航志：当机甲收集满 ${selCh.req_parts} 个零件并累计注入 ${selCh.req_energy}⚡ 星核能量后，就能跃迁抵达「${esc(selCh.planet)}」，解锁「${esc(selCh.gear)}」与小云有声冒险故事！`}</p>
            </div>
          </div>
          ${selCh.ignited
            ? `<button type="button" class="btn small milk speech-btn" data-read-story="${esc(selCh.story)}">▷ 听小云讲本章故事</button>`
            : ""}
        </div>

        <!-- 机库五大功能舱切换 -->
        <div class="chips-wrap" style="justify-content:center;margin-top:14px">
          <button type="button" class="chip-btn ${S.hangarTab === "supplies" ? "on" : ""}" data-htab="supplies">
            🎁 星航补给舱${claimablePodsCount > 0 ? `<span class="nav-alert-dot">${claimablePodsCount}</span>` : ""}
          </button>
          <button type="button" class="chip-btn ${S.hangarTab === "badges" ? "on" : ""}" data-htab="badges">🏅 星航勋章册（12）</button>
          <button type="button" class="chip-btn ${S.hangarTab === "rules" ? "on" : ""}" data-htab="rules">📜 积分与晋升规则</button>
          <button type="button" class="chip-btn ${S.hangarTab === "parts" ? "on" : ""}" data-htab="parts">🔩 机甲零件（${ownedPartsList.length}/${d.parts.length}）</button>
          <button type="button" class="chip-btn ${S.hangarTab === "cards" ? "on" : ""}" data-htab="cards">🃏 星际知识卡（${ownedCardsList.length}/${d.cards.length}）</button>
        </div>
      </section>
      ${tabBody}
    `, "#/hangar", { preserveScroll: preserveY });

    $app.querySelectorAll("[data-htab]").forEach((b) => {
      b.onclick = () => {
        S.hangarTab = b.dataset.htab;
        S.hangarShowAll = false;
        paint(window.scrollY);
      };
    });

    const jumpSup = $app.querySelector("[data-jump-supplies]");
    if (jumpSup) {
      jumpSup.onclick = () => {
        S.hangarTab = "supplies";
        paint(window.scrollY);
      };
    }

    $app.querySelectorAll("[data-pick-chapter]").forEach((btn) => {
      btn.onclick = () => {
        S.hangarChapter = Number(btn.dataset.pickChapter) || 1;
        void playSfx("ok");
        paint(window.scrollY);
      };
    });

    const storyBtn = $app.querySelector("[data-read-story]");
    if (storyBtn) {
      storyBtn.onclick = () => speak(storyBtn.dataset.readStory);
    }

    const equipBtn = $app.querySelector("[data-equip-level]");
    if (equipBtn) {
      equipBtn.onclick = async () => {
        const tlv = Number(equipBtn.dataset.equipLevel) || 1;
        equipBtn.disabled = true;
        try {
          const r = await api("/api/hangar/reactor", { action: "equip", target_level: tlv });
          void playSfx("ok");
          await refreshHangarData();
          toast(r.preview ? "指挥舱预览模式：未改动孩子出战形态" : `🛸 已切换为 LV.${tlv} 出战形态！`);
          paint(window.scrollY);
        } catch (e) {
          equipBtn.disabled = false;
          toast(e.message, 3200);
        }
      };
    }

    const injectBtn = $app.querySelector("[data-reactor-inject]");
    if (injectBtn) {
      injectBtn.onclick = async () => {
        injectBtn.disabled = true;
        try {
          const r = await api("/api/hangar/reactor", { action: "inject", amount: 100 });
          void playPianoNote(392.0, 0.18);
          setTimeout(() => { void playPianoNote(523.25, 0.25); }, 110);
          await refreshHangarData();
          toast(r.preview
            ? "指挥舱预览模式：未改动反应堆能量"
            : `⚡ 成功注入 +${r.injected_delta} 星核能量！${d.status.can_ignite_next ? "反应堆已满格，快点右侧「点火跃迁」吧！" : ""}`);
          paint(window.scrollY);
        } catch (e) {
          injectBtn.disabled = false;
          toast(e.message, 3200);
        }
      };
    }

    const igniteBtn = $app.querySelector("[data-reactor-ignite]");
    if (igniteBtn) {
      igniteBtn.onclick = async () => {
        igniteBtn.disabled = true;
        try {
          const r = await api("/api/hangar/reactor", { action: "ignite" });
          await refreshHangarData();
          if (r.preview) {
            toast("指挥舱预览模式：未改动孩子点火章节");
            paint(window.scrollY);
            return;
          }
          if (r.ignited_chapter) {
            S.hangarChapter = r.ignited_chapter.level;
            paint(0);
            showWarpCelebration(r.ignited_chapter, d.profile.color, d.profile.nickname);
          } else {
            paint(window.scrollY);
          }
        } catch (e) {
          igniteBtn.disabled = false;
          toast(e.message, 3400);
        }
      };
    }

    $app.querySelectorAll("[data-claim-pod]").forEach((btn) => {
      btn.onclick = async () => {
        const ckey = btn.dataset.claimPod;
        btn.disabled = true;
        try {
          const r = await api("/api/hangar/claim", { claim_key: ckey });
          void playSfx("win");
          await refreshHangarData();
          toast(
            r.preview
              ? "指挥舱预览模式：未实际拆开孩子的补给箱"
              : `🎁 拆开 ${r.claimed_count} 个星航补给箱！获得 +${r.energy_gained}⚡ 星核能量！`,
            3200
          );
          paint(window.scrollY);
        } catch (e) {
          btn.disabled = false;
          toast(e.message, 3200);
        }
      };
    });

    const moreBtn = $app.querySelector("[data-more-hangar]");
    if (moreBtn) moreBtn.onclick = () => { S.hangarShowAll = true; paint(window.scrollY); };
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
        <span class="story-badge">🌍 太空与地面同样精彩</span>
        <h2 style="margin-top:6px">地球基地 · 现实探索任务</h2>
      </div>
      <a class="btn small milk" href="#/">‹ 回今日</a>
    </div>
    <p class="muted" style="margin-bottom:12px">放下平板去运动、搭积木、练球、共读或整理房间，做完点「我完成了」，指挥舱爸爸妈妈确认后发放星核能量 ⚡。</p>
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
async function englishQuestView(mode = "hub", query = {}) {
  let data = S.cache.eq;
  if (!data) {
    data = await api("/api/english-quest");
    S.cache.eq = data;
  }
  const isParent = S.role === "parent";
  render(`<div data-eq-root></div>`, null, { shell: "classroom" });
  S.cleanup = mountEnglishQuest($app.querySelector("[data-eq-root]"), data, {
    initialMode: mode,
    initialCat: query.cat || "",
    initialPack: query.pack || "",
    initialWorld: query.world || "",
    initialScene: query.scene || "",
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
  if (mode === "shuowen") {
    await shuowenView({ back: "#/literature-hall" });
    return;
  }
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

async function shuowenView(query = {}) {
  let data = S.cache.shuowen;
  if (!data) {
    data = await api("/api/shuowen");
    S.cache.shuowen = data;
  }
  const isParent = S.role === "parent";
  const backHref = query.back || `#/sector/literacy?group=${encodeURIComponent("语言表达")}&sub=${encodeURIComponent("语文")}`;
  const backLabel = query.back === "#/camp"
    ? "回训练营"
    : query.back === "#/literature-hall"
      ? "回文思文学馆"
      : "回语文板块";
  render(`<div data-sw-root></div>`, null, { shell: "classroom" });
  S.cleanup = mountShuowenStudio($app.querySelector("[data-sw-root]"), data, {
    embedded: false,
    preview: isParent,
    initialIssue: query.issue || "",
    initialChar: query.char || "",
    initialStage: query.stage || "ALL",
    backHref,
    backLabel,
    onReward: (r) => {
      if (!isParent && r.status) {
        S.status = r.status;
        invalidateProgressCache();
      }
    },
    onToast: (msg) => toast(msg, 2800),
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
      box.innerHTML = `<div class="bubble bot">呼叫收到！宇宙科学、数学脑筋或生活里有什么好奇的问题，都可以点上方信号卡或写下来问领航员小云哦。</div>`;
      return;
    }
    box.innerHTML = coachHistory.map((m, idx) => m.who === "me"
      ? `<div class="bubble me">${esc(m.text)}</div>`
      : `<div class="bubble bot ${m.blocked ? "blocked" : ""}">
          <div>${esc(m.text)}</div>
          <div class="row spread" style="margin-top:6px">
            <span class="muted" style="font-size:12.5px">${m.blocked ? "🛡️ 安全提醒" : m.offline ? "🛰️ 基地知识库" : "🧑‍🚀 领航员小云"}</span>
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
          <h2 style="margin:0">📡 星航通讯舱 · 领航员小云</h2>
          <p class="muted" style="margin:2px 0 0">简短好懂；遇到身体不舒服或安全问题一定要先呼叫爸爸妈妈。</p>
        </div>
      </div>
      <a class="btn small milk" href="#/explore">‹ 回星区</a>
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
  let selectedVideoLessonId = (d.lessons.find((x) => x.id === "hoops-01") || d.lessons[0])?.id || "pro-01";

  const paintParent = () => {
    S.parentDirty = false;
    if (S.cleanup) { try { S.cleanup(); } catch {} S.cleanup = null; }

    const navDefs = [
      ["overview", "📋 指挥总览", todoCount],
      ["report", "📊 探索报告", 0],
      ["courses", "🛸 关卡与星标", pendingDrafts.length],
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
            <small>当前学段 / 已点亮星标</small>
            <b>${esc(p.stage || "G1A")} · ${d.graduated_count || 0} 星</b>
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
              <a class="chip-btn" href="#/shuowen?char=%E5%AD%A9&back=%23%2Fparent">📜 语文：说文解字练字板</a>
              <a class="chip-btn" href="#/lesson/cn-sw-03?from=%23%2Fparent">👶 语文：“孩”字起源探索站</a>
              <a class="chip-btn" href="#/lesson/hoops-01?from=%23%2Fparent">🏀 篮球：双变向连招微课</a>
              <a class="chip-btn" href="#/lesson/soc-fq-04?from=%23%2Fparent">🐷 财商：三个存钱罐微课</a>
              <a class="chip-btn" href="#/lesson/pro-01?from=%23%2Fparent">⭐ 数学：凑十法微课</a>
              <a class="chip-btn" href="#/lesson/pro-31?from=%23%2Fparent">🧥 英语：Unit 8 穿衣微课</a>
              <a class="chip-btn" href="#/lesson/gen-06?from=%23%2Fparent">💧 科学：水循环微课</a>
              <a class="chip-btn" href="#/lesson/tech-11?from=%23%2Fparent">⚙️ 科技：齿轮啮合微课</a>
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
      const stateZh = { not_started: "待启航", learning: "探索中", reviewing: "巩固中", mastered: "已掌握", graduated: "已点亮星标" };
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
              <h3>五大探索星区进度与历史正确率</h3>
              <div class="table-wrap"><table>
                <tr><th>探索星区</th><th>已闯/总站</th><th>点亮星标</th><th>正确率</th></tr>
                ${d.sectors.map((s) => `<tr>
                  <td>${esc(s.name)}</td>
                  <td>${s.total === 0 ? "即将启航" : `${s.done} / ${s.total}`}</td>
                  <td>${s.total === 0 ? "—" : `${s.graduated || 0} 星`}</td>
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

      const vpol = d.video_policy || { default_whitelist: [], extra_whitelist: [], max_upload_mb: 80 };
      const curVidLesson = d.lessons.find((x) => x.id === selectedVideoLessonId) || d.lessons[0];
      const vidCount = d.lessons.filter((x) => x.has_video).length;
      const vidTagOf = (x) => x.video_source === "custom_upload"
        ? "📹 实拍短片"
        : x.video_source === "whitelist_url"
          ? "🔗 白名单外链"
          : x.video_source === "builtin_anim"
            ? "🎬 原创微课"
            : x.video_source === "muted"
              ? "🚫 已关闭"
              : "未配视频";
      const lessonVideoOpts = d.lessons.map((x) =>
        `<option value="${esc(x.id)}" ${x.id === curVidLesson?.id ? "selected" : ""}>[${vidTagOf(x)}] ${esc(SECTOR_SHORT[x.sector] || x.sector)} · ${esc(x.id)} ${esc(x.title)}</option>`
      ).join("");

      sectionHtml = `
        <section class="panel" data-video-mgr-panel>
          <div class="row spread">
            <div>
              <h3>🎬 课程视频挂载与教育白名单管理（已配视频 ${vidCount} / ${d.lessons.length} 节）</h3>
              <p class="muted" style="font-size:13.5px">严守 D36 零广告防沉迷规范：支持①小云原创有声动画微课、②挂载白名单公开教育直链、③上传家长/教练手机实拍 MP4（仅存本机，登录可看）；自动拦截抖音/B站/优酷/YouTube 等带推荐流平台。</p>
            </div>
          </div>
          <label style="margin-top:8px">选择要配置视频的课程</label>
          <select data-vid-lesson>${lessonVideoOpts}</select>
          ${curVidLesson ? `<div class="muted" style="font-size:13px;margin:6px 0 10px">
            当前生效：<b>${vidTagOf(curVidLesson)}</b>${curVidLesson.video ? `（<code>${esc(curVidLesson.video)}</code>）` : ""}
            ${curVidLesson.has_video ? ` · <a href="#/lesson/${esc(curVidLesson.id)}?from=%23%2Fparent%3Ftab%3Dcourses"><b>去探索舱预览播放 ›</b></a>` : ""}
          </div>` : ""}
          <div class="grid2">
            <div class="tech-step-card">
              <b>🔗 方式一：挂载白名单无广告教育视频链接</b>
              <label style="margin-top:6px">HTTPS 教育视频链接（支持 .mp4/.webm 或白名单课程页）</label>
              <input data-vid-url placeholder="例如：https://basic.smartedu.cn/... 或 https://education.lego.com/..." value="${esc(curVidLesson?.video_source === "whitelist_url" ? (curVidLesson.video || "") : "")}">
              <label>视频标题说明（可选）</label>
              <input data-vid-title maxlength="80" placeholder="例如：国家智慧教育平台示范短片" value="${esc(curVidLesson?.video_source === "whitelist_url" ? (curVidLesson.video_title || "") : "")}">
              <button type="button" class="btn small go" data-bind-vid-url style="margin-top:8px">保存白名单视频链接</button>
            </div>
            <div class="tech-step-card">
              <b>📹 方式二：上传本机实拍示范短片（MP4 / WebM，≤${vpol.max_upload_mb || 80}MB）</b>
              <p class="muted" style="font-size:12.5px;margin-top:4px">适合上传篮球教练动作示范、乐高实体搭建或家庭实验短片，仅保存在本机 <code>data/media/custom/</code> 并受登录门禁保护。</p>
              <input type="file" accept="video/mp4,video/webm" data-vid-file style="margin-top:6px">
              <input data-vid-upload-title maxlength="80" placeholder="实拍标题（可选，如：教练双变向慢动作示范）" style="margin-top:6px">
              <button type="button" class="btn small orange" data-upload-vid-file style="margin-top:8px">📤 上传实拍视频并绑定本课</button>
            </div>
          </div>
          <div class="row" style="gap:8px;margin-top:10px">
            <button type="button" class="btn small milk" data-reset-vid>↺ 恢复本课默认原创微课</button>
            <button type="button" class="btn small ghost" data-mute-vid>🚫 暂不展示本课视频</button>
          </div>
          <details style="margin-top:10px">
            <summary class="muted" style="cursor:pointer;font-weight:700">🛡️ 查看 / 扩展可信无广告教育视频域名白名单</summary>
            <p class="muted" style="font-size:12.5px;margin:6px 0">系统内置教育白名单：<code>${esc((vpol.default_whitelist || []).join(" · "))}</code>（自动拦截抖音、快手、B站、优酷、爱奇艺、腾讯视频、YouTube 等推荐流站点）。</p>
            <label>家长扩展可信教育域名（每行或逗号分隔一个域名，如 <code>open.163.com</code>）</label>
            <input data-vid-extra-domains placeholder="例如：museum.org.cn, science.org.cn" value="${esc((vpol.extra_whitelist || []).join(", "))}">
            <button type="button" class="btn small milk" data-save-vid-whitelist style="margin-top:8px">保存扩展白名单</button>
          </details>
        </section>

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
              <h3>全部探索站目录、星标管理与只读预览（共 ${d.lessons.length} 站）</h3>
              <p class="muted" style="font-size:13.5px">孩子已熟练掌握的站点可手动「点亮星标」（不再进今日必做，仅按 30/90/180 天远航巡检），也可随时点「重新探索」。</p>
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
                  ${l.has_video ? `<span class="chip" style="background:#fff3da;color:#8a4f06">${l.video_source === "custom_upload" ? "📹 实拍" : l.video_source === "whitelist_url" ? "🔗 白名单视频" : "🎬 原创微课"}</span>` : ""}
                  <div class="muted" style="font-size:12.5px">${esc(l.id)} · ${esc(GAME_NAME[l.game] || l.game)}</div>
                </td>
                <td><span class="state-pill st-${esc(l.state || "not_started")}">${l.graduated ? "🌟 " : ""}${esc(l.state_label || "待启航")}</span></td>
                <td>
                  <div class="row" style="gap:6px">
                    <a class="chip-btn" href="#/lesson/${esc(l.id)}?from=${encodeURIComponent("#/parent?tab=courses")}">只读预览</a>
                    <button type="button" class="chip-btn" data-pick-vid-lesson="${esc(l.id)}">🎬 配影像</button>
                    ${l.graduated
                      ? `<button type="button" class="chip-btn" data-grad-act="relearn" data-grad-id="${esc(l.id)}">↺ 重新探索</button>`
                      : `<button type="button" class="chip-btn" data-grad-act="graduate" data-grad-id="${esc(l.id)}">🌟 点亮星标</button>`}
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
            if (action === "relearn" && !window.confirm("重新探索将清除该站的已点亮星标与进度，让该站重新回到可探索航线，确定吗？")) {
              return;
            }
            act(
              () => api(`/api/parent/lessons/${encodeURIComponent(lid)}/graduation`, { action }),
              action === "graduate" ? "已点亮星标，不再占用今日必做航线" : "已重置为待重新探索状态"
            );
          };
        });
        tbl.querySelectorAll("[data-pick-vid-lesson]").forEach((btn) => {
          btn.onclick = () => {
            selectedVideoLessonId = btn.dataset.pickVidLesson;
            paintParent();
            requestAnimationFrame(() => {
              const mgr = $app.querySelector("[data-video-mgr-panel]");
              if (mgr) mgr.scrollIntoView({ behavior: "smooth", block: "start" });
            });
          };
        });
      };
      renderCourseRows();
      const qInp = $app.querySelector("[data-course-q]");
      const secSel = $app.querySelector("[data-course-sec]");
      if (qInp) qInp.oninput = () => { courseQuery = qInp.value; renderCourseRows(); };
      if (secSel) secSel.onchange = () => { courseSector = secSel.value; renderCourseRows(); };

      const vidLessonSel = $app.querySelector("[data-vid-lesson]");
      if (vidLessonSel) {
        vidLessonSel.onchange = () => {
          selectedVideoLessonId = vidLessonSel.value;
          paintParent();
        };
      }
      const bindUrlBtn = $app.querySelector("[data-bind-vid-url]");
      if (bindUrlBtn) {
        bindUrlBtn.onclick = () => {
          const lid = $app.querySelector("[data-vid-lesson]").value;
          const url = $app.querySelector("[data-vid-url]").value.trim();
          const title = $app.querySelector("[data-vid-title]").value.trim();
          if (!url) { toast("请先粘贴 https:// 白名单教育视频链接"); return; }
          act(
            () => api(`/api/parent/lessons/${encodeURIComponent(lid)}/video`, { action: "bind", url, title }),
            "白名单教育视频链接已绑定！"
          );
        };
      }
      const uploadVidBtn = $app.querySelector("[data-upload-vid-file]");
      if (uploadVidBtn) {
        uploadVidBtn.onclick = async () => {
          const lid = $app.querySelector("[data-vid-lesson]").value;
          const fileInp = $app.querySelector("[data-vid-file]");
          const file = fileInp?.files?.[0];
          const title = $app.querySelector("[data-vid-upload-title]").value.trim();
          if (!file) { toast("请先选择一个本地 .mp4 或 .webm 实拍视频文件"); return; }
          uploadVidBtn.disabled = true;
          uploadVidBtn.textContent = "正在上传至本机…";
          try {
            const resp = await fetch(`/api/parent/lessons/${encodeURIComponent(lid)}/video-upload`, {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": file.type || "application/octet-stream",
                "X-Video-Filename": encodeURIComponent(file.name),
                "X-Video-Title": encodeURIComponent(title),
              },
              body: file,
            });
            const payload = await resp.json().catch(() => ({}));
            if (!resp.ok) throw new Error(payload.detail || `上传失败 (${resp.status})`);
            invalidateProgressCache();
            toast("实拍示范短片已上传保存并绑定到课程！");
            await parentView("courses");
          } catch (e) {
            toast(e.message, 3800);
            uploadVidBtn.disabled = false;
            uploadVidBtn.textContent = "📤 上传实拍视频并绑定本课";
          }
        };
      }
      const resetVidBtn = $app.querySelector("[data-reset-vid]");
      if (resetVidBtn) {
        resetVidBtn.onclick = () => {
          const lid = $app.querySelector("[data-vid-lesson]").value;
          act(
            () => api(`/api/parent/lessons/${encodeURIComponent(lid)}/video`, { action: "reset" }),
            "已恢复该课默认微课设置"
          );
        };
      }
      const muteVidBtn = $app.querySelector("[data-mute-vid]");
      if (muteVidBtn) {
        muteVidBtn.onclick = () => {
          const lid = $app.querySelector("[data-vid-lesson]").value;
          act(
            () => api(`/api/parent/lessons/${encodeURIComponent(lid)}/video`, { action: "mute" }),
            "已暂时隐藏该课视频"
          );
        };
      }
      const saveWlBtn = $app.querySelector("[data-save-vid-whitelist]");
      if (saveWlBtn) {
        saveWlBtn.onclick = () => {
          const raw = $app.querySelector("[data-vid-extra-domains]").value;
          const domains = raw.split(/[\s,，;；]+/).map((s) => s.trim()).filter(Boolean);
          act(
            () => api("/api/parent/videos/whitelist", { domains }),
            "扩展教育视频白名单已更新"
          );
        };
      }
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
        <span class="story-badge">🚀 言午的星航基地 · 星际探索纪念卡</span>
        <div style="width:150px;margin:10px auto">${mechaSVG({ color: d.color, level: d.status.level })}</div>
        <h1>${esc(d.nickname)}号</h1>
        <p class="muted">LV.${d.status.level} · ${esc(d.status.form)}</p>
        <p style="margin-top:12px;font-weight:700">已探索 <b>${d.lessons_done}</b> / ${d.lessons_total} 站 · ★ ${d.stars} 颗星</p>
        <p class="muted" style="margin-top:4px">🌟 已点亮 ${d.status.graduated_lessons ?? 0} 星标 · 🔩 零件 ${d.status.parts} 个 · 🃏 知识卡 ${d.status.cards} 张 · ⚡ 能量 ${d.status.energy}</p>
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
      await sectorView(secKey, q.sub || "", q.group || "", q.guide || "", q);
    }
    else if ((m = pathPart.match(/^#\/lesson\/([\w-]+)$/))) await lessonView(m[1], q.from || "");
    else if ((m = pathPart.match(/^#\/english-quest(?:\/(\w+))?$/))) await englishQuestView(m[1] || "hub", q);
    else if ((m = pathPart.match(/^#\/math-gym(?:\/(\w+))?$/))) await mathGymView(m[1] || "hub");
    else if ((m = pathPart.match(/^#\/literature-hall(?:\/(\w+))?$/))) await literatureHallView(m[1] || "hub");
    else if (pathPart === "#/shuowen") await shuowenView(q);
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
      <h2>暂时连不上星航基地</h2>
      <p class="muted" style="margin:8px 0 16px">${esc(e.message)}</p>
      <button type="button" class="btn go" data-retry>重新对接信号</button>
    </div>`;
    $app.querySelector("[data-retry]").onclick = () => location.reload();
  }
}

window.addEventListener("hashchange", route);
route();
