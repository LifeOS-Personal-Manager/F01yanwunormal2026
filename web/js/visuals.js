// 一年级绘本式可视化交互教具、凑十法星星口袋、四季同一棵树、英语开口跟读卡、航线图、勋章与六维雷达
// 核心修复：
// 1. renderLessonVisual 只依据「当前卡本身」的算式和语义渲染教具，绝不把课程标题混入匹配或无故回退到固定 8+5；
// 2. pro-01 凑十法全课逐卡对齐：第 1 卡十格星星配对（8 和 2 等好朋友），第 2 卡 8+5 拆成 8+2+3 动态落位，第 3 卡 9+4 拆成 9+1+3，第 4 卡自由切换算式试拆；
// 3. 科学 gen-01 提供「同一棵树的四季变化」可交互绘本观察台；
// 4. 英语启蒙真实课程页内嵌单句示范 + 分短语慢听 + 开口跟读回放卡（麦克风拒绝时自动切换听读自评）。

import { playPianoNote, playDrumBeat, playSfx } from "./sfx.js?v=20261217p2lit";
import { speak } from "./speech.js?v=20261217p2lit";
import { mountInlineFollowRead } from "./sound_check.js?v=20261217p2lit";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

const PIANO_NOTES = [
  { num: "1", sol: "do", freq: 261.63, color: "#ff7a70" },
  { num: "2", sol: "re", freq: 293.66, color: "#ffa84c" },
  { num: "3", sol: "mi", freq: 329.63, color: "#ffd54f" },
  { num: "4", sol: "fa", freq: 349.23, color: "#57cc8a" },
  { num: "5", sol: "sol", freq: 392.00, color: "#4ac9c0" },
  { num: "6", sol: "la", freq: 440.00, color: "#55a8f2" },
  { num: "7", sol: "si", freq: 493.88, color: "#a580f2" },
  { num: "1̇", sol: "高do", freq: 523.25, color: "#f282c2" },
];

function starIconSVG(kind = "gold") {
  const fill = kind === "mint" ? "#5bc7ab" : "#ffca58";
  const stroke = kind === "mint" ? "#267865" : "#c97524";
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M44 12Q50 0 56 12L66 30L87 33Q99 36 90 46L75 61L78 83Q80 95 68 89L50 80L30 90Q19 94 21 81L24 61L9 46Q0 36 14 33L35 30Z"
      fill="${fill}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M28 42L40 39L47 25" fill="none" stroke="#fff9d6" stroke-width="5" stroke-linecap="round"/>
  </svg>`;
}

// ---------- 1A. 凑十配对可点数十格口袋（第 1 页：8 和 2、9 和 1 等凑十好朋友） ----------
export function makeTenPairWidget(initialBase = 8, filled = false) {
  const n = Math.max(1, Math.min(9, initialBase));
  const need = 10 - n;
  const pairs = [[8, 2], [9, 1], [7, 3], [6, 4], [5, 5]];
  const slotsHtml = Array.from({ length: 10 }, (_, i) => {
    if (i < n) {
      return `<button type="button" class="pocket-slot" data-count-star="${i + 1}" aria-label="第${i + 1}颗星星">
        ${starIconSVG("gold")}</button>`;
    }
    if (filled) {
      return `<button type="button" class="pocket-slot borrowed" data-count-star="${i + 1}" aria-label="补上的第${i - n + 1}颗星星">
        ${starIconSVG("mint")}</button>`;
    }
    return `<button type="button" class="pocket-slot empty" data-fill-pair aria-label="空口袋${i + 1}，点击补齐"></button>`;
  }).join("");

  return `<div class="vis-box" data-pair10-box data-base="${n}" data-filled="${filled ? "1" : "0"}">
    <div class="vis-tag">十个星星小口袋 · 点星星数一数，点空口袋装满 10</div>
    <div class="star-pockets" role="group" aria-label="${n}颗星星与${need}个空口袋">${slotsHtml}</div>
    <div class="equation-pill">${filled ? `${n} ＋ ${need} ＝ 10` : `${n} ＋ ？ ＝ 10`}</div>
    <div class="vis-caption" data-pair-hint>${filled
      ? `装满啦！${n} 颗加 ${need} 颗正好凑成 10，${n} 和 ${need} 是一对好朋友！`
      : `已有 ${n} 颗星星，看第二排还空着 ${need} 个小口袋。点空口袋试试看！`}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:8px">
      <button type="button" class="chip-btn ${filled ? "" : "on"}" data-toggle-pair-fill>${filled ? "↺ 重新留出空口袋" : `✨ 放入 ${need} 颗凑成 10`}</button>
      ${pairs.map(([a, b]) => `<button type="button" class="chip-btn ${a === n ? "on" : ""}" data-set-pair="${a}">${a} 和 ${b}</button>`).join("")}
    </div>
  </div>`;
}

// ---------- 1B. 凑十拆分双十格交互教具（8 + 5 -> 8 + 2 + 3 = 13） ----------
export function makeTenSplitWidget(a = 8, b = 5, merged = false, allowSwitch = false) {
  const need = Math.max(0, Math.min(10 - a, b));
  const rem = Math.max(0, a + b - 10);
  const sum = a + b;

  const box1 = Array.from({ length: 10 }, (_, i) => {
    if (i < a) {
      return `<button type="button" class="pocket-slot" data-count-star="${i + 1}" aria-label="第一盒第${i + 1}颗星星">${starIconSVG("gold")}</button>`;
    }
    if (merged && i < a + need) {
      return `<button type="button" class="pocket-slot borrowed" aria-label="借来凑十的星星">${starIconSVG("mint")}</button>`;
    }
    return `<button type="button" class="pocket-slot empty" data-merge-ten aria-label="空口袋，差${need}颗凑成10"></button>`;
  }).join("");

  const box2Count = merged ? rem : b;
  const box2 = Array.from({ length: 5 }, (_, i) => {
    if (i < box2Count) {
      return `<div class="pocket-slot ${merged ? "" : "borrowed"}" aria-label="外面的第${i + 1}颗星星">${starIconSVG("mint")}</div>`;
    }
    return `<div class="pocket-slot empty" style="opacity:.4" aria-hidden="true"></div>`;
  }).join("");

  const presets = [[8, 5], [9, 4], [7, 6]];

  return `<div class="vis-box" data-split10-box data-a="${a}" data-b="${b}" data-merged="${merged ? "1" : "0"}" data-allow-switch="${allowSwitch ? "1" : "0"}">
    <div class="vis-tag">${merged ? `已凑成 10！10 ＋ ${rem} ＝ ${sum}` : `看大数 ${a}（差 ${need} 满十），把 ${b} 分成 ${need} 和 ${rem}`}</div>
    <div class="star-trays-wrap">
      <div style="width:100%">
        <small class="muted">第一个十格盒（${merged ? "10 颗已装满" : `已有 ${a} 颗，空着 ${need} 格`}）</small>
        <div class="star-pockets compact">${box1}</div>
      </div>
      <div style="width:100%">
        <small class="muted">${merged ? `盒子外还剩 ${rem} 颗` : `盒子外有 ${b} 颗薄荷星`}</small>
        <div class="star-pockets compact" style="margin-top:4px">${box2}</div>
      </div>
    </div>
    <div class="equation-pill">${merged
      ? `${a} ＋ ${b} ＝ ${a} ＋ ${need} ＋ ${rem} ＝ ${sum}`
      : `${a} ＋ ${b} ＝ （${a} ＋ ${need}） ＋ ${rem}`}</div>
    <div class="vis-caption" data-split-hint>${merged
      ? `真清楚！${b} 借出 ${need} 颗把第一盒凑成 10，再加上剩下的 ${rem} 颗，一共是 ${sum}。`
      : `点一下「✨ 借 ${need} 颗装满十格」，看看 ${b} 是怎么拆成 ${need} 和 ${rem} 的！`}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:8px">
      <button type="button" class="btn small ${merged ? "ghost" : "go"}" data-toggle-merge>${merged ? "↺ 还原拆分前" : `✨ 借 ${need} 颗装满十格`}</button>
      ${allowSwitch ? presets.map(([pa, pb]) => `<button type="button" class="chip-btn ${pa === a && pb === b ? "on" : ""}" data-split-preset="${pa}:${pb}">试拆 ${pa} + ${pb}</button>`).join("") : ""}
    </div>
  </div>`;
}

// 通用十格加减阵（供其他加减法课与练习题使用，浅色绘本高对比配色）
function tenFrameSVG(a, b, mode = "add") {
  if (mode === "add") {
    if (a < 10 && b < 10 && a + b > 10) {
      return makeTenSplitWidget(a, b, false, false);
    }
    const sum = a + b;
    const fill1 = Math.min(10, a);
    const borrow = Math.max(0, Math.min(10 - fill1, b));
    const rem = Math.max(0, sum - 10);
    const frame = (cells) => `
      <g>
        <rect x="0" y="0" width="160" height="68" rx="10" fill="#fffdf6" stroke="#8fb8ab" stroke-width="2"/>
        ${[1, 2, 3, 4].map((k) => `<line x1="${k * 32}" y1="0" x2="${k * 32}" y2="68" stroke="#d5e4de"/>`).join("")}
        <line x1="0" y1="34" x2="160" y2="34" stroke="#d5e4de"/>
        ${cells.map((color, idx) => {
          if (!color) return "";
          const cx = (idx % 5) * 32 + 16;
          const cy = Math.floor(idx / 5) * 34 + 17;
          return `<circle cx="${cx}" cy="${cy}" r="11" fill="${color}"/>`;
        }).join("")}
      </g>`;
    const c1 = Array.from({ length: 10 }, (_, i) => (i < fill1 ? "#f2a93b" : i < fill1 + borrow ? "#3cae96" : ""));
    const c2 = Array.from({ length: 10 }, (_, i) => (i < rem ? "#3cae96" : ""));
    const showSecond = sum > 10;
    const w = showSecond ? 350 : 180;
    const hint = `${a} 颗金豆加 ${b} 颗绿豆，一共 ${sum} 颗`;
    return `<div class="vis-box">
      <div class="vis-tag">十格点数板 · 一眼看清数量</div>
      <svg viewBox="0 0 ${w} 82" class="vis-svg" style="max-width:${w}px">
        <g transform="translate(10,7)">${frame(c1)}</g>
        ${showSecond ? `<g transform="translate(180,7)">${frame(c2)}</g>` : ""}
      </svg>
      <div class="vis-caption">${esc(hint)}</div>
    </div>`;
  }
  const diff = Math.max(0, a - b);
  const c1 = Array.from({ length: 10 }, (_, i) => (
    a > 10
      ? (i < 10 - b ? "#2e9c88" : "rgba(214,83,65,.22)")
      : (i < diff ? "#2e9c88" : i < a ? "rgba(214,83,65,.22)" : "")
  ));
  const c2 = Array.from({ length: 10 }, (_, i) => (i < Math.max(0, a - 10) ? "#f2a93b" : ""));
  const showSecond = a > 10;
  const w = showSecond ? 350 : 180;
  const crossed = (cells) => `
    <g>
      <rect x="0" y="0" width="160" height="68" rx="10" fill="#fffdf6" stroke="#8fb8ab" stroke-width="2"/>
      ${[1, 2, 3, 4].map((k) => `<line x1="${k * 32}" y1="0" x2="${k * 32}" y2="68" stroke="#d5e4de"/>`).join("")}
      <line x1="0" y1="34" x2="160" y2="34" stroke="#d5e4de"/>
      ${cells.map((color, idx) => {
        if (!color) return "";
        const cx = (idx % 5) * 32 + 16;
        const cy = Math.floor(idx / 5) * 34 + 17;
        const gone = color.startsWith("rgba");
        return `<circle cx="${cx}" cy="${cy}" r="11" fill="${color}" stroke="${gone ? "#d65341" : "none"}" stroke-dasharray="${gone ? "3 2" : "none"}"/>
          ${gone ? `<line x1="${cx - 7}" y1="${cy - 7}" x2="${cx + 7}" y2="${cy + 7}" stroke="#d65341" stroke-width="2.2"/>` : ""}`;
      }).join("")}
    </g>`;
  const hint = a > 10 && b < 10 && a - 10 < b
    ? `破十法：把 ${a} 分成 10 和 ${a - 10}，先算 10 − ${b} = ${10 - b}，再加 ${a - 10} = ${diff}`
    : `从 ${a} 个里拿走 ${b} 个，还剩 ${diff} 个`;
  return `<div class="vis-box">
    <div class="vis-tag">十格减法板 · 拿走几个看得见</div>
    <svg viewBox="0 0 ${w} 82" class="vis-svg" style="max-width:${w}px">
      <g transform="translate(10,7)">${crossed(c1)}</g>
      ${showSecond ? `<g transform="translate(180,7)">${crossed(c2)}</g>` : ""}
    </svg>
    <div class="vis-caption">${esc(hint)}</div>
  </div>`;
}

// ---------- 2. 数学：精细圆形钟表盘 ----------
export function clockSVG(hour, minute = 0, label = "") {
  const h = ((hour % 12) + 12) % 12;
  const minDeg = minute * 6;
  const hourDeg = h * 30 + minute * 0.5;
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    const rad = ((n * 30 - 90) * Math.PI) / 180;
    const tx = 70 + Math.cos(rad) * 46;
    const ty = 70 + Math.sin(rad) * 46 + 4.5;
    const x1 = 70 + Math.cos(rad) * 56;
    const y1 = 70 + Math.sin(rad) * 56;
    const x2 = 70 + Math.cos(rad) * 61;
    const y2 = 70 + Math.sin(rad) * 61;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#7ca59b" stroke-width="2"/>
      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="#173e45" font-size="13" font-weight="800">${n}</text>`;
  }).join("");
  return `<svg viewBox="0 0 140 140" class="vis-clock" aria-label="${esc(label || `${hour}时${minute ? minute + "分" : ""}`)}">
    <circle cx="70" cy="70" r="64" fill="#fffdf6" stroke="#23887b" stroke-width="4"/>
    <circle cx="70" cy="70" r="58" fill="none" stroke="#dcebe5" stroke-width="1.2"/>
    ${ticks}
    <line x1="70" y1="70" x2="70" y2="41" stroke="#e06d3b" stroke-width="5" stroke-linecap="round" transform="rotate(${hourDeg} 70 70)"/>
    <line x1="70" y1="70" x2="70" y2="25" stroke="#13665f" stroke-width="3.4" stroke-linecap="round" transform="rotate(${minDeg} 70 70)"/>
    <circle cx="70" cy="70" r="4.5" fill="#e09a24"/>
  </svg>`;
}

// ---------- 3. 数学思维：3D 等轴测立体积木堆 ----------
function isoCube(gx, gy, gz, fill = "#5fc4b2", ghost = false) {
  const sx = 130 + (gx - gy) * 24;
  const sy = 104 + (gx + gy) * 13 - gz * 26;
  const op = ghost ? 'fill-opacity="0.34" stroke-dasharray="3 2"' : "";
  return `<g ${op}>
    <polygon points="${sx},${sy - 26} ${sx + 24},${sy - 13} ${sx},${sy} ${sx - 24},${sy - 13}" fill="${fill}" stroke="#19444a" stroke-width="1.4"/>
    <polygon points="${sx - 24},${sy - 13} ${sx},${sy} ${sx},${sy + 26} ${sx - 24},${sy + 13}" fill="#3da192" stroke="#19444a" stroke-width="1.4"/>
    <polygon points="${sx},${sy} ${sx + 24},${sy - 13} ${sx + 24},${sy + 13} ${sx},${sy + 26}" fill="#26796e" stroke="#19444a" stroke-width="1.4"/>
  </g>`;
}

function blocks3DWidget(xray = false) {
  const cubes = [
    isoCube(0, 0, 0, xray ? "#ffca58" : "#5fc4b2", xray),
    isoCube(1, 0, 0, "#5fc4b2", xray),
    isoCube(0, 1, 0, "#5fc4b2", xray),
    isoCube(0, 0, 1, "#f29457", false),
  ];
  return `<div class="vis-box" data-blocks-box>
    <div class="row spread" style="margin-bottom:4px">
      <span class="vis-tag">3D 立体数积木 · 按层数不漏掉藏着的积木</span>
      <button type="button" class="chip-btn" data-toggle-xray>${xray ? "还原外观" : "👁️ 看看底下藏着几块"}</button>
    </div>
    <svg viewBox="0 0 260 155" class="vis-svg" style="max-width:250px">${cubes.join("")}</svg>
    <div class="vis-caption">${xray ? "看！橙色积木正下方藏着 1 块金色积木：下层 3 块 + 上层 1 块 = 共 4 块" : "表面看到 3 块，上层积木不会悬空，底下还压着 1 块，一共 4 块。"}</div>
  </div>`;
}

// ---------- 4. 天平 / 数独 / 几何图形 / 人民币 ----------
function balanceSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">等量代换天平 · 两边一样重</div>
    <svg viewBox="0 0 320 118" class="vis-svg" style="max-width:320px">
      <polygon points="160,82 146,110 174,110" fill="#2c8c80"/>
      <line x1="48" y1="68" x2="272" y2="68" stroke="#d98e1e" stroke-width="4" stroke-linecap="round"/>
      <circle cx="160" cy="68" r="5" fill="#173e45"/>
      <path d="M24,68 Q62,84 100,68" fill="none" stroke="#2c8c80" stroke-width="3"/>
      <path d="M220,68 Q258,84 296,68" fill="none" stroke="#2c8c80" stroke-width="3"/>
      <text x="62" y="56" text-anchor="middle" font-size="34">🍉</text>
      <text x="242" y="56" text-anchor="middle" font-size="27">🍍</text>
      <text x="274" y="56" text-anchor="middle" font-size="27">🍍</text>
      <text x="160" y="24" text-anchor="middle" fill="#173e45" font-size="13.5" font-weight="800">1 个西瓜 = 2 个菠萝</text>
    </svg>
    <div class="vis-caption">把相等的水果换一换，就能算出 1 个大水果等于几个小水果。</div>
  </div>`;
}

function sudoku4SVG() {
  const grid = [
    ["1", "2", "3", "4"],
    ["3", "4", "1", "?"],
    ["2", "1", "4", "3"],
    ["4", "3", "2", "1"],
  ];
  const cells = grid.flatMap((row, r) => row.map((v, c) => {
    const x = 16 + c * 42, y = 12 + r * 42;
    const isQ = v === "?";
    return `<rect x="${x}" y="${y}" width="42" height="42" fill="${isQ ? "#fff1cc" : "#fffdf7"}" stroke="#b8cfc6"/>
      <text x="${x + 21}" y="${y + 28}" text-anchor="middle" fill="${isQ ? "#b86b08" : "#173e45"}" font-size="20" font-weight="800">${v}</text>`;
  })).join("");
  return `<div class="vis-box">
    <div class="vis-tag">四宫数独 · 每行每列每宫 1~4 不重复</div>
    <svg viewBox="0 0 200 192" class="vis-svg" style="max-width:190px">
      ${cells}
      <rect x="16" y="12" width="168" height="168" fill="none" stroke="#1b7369" stroke-width="3"/>
      <line x1="100" y1="12" x2="100" y2="180" stroke="#1b7369" stroke-width="2.5"/>
      <line x1="16" y1="96" x2="184" y2="96" stroke="#1b7369" stroke-width="2.5"/>
    </svg>
    <div class="vis-caption">看第 2 行已经有 3、4、1，只缺 2，所以问号填 2。</div>
  </div>`;
}

function shapesSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">平面图形观察台</div>
    <svg viewBox="0 0 340 94" class="vis-svg" style="max-width:340px">
      <rect x="12" y="18" width="64" height="42" rx="4" fill="#dff3ea" stroke="#1e8274" stroke-width="2.5"/>
      <text x="44" y="80" text-anchor="middle" fill="#173e45" font-size="12" font-weight="700">长方形</text>
      <rect x="98" y="16" width="46" height="46" rx="4" fill="#e5f5df" stroke="#2c8f58" stroke-width="2.5"/>
      <text x="121" y="80" text-anchor="middle" fill="#173e45" font-size="12" font-weight="700">正方形</text>
      <polygon points="190,15 164,62 216,62" fill="#ffe9d6" stroke="#d97236" stroke-width="2.5"/>
      <text x="190" y="80" text-anchor="middle" fill="#173e45" font-size="12" font-weight="700">三角形</text>
      <circle cx="256" cy="39" r="23" fill="#fff2cc" stroke="#d49017" stroke-width="2.5"/>
      <text x="256" y="80" text-anchor="middle" fill="#173e45" font-size="12" font-weight="700">圆形</text>
      <polygon points="302,18 334,18 322,60 290,60" fill="#eee5fc" stroke="#7c5bc4" stroke-width="2.5"/>
      <text x="312" y="80" text-anchor="middle" fill="#173e45" font-size="11" font-weight="700">平行四边形</text>
    </svg>
  </div>`;
}


function rmbNotesSVG() {
  const bills = [
    { v: "1 元", sub: "10 角", bg: "#2e7859", bd: "#84d9b3" },
    { v: "5 元", sub: "5 个 1 元", bg: "#68488c", bd: "#caa8f5" },
    { v: "10 元", sub: "2 张 5 元", bg: "#276196", bd: "#87c8ff" },
    { v: "5 角", sub: "2 张凑 1 元", bg: "#7d5630", bd: "#ffd28a" },
  ];
  return `<div class="vis-box">
    <div class="vis-tag">人民币换算图谱 · 1 元 = 10 角</div>
    <div class="rmb-row">${bills.map((b) => `
      <div class="rmb-bill" style="background:${b.bg};border-color:${b.bd}">
        <span class="rmb-sample">教学样币</span>
        <b>${b.v}</b>
        <small>${b.sub}</small>
      </div>`).join("")}
    </div>
  </div>`;
}

// ---------- 5. 语文：四线三格声调卡 & 田字格点读卡 ----------
function pinyinTonesWidget() {
  const tones = [
    { sym: "ā", label: "一声平", speak: "一声平，阿", path: "M18,38 L74,38" },
    { sym: "á", label: "二声扬", speak: "二声扬，昂", path: "M18,52 L74,28" },
    { sym: "ǎ", label: "三声拐弯", speak: "三声拐弯，袄", path: "M18,32 L46,56 L74,26" },
    { sym: "à", label: "四声降", speak: "四声降，爱", path: "M18,26 L74,54" },
  ];
  return `<div class="vis-box">
    <div class="vis-tag">四线三格与四声调小滑梯（点卡片听发音）</div>
    <div class="tone-grid">${tones.map((t) => `
      <button type="button" class="tone-card" data-say-inline="${esc(t.speak)}">
        <svg viewBox="0 0 92 78" class="tone-svg">
          <line x1="6" y1="14" x2="86" y2="14" stroke="#b6ccc4" stroke-width="1.2"/>
          <line x1="6" y1="32" x2="86" y2="32" stroke="#7ea89b" stroke-width="1.5"/>
          <line x1="6" y1="54" x2="86" y2="54" stroke="#7ea89b" stroke-width="1.5"/>
          <line x1="6" y1="70" x2="86" y2="70" stroke="#b6ccc4" stroke-width="1.2"/>
          <path d="${t.path}" fill="none" stroke="#e06b4f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="0.65"/>
          <text x="46" y="51" text-anchor="middle" fill="#173e45" font-size="28" font-weight="800">${t.sym}</text>
        </svg>
        <span>${t.label}</span>
      </button>`).join("")}
    </div>
  </div>`;
}

function extractChineseChars(title, text) {
  const quoted = [...`${title} ${text}`.matchAll(/[“"「【]([\u4e00-\u9fff]{1,4})[”"」】]/g)].map((m) => m[1]);
  const pool = quoted.join("") || title.replace(/[^\u4e00-\u9fff]/g, "");
  const uniq = [];
  for (const ch of pool) {
    if (!uniq.includes(ch) && !"的了和与是认识学习大冒险小课堂第关".includes(ch)) uniq.push(ch);
    if (uniq.length >= 4) break;
  }
  return uniq.length ? uniq : [...title.replace(/[^\u4e00-\u9fff]/g, "")].slice(0, 4);
}

function tianzigeWidget(chars) {
  if (!chars.length) return "";
  return `<div class="vis-box">
    <div class="vis-tag">标准田字格 · 点汉字听读音</div>
    <div class="tzg-row">${chars.map((ch) => `
      <button type="button" class="tzg-cell" data-say-inline="${esc(ch)}" title="点读 ${esc(ch)}">
        <svg viewBox="0 0 72 72">
          <rect x="2" y="2" width="68" height="68" rx="8" fill="#fffdf6" stroke="#d96557" stroke-width="2.2"/>
          <line x1="36" y1="2" x2="36" y2="70" stroke="#e89a90" stroke-width="1.1" stroke-dasharray="4 3"/>
          <line x1="2" y1="36" x2="70" y2="36" stroke="#e89a90" stroke-width="1.1" stroke-dasharray="4 3"/>
          <text x="36" y="50" text-anchor="middle" fill="#173e45" font-size="38" font-weight="800">${esc(ch)}</text>
        </svg>
      </button>`).join("")}
    </div>
  </div>`;
}

// ---------- 6. 音乐：真声彩虹钢琴 + 节拍鼓 ----------
export function rainbowPianoWidget() {
  return `<div class="vis-box">
    <div class="row spread" style="margin-bottom:6px">
      <span class="vis-tag">真声互动彩虹琴键 · 用手指弹一弹高低音</span>
      <div class="row" style="gap:6px">
        <button type="button" class="chip-btn" data-play-twinkle>✨ 试听《小星星》</button>
        <button type="button" class="chip-btn" data-play-beat>🥁 强弱节拍(咚-哒)</button>
      </div>
    </div>
    <div class="piano-keys">${PIANO_NOTES.map((n, idx) => `
      <button type="button" class="piano-key" data-piano-freq="${n.freq}" style="--kc:${n.color};--kh:${72 + idx * 4}px">
        <span class="pk-num">${n.num}</span>
        <span class="pk-sol">${n.sol}</span>
      </button>`).join("")}
    </div>
  </div>`;
}

// ---------- 7. 科学示范课：同一棵树的四季绘本观察台（gen-01） & 水循环 ----------
export function seasonsTreeWidget(seasonIdx = 0) {
  const idx = ((seasonIdx % 4) + 4) % 4;
  const scenes = [
    {
      name: "🌸 春天",
      sky: "#e6f6ef",
      ground: "#8fcf9d",
      canopy: `<circle cx="130" cy="76" r="34" fill="#8fd67c"/><circle cx="168" cy="72" r="36" fill="#77c769"/><circle cx="148" cy="52" r="32" fill="#a5e07e"/>
        <circle cx="118" cy="68" r="5" fill="#ff9bb3"/><circle cx="154" cy="46" r="5.5" fill="#ffa8be"/><circle cx="176" cy="74" r="5" fill="#ff9bb3"/>
        <path d="M236 44 Q244 38 252 45 Q244 43 236 44 M252 45 Q260 38 268 44" stroke="#2c595e" stroke-width="2.5" fill="none"/>`,
      caption: "春天暖和了，树枝冒出嫩绿的新芽和粉红小花，小燕子飞回来啦！",
      say: "春天到了，树枝长出嫩绿的新芽和粉红小花，小燕子也从南方飞回来啦。",
    },
    {
      name: "☀️ 夏天",
      sky: "#dff3fa",
      ground: "#62b578",
      canopy: `<circle cx="56" cy="36" r="18" fill="#ffca4b"/>
        <circle cx="126" cy="74" r="38" fill="#2f8f5b"/><circle cx="172" cy="72" r="40" fill="#3da369"/><circle cx="149" cy="48" r="36" fill="#4cb875"/>`,
      caption: "夏天太阳高高照，树叶长得又密又绿，像一把大绿伞。",
      say: "夏天最热，大树的叶子长得又密又绿，像撑开了一把凉快的大绿伞。",
    },
    {
      name: "🍂 秋天",
      sky: "#fdf1d8",
      ground: "#dfb76c",
      canopy: `<circle cx="128" cy="74" r="36" fill="#f0a83a"/><circle cx="170" cy="72" r="37" fill="#e68a2e"/><circle cx="148" cy="50" r="34" fill="#f5c04c"/>
        <circle cx="134" cy="66" r="6.5" fill="#df4b38"/><circle cx="166" cy="62" r="6.5" fill="#df4b38"/><circle cx="150" cy="80" r="6.5" fill="#df4b38"/>
        <ellipse cx="96" cy="116" rx="6" ry="3.5" fill="#e68a2e" transform="rotate(-22 96 116)"/>
        <ellipse cx="204" cy="124" rx="6" ry="3.5" fill="#f0a83a" transform="rotate(18 204 124)"/>`,
      caption: "秋天凉快了，树叶变成金黄色飘下来，枝头结出红彤彤的果子！",
      say: "秋天天气变凉，树叶变成金黄色落下来，树上结满了红彤彤的果子。",
    },
    {
      name: "❄️ 冬天",
      sky: "#e8f0f7",
      ground: "#f2f7fb",
      canopy: `<path d="M148 82 L120 52 M148 76 L178 48 M134 66 L112 64 M164 62 L188 60" stroke="#7a5638" stroke-width="5" stroke-linecap="round"/>
        <path d="M116 50 Q122 45 128 50 M172 46 Q180 41 186 47" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
        <circle cx="84" cy="40" r="3.5" fill="#fff"/><circle cx="212" cy="36" r="4" fill="#fff"/><circle cx="236" cy="68" r="3.5" fill="#fff"/><circle cx="68" cy="78" r="3" fill="#fff"/>
        <ellipse cx="148" cy="132" rx="14" ry="8" fill="#d7e4ec"/><text x="148" y="135" text-anchor="middle" font-size="11" fill="#365d63">🐸冬眠</text>`,
      caption: "冬天好冷呀，叶子落光了，白雪落在树枝上，小青蛙躲进泥土里冬眠啦。",
      say: "冬天下雪了，树枝披上了白雪，小青蛙躲在温暖的泥土里冬眠啦。",
    },
  ];
  const cur = scenes[idx];
  return `<div class="vis-box" data-seasons-box data-season="${idx}">
    <div class="vis-tag">同一棵树的四季变化 · 点季节看看树叶和动物怎么变</div>
    <svg viewBox="0 0 300 154" class="vis-svg" style="max-width:340px;border-radius:18px">
      <rect width="300" height="154" rx="16" fill="${cur.sky}"/>
      <path d="M0 126 Q150 108 300 126 V154 H0 Z" fill="${cur.ground}"/>
      <path d="M148 76 V130 M132 84 L148 98 M166 80 L148 95" stroke="#7a5638" stroke-width="9" stroke-linecap="round"/>
      ${cur.canopy}
    </svg>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:8px">
      ${scenes.map((s, i) => `<button type="button" class="chip-btn ${i === idx ? "on" : ""}" data-pick-season="${i}" data-season-say="${esc(s.say)}">${s.name}</button>`).join("")}
    </div>
  </div>`;
}

function waterCycleSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">大自然水循环示意图</div>
    <svg viewBox="0 0 320 116" class="vis-svg" style="max-width:320px">
      <rect x="8" y="88" width="304" height="22" rx="8" fill="#4696d6"/>
      <text x="86" y="103" fill="#ffffff" font-size="12" font-weight="700">江河大海</text>
      <circle cx="54" cy="28" r="16" fill="#ffbe42"/>
      <ellipse cx="215" cy="28" rx="44" ry="16" fill="#e6f2fc" stroke="#8abce6"/>
      <text x="215" y="32" text-anchor="middle" fill="#173e45" font-size="12" font-weight="700">云朵小水滴</text>
      <path d="M92,84 C88,56 124,36 166,30" fill="none" stroke="#2280c9" stroke-width="2.5" stroke-dasharray="5 3"/>
      <text x="84" y="56" fill="#1b6ca8" font-size="12" font-weight="700">① 蒸发上升 ↑</text>
      <line x1="205" y1="48" x2="198" y2="82" stroke="#2280c9" stroke-width="2.4" stroke-dasharray="4 4"/>
      <line x1="225" y1="48" x2="218" y2="82" stroke="#2280c9" stroke-width="2.4" stroke-dasharray="4 4"/>
      <text x="234" y="68" fill="#1b6ca8" font-size="12" font-weight="700">② 降雨落回 ↓</text>
    </svg>
  </div>`;
}


function emergencyCardWidget() {
  const nums = [
    { code: "110", label: "警察叔叔（报警求助）", color: "#2374c7" },
    { code: "119", label: "消防员（火警救援）", color: "#d65341" },
    { code: "120", label: "救护车（急救医生）", color: "#1f8f5a" },
  ];
  return `<div class="vis-box">
    <div class="vis-tag">三大紧急求救号码（点击听讲解）</div>
    <div class="emg-row">${nums.map((n) => `
      <button type="button" class="emg-badge" style="border-color:${n.color}" data-say-inline="${esc(`${n.code}，${n.label}`)}">
        <b style="color:${n.color}">${n.code}</b><span>${esc(n.label)}</span>
      </button>`).join("")}
    </div>
  </div>`;
}

// ---------- 7B. 解构世界·科技特长：三大可交互机械与 SPIKE 编程仿真台 ----------
export function techTrussLabWidget(braced = false, pushed = false) {
  const dx = (!braced && pushed) ? 32 : 0;
  const topY = (!braced && pushed) ? 32 : 26;
  const botY = 114;
  const leftX = 86, rightX = 206;
  const tlX = leftX + dx, trX = rightX + dx;
  const statusColor = braced ? "#1f8f5a" : (pushed ? "#d65341" : "#6c5ce7");
  const caption = braced
    ? (pushed
      ? "✅ 加了对角斜梁锁成两个三角形：用力推也 0° 变形，稳如泰山！"
      : "已加装 3-4-5 对角斜梁（双三角形桁架）。点「👉 用手推一下」试试它稳不稳！")
    : (pushed
      ? "⚠️ 看！只有 4 根梁的四角框一推就歪成了平行四边形！快点「➕ 加装三角斜撑」加固它！"
      : "现在是 4 颗灰销拼成的四边形孔梁框。点「👉 用手推一下」看看会发生什么？");

  const pinHoleRow = (x1, y1, x2, y2, count = 6, fill = "#7c6cf0", stroke = "#3a2e8a") => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    const holes = Array.from({ length: count }, (_, i) => {
      const hx = (len * i) / (count - 1);
      return `<circle cx="${hx.toFixed(1)}" cy="0" r="3.2" fill="#fffdf7" stroke="${stroke}" stroke-width="1.2"/>`;
    }).join("");
    return `<g transform="translate(${x1},${y1}) rotate(${ang.toFixed(2)})">
      <rect x="-7" y="-7" width="${(len + 14).toFixed(1)}" height="14" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      ${holes}
    </g>`;
  };

  return `<div class="vis-box" data-tech-truss data-braced="${braced ? "1" : "0"}" data-pushed="${pushed ? "1" : "0"}">
    <div class="vis-tag">科技结构受力台 · 四边形变形 vs 三角形桁架稳固</div>
    <svg viewBox="0 0 300 138" class="vis-svg" style="max-width:320px">
      <line x1="24" y1="122" x2="276" y2="122" stroke="#b9cec6" stroke-width="3" stroke-linecap="round"/>
      ${pushed ? `<g>
        <path d="M22,${topY} H${tlX - 16}" stroke="#e06236" stroke-width="4" stroke-linecap="round"/>
        <polygon points="${tlX - 12},${topY} ${tlX - 22},${topY - 6} ${tlX - 22},${topY + 6}" fill="#e06236"/>
        <text x="42" y="${topY - 10}" text-anchor="middle" fill="#c94b22" font-size="11.5" font-weight="800">侧推力 F</text>
      </g>` : ""}
      ${pinHoleRow(leftX, botY, rightX, botY, 7, "#5e7ce2", "#263b80")}
      ${pinHoleRow(leftX, botY, tlX, topY, 6, "#8574f2", "#3a2e8a")}
      ${pinHoleRow(rightX, botY, trX, topY, 6, "#8574f2", "#3a2e8a")}
      ${pinHoleRow(tlX, topY, trX, topY, 7, "#8574f2", "#3a2e8a")}
      ${braced ? pinHoleRow(leftX, botY, trX, topY, 8, "#ffca4b", "#b87409") : ""}
      <rect x="218" y="8" width="74" height="24" rx="12" fill="${statusColor}"/>
      <text x="255" y="24" text-anchor="middle" fill="#fff" font-size="11.5" font-weight="800">${braced ? "稳固 0°" : (pushed ? "歪斜 20°" : "待测试")}</text>
    </svg>
    <div class="vis-caption">${esc(caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      <button type="button" class="btn small ${pushed ? "milk" : "go"}" data-truss-push>${pushed ? "↺ 松开推力" : "👉 用手推一下"}</button>
      <button type="button" class="chip-btn ${braced ? "on" : ""}" data-truss-brace>${braced ? "➖ 拆掉斜梁对比" : "➕ 加装三角斜撑"}</button>
    </div>
  </div>`;
}

function drawSvgGear(cx, cy, r, teeth, rotDeg, fill, stroke, label) {
  const pts = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.22) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.5) / teeth) * Math.PI * 2;
    const a3 = ((i + 0.72) / teeth) * Math.PI * 2;
    const rIn = r - 5.5, rOut = r + 4.5;
    pts.push(
      `${(Math.cos(a0) * rIn).toFixed(1)},${(Math.sin(a0) * rIn).toFixed(1)}`,
      `${(Math.cos(a1) * rOut).toFixed(1)},${(Math.sin(a1) * rOut).toFixed(1)}`,
      `${(Math.cos(a2) * rOut).toFixed(1)},${(Math.sin(a2) * rOut).toFixed(1)}`,
      `${(Math.cos(a3) * rIn).toFixed(1)},${(Math.sin(a3) * rIn).toFixed(1)}`
    );
  }
  return `<g transform="translate(${cx},${cy})">
    <g transform="rotate(${rotDeg})">
      <polygon points="${pts.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="0" cy="0" r="${(r * 0.55).toFixed(1)}" fill="#fffdf6" stroke="${stroke}" stroke-width="1.6"/>
      <line x1="-6" y1="0" x2="6" y2="0" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>
      <line x1="0" y1="-6" x2="0" y2="6" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="0" cy="${(-r * 0.34).toFixed(1)}" r="3.4" fill="#e06236"/>
    </g>
    <text x="0" y="${r + 18}" text-anchor="middle" fill="#173e45" font-size="11.5" font-weight="800">${esc(label)}</text>
  </g>`;
}

export function techGearLabWidget(mode = "down", turns = 0) {
  // mode: "down" (12齿带36齿 减速爬坡), "up" (36齿带12齿 加速风扇), "pair" (20齿带20齿 反向同步机械爪)
  let svgInner = "";
  let caption = "";
  if (mode === "down") {
    const a1 = turns * 360;
    const a2 = -turns * 120;
    svgInner = `
      ${drawSvgGear(96, 64, 21, 10, a1, "#ffd54f", "#b87409", "电机主动轮 12齿")}
      ${drawSvgGear(174, 64, 46, 20, a2, "#8f80f5", "#3a2e8a", "车轮从动轮 36齿")}
      <text x="252" y="54" text-anchor="middle" fill="#1f8f5a" font-size="12.5" font-weight="800">爬坡扭力 ×3</text>
      <text x="252" y="74" text-anchor="middle" fill="#526a6e" font-size="11.5">小轮转 ${turns} 圈</text>
      <text x="252" y="91" text-anchor="middle" fill="#526a6e" font-size="11.5">大轮反向 ${(turns / 3).toFixed(1)} 圈</text>`;
    caption = "⛰️ 小带大（12齿带36齿）：电机转 3 圈车轮才反向转 1 圈，速度慢但爬坡力气放大 3 倍！";
  } else if (mode === "up") {
    const a1 = turns * 120;
    const a2 = -turns * 360;
    svgInner = `
      ${drawSvgGear(110, 64, 46, 20, a1, "#8f80f5", "#3a2e8a", "电机主动轮 36齿")}
      ${drawSvgGear(188, 64, 21, 10, a2, "#57cc8a", "#1d7546", "风扇从动轮 12齿")}
      <text x="255" y="54" text-anchor="middle" fill="#d97236" font-size="12.5" font-weight="800">旋风转速 ×3</text>
      <text x="255" y="74" text-anchor="middle" fill="#526a6e" font-size="11.5">大轮转 ${(turns / 3).toFixed(1)} 圈</text>
      <text x="255" y="91" text-anchor="middle" fill="#526a6e" font-size="11.5">小轮飞转 ${turns} 圈</text>`;
    caption = "🌪️ 大带小（36齿带12齿）：大轮转 1 圈带动小轮反向飞转 3 圈，适合风扇和陀螺发射器！";
  } else {
    const pinch = (turns % 2 === 1) ? 26 : 0;
    svgInner = `
      ${drawSvgGear(118, 72, 28, 14, pinch, "#55a8f2", "#1e5d99", "左爪齿轮 20齿")}
      ${drawSvgGear(182, 72, 28, 14, -pinch, "#ff8b7b", "#a8382b", "右爪齿轮 20齿")}
      <path d="M104,46 L${96 + pinch * 0.65},16 L${116 + pinch * 0.65},14" fill="none" stroke="#1e5d99" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M196,46 L${204 - pinch * 0.65},16 L${184 - pinch * 0.65},14" fill="none" stroke="#a8382b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;
    caption = "🦀 等齿啮合反向同步：只用 1 个电机带左齿轮往里转，右齿轮天生反向跟着往里合拢夹物！";
  }

  return `<div class="vis-box" data-tech-gear data-mode="${esc(mode)}" data-turns="${turns}">
    <div class="vis-tag">齿轮传动实验台 · 点按钮拨动齿轮观察方向与快慢</div>
    <svg viewBox="0 0 306 132" class="vis-svg" style="max-width:330px">
      <rect x="38" y="57" width="182" height="14" rx="7" fill="#e9e4f8" stroke="#b9aee6"/>
      ${svgInner}
    </svg>
    <div class="vis-caption">${esc(caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      <button type="button" class="btn small go" data-gear-spin>⚙️ 拨动电机转一格</button>
      <button type="button" class="chip-btn ${mode === "down" ? "on" : ""}" data-gear-mode="down">小带大(爬坡)</button>
      <button type="button" class="chip-btn ${mode === "up" ? "on" : ""}" data-gear-mode="up">大带小(加速)</button>
      <button type="button" class="chip-btn ${mode === "pair" ? "on" : ""}" data-gear-mode="pair">等齿双爪</button>
    </div>
  </div>`;
}

export function techSpikeSimWidget(preset = "smart", step = 0) {
  // step 0: 待命起点, 1: 压黄带减速, 2: 测距避障绕瓶, 3: 抵达红线终点
  const isSquare = preset === "square";
  const blocks = isSquare
    ? [
        { c: "#f5b82e", t: "▶ 当程序启动时" },
        { c: "#8b6ef3", t: "😊 点阵屏亮开心笑脸" },
        { c: "#e8833a", t: "🔁 重复 4 次：直行 2 圈" },
        { c: "#3b8beb", t: "↻ 差速原地右转 90°" },
      ]
    : [
        { c: "#f5b82e", t: "▶ 当启动 → 无限循环巡检" },
        { c: "#e8833a", t: "🟡 遇黄胶带 → 降速 25%" },
        { c: "#6c5ce7", t: "🦇 距瓶 <15cm → 😮 绕障" },
        { c: "#df4b38", t: "🏁 遇红终点 → 停稳庆祝" },
      ];

  const poses = isSquare
    ? [
        { x: 184, y: 92, deg: 0, face: "😊", msg: "点「▶ 单步运行积木」，看双轮小车按顺序走出正方形！" },
        { x: 252, y: 92, deg: -90, face: "😊", msg: "第 1 步：A+B 双电机同步直行到右下角，准备差速原地转 90°！" },
        { x: 252, y: 30, deg: -180, face: "😄", msg: "第 2–3 步：循环执行直行 + 90° 转向，沿着正方形边线精准巡航！" },
        { x: 184, y: 92, deg: 0, face: "🥳", msg: "第 4 步：走完 4 条边与 4 个直角，精准闭合停回起点！" },
      ]
    : [
        { x: 168, y: 72, deg: 0, face: "😊", msg: "点「▶ 运行下一步」，测试一年级旗舰《双轮表情避障智能车》！" },
        { x: 202, y: 72, deg: 0, face: "🙂", msg: "朝下颜色传感器识别到黄色减速带，车速自动降为 25% 安全慢行！" },
        { x: 236, y: 36, deg: 18, face: "😮", msg: "超声波发现前方 <15cm 水瓶！弹出惊讶表情，倒车半圈右转优雅绕开！" },
        { x: 280, y: 72, deg: 0, face: "😴", msg: "绕过障碍压上红色终点线，自动刹停亮起安心睡觉表情，通关！" },
      ];

  const cur = poses[step % 4];

  return `<div class="vis-box" data-tech-sim data-preset="${esc(preset)}" data-step="${step % 4}">
    <div class="vis-tag">SPIKE 积木与智能小车仿真台 · 先看积木逻辑再跑小车</div>
    <svg viewBox="0 0 320 128" class="vis-svg" style="max-width:345px">
      <rect x="4" y="6" width="144" height="116" rx="12" fill="#f5f2ff" stroke="#cbc2f5"/>
      ${blocks.map((b, idx) => {
        const active = (step % 4) === idx;
        const y = 14 + idx * 27;
        return `<g>
          <rect x="10" y="${y}" width="132" height="23" rx="6" fill="${b.c}" opacity="${active ? "1" : "0.78"}" stroke="${active ? "#173e45" : "none"}" stroke-width="2.2"/>
          <text x="16" y="${y + 15.5}" fill="#fff" font-size="10.2" font-weight="800">${esc(b.t)}</text>
        </g>`;
      }).join("")}
      <rect x="154" y="6" width="162" height="116" rx="12" fill="#fffdf7" stroke="#b8cfc6"/>
      ${isSquare
        ? `<rect x="184" y="30" width="68" height="62" fill="none" stroke="#85b8cb" stroke-width="2.5" stroke-dasharray="5 3"/>`
        : `<rect x="198" y="14" width="10" height="100" rx="3" fill="#ffd54f"/>
           <rect x="278" y="14" width="10" height="100" rx="3" fill="#ea5b47"/>
           <circle cx="242" cy="72" r="10" fill="#8ad4f5" stroke="#1e729c" stroke-width="2"/>
           <text x="242" y="76" text-anchor="middle" font-size="11">🍼</text>`}
      <g transform="translate(${cur.x},${cur.y}) rotate(${cur.deg})">
        <rect x="-15" y="-13" width="30" height="26" rx="7" fill="#6c5ce7" stroke="#2d2178" stroke-width="2"/>
        <rect x="-11" y="-17" width="22" height="5" rx="2.5" fill="#2c3539"/>
        <rect x="-11" y="12" width="22" height="5" rx="2.5" fill="#2c3539"/>
        <text x="0" y="5" text-anchor="middle" font-size="14">${cur.face}</text>
      </g>
    </svg>
    <div class="vis-caption">${esc(cur.msg)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      <button type="button" class="btn small go" data-sim-step>▶ ${(step % 4) === 3 ? "重新从头运行" : "运行下一步积木"}</button>
      <button type="button" class="chip-btn ${!isSquare ? "on" : ""}" data-sim-preset="smart">避障识色车</button>
      <button type="button" class="chip-btn ${isSquare ? "on" : ""}" data-sim-preset="square">正方形巡航</button>
    </div>
  </div>`;
}

// ---------- 自动匹配课程「学」精讲页可视化教具（严格按当前卡语义匹配，绝不张冠李戴） ----------
export function renderLessonVisual(lesson, cardIndex = 0) {
  const c = lesson.learn[cardIndex] || {};
  const cardOnlyText = `${c.title || ""} ${c.text || ""}`;
  const fullContextText = `${lesson.title || ""} ${cardOnlyText}`;
  const sub = lesson.subject || "";

  if (sub === "音乐") return rainbowPianoWidget();

  // 解构世界·科技特长（结构受力台 / 齿轮传动台 / SPIKE 积木与智能车仿真台）
  if (lesson.sector === "tech") {
    if (lesson.id === "tech-01" || lesson.id === "tech-04" || lesson.id === "tech-14") {
      return techTrussLabWidget(cardIndex >= 2, false);
    }
    if (lesson.id === "tech-10") {
      return techGearLabWidget("pair", cardIndex % 2);
    }
    if (lesson.id === "tech-05" || lesson.id === "tech-11") {
      return techGearLabWidget(cardIndex === 1 && lesson.id === "tech-11" ? "up" : "down", 0);
    }
    const useSquare = ["tech-02", "tech-03", "tech-06", "tech-07", "tech-08", "tech-09"].includes(lesson.id);
    return techSpikeSimWidget(useSquare ? "square" : "smart", 0);
  }

  // 凑十法示范课 pro-01：逐卡精准对齐图、文、语音与算式
  if (lesson.id === "pro-01") {
    if (cardIndex === 0) return makeTenPairWidget(8, false);
    if (cardIndex === 1) return makeTenSplitWidget(8, 5, false, false);
    if (cardIndex === 2) return makeTenSplitWidget(9, 4, false, false);
    return makeTenSplitWidget(8, 5, false, true);
  }

  if (sub === "数学") {
    if (lesson.id === "pro-02" || lesson.id === "pro-04" || /钟表|时针|分针|整点|半点/.test(fullContextText)) {
      if (/钟表|时针|分针|整点|半点|[点时]/.test(fullContextText) && lesson.id !== "pro-04") {
        const m = cardOnlyText.match(/(\d{1,2})\s*[点时](?:(\d{1,2})\s*分|(半))?/);
        const hr = m ? +m[1] : (cardIndex === 1 ? 8 : 7);
        const mn = m ? (m[3] ? 30 : +(m[2] || 0)) : (cardIndex === 1 ? 30 : 0);
        return `<div class="vis-box">
          <div class="vis-tag">互动认钟表 · 短针是时针，长针是分针</div>
          <div class="row" style="justify-content:center;gap:16px">
            <div data-clock-stage>${clockSVG(hr, mn)}</div>
            <div class="clock-presets">
              ${[[7, 0, "7:00 整点"], [8, 30, "8:30 半点"], [12, 0, "12:00 正午"], [3, 30, "3:30 下午"]].map(([h, mm, lb]) =>
                `<button type="button" class="chip-btn" data-set-clock="${h}:${mm}">${lb}</button>`).join("")}
            </div>
          </div>
        </div>`;
      }
    }
    if (lesson.id === "pro-22" || /积木|正方体堆|几块/.test(cardOnlyText)) return blocks3DWidget(false);
    if (lesson.id === "pro-24" || /天平|代换|一样重/.test(cardOnlyText)) return balanceSVG();
    if (/数独|四宫/.test(cardOnlyText)) return sudoku4SVG();
    if (lesson.id === "pro-17" || /人民币|元.*角|10\s*角/.test(cardOnlyText)) return rmbNotesSVG();
    if (lesson.id === "pro-26" || /七巧板/.test(fullContextText)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:4px">
          <span class="vis-tag">七巧板 7 块大家族（5 三角 + 1 正方 + 1 平行四边）</span>
          <a class="chip-btn" href="#/math-gym/tangram">📐 去七巧板工坊亲手拼 ▶</a>
        </div>
        <svg viewBox="0 0 180 140" class="vis-svg" style="max-width:190px">
          <polygon points="30,10 150,10 90,70" fill="#ff7a70" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="30,10 90,70 30,130" fill="#ffa84c" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="150,10 150,70 120,40" fill="#57cc8a" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="120,40 150,70 120,100 90,70" fill="#55a8f2" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="90,70 120,100 60,100" fill="#4ac9c0" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="30,130 60,100 120,100 90,130" fill="#a580f2" stroke="#173e45" stroke-width="1.8"/>
          <polygon points="150,70 150,130 90,130" fill="#ffd54f" stroke="#173e45" stroke-width="1.8"/>
        </svg>
      </div>`;
    }
    if (lesson.id === "pro-27" || /舒尔特|走迷宫/.test(fullContextText)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:6px">
          <span class="vis-tag">中心视野专注训练 · 眼睛看中间扫四周</span>
          <div class="row" style="gap:6px">
            <a class="chip-btn" href="#/math-gym/schulte">🔢 玩舒尔特</a>
            <a class="chip-btn" href="#/math-gym/maze">🧭 闯迷宫</a>
          </div>
        </div>
        <svg viewBox="0 0 180 126" class="vis-svg" style="max-width:185px">
          ${[7, 2, 9, 4, 5, 1, 8, 3, 6].map((v, idx) => {
            const x = 33 + (idx % 3) * 38, y = 10 + Math.floor(idx / 3) * 36;
            const mid = idx === 4;
            return `<rect x="${x}" y="${y}" width="34" height="32" rx="7" fill="${mid ? "#fff0c4" : "#fffdf7"}" stroke="${mid ? "#d98e1e" : "#8eb5aa"}" stroke-width="2"/>
              <text x="${x + 17}" y="${y + 22}" text-anchor="middle" fill="#173e45" font-size="16" font-weight="800">${v}</text>`;
          }).join("")}
        </svg>
      </div>`;
    }
    if (lesson.id === "pro-28" || /汉诺塔/.test(fullContextText)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:4px">
          <span class="vis-tag">汉诺塔规则 · 大盘不压小盘</span>
          <a class="chip-btn" href="#/math-gym/hanoi">🗼 亲手搬汉诺塔 ▶</a>
        </div>
        <svg viewBox="0 0 300 108" class="vis-svg" style="max-width:300px">
          <rect x="18" y="88" width="264" height="8" rx="4" fill="#a8c4bc"/>
          ${[62, 150, 238].map((x, i) => `<rect x="${x - 3}" y="22" width="6" height="66" rx="3" fill="#6b968c"/>
            <text x="${x}" y="105" text-anchor="middle" fill="#355b60" font-size="11" font-weight="700">${["A 起点", "B 中转", "C 目标"][i]}</text>`).join("")}
          <rect x="24" y="72" width="76" height="15" rx="7" fill="#ffd54f"/>
          <rect x="34" y="55" width="56" height="15" rx="7" fill="#ffa84c"/>
          <rect x="44" y="38" width="36" height="15" rx="7" fill="#ff7a70"/>
          <path d="M84,36 Q150,4 226,64" fill="none" stroke="#13665f" stroke-width="2.2" stroke-dasharray="4 3"/>
        </svg>
      </div>`;
    }
    if (lesson.id === "pro-07" || lesson.id === "pro-23" || /长方形|正方形|三角形|平行四边形/.test(cardOnlyText)) return shapesSVG();

    // 关键修复：仅从当前卡片文本提取算式，绝不拼入课程标题，缺少算式时绝不塞入无关的 8+5！
    const eqAdd = cardOnlyText.match(/(\d{1,2})\s*[+＋]\s*(\d{1,2})/);
    if (eqAdd && +eqAdd[1] <= 10 && +eqAdd[2] <= 10) return tenFrameSVG(+eqAdd[1], +eqAdd[2], "add");
    const eqSub = cardOnlyText.match(/(\d{1,2})\s*[-−－]\s*(\d{1,2})/);
    if (eqSub && +eqSub[1] <= 20 && +eqSub[2] <= 10 && +eqSub[1] >= +eqSub[2]) return tenFrameSVG(+eqSub[1], +eqSub[2], "sub");
    if (/凑十好朋友|合起来都是\s*10/.test(cardOnlyText)) return makeTenPairWidget(8, false);
    return "";
  }

  if (sub === "语文") {
    if (lesson.id === "pro-03" || lesson.id === "pro-19" || /声母|韵母|四声|声调|拼音/.test(fullContextText)) {
      return pinyinTonesWidget();
    }
    return tianzigeWidget(extractChineseChars(c.title || lesson.title, c.text || ""));
  }

  // 英语启蒙：提供真实课程内的一句示范 + 分短语重听 + 开口跟读卡
  if (sub === "英语启蒙") {
    const quotes = [...String(c.text || "").matchAll(/[“"]([^”"A-Za-z]*[A-Za-z][^”"]*)[”"]/g)].map((m) => m[1].trim());
    const primaryTarget = (c.speak && /[A-Za-z]/.test(c.speak)) ? c.speak : (quotes[0] || "");
    if (primaryTarget) {
      return `<div data-inline-follow-box
        data-fr-target="${esc(primaryTarget)}"
        data-fr-quotes="${esc(JSON.stringify(quotes.slice(0, 4)))}"></div>`;
    }
  }

  // 科学示范课 gen-01：同一棵树的四季变化
  if (lesson.id === "gen-01" || (sub === "科学" && /春天|夏天|秋天|冬天|四季/.test(fullContextText))) {
    return seasonsTreeWidget(cardIndex < 4 ? cardIndex : 2);
  }
  if (sub === "科学" && /水循环|蒸发|变成雨/.test(cardOnlyText)) return waterCycleSVG();
  if (sub === "安全" && /110|119|120|报警|火警/.test(cardOnlyText)) return emergencyCardWidget();
  return "";
}

// ---------- 自动匹配题目（练 / 战）可视化辅助图 ----------
export function renderQuestionVisual(qText) {
  const t = String(qText || "");
  const addM = t.match(/^[^=？?]*?(\d{1,2})\s*[+＋]\s*(\d{1,2})\s*[=＝]\s*[?？]/);
  if (addM && +addM[1] <= 10 && +addM[2] <= 10) {
    // 答题时展示未合并的初始点数板，启发孩子自己想出拆分，不直接剧透得数
    const a = +addM[1], b = +addM[2];
    if (a < 10 && b < 10 && a + b > 10) {
      const need = 10 - a;
      return `<div class="vis-box" style="padding:10px 14px">
        <div class="vis-tag">看十格想一想：${a} 还差 ${need} 个空口袋凑成 10</div>
        <div class="star-pockets compact">${Array.from({ length: 10 }, (_, i) =>
          `<div class="pocket-slot ${i < a ? "" : "empty"}" style="min-height:38px;min-width:38px;cursor:default">${i < a ? starIconSVG("gold") : ""}</div>`
        ).join("")}</div>
      </div>`;
    }
  }
  const subM = t.match(/^[^=？?]*?(\d{1,2})\s*[-−－]\s*(\d{1,2})\s*[=＝]\s*[?？]/);
  if (subM && +subM[1] <= 18 && +subM[2] <= 9 && +subM[1] >= +subM[2]) {
    return tenFrameSVG(+subM[1], +subM[2], "sub");
  }
  return "";
}

// ---------- 绑定可视化教具交互事件（返回可选清理函数，100% CSP 合规） ----------
export function bindVisualInteractions(root) {
  if (!root) return () => {};
  const cleanups = [];

  // 1. 凑十配对十格口袋交互
  const pairBox = root.querySelector("[data-pair10-box]");
  if (pairBox) {
    const base = +pairBox.dataset.base || 8;
    const filled = pairBox.dataset.filled === "1";
    const hintEl = pairBox.querySelector("[data-pair-hint]");
    pairBox.querySelectorAll("[data-count-star]").forEach((btn) => {
      btn.onclick = () => {
        btn.classList.toggle("counted");
        const cnt = pairBox.querySelectorAll(".pocket-slot.counted").length;
        void playSfx("ok");
        if (hintEl) hintEl.textContent = cnt ? `已经数了 ${cnt} 颗星星。再看看还剩几个空口袋？` : `点星星可以一颗一颗数哦。`;
      };
    });
    const toggleFill = () => {
      pairBox.outerHTML = makeTenPairWidget(base, !filled);
      bindVisualInteractions(root);
      void playSfx("ok");
      if (!filled) speak(`${base}加${10 - base}等于10，装满啦！`);
    };
    pairBox.querySelectorAll("[data-fill-pair]").forEach((b) => { b.onclick = toggleFill; });
    const fillBtn = pairBox.querySelector("[data-toggle-pair-fill]");
    if (fillBtn) fillBtn.onclick = toggleFill;
    pairBox.querySelectorAll("[data-set-pair]").forEach((b) => {
      b.onclick = () => {
        const nextBase = +b.dataset.setPair;
        pairBox.outerHTML = makeTenPairWidget(nextBase, false);
        bindVisualInteractions(root);
        void playSfx("ok");
      };
    });
  }

  // 2. 凑十拆分双十格交互（8 + 5 -> 8 + 2 + 3）
  const splitBox = root.querySelector("[data-split10-box]");
  if (splitBox) {
    const a = +splitBox.dataset.a || 8;
    const b = +splitBox.dataset.b || 5;
    const merged = splitBox.dataset.merged === "1";
    const allowSwitch = splitBox.dataset.allowSwitch === "1";
    const hintEl = splitBox.querySelector("[data-split-hint]");
    splitBox.querySelectorAll("[data-count-star]").forEach((btn) => {
      btn.onclick = () => {
        btn.classList.toggle("counted");
        const cnt = splitBox.querySelectorAll(".pocket-slot.counted").length;
        void playSfx("ok");
        if (hintEl) hintEl.textContent = `第一盒已经数了 ${cnt} 颗星星，还空着 ${10 - a} 个小口袋。`;
      };
    });
    const toggleMerge = () => {
      const nextMerged = !merged;
      splitBox.outerHTML = makeTenSplitWidget(a, b, nextMerged, allowSwitch);
      bindVisualInteractions(root);
      void playSfx("ok");
      if (nextMerged) {
        const need = 10 - a, rem = a + b - 10;
        speak(`${a}加${need}等于10，10加${rem}等于${a + b}！`);
      }
    };
    splitBox.querySelectorAll("[data-merge-ten]").forEach((el) => { el.onclick = toggleMerge; });
    const mergeBtn = splitBox.querySelector("[data-toggle-merge]");
    if (mergeBtn) mergeBtn.onclick = toggleMerge;
    splitBox.querySelectorAll("[data-split-preset]").forEach((btn) => {
      btn.onclick = () => {
        const [pa, pb] = btn.dataset.splitPreset.split(":").map(Number);
        splitBox.outerHTML = makeTenSplitWidget(pa, pb, false, true);
        bindVisualInteractions(root);
        void playSfx("ok");
      };
    });
  }

  // 3. 科学四季树切换交互
  const seasonsBox = root.querySelector("[data-seasons-box]");
  if (seasonsBox) {
    seasonsBox.querySelectorAll("[data-pick-season]").forEach((btn) => {
      btn.onclick = () => {
        const sIdx = +btn.dataset.pickSeason;
        const sayText = btn.dataset.seasonSay || "";
        seasonsBox.outerHTML = seasonsTreeWidget(sIdx);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
  }

  // 4. 英语真实课程内嵌跟读卡
  const followBox = root.querySelector("[data-inline-follow-box]");
  if (followBox) {
    let phrases = [];
    try { phrases = JSON.parse(followBox.dataset.frQuotes || "[]"); } catch { phrases = []; }
    const targetText = followBox.dataset.frTarget || "Good morning!";
    cleanups.push(mountInlineFollowRead(followBox, {
      targetText,
      subText: "先点「听完整示范」，也可以按短语慢听，再录下自己的声音对比。",
      phrases,
    }));
  }

  // 5. 彩虹钢琴与节拍鼓
  root.querySelectorAll("[data-piano-freq]").forEach((btn) => {
    btn.onclick = () => {
      void playPianoNote(+btn.dataset.pianoFreq, 0.55);
      btn.classList.remove("pressed");
      void btn.offsetWidth;
      btn.classList.add("pressed");
    };
  });

  const twinkleBtn = root.querySelector("[data-play-twinkle]");
  if (twinkleBtn) {
    twinkleBtn.onclick = () => {
      const seq = [0, 0, 4, 4, 5, 5, 4];
      const keys = root.querySelectorAll("[data-piano-freq]");
      seq.forEach((kIdx, step) => {
        setTimeout(() => {
          if (!root.isConnected) return;
          const note = PIANO_NOTES[kIdx];
          void playPianoNote(note.freq, step === 6 ? 0.75 : 0.36);
          const kEl = keys[kIdx];
          if (kEl) { kEl.classList.remove("pressed"); void kEl.offsetWidth; kEl.classList.add("pressed"); }
        }, step * 340);
      });
    };
  }

  const beatBtn = root.querySelector("[data-play-beat]");
  if (beatBtn) {
    beatBtn.onclick = () => {
      [true, false, true, false].forEach((strong, step) => {
        setTimeout(() => { if (root.isConnected) void playDrumBeat(strong); }, step * 380);
      });
    };
  }

  root.querySelectorAll("[data-say-inline]").forEach((btn) => {
    btn.onclick = () => speak(btn.dataset.sayInline);
  });

  root.querySelectorAll("[data-set-clock]").forEach((btn) => {
    btn.onclick = () => {
      const [h, m] = btn.dataset.setClock.split(":").map(Number);
      const stage = root.querySelector("[data-clock-stage]");
      if (stage) stage.innerHTML = clockSVG(h, m);
      void playSfx("ok");
      speak(`${h}点${m === 30 ? "半" : "整"}`);
    };
  });

  const xrayBtn = root.querySelector("[data-toggle-xray]");
  if (xrayBtn) {
    let xray = false;
    xrayBtn.onclick = () => {
      xray = !xray;
      const box = root.querySelector("[data-blocks-box]");
      if (box) {
        box.outerHTML = blocks3DWidget(xray);
        bindVisualInteractions(root);
      }
      void playSfx("ok");
    };
  }

  // 6. 科技特长：结构受力台 / 齿轮传动台 / SPIKE 积木仿真台交互
  const trussBox = root.querySelector("[data-tech-truss]");
  if (trussBox) {
    const braced = trussBox.dataset.braced === "1";
    const pushed = trussBox.dataset.pushed === "1";
    const pushBtn = trussBox.querySelector("[data-truss-push]");
    const braceBtn = trussBox.querySelector("[data-truss-brace]");
    if (pushBtn) {
      pushBtn.onclick = () => {
        const nextPush = !pushed;
        trussBox.outerHTML = techTrussLabWidget(braced, nextPush);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (nextPush) {
          speak(braced
            ? "加上对角斜梁变成两个三角形，怎么推都稳如泰山！"
            : "四角框没有斜梁，轻轻一推就歪成平行四边形啦。");
        }
      };
    }
    if (braceBtn) {
      braceBtn.onclick = () => {
        const nextBrace = !braced;
        trussBox.outerHTML = techTrussLabWidget(nextBrace, true);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (nextBrace) speak("加上对角斜梁变成两个三角形，怎么推都稳如泰山！");
      };
    }
  }

  const gearBox = root.querySelector("[data-tech-gear]");
  if (gearBox) {
    const mode = gearBox.dataset.mode || "down";
    const turns = +gearBox.dataset.turns || 0;
    const spinBtn = gearBox.querySelector("[data-gear-spin]");
    if (spinBtn) {
      spinBtn.onclick = () => {
        gearBox.outerHTML = techGearLabWidget(mode, turns + 1);
        bindVisualInteractions(root);
        void playSfx("ok");
      };
    }
    gearBox.querySelectorAll("[data-gear-mode]").forEach((b) => {
      b.onclick = () => {
        const nextMode = b.dataset.gearMode;
        gearBox.outerHTML = techGearLabWidget(nextMode, 1);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (nextMode === "down") speak("小齿轮带大齿轮，虽然转得慢，但是爬坡力气放大了三倍！");
        else if (nextMode === "up") speak("大齿轮带小齿轮，小轮转速翻了三倍，像小旋风一样快！");
      };
    });
  }

  const simBox = root.querySelector("[data-tech-sim]");
  if (simBox) {
    const preset = simBox.dataset.preset || "smart";
    const step = +simBox.dataset.step || 0;
    const stepBtn = simBox.querySelector("[data-sim-step]");
    if (stepBtn) {
      stepBtn.onclick = () => {
        const nextStep = (step + 1) % 4;
        simBox.outerHTML = techSpikeSimWidget(preset, nextStep);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (nextStep === 3 && preset === "smart") {
          speak("启动双轮表情小车：遇到黄线减速，发现前方水瓶自动急停绕行，稳稳到达红线终点！");
        }
      };
    }
    simBox.querySelectorAll("[data-sim-preset]").forEach((b) => {
      b.onclick = () => {
        simBox.outerHTML = techSpikeSimWidget(b.dataset.simPreset, 0);
        bindVisualInteractions(root);
        void playSfx("ok");
      };
    });
  }

  return () => cleanups.forEach((fn) => { try { fn(); } catch { /* 忽略 */ } });
}

// ---------- 8. 星际闯关航线图（含学段标签与毕业勋章） ----------
export function renderStarRouteMap(list, sectorColor, isParent, gameNameMap, extraQuery = "") {
  const offsets = ["left", "center", "right", "center"];
  return `<div class="star-map" style="--sc:${sectorColor}">
    ${list.map((l, i) => {
      const open = l.unlocked || isParent;
      const isCurrent = open && !l.graduated && l.stars === 0 && (i === 0 || list[i - 1].stars > 0);
      const isBoss = i === list.length - 1 && list.length >= 3;
      const pos = offsets[i % offsets.length];
      const starStr = "★".repeat(l.stars) + "☆".repeat(3 - l.stars);
      const tag = isBoss ? "👑 章节收官关" : `第 ${i + 1} 关 · ${gameNameMap[l.game] || "互动练习"}`;
      const stageTag = l.stage ? `<span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}</span>` : "";
      const gradTag = l.graduated ? `<span class="grad-pill">🎓 已毕业</span>` : "";
      const lockHint = (!open && l.prereq && l.prereq.length)
        ? `掌握前置能力（${l.prereq.join("、")}）或升入 ${l.stage_name || l.stage} 解锁`
        : "学完上一课后开启";
      const inner = `
        <div class="snode-orb ${l.stars > 0 ? "cleared" : ""} ${isCurrent ? "current" : ""} ${!open ? "locked" : ""}">
          <span class="snode-num">${!open ? "🔒" : l.graduated ? "🎓" : isBoss ? "👑" : i + 1}</span>
          ${open ? `<span class="snode-stars">${starStr}</span>` : ""}
        </div>
        <div class="snode-card ${isCurrent ? "current" : ""}">
          <div class="snode-meta">${stageTag}${gradTag}<span>${esc(tag)}</span>${isCurrent && !isParent ? ` <b class="snode-now">今天可学</b>` : ""}</div>
          <div class="snode-title">${esc(l.title)}</div>
          <div class="snode-desc">${esc(open ? (l.graduated ? "已毕业（可自愿重玩，不计任务）" : l.intro) : lockHint)}</div>
        </div>`;
      return `<div class="snode-row pos-${pos}">
        ${i > 0 ? `<div class="snode-link ${open ? "lit" : ""}"></div>` : ""}
        ${open
          ? `<a class="snode" data-lesson-link="${esc(l.id)}" href="#/lesson/${l.id}${extraQuery}">${inner}</a>`
          : `<div class="snode is-locked">${inner}</div>`}
      </div>`;
    }).join("")}
  </div>`;
}

// ---------- 9. 机库：荣誉成就勋章墙 ----------
export function renderAchievementBadges(st, totalPartsOwned, totalCardsOwned) {
  const lv = st.level || 1;
  const energy = st.energy || 0;
  const streak = st.streak_days || 0;
  const gradCount = st.graduated_lessons || 0;
  const badges = [
    { icon: "🌟", name: "第一颗星", desc: "完成第 1 节课程", ok: totalCardsOwned >= 1 },
    { icon: "🎓", name: "首课毕业", desc: "第 1 节课达成三星掌握毕业", ok: gradCount >= 1 },
    { icon: "🔥", name: "三天同行", desc: "连续学习满 3 天", ok: streak >= 3 },
    { icon: "⚡", name: "百能收集", desc: "累计获得 100 点能量", ok: energy >= 100 },
    { icon: "🔩", name: "小小改装师", desc: "收集满 5 个机甲零件", ok: totalPartsOwned >= 5 },
    { icon: "🛡️", name: "强化形态", desc: "机甲升至 LV.3 强化形态", ok: lv >= 3 },
    { icon: "🃏", name: "十卡收藏家", desc: "点亮 10 张知识卡", ok: totalCardsOwned >= 10 },
    { icon: "📚", name: "十课荣休", desc: "累计 10 节课达成掌握毕业", ok: gradCount >= 10 },
    { icon: "👑", name: "终极形态", desc: "机甲进化至 LV.5 终极形态", ok: lv >= 5 },
  ];
  const unlockedCount = badges.filter((b) => b.ok).length;
  return `<div class="panel">
    <div class="row spread">
      <h2>荣誉勋章册</h2>
      <span class="chip">已点亮 ${unlockedCount} / ${badges.length} 枚 · 🎓 已毕业 ${gradCount} 课</span>
    </div>
    <div class="badge-grid">${badges.map((b) => `
      <div class="badge-item ${b.ok ? "on" : "off"}">
        <div class="badge-medal">${b.icon}</div>
        <div class="badge-name">${esc(b.name)}</div>
        <div class="muted" style="font-size:12.5px">${esc(b.desc)}</div>
      </div>`).join("")}
    </div>
  </div>`;
}

// ---------- 10. 家长学习报告：五维探索模块能力雷达图（五模块口径，零数据不臆断） ----------
export function renderParentRadarSVG(d) {
  const sectorMap = Object.fromEntries((d.sectors || []).map((s) => [s.key, s]));
  const totalQuestions = (d.sectors || []).reduce((acc, s) => acc + (Number(s.questions_answered) || 0), 0)
    || (d.skills || []).reduce((acc, s) => acc + (Number(s.n) || 0), 0);
  if (!totalQuestions) {
    return `<div class="radar-wrap">
      <div class="radar-title">尚无历史答题样本</div>
      <p class="muted" style="margin-top:4px">孩子完成任意一节课程练习后，这里会按五大探索模块的真实题量与正确率展示五维能力概况（零数据不做能力推断）。</p>
    </div>`;
  }

  const dims = [
    { key: "literacy", label: "通识素质" },
    { key: "tech", label: "科技特长" },
    { key: "hoops", label: "篮球特长" },
    { key: "social", label: "社会交际" },
    { key: "family", label: "家庭探险" },
  ];

  const scores = dims.map((dim) => {
    const sec = sectorMap[dim.key] || {};
    const totalLessons = Number(sec.total) || 0;
    const nAns = Number(sec.questions_answered) || 0;
    const acc = sec.accuracy;
    if (totalLessons === 0) return { label: dim.label, val: 18, raw: null, count: 0, tag: "即将开放" };
    if (acc === null || acc === undefined || !nAns) return { label: dim.label, val: 20, raw: null, count: 0, tag: "未答" };
    return { label: dim.label, val: Math.max(18, Number(acc)), raw: Number(acc), count: nAns, tag: `${acc}%` };
  });

  const withData = scores.filter((s) => s.raw !== null);
  let headline = `累计有效作答 ${totalQuestions} 题`;
  if (withData.length === 1) {
    headline = `${withData[0].label}当前正确率 ${withData[0].raw}%（共 ${withData[0].count} 题），其余已开放模块尚未作答`;
  } else if (withData.length > 1) {
    const best = [...withData].sort((a, b) => b.raw - a.raw)[0];
    const weak = [...withData].sort((a, b) => a.raw - b.raw)[0];
    headline = `${best.label}表现稳定（${best.raw}%，${best.count} 题），${weak.label}可适当多巩固（${weak.raw}%，${weak.count} 题）`;
  }

  const cx = 165, cy = 126, R = 74;
  const pt = (idx, ratio) => {
    const ang = ((-90 + idx * 72) * Math.PI) / 180;
    return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
  };
  const rings = [0.33, 0.66, 1].map((r) => {
    const poly = dims.map((_, i) => pt(i, r).map((n) => n.toFixed(1)).join(",")).join(" ");
    return `<polygon points="${poly}" fill="none" stroke="#c8dad3" stroke-width="1"/>`;
  }).join("");
  const axes = dims.map((_, i) => {
    const [x, y] = pt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#c8dad3" stroke-width="1"/>`;
  }).join("");
  const dataPoly = scores.map((s, i) => pt(i, s.val / 100).map((n) => n.toFixed(1)).join(",")).join(" ");
  const labels = scores.map((s, i) => {
    const [x, y] = pt(i, 1.32);
    const [dx, dy] = pt(i, s.val / 100);
    return `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="4" fill="#13665f"/>
      <text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" fill="#173e45" font-size="11.2" font-weight="700">
        ${esc(s.label)} ${esc(s.tag)}
      </text>`;
  }).join("");

  return `<div class="radar-wrap">
    <div class="radar-title">${esc(headline)}</div>
    <div class="muted" style="font-size:13px;margin-bottom:6px">五大探索模块口径 · 累计有效作答 ${totalQuestions} 题</div>
    <svg viewBox="0 0 330 250" class="vis-svg" style="max-width:336px">
      ${rings}${axes}
      <polygon points="${dataPoly}" fill="rgba(19,102,95,.18)" stroke="#13665f" stroke-width="2.4"/>
      ${labels}
    </svg>
  </div>`;
}

// ---------- 11. 解构世界·科技特长：三阶段九级别培养路线图与每周“理论+实操”执行手册 ----------
export function renderTechRoadmapPanel(tab = "sop", isOpen = false, originQuery = "") {
  const tabs = [
    ["sop", "📅 每周实操五步法 & 图纸材料"],
    ["yearly", "🗓️ 学年·12个月理论+实践表"],
    ["stages", "🏆 三阶段·九级别全景蓝图"],
  ];

  let bodyHtml = "";
  if (tab === "sop") {
    bodyHtml = `
      <div class="grid2" style="margin-top:10px">
        <div class="tech-step-card">
          <b>📘 周中 1 次 · 线上理论与仿真（12–15 分钟 · 不开积木箱）</b>
          <p class="muted" style="margin-top:4px">周三或周四晚在本页点开当周关卡：① 听小云讲清空间方位、机械传动或积木逻辑；② 亲手操作屏幕上的「结构受力台 / 齿轮传动台 / SPIKE 积木仿真器」；③ 完成闯关题，先把原理想透。</p>
        </div>
        <div class="tech-step-card">
          <b>🛠️ 周末 1 次 · 线下搭建与真机联调（35–50 分钟 · 动箱实操）</b>
          <p class="muted" style="margin-top:4px">① <b>5分寻宝备件</b>（数孔挑梁销进托盘）→ ② <b>15分先骨架后外设</b>（轴套留 0.5mm 微缝手拨顺畅、理线不碰轮）→ ③ <b>10分先口头预测动作再点运行</b> → ④ <b>10分微改造测试</b> → ⑤ <b>5分录 30 秒讲原理 + 五分格归位</b>，去 <a href="#/offline"><b>任务页</b></a> 打卡领能量！</p>
        </div>
      </div>
      <div class="tech-step-card" style="margin-top:10px;background:#fffdf6">
        <b>🎬 官方 3D 分步图纸、零广告视频材料与五分格收纳指引（D36 合规）</b>
        <ul class="tech-guide-list">
          <li><b>官方离线分步图纸</b>：平板/电脑安装免费 <code>LEGO Education SPIKE</code> 客户端（<code>spike.legoeducation.com</code>）→ 大班开《奇妙的游乐园》《伟大的冒险》（图标模块）；一年级开《快乐的旅行》《古怪的创作》（词语模块）；二年级至 C1/C2 竞赛开 SPIKE Prime《发明小队》《比赛准备 Competition Ready》。</li>
          <li><b>无广告视频与家庭影像仓</b>：家长备课可查 <code>education.lego.com/zh-cn/lessons</code> 及「国家中小学智慧教育平台」小学科学/信息科技专栏；孩子每次搭完录制的 30 秒讲原理短片可放入本机 <code>media/tech/</code> 目录，零商业推荐流干扰。</li>
          <li><b>五分格收纳省时法</b>：按「①直梁框梁 ②黑/灰销与轴套 ③齿轮车轮 ④集线器电机传感器 ⑤装饰件」分五格收纳，再备 1 卷黑电工胶带 + 红黄蓝胶带 + 6 个纸杯即可铺设家庭测试赛道。</li>
        </ul>
      </div>`;
  } else if (tab === "yearly") {
    const rows = [
      ["大班 K · 9–11月", "小颗粒梁销与图标顺序启蒙", "tech-01", "tech-01 梁销搭接 / tech-02 图标顺序 / tech-03 迎宾门", "双黑销锁立柱、灰销挂秋千；A口电机零点对齐抬杆 90°；声光旋转木马"],
      ["一年级上 · 9月", "三角形桁架与三维空间方位", "tech-04", "tech-04 三角形稳固高塔与空间方位", "W1 四角框加 3-4-5 斜梁测抗变形；W2 隔书听方位盲搭；W3-4 25cm抗震航标塔"],
      ["一年级上 · 10月", "轮轴减摩与对称小车底盘", "tech-05", "tech-05 轮轴减摩与对称小车底盘", "W1 轴套夹紧 vs 留0.5mm微缝斜坡滑行赛；W2-4 镜像对称双轮滑橇底盘与理线"],
      ["一年级上 · 11月", "词语模块初识与多帧动画", "tech-06", "tech-06 会眨眼的表情机器人", "W1-2 纵向词语模块拼接、并行播放音效；W3-4 0.15秒快切帧做三表情电子宠"],
      ["一年级上 · 12月", "电机角度参数与循环结构", "tech-07", "tech-07 巡逻往返机械哨兵", "W1 实测 90°/180°/360°；W2-4 开机回 0° 基准位 + 重复 5 次左右扫描雷达塔"],
      ["一年级上 · 1月", "双轮差速转向与陀螺仪体感", "tech-08", "tech-08 双轮差速车 / tech-09 六轴陀螺仪", "W1-2 运动电机 A+B 跑闭合正方形；W3-4 摇晃唤醒小车与抬头上坡自动提速"],
      ["一年级下 · 2月", "杠杆省力与双齿轮同步爪", "tech-10", "tech-10 杠杆原理与平行连杆机械爪", "W1 杠杆尺 1 翘 3 实验；W2-4 单电机双20齿反向同步螃蟹爪（爪尖套橡胶夹纸杯）"],
      ["一年级下 · 3月", "大小齿轮加速与减速爬坡", "tech-11", "tech-11 大小齿轮啮合爬坡车", "W1-2 36齿带12齿旋风陀螺 vs 12齿带36齿 3倍扭力爬坡；W3-4 双层孔梁夹轴防打齿"],
      ["一年级下 · 4月", "事件等待与如果…那么分支", "tech-12", "tech-12 智能铁路信号道闸", "W1-2 无限循环套如果…那么实时巡检；W3-4 转到绝对 90° 防乱甩智能火车栏杆"],
      ["一年级下 · 5–8月", "毕业旗舰：双轮表情避障车", "tech-13", "tech-13 双轮表情避障与识色智能车", "前向<15cm亮惊讶脸倒车右转绕水瓶 + 朝下1cm识黄带减速/红带停机 + 毕业路演"],
      ["二年级 · 全年", "口字箱体、蜗杆自锁与多外设", "tech-14", "tech-14 开合吊桥 / tech-15 变量广播 / tech-16 港口协同", "口字框夹蜗杆断电自锁吊桥；过车防抖计分；先落护栏后升桥互锁 + 延迟分拣带"],
      ["三年级 C1 · 全年", "自制积木、Python与闭环巡线", "tech-17", "tech-17 自制积木与Python / tech-18 比例巡线竞赛车", "轮周长算厘米封装函数；黑白反射光求中值，调比例系数 Kp 跑通高速 S 弯巡线 & Python 改写"],
    ];
    bodyHtml = `
      <div class="table-wrap" style="margin-top:10px">
        <table>
          <tr><th>学年与月份</th><th>月度核心主题</th><th>周中：线上理论课（点标题直达）</th><th>周末：线下实体搭建与编程实践内容</th></tr>
          ${rows.map(([period, theme, lid, ltitle, prac]) => `<tr>
            <td><b>${esc(period)}</b></td>
            <td>${esc(theme)}</td>
            <td><a href="#/lesson/${esc(lid)}${originQuery}"><b>${esc(ltitle)} ›</b></a></td>
            <td>${esc(prac)}</td>
          </tr>`).join("")}
        </table>
      </div>`;
  } else {
    const stages = [
      ["创想未来", "小班（3–4岁）", "大颗粒蒸汽小火车、拱桥", "乐高大颗粒", "无软件（纯实物）", "上下前后里外对称空间方位，错缝叠高"],
      ["创想未来", "中班（4–5岁）", "伸缩剪刀机械爪、连杆恐龙", "大颗粒简单机械 9656", "CC 实物编程（指令卡/色块）", "螺丝刀/撬棒工具使用、手部肌肉群、顺序与重复启蒙"],
      ["Spike编程", "大班（K）", "游乐园秋千架、迎宾大门", "乐高小颗粒 SPIKE 45345", "图标模块编程（Icon Blocks）", "孔梁与摩擦销/光滑销精细动作、横向图标事件顺序流"],
      ["Spike编程", "一年级（G1A/G1B）★", "双轮表情智能避障小车", "乐高小颗粒 SPIKE 45345", "词语模块编程（Word Blocks）", "三角桁架/轮轴/杠杆/齿轮、循环与条件分支、双轮差速与双传感器"],
      ["Spike编程", "二年级（G2A/G2B）", "港口开合吊桥、自动分拣站", "SPIKE 45345 → Prime 45678", "词语模块编程（进阶）", "口字框梁箱体抗扭、蜗轮自锁、多电机多传感器并发互锁与变量广播"],
      ["高端竞赛", "三年级 C1（G3）", "双轮传感器比例巡线竞赛车", "高端竞赛套装 45678+45681", "自制积木函数 / Python 初识", "差速竞赛底盘、四连杆与齿条、开环vs闭环负反馈与比例 P 巡线"],
      ["高端竞赛", "四年级 C2（G4）", "多电机陀螺仪导航工程车", "高端竞赛套装 45678+45681", "词语模块 / Python 3 主力", "复合齿轮比计算、PTO 动力分流、PID 控制算法、陀螺仪锁航向与梯形加减速"],
      ["高端竞赛", "五六年级 C3（G5–G6）", "赛事实战车 + AI 视觉机器人", "竞赛套装 + AI 视觉模块", "Python 状态机 + 机器学习", "FLL/WRO/白名单赛事路线规划与工程笔记答辩、图像样本训练与闭环识别"],
      ["高端竞赛", "初高中（12–18岁）", "五指仿生灵巧机械手", "工业级材料/3D打印/STM32", "嵌入式 C / C++ 语言", "铝合金/3D打印结构力学、定时器中断串级 PID、视觉/肌电逆运动学与生活科创"],
    ];
    bodyHtml = `
      <div class="table-wrap" style="margin-top:10px">
        <table>
          <tr><th>阶段</th><th>级别</th><th>标志性实例</th><th>硬件配置</th><th>软件与编程</th><th>核心培养指标</th></tr>
          ${stages.map((r) => `<tr>${r.map((cell, idx) => `<td>${idx < 2 ? `<b>${esc(cell)}</b>` : esc(cell)}</td>`).join("")}</tr>`).join("")}
        </table>
      </div>`;
  }

  return `<details class="panel tech-guide-panel" data-tech-guide ${isOpen ? "open" : ""}>
    <summary class="tech-guide-summary">
      <span>🗺️ <b>科技特长培养方案与每周实操指南</b>（创想未来 → Spike编程 → C1/C2/C3高端竞赛 · 理论+搭建双轨表）</span>
      <span class="chip">点此展开 / 收起</span>
    </summary>
    <div style="margin-top:10px">
      <div class="chips-wrap">
        ${tabs.map(([k, label]) => `<button type="button" class="chip-btn ${tab === k ? "on" : ""}" data-tech-gtab="${k}">${esc(label)}</button>`).join("")}
        <a class="chip-btn" href="#/offline">🏃 去任务页提交本周搭建打卡 ›</a>
      </div>
      ${bodyHtml}
    </div>
  </details>`;
}
