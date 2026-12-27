// 一年级绘本式可视化交互教具、凑十法星星口袋、四季同一棵树、英语开口跟读卡、航线图、勋章与六维雷达
// 核心修复：
// 1. renderLessonVisual 只依据「当前卡本身」的算式和语义渲染教具，绝不把课程标题混入匹配或无故回退到固定 8+5；
// 2. pro-01 凑十法全课逐卡对齐：第 1 卡十格星星配对（8 和 2 等好朋友），第 2 卡 8+5 拆成 8+2+3 动态落位，第 3 卡 9+4 拆成 9+1+3，第 4 卡自由切换算式试拆；
// 3. 科学 gen-01 提供「同一棵树的四季变化」可交互绘本观察台；
// 4. 英语启蒙真实课程页内嵌单句示范 + 分短语慢听 + 开口跟读回放卡（麦克风拒绝时自动切换听读自评）。

import { playPianoNote, playDrumBeat, playSfx } from "./sfx.js?v=20261227sw1";
import { speak } from "./speech.js?v=20261227sw1";
import { mountInlineFollowRead } from "./sound_check.js?v=20261227sw1";
import { renderShuowenLessonVisual } from "./shuowen.js?v=20261227sw1";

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

// ---------- 6B. 英语 Unit 8 四季穿衣小衣橱互动台（Put on your coat & 20 词点读换装） ----------
export function clothesWardrobeWidget(sceneIdx = 0) {
  const scenes = [
    {
      key: "snow",
      tab: "❄️ 下雪 Cold",
      say: "Look, Mum! Oh, it's cold. Put on your coat and scarf!",
      bg: "#eaf4fb",
      winBg: "#cfe6f7",
      coatFill: "#f28da8",
      scarfFill: "#3b8beb",
      hatFill: "#ffca57",
      pantsFill: "#365f91",
      shoeFill: "#8c5332",
      caption: "Oh, it's cold! 下雪啦：穿上厚外套 coat、毛衣 sweater、围巾 scarf、有沿帽 hat 和雪地靴 boots！",
      words: [
        ["a coat", "外套/上衣"],
        ["a scarf", "围巾"],
        ["sweater", "毛衣"],
        ["boots", "靴子"],
        ["hat", "有沿帽子"],
      ],
    },
    {
      key: "rain",
      tab: "🌧️ 下雨 Rainy",
      say: "It's raining! Put on your raincoat, jeans and boots.",
      bg: "#edf6f3",
      winBg: "#cde4e1",
      coatFill: "#ffd54f",
      scarfFill: "",
      hatFill: "#46a6df",
      pantsFill: "#2f649e",
      shoeFill: "#e05a47",
      caption: "It's raining! 下雨出门穿黄雨衣 raincoat、牛仔裤 jeans、袜子 socks、红雨靴 boots 和便帽 cap！",
      words: [
        ["raincoat", "雨衣"],
        ["jeans", "牛仔裤"],
        ["socks", "袜子"],
        ["cap", "便帽"],
        ["pants", "长裤"],
      ],
    },
    {
      key: "sun",
      tab: "☀️ 晴热 Hot",
      say: "It's sunny and hot! Put on your T-shirt, shorts and sandals.",
      bg: "#fff9e8",
      winBg: "#ffe9a8",
      coatFill: "#63c795",
      scarfFill: "",
      hatFill: "",
      pantsFill: "#f5a45d",
      shoeFill: "#42a8c7",
      caption: "It's sunny! 夏天穿短袖 T-shirt、短裤 shorts、短裙 skirt、连衣裙 dress 和凉鞋 sandals！",
      words: [
        ["T-shirt", "T恤衫"],
        ["shorts", "短裤"],
        ["skirt", "短裙子"],
        ["dress", "连衣裙"],
        ["sandals", "凉鞋"],
      ],
    },
    {
      key: "cozy",
      tab: "🏠 春秋与居家",
      say: "Put on your jacket and sneakers! At home, put on your slippers.",
      bg: "#f7f3ea",
      winBg: "#dfefe2",
      coatFill: "#7c8ce8",
      scarfFill: "",
      hatFill: "",
      pantsFill: "#4d7068",
      shoeFill: "#2b9082",
      caption: "春秋出门穿夹克 jacket、衬衫 shirt、运动网球鞋 sneakers；回家脱外套换拖鞋 slippers！",
      words: [
        ["jacket", "夹克衫"],
        ["shirt", "衬衫"],
        ["shoes", "鞋子"],
        ["sneakers", "网球鞋"],
        ["slippers", "拖鞋"],
      ],
    },
  ];
  const cur = scenes[sceneIdx] || scenes[0];
  const weatherArt = cur.key === "snow"
    ? `<circle cx="48" cy="34" r="3" fill="#fff"/><circle cx="78" cy="24" r="2.6" fill="#fff"/><circle cx="96" cy="48" r="3.2" fill="#fff"/><circle cx="58" cy="60" r="2.4" fill="#fff"/><path d="M30,78 Q68,70 110,78 L110,86 L30,86 Z" fill="#fff"/>`
    : cur.key === "rain"
    ? `<line x1="46" y1="22" x2="40" y2="38" stroke="#4a90c2" stroke-width="2.2" stroke-linecap="round"/><line x1="72" y1="20" x2="66" y2="36" stroke="#4a90c2" stroke-width="2.2" stroke-linecap="round"/><line x1="96" y1="26" x2="90" y2="42" stroke="#4a90c2" stroke-width="2.2" stroke-linecap="round"/><line x1="58" y1="48" x2="52" y2="64" stroke="#4a90c2" stroke-width="2.2" stroke-linecap="round"/>`
    : `<circle cx="72" cy="38" r="15" fill="#ffb838"/>`;

  return `<div class="vis-box" data-clothes-box data-scene="${sceneIdx}">
    <div class="row spread" style="margin-bottom:4px;gap:6px">
      <span class="vis-tag">Unit 8 互动衣橱 · 点天气换装，点单词卡听发音</span>
      <div class="row" style="gap:4px">
        <a class="chip-btn" href="#/english-quest/battle?cat=clothes">⚔️ 20词对战</a>
        <a class="chip-btn" href="#/english-quest/talk?world=home&scene=snowcoat">🎭 穿衣对话</a>
        <a class="chip-btn" href="#/english-quest/phrases?pack=dressing">💬 短语闯关</a>
      </div>
    </div>
    <svg viewBox="0 0 320 126" class="vis-svg" style="max-width:340px">
      <rect x="6" y="4" width="308" height="118" rx="16" fill="${cur.bg}" stroke="#cfe0d8"/>
      <rect x="26" y="16" width="88" height="72" rx="8" fill="${cur.winBg}" stroke="#89a8b2" stroke-width="3"/>
      ${weatherArt}
      <line x1="70" y1="16" x2="70" y2="88" stroke="#89a8b2" stroke-width="2.4"/>
      <line x1="26" y1="52" x2="114" y2="52" stroke="#89a8b2" stroke-width="2.4"/>
      <g transform="translate(208,64)">
        ${cur.hatFill ? `<ellipse cx="0" cy="-38" rx="24" ry="7" fill="${cur.hatFill}" stroke="#225059" stroke-width="2"/><path d="M-16,-38 Q0,-56 16,-38 Z" fill="${cur.hatFill}" stroke="#225059" stroke-width="2"/>` : ""}
        <rect x="-20" y="-34" width="40" height="30" rx="14" fill="#fffef5" stroke="#225059" stroke-width="2.2"/>
        <rect x="-14" y="-28" width="28" height="18" rx="8" fill="#174653"/>
        <path d="M-8,-19 Q-5,-23 -2,-19 M2,-19 Q5,-23 8,-19" stroke="#aff9e7" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        <path d="M-24,-2 L24,-2 L28,26 L14,26 L12,10 L10,30 L-10,30 L-12,10 L-14,26 L-28,26 Z" fill="${cur.coatFill}" stroke="#225059" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="0" y1="0" x2="0" y2="28" stroke="#225059" stroke-width="1.6"/>
        ${cur.scarfFill ? `<rect x="-18" y="-5" width="36" height="9" rx="4.5" fill="${cur.scarfFill}" stroke="#225059" stroke-width="1.8"/><path d="M8,3 L14,20 L5,20 L3,4 Z" fill="${cur.scarfFill}" stroke="#225059" stroke-width="1.8"/>` : ""}
        <rect x="-12" y="30" width="10" height="16" rx="3" fill="${cur.pantsFill}" stroke="#225059" stroke-width="1.8"/>
        <rect x="2" y="30" width="10" height="16" rx="3" fill="${cur.pantsFill}" stroke="#225059" stroke-width="1.8"/>
        <rect x="-15" y="45" width="13" height="8" rx="4" fill="${cur.shoeFill}" stroke="#225059" stroke-width="1.8"/>
        <rect x="2" y="45" width="13" height="8" rx="4" fill="${cur.shoeFill}" stroke="#225059" stroke-width="1.8"/>
      </g>
    </svg>
    <div class="chips-wrap" style="justify-content:center;margin-top:4px">
      ${cur.words.map(([en, zh]) => `<button type="button" class="chip-btn" data-say-inline="${esc(en)}">🔊 <b>${esc(en)}</b> ${esc(zh)}</button>`).join("")}
    </div>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${scenes.map((sc, idx) => `<button type="button" class="chip-btn ${idx === sceneIdx ? "on" : ""}" data-pick-clothes="${idx}" data-clothes-say="${esc(sc.say)}">${sc.tab}</button>`).join("")}
    </div>
  </div>`;
}

// ---------- 7B. 社会交际·生活力：儿童财商三罐分配沙盘、取舍防坑天平与情商逆商转换台 ----------
function fqThreeJarsWidget(planIdx = 0) {
  const plans = [
    {
      tab: "⚖️ 经典 5-4-1 均衡法",
      save: 5,
      spend: 4,
      share: 1,
      weeksFor30: 6,
      caption: "每周 10 元零花钱：先存 5 元进储蓄罐（6 周攒够 30 元科普书），4 元日常消费不超支，1 元留作爱心分享！",
      say: "经典五四一分配法：每周存五元进储蓄罐，四元放消费罐，一元放分享罐，六周就能攒够三十元心愿绘本！",
    },
    {
      tab: "🚀 心愿冲刺 6-3-1 法",
      save: 6,
      spend: 3,
      share: 1,
      weeksFor30: 5,
      caption: "想更快实现大心愿：每周主动存 6 元、日常零花节制为 3 元、爱心 1 元，只要 5 周就能提前抱回心愿好书！",
      say: "心愿冲刺法：每周多存一元进储蓄罐，只要五周就能提前抱回三十元的心愿绘本啦！",
    },
    {
      tab: "❤️ 节日爱心 4-4-2 法",
      save: 4,
      spend: 4,
      share: 2,
      weeksFor30: 8,
      caption: "家人生日或校园义卖月：每周留 2 元进分享罐，5 周就能攒 10 元亲手准备生日贺卡或捐助班级图书角！",
      say: "节日爱心法：每周留两元放进分享罐，给家人准备生日惊喜或捐助爱心图书角，快乐翻倍！",
    },
  ];
  const cur = plans[planIdx] || plans[0];
  const jars = [
    { name: "🐷 储蓄罐", sub: "长远梦想", amt: cur.save, color: "#f5b942", bg: "#fff8e1", x: 24 },
    { name: "🛒 消费罐", sub: "日常需要", amt: cur.spend, color: "#4ab39a", bg: "#eefaf5", x: 124 },
    { name: "🎁 分享罐", sub: "爱心礼物", amt: cur.share, color: "#e87a64", bg: "#fff2ee", x: 224 },
  ];
  const jarsSvg = jars.map((j) => {
    const coins = Array.from({ length: j.amt }, (_, idx) => {
      const cy = 92 - idx * 9;
      return `<ellipse cx="${j.x + 36}" cy="${cy}" rx="20" ry="4.2" fill="${j.color}" stroke="#8a5a10" stroke-width="1.2"/>`;
    }).join("");
    return `<g>
      <rect x="${j.x + 12}" y="18" width="48" height="8" rx="4" fill="#8eb5aa"/>
      <rect x="${j.x + 6}" y="26" width="60" height="76" rx="12" fill="${j.bg}" stroke="#6c9a8f" stroke-width="2.2"/>
      ${coins}
      <text x="${j.x + 36}" y="44" text-anchor="middle" fill="#173e45" font-size="13" font-weight="800">${j.amt} 元</text>
      <text x="${j.x + 36}" y="117" text-anchor="middle" fill="#173e45" font-size="11.5" font-weight="800">${j.name}</text>
      <text x="${j.x + 36}" y="130" text-anchor="middle" fill="#5b7870" font-size="10">${j.sub}</text>
    </g>`;
  }).join("");

  return `<div class="vis-box" data-fq-jars data-plan="${planIdx}">
    <div class="row spread" style="margin-bottom:4px;gap:6px">
      <span class="vis-tag">儿童财商三罐沙盘 · 每周 10 元零花钱模拟（30 元心愿需 ${cur.weeksFor30} 周）</span>
      <a class="chip-btn" href="#/offline">🐷 去任务页打卡家庭三罐实操 ›</a>
    </div>
    <svg viewBox="0 0 320 138" class="vis-svg" style="max-width:348px">
      ${jarsSvg}
    </svg>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${plans.map((p, idx) => `<button type="button" class="chip-btn ${idx === planIdx ? "on" : ""}" data-fq-plan="${idx}" data-fq-say="${esc(p.say)}">${p.tab}</button>`).join("")}
    </div>
  </div>`;
}

function fqDecisionScaleWidget(caseIdx = 0) {
  const cases = [
    {
      tab: "💼 钱从哪来",
      leftTitle: "辛勤劳动创造价值",
      leftSub: "爸妈工作 → 银行存款",
      rightTitle: "扫码不是免费魔术",
      rightSub: "每滴一下都扣真钱",
      badge: "3–5岁价值启蒙",
      caption: "古人用贝壳铜钱交换，今天手机扫码扣的是爸妈劳动赚来的银行存款，要懂得珍惜与感恩！",
      say: "手机扫码不是免费变魔术，扣掉的是爸爸妈妈辛勤工作存进银行卡里的真钱。",
    },
    {
      tab: "⚖️ 需要 vs 想要",
      leftTitle: "★ 需要（优先保）",
      leftSub: "上学水壶 · 田字格本",
      rightTitle: "⏳ 想要（冷静单）",
      rightSub: "第5个玩偶 · 发光贴纸",
      badge: "6–7岁取舍启蒙",
      caption: "有限零花钱先买生活学习必不可少的【需要】；一时心动的【想要】先放进“睡一觉心愿单”等一晚！",
      say: "先保生活学习必需的需要，把一时冲动的想要放进睡一觉心愿单！",
    },
    {
      tab: "🛒 超市算性价比",
      leftTitle: "✓ 算单价 · 看日期",
      leftSub: "3盒9元(均3元)喝得完",
      rightTitle: "✗ 盲目凑单反浪费",
      rightSub: "为减15元多买80元闲置",
      badge: "7–9岁精明消费",
      caption: "看保质期、算单价比性价比、付钱验算找零；用得上吃得完才叫划算，绝不为凑满减乱买闲置品！",
      say: "货比三家先算单价和保质期，绝不为了凑满减买一堆用不着的东西！",
    },
    {
      tab: "🛡️ 防盲盒与防诈骗",
      leftTitle: "✓ 投资阅读与技能",
      leftSub: "好书·实验包·爱心公益",
      rightTitle: "🚨 赌隐藏款 & 网诈码",
      rightSub: "索要付款码100%是骗子",
      badge: "10–12岁风险格局",
      caption: "不赌低概率隐藏盲盒、不攀比名牌；凡是弹窗“免费领皮肤要家长付款码/验证码”100%是诈骗！",
      say: "不赌隐藏款盲盒，凡是网上免费送礼索要家长付款码和验证码的，百分百是骗子！",
    },
  ];
  const cur = cases[caseIdx] || cases[0];
  return `<div class="vis-box" data-fq-scale data-case="${caseIdx}">
    <div class="row spread" style="margin-bottom:4px">
      <span class="vis-tag">儿童财商决策天平 · ${esc(cur.badge)}</span>
      <button type="button" class="chip-btn" data-say-inline="${esc(cur.say)}">🔊 听小云口诀</button>
    </div>
    <svg viewBox="0 0 330 116" class="vis-svg" style="max-width:356px">
      <rect x="10" y="14" width="142" height="68" rx="12" fill="#eefaf3" stroke="#2d8f66" stroke-width="2.2"/>
      <text x="81" y="40" text-anchor="middle" fill="#165a3e" font-size="12.5" font-weight="800">${esc(cur.leftTitle)}</text>
      <text x="81" y="62" text-anchor="middle" fill="#3c6e59" font-size="11">${esc(cur.leftSub)}</text>
      <polygon points="165,86 153,108 177,108" fill="#d48a17"/>
      <line x1="82" y1="88" x2="248" y2="88" stroke="#173e45" stroke-width="3" stroke-linecap="round"/>
      <rect x="178" y="18" width="142" height="64" rx="12" fill="#fff4ef" stroke="#d97b66" stroke-width="2"/>
      <text x="249" y="42" text-anchor="middle" fill="#8f3826" font-size="12.2" font-weight="800">${esc(cur.rightTitle)}</text>
      <text x="249" y="62" text-anchor="middle" fill="#8a564a" font-size="10.8">${esc(cur.rightSub)}</text>
    </svg>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${cases.map((c, idx) => `<button type="button" class="chip-btn ${idx === caseIdx ? "on" : ""}" data-fq-case="${idx}" data-fq-say="${esc(c.say)}">${c.tab}</button>`).join("")}
    </div>
  </div>`;
}

function eqAqSwitchWidget(mode = "eq", idx = 0) {
  const eqItems = [
    {
      tab: "🕯️ 红区降温呼吸",
      left: "信号：脸烫拳紧快发火",
      right: "魔法：闻花吸4秒·吹烛呼4秒",
      color: "#e0624b",
      caption: "察觉拳头攥紧、小脸发烫时先喊停！做 3 次“闻花吸气四秒、吹蜡烛呼气四秒”，先把火山降回绿区。",
      say: "闻花吸气四秒，吹蜡烛呼气四秒，心静下来再用我句式好好说！",
    },
    {
      tab: "📣 魔法“我句式”",
      left: "不说：你真讨厌都是你害的",
      right: "改说：我感到…因为…我希望…",
      color: "#2b8a78",
      caption: "不贴标签不骂人，用三步公式温和坚定说清感受和请求，对方最愿意配合解决！",
      say: "我感到有点着急，因为积木被碰倒了，我希望我们一起拼回来好吗？",
    },
    {
      tab: "👟 换双鞋同理心",
      left: "观察：眉头紧·低头抠手指",
      right: "温暖：换作是我也会难过，陪陪你",
      color: "#d48a17",
      caption: "站在伙伴的鞋子里想一想，不嘲笑窘迫、不说风凉话，递张纸巾陪一陪就是小太阳；遇到越界要求坚定说不！",
      say: "换双鞋子想一想，好朋友没考好一定很难受，我温和陪陪他吧！",
    },
  ];
  const aqItems = [
    {
      tab: "🧠 加上“暂时还没”",
      left: "泄气话：我太笨了学不会",
      right: "成长脑：我暂时还没练熟！",
      color: "#6c5ce7",
      caption: "大脑像肌肉越练越强！给“我不会”加上“暂时还没”，每次纠错都在帮大脑长出粗壮的新神经连线。",
      say: "不说我太笨学不会，改说我暂时还没练熟，每次练习大脑都在长出新连线！",
    },
    {
      tab: "🏆 输赢大将风度",
      left: "冲动：输棋掀桌哭闹悔棋",
      right: "风度：击掌祝贺 + 找1个改进点",
      color: "#e06236",
      caption: "任何比赛都有输赢！赢了不嘲笑，输了大方击掌祝贺对手，再找一招下次改进点，人人都爱和你切磋。",
      say: "胜不骄败不馁，大方祝贺对手，找出一个下次能改进的小动作！",
    },
    {
      tab: "🪜 切台阶与三问复盘",
      left: "卡壳：题太难一秒喊妈代做",
      right: "破局：切3小步·试5分·带卡点问",
      color: "#1f8f5a",
      caption: "大怪兽切成三小步，先自试 5 分钟再带具体卡点请教提示；失误对事不对人，三问复盘变升级燃料！",
      say: "大怪兽切成三小步，自己先试五分钟，再带着具体卡点去请教！",
    },
  ];
  const list = mode === "aq" ? aqItems : eqItems;
  const cur = list[idx] || list[0];
  const titleTag = mode === "aq" ? "逆商成长脑转换器 · 点按钮翻转挫败想法" : "情商雷达与沟通练习台 · 点按钮演练高情商表达";

  return `<div class="vis-box" data-eqaq-box data-mode="${mode}" data-idx="${idx}">
    <div class="row spread" style="margin-bottom:4px">
      <span class="vis-tag">${titleTag}</span>
      <button type="button" class="chip-btn" data-say-inline="${esc(cur.say)}">🔊 示范朗读</button>
    </div>
    <svg viewBox="0 0 336 96" class="vis-svg" style="max-width:360px">
      <rect x="6" y="14" width="142" height="68" rx="12" fill="#f5f3ee" stroke="#b6b0a2" stroke-width="1.8"/>
      <text x="77" y="52" text-anchor="middle" fill="#686358" font-size="11.2" font-weight="700">${esc(cur.left)}</text>
      <path d="M153,48 L173,48 M167,41 L175,48 L167,55" stroke="${cur.color}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="180" y="10" width="150" height="76" rx="13" fill="#fffdf5" stroke="${cur.color}" stroke-width="2.4"/>
      <text x="255" y="52" text-anchor="middle" fill="#173e45" font-size="11.6" font-weight="800">${esc(cur.right)}</text>
    </svg>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${list.map((it, i) => `<button type="button" class="chip-btn ${i === idx ? "on" : ""}" data-eqaq-idx="${i}" data-eqaq-say="${esc(it.say)}">${it.tab}</button>`).join("")}
    </div>
  </div>`;
}

// ---------- 7C. 奔赴热爱·篮球特长：双变向·后退运球·侧拉回正过人投篮半场战术沙盘（支持正反向镜像） ----------
function hoopsComboCourtWidget(stepIdx = 0, mirror = false) {
  const mx = (x) => (mirror ? 340 - x : x);
  const steps = mirror
    ? [
        {
          short: "① 双变向",
          px: 170, py: 146, dx: 170, dy: 84, bx: 182, by: 144,
          caption: "【反方向 1/6】屈膝降重心，体前双变向“啪—啪”两下膝下快切晃动启动！",
          say: "第一拍：屈膝压低重心，体前双变向啪啪两下快速晃动启动！",
        },
        {
          short: "② 推进运球",
          px: 170, py: 112, dx: 170, dy: 84, bx: 184, by: 110,
          caption: "【反方向 2/6】左手架起护球小盾牌，抬头看防守，稳健向前推进运球！",
          say: "第二拍：架起护球手，眼睛抬头观察防守，稳健向前推进运球！",
        },
        {
          short: "③ 右手后退",
          px: 148, py: 134, dx: 168, dy: 92, bx: 136, by: 136,
          caption: "【反方向 3/6】遇封堵不抱球！换右手稳定连续拍球、左肩护球小碎步往后退拉开空间！",
          say: "反方向第三拍：换右手稳定拍球小碎步往后退，左右手均衡不偏科！",
        },
        {
          short: "④ 右侧侧拉",
          px: 106, py: 114, dx: 134, dy: 86, bx: 94, by: 114,
          caption: "【反方向 4/6】面对防守向右侧大幅横向侧拉，把防守人重心彻底骗向右边！",
          say: "反方向第四拍：面对防守向右侧横向侧拉，把防守重心吸引到右边！",
        },
        {
          short: "⑤ 回正过人",
          px: 206, py: 72, dx: 134, dy: 86, bx: 218, by: 70,
          caption: "【反方向 5/6】趁防守右移瞬间迅速回正体前变向，加速切入左侧空当一步过掉防守！",
          say: "反方向第五拍：迅速回正变向切入左侧空当过人，稳稳投篮得分！",
        },
        {
          short: "⑥ 投篮命中",
          px: 192, py: 44, dx: 138, dy: 84, bx: 170, by: 22, shot: true,
          caption: "【反方向 6/6】杀到篮下收球抬头瞄准篮板小方框，手腕柔和拨球空心/打板入筐！左右开弓达成！",
          say: "第六拍：靠近篮筐收球瞄准篮板小方框稳稳投篮命中！正反两个方向全部打通！",
        },
      ]
    : [
        {
          short: "① 双变向",
          px: 170, py: 146, dx: 170, dy: 84, bx: 158, by: 144,
          caption: "【正方向 1/6】屈膝降重心，体前双变向“啪—啪”两下膝下快切晃动启动！",
          say: "第一拍：屈膝压低重心，体前双变向啪啪两下快速晃动启动！",
        },
        {
          short: "② 推进运球",
          px: 170, py: 112, dx: 170, dy: 84, bx: 156, by: 110,
          caption: "【正方向 2/6】右手架起护球小盾牌，抬头看防守，稳健向前推进运球！",
          say: "第二拍：架起护球手，眼睛抬头观察防守，稳健向前推进运球！",
        },
        {
          short: "③ 左手后退",
          px: 148, py: 134, dx: 168, dy: 92, bx: 136, by: 136,
          caption: "【正方向 3/6】遇防守逼近不抱死球！用左手稳定拍球、右肩微侧小碎步往后退拉开空间！",
          say: "第三拍：遇防守贴近不抱死球，用左手稳定拍球小碎步往后退，拉开突破空间！",
        },
        {
          short: "④ 左侧侧拉",
          px: 106, py: 114, dx: 134, dy: 86, bx: 94, by: 114,
          caption: "【正方向 4/6】面对防守向左侧横向侧拉一步，用肩膀和脚步把防守重心骗向左边！",
          say: "第四拍：面对防守向左侧横向侧拉一步，把防守人的重心彻底吸引到左边！",
        },
        {
          short: "⑤ 回正过人",
          px: 206, py: 72, dx: 134, dy: 86, bx: 218, by: 70,
          caption: "【正方向 5/6】趁防守左移瞬间迅速回正体前变向，压低肩膀加速切入右侧空当甩开防守！",
          say: "第五拍：趁防守左移瞬间迅速回正体前变向，加速切入空当甩开防守！",
        },
        {
          short: "⑥ 投篮&反向",
          px: 192, py: 44, dx: 138, dy: 84, bx: 170, by: 22, shot: true,
          caption: "【正方向 6/6】收球瞄准篮板小方框稳稳投篮得分！点下方「🔄 切换反方向再来一次」练镜像连招！",
          say: "第六拍：靠近篮筐收球瞄准篮板小方框稳稳投篮命中！接着点反方向镜像再来一次！",
        },
      ];

  const cur = steps[stepIdx] || steps[0];
  const px = mx(cur.px), py = cur.py;
  const dx = mx(cur.dx), dy = cur.dy;
  const bx = mx(cur.bx), by = cur.by;
  const trailPts = [
    [mx(170), 146],
    [mx(170), 112],
    [mx(148), 134],
    [mx(106), 114],
    [mx(206), 72],
    [mx(192), 44],
  ].slice(0, stepIdx + 1).map(([x, y]) => `${x},${y}`).join(" ");

  return `<div class="vis-box" data-hoops-court data-step="${stepIdx}" data-mirror="${mirror ? "1" : "0"}">
    <div class="row spread" style="margin-bottom:4px;gap:6px">
      <span class="vis-tag">🏀 今日连招战术板 · ${mirror ? "反方向镜像（右手后退·右侧拉）" : "正方向（左手后退·左侧拉）"}</span>
      <div class="row" style="gap:6px">
        <button type="button" class="chip-btn" data-hoops-mirror>${mirror ? "🔄 切回正方向（左手后退）" : "🔄 反方向再来一次（右手后退）"}</button>
        <button type="button" class="chip-btn on" data-hoops-next>▶ 下一拍（${stepIdx + 1}/6）</button>
      </div>
    </div>
    <svg viewBox="0 0 340 166" class="vis-svg" style="max-width:368px">
      <rect x="6" y="4" width="328" height="158" rx="14" fill="#fdf3e1" stroke="#d9a66c" stroke-width="2"/>
      <rect x="126" y="6" width="88" height="68" fill="#fbe4c2" stroke="#d48a3b" stroke-width="1.6"/>
      <path d="M36,6 L36,48 A136,116 0 0,0 304,48 L304,6" fill="none" stroke="#d48a3b" stroke-width="1.8"/>
      <circle cx="170" cy="74" r="24" fill="none" stroke="#d48a3b" stroke-width="1.4" stroke-dasharray="4 3"/>
      <line x1="150" y1="12" x2="190" y2="12" stroke="#173e45" stroke-width="3" stroke-linecap="round"/>
      <rect x="163" y="8" width="14" height="6" fill="none" stroke="#e05a47" stroke-width="1.5"/>
      <circle cx="170" cy="21" r="7.5" fill="none" stroke="#e05a47" stroke-width="2.4"/>
      ${stepIdx > 0 ? `<polyline points="${trailPts}" fill="none" stroke="#1f8f5a" stroke-width="2.6" stroke-dasharray="5 3" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
      ${cur.shot ? `<path d="M${px},${py - 6} Q${(px + 170) / 2},10 170,21" fill="none" stroke="#e06236" stroke-width="2.6" stroke-dasharray="3 3"/>` : ""}
      ${stepIdx === 0 ? `<path d="M154,148 L186,142 L156,136" fill="none" stroke="#e06236" stroke-width="2.4" stroke-linecap="round"/>` : ""}
      <g transform="translate(${dx},${dy})">
        <circle cx="0" cy="0" r="11" fill="#6b7c85" stroke="#fff" stroke-width="2"/>
        <text x="0" y="4" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="800">防</text>
      </g>
      <g transform="translate(${px},${py})">
        <circle cx="0" cy="0" r="12" fill="#2374c7" stroke="#fff" stroke-width="2.2"/>
        <text x="0" y="4" text-anchor="middle" fill="#fff" font-size="10" font-weight="800">我</text>
      </g>
      <circle cx="${bx}" cy="${by}" r="6.5" fill="#e06236" stroke="#7a2e12" stroke-width="1.5"/>
    </svg>
    <div class="vis-caption">${esc(cur.caption)}</div>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${steps.map((st, idx) => `<button type="button" class="chip-btn ${idx === stepIdx ? "on" : ""}" data-hoops-step="${idx}" data-hoops-say="${esc(st.say)}">${st.short}</button>`).join("")}
    </div>
  </div>`;
}

// ---------- 自动匹配课程「学」精讲页可视化教具（严格按当前卡语义匹配，绝不张冠李戴；全通识非英语课同步挂载随阶 CLIL 双语角） ----------
export function renderLessonVisual(lesson, cardIndex = 0) {
  const core = _renderCoreLessonVisual(lesson, cardIndex);
  if (lesson && lesson.sector === "literacy" && lesson.subject !== "英语启蒙") {
    return `${core}${clilBilingualCapsuleWidget(lesson)}`;
  }
  return core;
}

function _renderCoreLessonVisual(lesson, cardIndex = 0) {
  const c = lesson.learn[cardIndex] || {};
  const cardOnlyText = `${c.title || ""} ${c.text || ""}`;
  const fullContextText = `${lesson.title || ""} ${cardOnlyText}`;
  const sub = lesson.subject || "";

  if (sub === "音乐") return rainbowPianoWidget();

  // 奔赴热爱·篮球特长：今日实战连招 hoops-01 半场动态战术板
  if (lesson.id === "hoops-01") {
    const stepByCard = [0, 2, 4, 3];
    return hoopsComboCourtWidget(stepByCard[cardIndex] ?? 0, cardIndex === 3);
  }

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

  // 社会交际·生活力：儿童财商三罐沙盘/取舍天平 + 情商雷达与逆商成长脑转换台
  if (lesson.sector === "social") {
    if (lesson.group === "儿童财商") {
      if (["soc-fq-04", "soc-fq-06", "soc-fq-07"].includes(lesson.id)) {
        return fqThreeJarsWidget(cardIndex % 3);
      }
      const scaleMap = { "soc-fq-01": 0, "soc-fq-02": 1, "soc-fq-03": 1, "soc-fq-05": 2, "soc-fq-08": 3 };
      return fqDecisionScaleWidget(scaleMap[lesson.id] ?? (cardIndex % 4));
    }
    if (lesson.group === "情商管理") {
      const eqIdx = lesson.id === "soc-eq-01" ? 0 : lesson.id === "soc-eq-02" ? 1 : 2;
      return eqAqSwitchWidget("eq", eqIdx);
    }
    if (lesson.group === "逆商抗挫") {
      const aqIdx = lesson.id === "soc-aq-01" ? 0 : lesson.id === "soc-aq-02" ? 1 : 2;
      return eqAqSwitchWidget("aq", aqIdx);
    }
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
    if (lesson.id && lesson.id.startsWith("cn-sw-")) {
      return renderShuowenLessonVisual(lesson, cardIndex);
    }
    if (lesson.id === "pro-03" || lesson.id === "pro-19" || /声母|韵母|四声|声调|拼音/.test(fullContextText)) {
      return pinyinTonesWidget();
    }
    return tianzigeWidget(extractChineseChars(c.title || lesson.title, c.text || ""));
  }

  // 英语启蒙：按六阶科学习得主逻辑自动挂载专属互动台（第2阶四线三格字母形音台、第3阶自然拼读三段滑块台、第4阶可视化音标口型清浊台、第5阶译林五拍点读台）+ 开口录音跟读卡
  if (sub === "英语启蒙") {
    const quotes = [...String(c.text || "").matchAll(/[“"]([^”"A-Za-z]*[A-Za-z][^”"]*)[”"]/g)].map((m) => m[1].trim());
    const primaryTarget = (c.speak && /[A-Za-z]/.test(c.speak)) ? c.speak : (quotes[0] || "");
    const followHtml = primaryTarget
      ? `<div data-inline-follow-box
          data-fr-target="${esc(primaryTarget)}"
          data-fr-quotes="${esc(JSON.stringify(quotes.slice(0, 5)))}"></div>`
      : "";
    const slaLabHtml = ALPHABET_LAB_DATA[lesson.id]
      ? alphabetFourLineWidget(lesson)
      : PHONICS_LAB_DATA[lesson.id]
        ? phonicsBlenderWidget(lesson)
        : IPA_LAB_DATA[lesson.id]
          ? ipaCalibrationLabWidget(lesson)
          : "";
    const yilinStageHtml = YILIN_UNIT_META[lesson.id]
      ? yilinRhythmStageWidget(lesson, cardIndex, primaryTarget)
      : "";
    if (lesson.id === "pro-31") {
      const defaultScene = [0, 1, 2, 3, 0][cardIndex] ?? 0;
      return `${yilinStageHtml}${clothesWardrobeWidget(defaultScene)}${followHtml}`;
    }
    if (slaLabHtml || yilinStageHtml || followHtml) {
      return `${slaLabHtml}${yilinStageHtml}${followHtml}`;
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

  // 3B. 英语 Unit 8 四季穿衣小衣橱换装交互
  const clothesBox = root.querySelector("[data-clothes-box]");
  if (clothesBox) {
    clothesBox.querySelectorAll("[data-pick-clothes]").forEach((btn) => {
      btn.onclick = () => {
        const sIdx = +btn.dataset.pickClothes;
        const sayText = btn.dataset.clothesSay || "";
        clothesBox.outerHTML = clothesWardrobeWidget(sIdx);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
  }

  // 3C. 社会交际·生活力：儿童财商三罐沙盘、决策天平与情商逆商转换台交互
  const jarsBox = root.querySelector("[data-fq-jars]");
  if (jarsBox) {
    jarsBox.querySelectorAll("[data-fq-plan]").forEach((btn) => {
      btn.onclick = () => {
        const pIdx = +btn.dataset.fqPlan;
        const sayText = btn.dataset.fqSay || "";
        jarsBox.outerHTML = fqThreeJarsWidget(pIdx);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
  }

  const scaleBox = root.querySelector("[data-fq-scale]");
  if (scaleBox) {
    scaleBox.querySelectorAll("[data-fq-case]").forEach((btn) => {
      btn.onclick = () => {
        const cIdx = +btn.dataset.fqCase;
        const sayText = btn.dataset.fqSay || "";
        scaleBox.outerHTML = fqDecisionScaleWidget(cIdx);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
  }

  const eqaqBox = root.querySelector("[data-eqaq-box]");
  if (eqaqBox) {
    const mode = eqaqBox.dataset.mode || "eq";
    eqaqBox.querySelectorAll("[data-eqaq-idx]").forEach((btn) => {
      btn.onclick = () => {
        const nIdx = +btn.dataset.eqaqIdx;
        const sayText = btn.dataset.eqaqSay || "";
        eqaqBox.outerHTML = eqAqSwitchWidget(mode, nIdx);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
  }

  // 3D. 奔赴热爱·篮球特长：半场六拍连招与正反向镜像切换交互
  const hoopsBox = root.querySelector("[data-hoops-court]");
  if (hoopsBox) {
    const curStep = +hoopsBox.dataset.step || 0;
    const isMirror = hoopsBox.dataset.mirror === "1";
    hoopsBox.querySelectorAll("[data-hoops-step]").forEach((btn) => {
      btn.onclick = () => {
        const nextIdx = +btn.dataset.hoopsStep;
        const sayText = btn.dataset.hoopsSay || "";
        hoopsBox.outerHTML = hoopsComboCourtWidget(nextIdx, isMirror);
        bindVisualInteractions(root);
        void playSfx("ok");
        if (sayText) speak(sayText);
      };
    });
    const nextBtn = hoopsBox.querySelector("[data-hoops-next]");
    if (nextBtn) {
      nextBtn.onclick = () => {
        const nextIdx = (curStep + 1) % 6;
        hoopsBox.outerHTML = hoopsComboCourtWidget(nextIdx, isMirror);
        bindVisualInteractions(root);
        void playSfx("ok");
        const activeBtn = root.querySelector(`[data-hoops-step="${nextIdx}"]`);
        if (activeBtn && activeBtn.dataset.hoopsSay) speak(activeBtn.dataset.hoopsSay);
      };
    }
    const mirrorBtn = hoopsBox.querySelector("[data-hoops-mirror]");
    if (mirrorBtn) {
      mirrorBtn.onclick = () => {
        const nextMirror = !isMirror;
        hoopsBox.outerHTML = hoopsComboCourtWidget(0, nextMirror);
        bindVisualInteractions(root);
        void playSfx("ok");
        speak(nextMirror
          ? "切换到反方向镜像连招：双变向启动，右手拍球往后退，右侧侧拉，回正变向过人投篮！"
          : "切换到正方向连招：双变向启动，左手拍球往后退，左侧侧拉，回正变向过人投篮！");
      };
    }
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

  const beatChantBtn = root.querySelector("[data-yilin-beat-chant]");
  if (beatChantBtn) {
    beatChantBtn.onclick = () => {
      const chantLine = beatChantBtn.dataset.yilinBeatChant || "";
      [true, false, true, false].forEach((strong, step) => {
        setTimeout(() => { if (root.isConnected) void playDrumBeat(strong); }, step * 360);
      });
      if (chantLine) {
        setTimeout(() => { if (root.isConnected) speak(chantLine); }, 720);
      }
    };
  }

  root.querySelectorAll("[data-say-inline]").forEach((btn) => {
    btn.onclick = () => speak(btn.dataset.sayInline);
  });

  const clilBox = root.querySelector("[data-clil-capsule]");
  if (clilBox) {
    const lid = clilBox.dataset.lessonId || "";
    const sub = clilBox.dataset.subject || "";
    const enStage = Number(clilBox.dataset.enStage) || 1;
    clilBox.querySelectorAll("[data-clil-tier]").forEach((btn) => {
      btn.onclick = () => {
        const nextTier = btn.dataset.clilTier;
        clilBox.outerHTML = clilBilingualCapsuleWidget({ id: lid, subject: sub, english_current_stage: enStage }, nextTier);
        bindVisualInteractions(root);
        void playSfx("ok");
      };
    });
  }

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
      const tag = isBoss ? "👑 星区收官站" : `第 ${i + 1} 站 · ${gameNameMap[l.game] || "互动探索"}`;
      const stageTag = l.stage ? `<span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}</span>` : "";
      const vidTag = l.has_video ? `<span class="chip" style="background:#fff3da;color:#8a4f06">🎬 影像</span>` : "";
      const gradTag = l.graduated ? `<span class="grad-pill">🌟 已点亮星标</span>` : "";
      const lockHint = (!open && l.prereq && l.prereq.length)
        ? `掌握前置能力（${l.prereq.join("、")}）或升入 ${l.stage_name || l.stage} 解锁`
        : "通关上一站后开启";
      const inner = `
        <div class="snode-orb ${l.stars > 0 ? "cleared" : ""} ${isCurrent ? "current" : ""} ${!open ? "locked" : ""}">
          <span class="snode-num">${!open ? "🔒" : l.graduated ? "🌟" : isBoss ? "👑" : i + 1}</span>
          ${open ? `<span class="snode-stars">${starStr}</span>` : ""}
        </div>
        <div class="snode-card ${isCurrent ? "current" : ""}">
          <div class="snode-meta">${stageTag}${vidTag}${gradTag}<span>${esc(tag)}</span>${isCurrent && !isParent ? ` <b class="snode-now">今日航标</b>` : ""}</div>
          <div class="snode-title">${esc(l.title)}</div>
          <div class="snode-desc">${esc(open ? (l.graduated ? "已点亮星标（可自由巡航重玩，不计任务）" : l.intro) : lockHint)}</div>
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

// ---------- 9. 机库：十二枚星航荣誉成就勋章墙 + 星航补给舱 + 统一积分晋升宪章 ----------
export function renderAchievementBadges(st, totalPartsOwned, totalCardsOwned, supplies = []) {
  const lv = st.level || 1;
  const energy = st.energy || 0;
  const streak = st.streak_days || 0;
  const gradCount = st.graduated_lessons || 0;
  const podByBadge = Object.fromEntries(
    (supplies || []).filter((p) => p.badge_id).map((p) => [p.badge_id, p])
  );
  const badges = [
    { id: "first_star", icon: "🚀", name: "初航点亮", desc: "完成第 1 站星际探索", ok: totalCardsOwned >= 1 },
    { id: "first_beacon", icon: "🌟", name: "首枚星标", desc: "第 1 个探索站达成三星点亮星标", ok: gradCount >= 1 },
    { id: "streak_3", icon: "🛸", name: "三日巡航", desc: "连续探索满 3 天", ok: streak >= 3 },
    { id: "energy_100", icon: "⚡", name: "百能聚变", desc: "累计获得 100 点星核能量", ok: energy >= 100 },
    { id: "parts_5", icon: "🔩", name: "新锐改装师", desc: "收集满 5 个机甲零件", ok: totalPartsOwned >= 5 },
    { id: "lv_3", icon: "🛡️", name: "火星开拓者", desc: "达标 LV.3 火星开拓形态", ok: lv >= 3 },
    { id: "cards_10", icon: "🃏", name: "十卡收藏家", desc: "收集点亮 10 张星际知识卡", ok: totalCardsOwned >= 10 },
    { id: "lv_5", icon: "🪐", name: "木星飞翼官", desc: "达标 LV.5 木星光环形态", ok: lv >= 5 },
    { id: "beacon_10", icon: "✨", name: "十星领航官", desc: "累计 10 个探索站达成点亮星标", ok: gradCount >= 10 },
    { id: "lv_6", icon: "💠", name: "土星破冰者", desc: "达标 LV.6 土星冰晶形态（26零件）", ok: lv >= 6 },
    { id: "lv_8", icon: "🔱", name: "深空远征军", desc: "达标 LV.8 海王深空形态（48零件）", ok: lv >= 8 },
    { id: "lv_10", icon: "👑", name: "银河总舰长", desc: "达标 LV.10 银河母舰·传奇形态", ok: lv >= 10 },
  ];
  const unlockedCount = badges.filter((b) => b.ok).length;
  return `<div class="panel">
    <div class="row spread">
      <div>
        <h2 style="margin-bottom:2px">🏅 星航荣誉勋章册（12 枚远征里程碑）</h2>
        <div class="muted" style="font-size:13.5px">每解锁一枚荣誉勋章，均可亲手拆开对应悬赏补给箱领取星核能量 ⚡</div>
      </div>
      <span class="chip">已解锁 ${unlockedCount} / ${badges.length} 枚 · 🌟 已点亮 ${gradCount} 星标</span>
    </div>
    <div class="badge-grid" style="margin-top:12px">${badges.map((b) => {
      const pod = podByBadge[b.id];
      let actionHtml = "";
      if (pod) {
        if (pod.state === "claimable") {
          actionHtml = `<button type="button" class="btn small orange" data-claim-pod="${esc(pod.key)}" style="margin-top:8px;min-height:36px;padding:4px 12px;font-size:13px">🎁 领 +${pod.energy}⚡</button>`;
        } else if (pod.state === "claimed") {
          actionHtml = `<div class="muted" style="font-size:12px;margin-top:6px;color:var(--good);font-weight:700">✓ 已领 +${pod.energy}⚡</div>`;
        } else {
          actionHtml = `<div class="muted" style="font-size:12px;margin-top:6px">悬赏 +${pod.energy}⚡（${esc(pod.progress)}）</div>`;
        }
      }
      return `<div class="badge-item ${b.ok ? "on" : "off"}">
        <div class="badge-medal">${b.icon}</div>
        <div class="badge-name">${esc(b.name)}</div>
        <div class="muted" style="font-size:12.5px">${esc(b.desc)}</div>
        ${actionHtml}
      </div>`;
    }).join("")}
    </div>
  </div>`;
}

export function renderSupplyPodsPanel(supplies = []) {
  const dailyPods = supplies.filter((p) => p.category === "daily");
  const badgePods = supplies.filter((p) => p.category === "badge");
  const claimable = supplies.filter((p) => p.state === "claimable");
  const claimableSum = claimable.reduce((acc, p) => acc + (Number(p.energy) || 0), 0);

  const renderPodCard = (p) => `
    <div class="supply-pod ${esc(p.state)}">
      <div>
        <div class="row spread">
          <span style="font-size:26px">${p.icon}</span>
          <span class="supply-energy-tag">⚡ +${p.energy}</span>
        </div>
        <div style="font-weight:800;font-size:16.5px;color:#0f3358;margin-top:6px">${esc(p.title)}</div>
        <div class="muted" style="font-size:13.5px;margin-top:3px">${esc(p.desc)}</div>
      </div>
      <div class="row spread" style="margin-top:4px">
        <span class="muted" style="font-size:12.5px;font-weight:700">${esc(p.progress)}</span>
        ${p.state === "claimable"
          ? `<button type="button" class="btn small orange" data-claim-pod="${esc(p.key)}" style="min-height:38px;padding:6px 14px;font-size:14px">🎁 拆开补给箱</button>`
          : p.state === "claimed"
            ? `<span class="chip" style="background:#dff4e8;color:#0e5a36;border-color:#9fd8b8">✓ 已拆箱入库</span>`
            : `<span class="chip">🔒 进行中</span>`}
      </div>
    </div>`;

  return `<section class="panel">
    <div class="row spread">
      <div>
        <h2 style="margin-bottom:2px">🎁 星航补给舱 · 统一积分领取中心</h2>
        <div class="muted" style="font-size:14px">达成每日巡航任务或点亮里程碑勋章后，在这里亲手拆开太空补给箱，领取星核能量注入机甲反应堆！</div>
      </div>
      ${claimable.length > 0
        ? `<button type="button" class="btn orange" data-claim-pod="ALL">✨ 一键拆开全部 ${claimable.length} 箱（+${claimableSum}⚡）</button>`
        : `<span class="chip">当前已全部领完 ✓</span>`}
    </div>

    <h3 style="margin-top:14px">☀️ 每日巡航四连补给箱（每天 00:00 刷新）</h3>
    <div class="supply-grid">${dailyPods.map(renderPodCard).join("")}</div>

    <h3 style="margin-top:18px">🏆 远征里程碑与勋章悬赏箱（永久累计 · 共 ${badgePods.length} 箱）</h3>
    <div class="supply-grid">${badgePods.map(renderPodCard).join("")}</div>
  </section>`;
}

export function renderPointRulesCharter(pointRules = [], chapters = [], st = {}) {
  const curLv = st.level || 1;
  return `<section class="panel">
    <div class="row spread">
      <div>
        <h2 style="margin-bottom:2px">📜 星航能量（积分）统一获取与十章双轨升级宪章</h2>
        <div class="muted" style="font-size:14px">全基地所有探索站、训练营、地球现实任务与补给箱均按统一标准产出星核能量 ⚡，与机甲零件 🔩 共同驱动十章深空进化！</div>
      </div>
    </div>

    <h3 style="margin-top:12px">一、六大星核能量 ⚡ 统一产出与领取标准</h3>
    <div class="rules-charter-grid">
      ${pointRules.map((r) => `<div class="rule-charter-card">
        <div><b>${r.icon} ${esc(r.title)}</b></div>
        <span class="rule-highlight">${esc(r.rule)}</span>
        <div class="muted" style="font-size:13.5px">${esc(r.detail)}</div>
      </div>`).join("")}
    </div>

    <h3 style="margin-top:18px">二、LV.1～LV.10「太阳系 → 深空银河」双轨晋升路线表（零件 🔩 + 能量 ⚡ 双达标点火）</h3>
    <div class="table-wrap" style="margin-top:8px">
      <table>
        <tr><th>等级与形态</th><th>远征星球坐标</th><th>双轨晋升门槛</th><th>解锁机甲武装</th><th>当前状态</th></tr>
        ${chapters.map((ch) => `<tr>
          <td><b>LV.${ch.level} ${esc(ch.form)}</b></td>
          <td>${ch.icon} ${esc(ch.planet)}</td>
          <td>🔩 <b>${ch.req_parts}</b> 零件　+　⚡ <b>${ch.req_energy}</b> 能量</td>
          <td>${esc(ch.gear)}</td>
          <td>${ch.ignited
            ? `<span class="state-pill st-mastered">🔥 已点火解锁</span>`
            : ch.level <= curLv
              ? `<span class="state-pill st-graduated">⚡ 待点火跃迁</span>`
              : `<span class="state-pill">🔒 远征目标</span>`}</td>
        </tr>`).join("")}
      </table>
    </div>
  </section>`;
}

// ---------- 10. 家长学习报告：五维探索模块能力雷达图（五模块口径，零数据不臆断） ----------
export function renderParentRadarSVG(d) {
  const sectorMap = Object.fromEntries((d.sectors || []).map((s) => [s.key, s]));
  const totalQuestions = (d.sectors || []).reduce((acc, s) => acc + (Number(s.questions_answered) || 0), 0)
    || (d.skills || []).reduce((acc, s) => acc + (Number(s.n) || 0), 0);
  if (!totalQuestions) {
    return `<div class="radar-wrap">
      <div class="radar-title">尚无历史答题样本</div>
      <p class="muted" style="margin-top:4px">完成任意一站星际探索后，这里会按五大探索星区的真实题量与正确率展示五维能力概况（零数据不做能力推断）。</p>
    </div>`;
  }

  const dims = [
    { key: "literacy", label: "通识素质" },
    { key: "tech", label: "科技特长" },
    { key: "hoops", label: "篮球特长" },
    { key: "social", label: "社交·生活力" },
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
          <tr><th>学年与月份</th><th>月度核心主题</th><th>周中：星航线上探索站（点标题直达）</th><th>周末：线下实体搭建与编程实践内容</th></tr>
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

// ---------- 12. 社会交际·生活力：3–12 岁儿童财商生长发育阶梯与情商·逆商家庭演练手册 ----------
export function renderSocialRoadmapPanel(tab = "fq", isOpen = false, originQuery = "") {
  const tabs = [
    ["fq", "💰 3–12岁儿童财商生长发育八阶地图"],
    ["practice", "🏡 家庭零花钱契约 & 情商逆商周陪练法"],
    ["matrix", "🌱 四大生活力主题全景（21 课直达）"],
  ];

  let bodyHtml = "";
  if (tab === "fq") {
    const fqRows = [
      ["3–5岁 · 学前 K", "价值认知萌芽期（破除扫码免费错觉）", "soc-fq-01", "soc-fq-01 钱从哪里来：交换与父母劳动", "认识纸币硬币面额；采访爸妈工作帮谁解决问题；明白扫码扣的是劳动存款"],
      ["4–6岁 · 学前 K", "前额叶自控力敏感期（对抗即时哭闹）", "soc-fq-02", "soc-fq-02 棉花糖的魔法：延迟满足", "商场计划外玩具先拍照记入“24小时冷静心愿单”；画10格心愿进度条攒小目标"],
      ["6–7岁 · 一年级上 G1A", "入学消费取舍期（区分必需与跟风）", "soc-fq-03", "soc-fq-03 需要还是想要：聪明取舍", "去超市前给清单贴【需要/想要】标签；付款前默念三问，体会选甲放乙的取舍"],
      ["6–7岁 · 一年级上 G1A", "规则与账户习惯养成期（先存后花）", "soc-fq-04", "soc-fq-04 三个魔法存钱罐：储蓄·消费·分享", "准备三个透明罐贴标签，按 5-4-1 分发每周固定零花钱，消费罐花完不透支"],
      ["7–8岁 · 一年级下 G1B", "数理应用与独立采购期（算单价验找零）", "soc-fq-05", "soc-fq-05 超市小买手：性价比与找零", "领20元现金独立买3样日用品：看保质期、算单价比性价比、防凑满减、核对小票找零"],
      ["8–9岁 · 二年级 G2A", "时间跨度延展期（周预算与压岁钱）", "soc-fq-06", "soc-fq-06 小小记账官：周预算与压岁钱", "启用四栏记账本（日期/收支/用途/结余）周日对账；压岁钱“八成银行专户+两成自主预算”"],
      ["9–10岁 · 三年级 G3A", "社会分工与复利启蒙期（价值与利息）", "soc-fq-07", "soc-fq-07 劳动创造与时间雪球：挣钱与利息", "严守“家务本分不给钱”；参加跳蚤市场算成本与利润；存银行定期观察利息滚雪球"],
      ["10–12岁 · 四至六年级 G4+", "同伴社交与网络风险防御期（防坑与格局）", "soc-fq-08", "soc-fq-08 理性防坑小卫士：防盲盒诈骗与公益", "拒赌隐藏款盲盒、不攀比名牌；严守不扫陌生福利码/不泄家长验证码；义卖利润支持公益"],
    ];
    bodyHtml = `
      <div class="table-wrap" style="margin-top:10px">
        <table>
          <tr><th>儿童生长发育阶段</th><th>心理与财商发育重点</th><th>星航基地探索站（点标题直达）</th><th>配套家庭财商锻炼实操</th></tr>
          ${fqRows.map(([age, focus, lid, ltitle, prac]) => `<tr>
            <td><b>${esc(age)}</b></td>
            <td>${esc(focus)}</td>
            <td><a href="#/lesson/${esc(lid)}${originQuery}"><b>${esc(ltitle)} ›</b></a></td>
            <td>${esc(prac)}</td>
          </tr>`).join("")}
        </table>
      </div>`;
  } else if (tab === "practice") {
    bodyHtml = `
      <div class="grid2" style="margin-top:10px">
        <div class="tech-step-card">
          <b>🐷 家庭零花钱“三定一不挂钩”黄金契约（6 岁起推荐）</b>
          <ul class="tech-guide-list" style="margin-top:6px">
            <li><b>定时定量</b>：建议每周日固定发放（一二年级每周 10–15 元），不随心情乱给，也不因考得好突击重奖。</li>
            <li><b>自主支配与自担后果</b>：放进【消费罐】的钱允许孩子试错；周三买废纸卡花光了，周五就不预支，在真实约束中学会珍惜。</li>
            <li><b>家务学习不挂钩金钱</b>：刷牙、收玩具、写作业是成长本分绝不给钱；跳蚤市场义卖闲置书、自制手工作品才计入创客收入。</li>
          </ul>
        </div>
        <div class="tech-step-card">
          <b>💛 情商（EQ）与逆商（AQ）家庭日常三分钟陪练</b>
          <ul class="tech-guide-list" style="margin-top:6px">
            <li><b>情绪快爆先降温</b>：约定家庭暗号“先闻花吹蜡烛三次”，情绪平复后引导孩子用<b>“我感到…因为…我希望…”</b>替代哭闹指责。</li>
            <li><b>把“不会”改成“暂时还没”</b>：遇到跳绳卡绳、难题卡壳，不替做也不贴“粗心/笨”标签，先切 3 小步自试 5 分钟再给提示。</li>
            <li><b>亲子棋真实输赢</b>：晚饭后一盘五子棋或飞行棋不刻意放水，练出“赢了不嘲笑、输了击掌祝贺并复盘一招”的大将风度。</li>
          </ul>
        </div>
      </div>`;
  } else {
    const groups = [
      ["🛡️ 交往与自护（5 课）", "交通安全、居家防陌生人、防走散、文明礼貌与轮流分享", [
        ["exp-01", "安全过马路"], ["exp-02", "陌生人敲门"], ["exp-03", "和大人走散了"], ["q-05", "文明礼貌用语"], ["exp-08", "轮流分享与友好相处"],
      ]],
      ["💛 情商管理 EQ（4 课）", "情绪觉察降温 → 温和“我句式” → 换位同理心 → 双赢协商与边界", [
        ["soc-eq-01", "情绪小雷达(K)"], ["soc-eq-02", "“我句式”魔法传声筒(G1A)"], ["soc-eq-03", "换双鞋子看世界(G1B)"], ["soc-eq-04", "双赢协商与守边界(G2A)"],
      ]],
      ["🦁 逆商抗挫 AQ（4 课）", "成长型大脑 → 阳光输赢风度 → 大难题切小台阶 → 三问复盘法", [
        ["soc-aq-01", "神奇的“暂时还没”(K)"], ["soc-aq-02", "输了比赛也不垮(G1A)"], ["soc-aq-03", "大怪兽拆小台阶(G1B)"], ["soc-aq-04", "复盘能量站(G2A)"],
      ]],
      ["💰 儿童财商 FQ（8 课）", "3–12岁全周期：劳动价值 → 延迟满足 → 需要想要 → 三罐管理 → 超市比价 → 预算记账 → 创造复利 → 防坑公益", [
        ["soc-fq-01", "钱从哪里来(K)"], ["soc-fq-02", "棉花糖延迟满足(K)"], ["soc-fq-03", "需要还是想要(G1A)"], ["soc-fq-04", "三个魔法存钱罐(G1A)"],
        ["soc-fq-05", "超市小买手(G1B)"], ["soc-fq-06", "小小记账官(G2A)"], ["soc-fq-07", "劳动创造与复利(G3A)"], ["soc-fq-08", "理性防坑小卫士(G4A)"],
      ]],
    ];
    bodyHtml = `<div style="display:grid;gap:10px;margin-top:10px">
      ${groups.map(([gtitle, gdesc, items]) => `<div class="tech-step-card">
        <div><b>${esc(gtitle)}</b> <span class="muted" style="font-size:13px">· ${esc(gdesc)}</span></div>
        <div class="chips-wrap" style="margin-top:6px">
          ${items.map(([lid, lb]) => `<a class="chip-btn" href="#/lesson/${esc(lid)}${originQuery}">${esc(lb)} ›</a>`).join("")}
        </div>
      </div>`).join("")}
    </div>`;
  }

  return `<details class="panel tech-guide-panel" data-social-guide ${isOpen ? "open" : ""}>
    <summary class="tech-guide-summary">
      <span>🌱 <b>儿童财商（3–12岁）生长发育培养地图 & 情商·逆商家庭演练指南</b></span>
      <span class="chip">点此展开 / 收起</span>
    </summary>
    <div style="margin-top:10px">
      <div class="chips-wrap">
        ${tabs.map(([k, label]) => `<button type="button" class="chip-btn ${tab === k ? "on" : ""}" data-social-gtab="${k}">${esc(label)}</button>`).join("")}
        <a class="chip-btn" href="#/offline">🐷 去任务页提交财商/情商生活打卡 ›</a>
      </div>
      ${bodyHtml}
    </div>
  </details>`;
}

// ---------- 13. 通识英语：译林出版社小学《英语》一年级上册(1A) · 下册(1B) 五拍点读台与 16 单元同步导学地图 ----------
export const YILIN_UNIT_META = {
  "yl1a-01": {
    book: "1A", unit: "Unit 1", name: "I'm Liu Tao", cn: "问候与自我介绍",
    keyLine: "Hello, I'm Liu Tao. / Hi, Liu Tao. I'm Mike.",
    words: [
      ["👋", "Hello!", "你好"], ["🙌", "Hi!", "嗨"], ["🪪", "I'm", "我是(I am)"],
      ["👩‍🏫", "Miss Li", "李老师"], ["👦", "Liu Tao", "刘涛"], ["👧", "Yang Ling", "杨玲"],
    ],
  },
  "yl1a-02": {
    book: "1A", unit: "Unit 2", name: "Good morning", cn: "全天四时段问候",
    keyLine: "Good morning! / Good afternoon! / Good evening! / Good night!",
    words: [
      ["🌅", "Good morning!", "早上好"], ["☀️", "Good afternoon!", "下午好"],
      ["🌆", "Good evening!", "晚上好"], ["🛌", "Good night!", "晚安"],
      ["🏫", "class", "同学们"], ["🐶", "Woof!", "汪汪"],
    ],
  },
  "yl1a-03": {
    book: "1A", unit: "Unit 3", name: "This is Miss Li", cn: "介绍师长家人与道别",
    keyLine: "Mum, Dad, this is Miss Li. / Goodbye!",
    words: [
      ["👉", "This is...", "这位是…"], ["👩‍🏫", "Miss Li", "李老师"],
      ["👨‍🏫", "Mr Green", "格林老师"], ["👩", "mum", "妈妈"],
      ["👨", "dad", "爸爸"], ["👋", "Goodbye!", "再见"],
    ],
  },
  "yl1a-04": {
    book: "1A", unit: "Unit 4", name: "Is this a teddy?", cn: "近处物品猜测问答",
    keyLine: "Is this a teddy? — No! This is a puppy!",
    words: [
      ["🧸", "a teddy", "泰迪熊"], ["🐶", "a puppy", "小幼犬"],
      ["📦", "a box", "盒子"], ["🎒", "a bag", "书包/袋子"],
      ["✅", "Yes!", "是的"], ["❌", "No!", "不，不是"],
    ],
  },
  "yl1a-05": {
    book: "1A", unit: "Unit 5", name: "A cherry, please", cn: "水果点单与礼貌致谢",
    keyLine: "A cherry, please. — OK. — Thank you.",
    words: [
      ["🍒", "a cherry", "樱桃"], ["🍑", "a peach", "桃子"],
      ["🍌", "a banana", "香蕉"], ["🍇", "a grape", "葡萄"],
      ["✨", "please", "请"], ["🙏", "Thank you.", "谢谢你"],
    ],
  },
  "yl1a-06": {
    book: "1A", unit: "Unit 6", name: "Look at my balloon", cn: "缤纷气球与真诚赞美",
    keyLine: "Look at my balloon! — It's pink. It's nice!",
    words: [
      ["🎈", "balloon", "气球"], ["👀", "Look at...", "看……"],
      ["🩷", "pink", "粉红色"], ["❤️", "red", "红色"],
      ["💙", "blue", "蓝色"], ["💚", "green", "绿色"], ["✨", "It's nice!", "真好看"],
    ],
  },
  "yl1a-07": {
    book: "1A", unit: "Unit 7", name: "I can dance", cn: "才艺动作与机器人伙伴",
    keyLine: "I can sing / dance / draw / cook! — Great! Wow!",
    words: [
      ["🎤", "sing", "唱歌"], ["💃", "dance", "跳舞"],
      ["🎨", "draw", "画画"], ["🍳", "cook", "做饭"],
      ["🤖", "robot", "机器人"], ["👏", "Great!", "太棒了"],
    ],
  },
  "pro-31": {
    book: "1A", unit: "Unit 8", name: "Put on your coat", cn: "寒冷穿衣与四季衣橱",
    keyLine: "Oh, it's cold. Put on your coat / scarf / beanie / sweater.",
    words: [
      ["🧥", "a coat", "外套/大衣"], ["🧣", "a scarf", "围巾"],
      ["🧶", "a sweater", "毛衣"], ["🧢", "a beanie", "小便帽"],
      ["☔", "raincoat", "雨衣"], ["👟", "sneakers", "运动鞋"],
    ],
  },
  "yl1b-01": {
    book: "1B", unit: "Unit 1", name: "Let's count!", cn: "数玻璃弹珠与数量提问",
    keyLine: "Cool! Let's count! How many red marbles? — Three!",
    words: [
      ["🔮", "marbles", "玻璃弹珠"], ["🔢", "Let's count!", "让我们数数"],
      ["❓", "How many...?", "有多少个"], ["🟡", "yellow", "黄色"],
      ["🌳", "a green tree", "绿树"], ["🪵", "sticks", "小木棍"],
    ],
  },
  "yl1b-02": {
    book: "1B", unit: "Unit 2", name: "This is my pencil", cn: "文具认领与碰撞道歉",
    keyLine: "Is this your pencil? / Ouch! I'm sorry. — That's OK.",
    words: [
      ["✏️", "pencil", "铅笔"], ["📚", "book", "书本"],
      ["📏", "ruler", "直尺"], ["🧼", "rubber", "橡皮"],
      ["🙇", "I'm sorry.", "对不起"], ["😊", "That's OK.", "没关系"],
    ],
  },
  "yl1b-03": {
    book: "1B", unit: "Unit 3", name: "I like carrots", cn: "蔬菜喜好与餐桌问答",
    keyLine: "I like carrots. — Me too! / Yes, please. / No, thanks.",
    words: [
      ["🥕", "carrots", "胡萝卜"], ["🫛", "peas", "豌豆"],
      ["🫑", "peppers", "甜椒"], ["🧅", "onions", "洋葱"],
      ["🙌", "Me too!", "我也是"], ["🙅", "No, thanks.", "不了谢谢"],
    ],
  },
  "yl1b-04": {
    book: "1B", unit: "Unit 4", name: "Spring", cn: "春天景物与复数描述",
    keyLine: "Look at the trees / flowers / birds / kites. They're...",
    words: [
      ["🌱", "spring", "春天"], ["🌳", "trees", "树(复数)"],
      ["🌸", "flowers", "花朵"], ["✨", "beautiful", "美丽的"],
      ["🐦", "birds", "小鸟"], ["🪁", "colourful", "五彩缤纷的"],
    ],
  },
  "yl1b-05": {
    book: "1B", unit: "Unit 5", name: "What's this?", cn: "昆虫观察与近指提问",
    keyLine: "What's this? — It's a ladybird. Oh, it's cute!",
    words: [
      ["🐞", "a ladybird", "瓢虫"], ["🦋", "a butterfly", "蝴蝶"],
      ["蜻", "a dragonfly", "蜻蜓"], ["🦗", "a cicada", "知了/蝉"],
      ["❓", "What's this?", "这是什么"], ["🥰", "cute", "可爱的"],
    ],
  },
  "yl1b-06": {
    book: "1B", unit: "Unit 6", name: "Are you ready?", cn: "体育准备口令与跳跃律动",
    keyLine: "Are you ready? — Yes! Run / Jump / Hop / Walk! — Well done!",
    words: [
      ["🏁", "Are you ready?", "准备好了吗"], ["🏃", "run", "跑"],
      ["🦘", "jump", "双脚跳"], ["🦵", "hop", "单脚跳"],
      ["🚶", "walk", "走/步行"], ["👏", "Well done!", "干得好"],
    ],
  },
  "yl1b-07": {
    book: "1B", unit: "Unit 7", name: "What's that?", cn: "农场动物叫声与远指提问",
    keyLine: "Shh! What's that? — Baa! It's a lamb! / Quack! It's a duck!",
    words: [
      ["🐷", "a pig", "小猪"], ["🐑", "a lamb", "小羊羔(b不发音)"],
      ["🦆", "a duck", "鸭子"], ["🐄", "a cow", "奶牛"],
      ["🤫", "Shh!", "嘘，小声点"], ["👉", "What's that?", "那是什么(远处)"],
    ],
  },
  "yl1b-08": {
    book: "1B", unit: "Unit 8", name: "What's in your bag?", cn: "书包清点与并列收官",
    keyLine: "What's in your bag? — A bottle, a hankie and three stickers!",
    words: [
      ["🧴", "a bottle", "水瓶/水壶"], ["🧻", "a hankie", "小手帕"],
      ["⭐", "stickers", "贴纸"], ["🪀", "a yo-yo", "溜溜球"],
      ["🎒", "What's in your bag?", "你包里有什么"],
    ],
  },
};

export function yilinRhythmStageWidget(lesson, cardIndex = 0, chantTarget = "") {
  const meta = YILIN_UNIT_META[lesson.id];
  if (!meta) return "";
  const beats = [
    "① 📖 Story上",
    "② 🎭 Story下",
    "③ 🔤 Words&Fun",
    "④ 🎵 Song/Rhyme",
    "⑤ 🗣️ 开口迁移",
  ];
  const activeStep = Math.min(Math.max(0, Number(cardIndex) || 0), beats.length - 1);
  return `<div class="vis-box" data-yilin-stage style="margin-bottom:10px">
    <div class="row spread" style="gap:8px;margin-bottom:8px">
      <span class="vis-tag">📘 译林${esc(meta.book)} ${esc(meta.unit)}《${esc(meta.name)}》· 五拍课本伴学台</span>
      <button type="button" class="chip-btn ${activeStep === 3 ? "on" : ""}" data-yilin-beat-chant="${esc(chantTarget || meta.keyLine)}">🥁 四拍鼓点带读</button>
    </div>
    <div class="chips-wrap" style="margin-bottom:8px">
      ${beats.map((lb, idx) => `<span class="chip" style="${idx === activeStep
        ? "background:#2374c7;color:#fff;border-color:#2374c7;font-weight:800"
        : "opacity:0.78"}">${esc(lb)}</span>`).join("")}
    </div>
    <div class="muted" style="font-size:12.5px;margin-bottom:6px">👇 点任意本课核心词卡，听 Jenny 老师慢速自然发音：</div>
    <div class="chips-wrap">
      ${meta.words.map(([em, en, zh]) => `<button type="button" class="chip-btn" data-say-inline="${esc(en)}">${em} <b>${esc(en)}</b> <span class="muted" style="font-size:12px">${esc(zh)}</span></button>`).join("")}
    </div>
  </div>`;
}

export function renderYilinEnglishMapPanel(tab = "1a", isOpen = false, originQuery = "") {
  const tabs = [
    ["1a", "📕 一年级上册（1A · Unit 1–8 全直达）"],
    ["1b", "📗 一年级下册（1B · Unit 1–8 全直达）"],
    ["rhythm", "🎵 五拍课堂节奏法 & 11 站词句拓展"],
  ];

  const renderBookTable = (bookCode, ids) => {
    const label = bookCode === "1A" ? "一年级上册 1A" : "一年级下册 1B";
    return `<div class="table-wrap" style="margin-top:10px">
      <table>
        <tr><th>册次与单元</th><th>课本标题与主题</th><th>单元核心词汇</th><th>Story & Song 必背金句</th><th>进入探索站</th></tr>
        ${ids.map((lid) => {
          const m = YILIN_UNIT_META[lid];
          const wordSummary = m.words.map(([, en, zh]) => `${en}(${zh})`).join(" · ");
          return `<tr>
            <td><b>${esc(label)} · ${esc(m.unit)}</b></td>
            <td><b>${esc(m.name)}</b><br><span class="muted" style="font-size:12.5px">${esc(m.cn)}</span></td>
            <td style="font-size:13px">${esc(wordSummary)}</td>
            <td style="font-size:13px"><code>${esc(m.keyLine)}</code></td>
            <td><a class="btn small go" data-lesson-link="${esc(lid)}" href="#/lesson/${esc(lid)}${originQuery}">启动本课 ›</a></td>
          </tr>`;
        }).join("")}
      </table>
    </div>`;
  };

  let bodyHtml = "";
  if (tab === "1a") {
    bodyHtml = renderBookTable("1A", ["yl1a-01", "yl1a-02", "yl1a-03", "yl1a-04", "yl1a-05", "yl1a-06", "yl1a-07", "pro-31"]);
  } else if (tab === "1b") {
    bodyHtml = renderBookTable("1B", ["yl1b-01", "yl1b-02", "yl1b-03", "yl1b-04", "yl1b-05", "yl1b-06", "yl1b-07", "yl1b-08"]);
  } else {
    const topics = [
      ["pro-05", "🎨 颜色单词(Colors)"], ["pro-09", "🔢 数字1–10(Numbers)"], ["pro-10", "🐾 动物战队(Animals)"],
      ["pro-11", "🍎 美味食物(Food)"], ["pro-12", "✋ 身体部位(Body)"], ["pro-13", "👨‍👩‍👦 家人伙伴(Family)"],
      ["pro-14", "🤖 玩具机库(Toys)"], ["pro-15", "🏃 常用动作(Actions)"], ["pro-16", "🌈 天气自然(Nature)"],
      ["pro-29", "🙏 礼貌与校园短语①"], ["pro-30", "🙌 生活与互动短语②"],
    ];
    bodyHtml = `<div class="grid2" style="margin-top:10px">
      <div class="tech-step-card">
        <b>🎵 每单元 5 节同步黄金节奏（10–12 分钟轻松吃透一课）</b>
        <ul class="tech-guide-list" style="margin-top:6px">
          <li><b>第 1–2 节 · Story time 情境剧场</b>：还原刘涛、杨玲、苏海、王兵、迈克与李老师的课文对话，先盲听 Jenny 老师原声，再点短语慢听。</li>
          <li><b>第 3 节 · Words & Fun time 词卡互动</b>：点读五拍台上的核心词卡，配合蒙眼猜声、摸宝袋、转盘选色等课堂趣味游戏巩固词义。</li>
          <li><b>第 4–5 节 · Song/Rhyme 歌谣鼓点 + 录音迁移</b>：点「🥁 四拍鼓点带读」拍手跟唱课本押韵歌谣，最后按下麦克风录下自己的声音对比！</li>
        </ul>
      </div>
      <div class="tech-step-card">
        <b>🚀 11 站主题词句拓展（与译林上下册句型全面打通）</b>
        <p class="muted" style="margin-top:4px;font-size:13px">除译林 1A/1B 全 16 单元同步课外，以下 11 站主题课也已全部升级为“词汇+译林句型+拍手歌谣”节奏：</p>
        <div class="chips-wrap" style="margin-top:8px">
          ${topics.map(([lid, lb]) => `<a class="chip-btn" data-lesson-link="${esc(lid)}" href="#/lesson/${esc(lid)}${originQuery}">${esc(lb)} ›</a>`).join("")}
        </div>
      </div>
    </div>`;
  }

  return `<details class="panel tech-guide-panel" data-yilin-guide ${isOpen ? "open" : ""}>
    <summary class="tech-guide-summary">
      <span>📘 <b>译林出版社小学《英语》一年级上册(1A) · 下册(1B) 全 16 单元同步导学地图</b>（辅助校内同步速查）</span>
      <span class="chip">点此展开 / 收起</span>
    </summary>
    <div style="margin-top:10px">
      <div class="chips-wrap">
        ${tabs.map(([k, label]) => `<button type="button" class="chip-btn ${tab === k ? "on" : ""}" data-yilin-gtab="${k}">${esc(label)}</button>`).join("")}
        <a class="chip-btn" href="#/english-quest">🃏 去训练营·英语短语与卡牌馆对战 ›</a>
      </div>
      ${bodyHtml}
    </div>
  </details>`;
}

// ---------- 14. 英语科学习得六阶专属教具（四线三格字母台 · 自然拼读滑块台 · 可视化音标台 · 全通识 CLIL 双语能量角 · 六阶跃迁主航道） ----------
export const ALPHABET_LAB_DATA = {
  "en-s2-01": [
    { pair: "Aa", name: "A", word: "apple", zh: "苹果", em: "🍎" },
    { pair: "Bb", name: "B", word: "bag", zh: "书包", em: "🎒" },
    { pair: "Cc", name: "C", word: "cat", zh: "猫咪", em: "🐱" },
    { pair: "Dd", name: "D", word: "dog", zh: "小狗", em: "🐶" },
  ],
  "en-s2-02": [
    { pair: "Ee", name: "E", word: "egg", zh: "鸡蛋", em: "🥚" },
    { pair: "Ff", name: "F", word: "fish", zh: "小鱼", em: "🐟" },
    { pair: "Gg", name: "G", word: "green", zh: "绿色", em: "💚" },
    { pair: "Hh", name: "H", word: "hat", zh: "帽子", em: "👒" },
  ],
  "en-s2-03": [
    { pair: "Ii", name: "I", word: "in", zh: "在里面", em: "📍" },
    { pair: "Jj", name: "J", word: "jump", zh: "跳跃", em: "🦘" },
    { pair: "Kk", name: "K", word: "kite", zh: "风筝", em: "🪁" },
    { pair: "Ll", name: "L", word: "ladybird", zh: "瓢虫", em: "🐞" },
  ],
  "en-s2-04": [
    { pair: "Mm", name: "M", word: "mum", zh: "妈妈", em: "👩" },
    { pair: "Nn", name: "N", word: "nose", zh: "鼻子", em: "👃" },
    { pair: "Oo", name: "O", word: "orange", zh: "橙子", em: "🍊" },
    { pair: "Pp", name: "P", word: "pig", zh: "小猪", em: "🐷" },
  ],
  "en-s2-05": [
    { pair: "Qq", name: "Q", word: "Quack!", zh: "嘎嘎叫", em: "🦆" },
    { pair: "Rr", name: "R", word: "red", zh: "红色", em: "🔴" },
    { pair: "Ss", name: "S", word: "star", zh: "星星", em: "⭐" },
    { pair: "Tt", name: "T", word: "tree", zh: "大树", em: "🌳" },
    { pair: "Uu", name: "U", word: "umbrella", zh: "雨伞", em: "☂️" },
  ],
  "en-s2-06": [
    { pair: "Vv", name: "V", word: "van", zh: "面包车", em: "🚐" },
    { pair: "Ww", name: "W", word: "water", zh: "水", em: "💧" },
    { pair: "Xx", name: "X", word: "box", zh: "盒子(-x)", em: "📦" },
    { pair: "Yy", name: "Y", word: "yellow", zh: "黄色", em: "🟡" },
    { pair: "Zz", name: "Z", word: "zoo", zh: "动物园", em: "🦓" },
  ],
};

export function alphabetFourLineWidget(lesson) {
  const items = ALPHABET_LAB_DATA[lesson.id];
  if (!items) return "";
  const w = items.length * 68 + 20;
  return `<div class="vis-box" data-alphabet-lab style="margin-bottom:10px">
    <div class="vis-tag">🔤 第二阶 · 四线三格大小写形音点读台（先听字母名，再听熟词首音）</div>
    <svg viewBox="0 0 ${w} 86" class="vis-svg" style="max-width:${Math.min(410, w + 30)}px">
      <rect x="4" y="6" width="${w - 8}" height="74" rx="10" fill="#fffdf7" stroke="#c9d9eb"/>
      <line x1="12" y1="20" x2="${w - 12}" y2="20" stroke="#9ab5d1" stroke-width="1.2"/>
      <line x1="12" y1="38" x2="${w - 12}" y2="38" stroke="#9ab5d1" stroke-width="1.2" stroke-dasharray="4 3"/>
      <line x1="12" y1="56" x2="${w - 12}" y2="56" stroke="#e06236" stroke-width="1.6"/>
      <line x1="12" y1="72" x2="${w - 12}" y2="72" stroke="#9ab5d1" stroke-width="1.2"/>
      ${items.map((it, idx) => {
        const cx = 44 + idx * 68;
        const isVowel = "AEIOU".includes(it.name);
        return `<text x="${cx}" y="55" text-anchor="middle" fill="${isVowel ? "#d9483b" : "#134a8e"}" font-family="Georgia, 'Trebuchet MS', sans-serif" font-size="33" font-weight="800">${esc(it.pair)}</text>`;
      }).join("")}
    </svg>
    <div class="chips-wrap" style="justify-content:center;margin-top:6px">
      ${items.map((it) => `<button type="button" class="chip-btn" data-say-inline="${esc(`${it.name}. ${it.word}`)}">${it.em} <b>${esc(it.pair)}</b> → ${esc(it.word)}（${esc(it.zh)}）</button>`).join("")}
    </div>
  </div>`;
}

export const PHONICS_LAB_DATA = {
  "en-s3-01": {
    tag: "🧩 第三阶 · CVC 三音拼读滑块台（短元音 a / e 家族）",
    blends: [
      { parts: ["c", "a", "t"], word: "cat", zh: "猫咪", em: "🐱" },
      { parts: ["b", "a", "g"], word: "bag", zh: "书包", em: "🎒" },
      { parts: ["r", "e", "d"], word: "red", zh: "红色", em: "🔴" },
      { parts: ["b", "e", "d"], word: "bed", zh: "小床", em: "🛏️" },
    ],
  },
  "en-s3-02": {
    tag: "🧩 第三阶 · CVC 三音拼读滑块台（短元音 i / o / u 家族）",
    blends: [
      { parts: ["p", "i", "g"], word: "pig", zh: "小猪", em: "🐷" },
      { parts: ["b", "o", "x"], word: "box", zh: "盒子", em: "📦" },
      { parts: ["h", "o", "p"], word: "hop", zh: "单脚跳", em: "🦵" },
      { parts: ["s", "u", "n"], word: "sun", zh: "太阳", em: "☀️" },
    ],
  },
  "en-s3-03": {
    tag: "🪄 第三阶 · Magic-e 魔法静音 e 长元音变身台",
    blends: [
      { parts: ["c", "a_e", "k"], word: "cake", zh: "蛋糕", em: "🎂" },
      { parts: ["k", "i_e", "t"], word: "kite", zh: "风筝", em: "🪁" },
      { parts: ["n", "o_e", "s"], word: "nose", zh: "鼻子", em: "👃" },
      { parts: ["c", "u_e", "t"], word: "cute", zh: "可爱的", em: "🥰" },
    ],
  },
  "en-s3-04": {
    tag: "🧩 第三阶 · 辅音好搭档（sh / ch / th / ck）拼读台",
    blends: [
      { parts: ["sh", "ir", "t"], word: "shirt", zh: "衬衫", em: "👔" },
      { parts: ["p", "ea", "ch"], word: "peach", zh: "桃子", em: "🍑" },
      { parts: ["th", "r", "ee"], word: "three", zh: "数字3", em: "3️⃣" },
      { parts: ["d", "u", "ck"], word: "duck", zh: "鸭子", em: "🦆" },
    ],
  },
  "en-s3-05": {
    tag: "🧩 第三阶 · 元音双剑客（ee/ea · oa · oo · ar）拼读台",
    blends: [
      { parts: ["gr", "ee", "n"], word: "green", zh: "绿色", em: "💚" },
      { parts: ["c", "oa", "t"], word: "coat", zh: "外套", em: "🧥" },
      { parts: ["b", "oo", "k"], word: "book", zh: "书本", em: "📚" },
      { parts: ["st", "ar", ""], word: "star", zh: "星星", em: "⭐" },
    ],
  },
  "en-s3-06": {
    tag: "⚡ 第三阶 · 高频视觉词 Sight Words 一秒闪读墙（点一下秒读）",
    blends: [
      { parts: ["I", "am", ""], word: "I am", zh: "我是", em: "🪪" },
      { parts: ["This", "is", ""], word: "This is", zh: "这是", em: "👉" },
      { parts: ["They", "are", ""], word: "They are", zh: "它们是", em: "🌳" },
      { parts: ["Look", "at", "the"], word: "Look at the trees.", zh: "看那些树", em: "👀" },
    ],
  },
};

export function phonicsBlenderWidget(lesson) {
  const cfg = PHONICS_LAB_DATA[lesson.id];
  if (!cfg) return "";
  return `<div class="vis-box" data-phonics-lab style="margin-bottom:10px">
    <div class="vis-tag">${esc(cfg.tag)}</div>
    <div style="display:grid;gap:8px;margin-top:8px">
      ${cfg.blends.map((b) => `<div class="row spread" style="background:#f6faff;border:1px solid #d5e4f5;border-radius:12px;padding:6px 10px;gap:6px">
        <div class="row" style="gap:5px;flex-wrap:wrap">
          ${b.parts.filter(Boolean).map((pt, i) => `<span class="chip" style="background:${i === 1 ? "#fff0d6" : "#fff"};border-color:${i === 1 ? "#e09a24" : "#bfd4eb"};font-weight:800;font-size:15px">${esc(pt)}</span>`).join(`<span class="muted">+</span>`)}
        </div>
        <button type="button" class="btn small go" data-say-inline="${esc(b.word)}" style="min-height:34px;padding:4px 12px">${b.em} 拼读 <b>${esc(b.word)}</b>（${esc(b.zh)}）</button>
      </div>`).join("")}
    </div>
  </div>`;
}

export const IPA_LAB_DATA = {
  "en-s4-01": {
    tag: "🎙️ 第四阶 · 单元音长短与开口度标尺（点左右词对比听音质差异）",
    pairs: [
      ["🐑 sheep /ʃiːp/（微笑长音ː）", "sheep", "🚢 ship /ʃɪp/（放松短音）", "ship"],
      ["🥾 boots /buːts/（嘟圆长音ː）", "boots", "📚 book /bʊk/（微圆短音）", "book"],
      ["🎒 bag /bæɡ/（两指宽梅花音）", "bag", "🛏️ bed /bed/（一指宽微笑）", "bed"],
    ],
  },
  "en-s4-02": {
    tag: "🎙️ 第四阶 · 双元音滑梯与多音节重弱拍（ˈ重音 + /ə/ 弱读）",
    pairs: [
      ["🧥 coat /kəʊt/（滑向圆唇）", "coat", "🐄 cow /kaʊ/（大口滑向圆唇）", "cow"],
      ["🎂 cake /keɪk/（A本名滑音）", "cake", "🪁 kite /kaɪt/（I本名滑音）", "kite"],
      ["🍌 banana /bəˈnɑːnə/（轻-重-轻）", "banana", "🥕 carrot /ˈkærət/（重-轻）", "carrot"],
    ],
  },
  "en-s4-03": {
    tag: "🎙️ 第四阶 · 清浊辅音摸喉咙对比台（左：🌬️清音只送气 / 右：📳浊音震声带）",
    pairs: [
      ["🌬️ pig /pɪɡ/（清音 /p/）", "pig", "📳 big /bɪɡ/（浊音 /b/）", "big"],
      ["🌬️ coat /kəʊt/（清音 /k/）", "coat", "📳 goat /ɡəʊt/（浊音 /ɡ/）", "goat"],
      ["🌬️ six /sɪks/（清音 /s/）", "six", "📳 zoo /zuː/（浊音 /z/）", "zoo"],
    ],
  },
  "en-s4-04": {
    tag: "🎙️ 第四阶 · 咬舌音 /θ/-/ð/ 与易混摩擦音对比台",
    pairs: [
      ["👅 three /θriː/（轻咬舌尖吹气）", "three", "🌳 tree /triː/（不咬舌微卷）", "tree"],
      ["👔 shirt /ʃɜːt/（撅嘴嘘声 /ʃ/）", "shirt", "👗 skirt /skɜːt/（平唇连缀 /sk/）", "skirt"],
      ["👄 mouth /maʊθ/（咬舌收尾）", "mouth", "🐭 mouse /maʊs/（平唇 /s/ 收尾）", "mouse"],
    ],
  },
  "en-s4-05": {
    tag: "🎙️ 第四阶 · 后鼻音 /ŋ/、静默隐身字母与辅元连读对比台",
    pairs: [
      ["🐘 sing /sɪŋ/（后鼻共鸣不加“格”）", "sing", "🌱 spring /sprɪŋ/（春天后鼻音）", "spring"],
      ["🐑 lamb /læm/（末尾 b 静默不读）", "lamb", "🚶 walk /wɔːk/（中间 l 静默不读）", "walk"],
      ["🔗 Put‿on your coat.（t+on连读）", "Put on your coat.", "🔗 Look‿at my balloon!（k+at连读）", "Look at my balloon!"],
    ],
  },
};

export function ipaCalibrationLabWidget(lesson) {
  const cfg = IPA_LAB_DATA[lesson.id];
  if (!cfg) return "";
  return `<div class="vis-box" data-ipa-lab style="margin-bottom:10px">
    <div class="vis-tag">${esc(cfg.tag)}</div>
    <div style="display:grid;gap:8px;margin-top:8px">
      ${cfg.pairs.map(([lb1, say1, lb2, say2]) => `<div class="grid2" style="gap:8px">
        <button type="button" class="chip-btn" data-say-inline="${esc(say1)}" style="justify-content:flex-start;text-align:left;padding:8px 10px">🔊 ${esc(lb1)}</button>
        <button type="button" class="chip-btn" data-say-inline="${esc(say2)}" style="justify-content:flex-start;text-align:left;padding:8px 10px">🔊 ${esc(lb2)}</button>
      </div>`).join("")}
    </div>
  </div>`;
}

// 全通识素质 39 节非英语课 -> 围绕英语六阶主逻辑的三档同频双语浸润映射表
const CLIL_LITERACY_MAP = {
  "pro-01": {
    words: [["⭐", "star", "星星(S)"], ["🔟", "ten", "十(T)"], ["🔢", "count", "数数(C)"]],
    phonics: ["st-ar → star /stɑː/", "t-e-n → ten /ten/"],
    sent: ["Eight plus two equals ten! Let's count!", "8 加 2 等于 10！让我们数一数！"],
  },
  "pro-02": {
    words: [["🕖", "clock", "钟表(C)"], ["🌅", "morning", "早晨(M)"], ["🌙", "night", "夜晚(N)"]],
    phonics: ["cl-o-ck → clock /klɒk/", "n-igh-t → night /naɪt/"],
    sent: ["What time is it? It's seven o'clock!", "现在几点了？7 点整！"],
  },
  "pro-03": {
    words: [["🎒", "bag", "Bb /b/ 书包"], ["🐷", "pig", "Pp /p/ 小猪"], ["🐶", "dog", "Dd /d/ 小狗"]],
    phonics: ["b-a-g /bæɡ/ · p-i-g /pɪɡ/ · m-u-m /mʌm/ · n-o-se /nəʊz/"],
    sent: ["A big pig and a cute dog!", "汉语拼音声母与英语辅音唇齿部位遥相呼应！"],
  },
  "pro-04": {
    words: [["☀️", "sun", "太阳(S)"], ["🌙", "moon", "月亮(M)"], ["💧", "water", "水(W)"], ["🌳", "tree", "木/树(T)"]],
    phonics: ["s-u-n → sun /sʌn/", "m-oo-n → moon /muːn/", "tr-ee → tree /triː/"],
    sent: ["Look at the sun, the moon and the green tree!", "看太阳、月亮和绿树！"],
  },
  "pro-06": {
    words: [["🔟", "ten", "十(T)"], ["5️⃣", "five", "五(F)"], ["6️⃣", "six", "六(S)"]],
    phonics: ["f-i_e-v → five /faɪv/", "s-i-x → six /sɪks/"],
    sent: ["Ten minus two equals eight!", "10 减 2 等于 8！"],
  },
  "pro-07": {
    words: [["🟡", "circle", "圆形(C)"], ["🟦", "square", "正方形(S)"], ["🔺", "triangle", "三角形(T)"]],
    phonics: ["circle /ˈsɜːkl/", "square /skweə/", "triangle /ˈtraɪæŋɡl/"],
    sent: ["I see a circle, a square and a triangle!", "我看见一个圆形、正方形和三角形！"],
  },
  "pro-08": {
    words: [["🌙", "moon", "明月(M)"], ["🌸", "flower", "春花(F)"], ["🐦", "bird", "啼鸟(B)"]],
    phonics: ["m-oo-n → moon /muːn/", "b-ir-d → bird /bɜːd/"],
    sent: ["Look at the bright moon and happy birds!", "古诗里的明月与春鸟，用英语也能描绘！"],
  },
  "pro-17": {
    words: [["💴", "money", "钱币(M)"], ["🔟", "ten", "十元(T)"], ["5️⃣", "five", "五元(F)"]],
    phonics: ["money /ˈmʌni/", "f-i_e-v → five /faɪv/"],
    sent: ["How much is it? Ten yuan, please!", "这个多少钱？请付十元！"],
  },
  "pro-18": {
    words: [["🔴", "red", "红(R)"], ["🔵", "blue", "蓝(B)"], ["🔢", "next", "下一个(N)"]],
    phonics: ["r-e-d → red /red/", "bl-ue → blue /bluː/"],
    sent: ["Red, blue, red, blue — what comes next?", "红、蓝、红、蓝——接下来是什么？"],
  },
  "pro-19": {
    words: [["🍎", "apple", "Aa /æ/"], ["🥚", "egg", "Ee /e/"], ["🍊", "orange", "Oo /ɒ/"]],
    phonics: ["英语五大元音字母 A · E · I · O · U 就像拼音里的韵母核心！"],
    sent: ["A, E, I, O, U — every word needs a vowel!", "每个英语单词都离不开元音宝贝！"],
  },
  "pro-20": {
    words: [["🐄", "a cow", "一头奶牛"], ["🐱", "a cat", "一只小猫"], ["📚", "two books", "两本书"]],
    phonics: ["c-ow → cow /kaʊ/", "c-a-t → cat /kæt/"],
    sent: ["A cow, a cat and two nice books!", "英语单数前面用 a/an，两个以上加复数 s！"],
  },
  "pro-21": {
    words: [["🐘", "big", "大的(B)"], ["🔥", "hot", "热的(H)"], ["❄️", "cold", "冷的(C)"]],
    phonics: ["b-i-g /bɪɡ/ ↔ small /smɔːl/", "h-o-t /hɒt/ ↔ cold /kəʊld/"],
    sent: ["Big and small, hot and cold, stand up and sit down!", "大与小、热与冷、起立与坐下！"],
  },
  "pro-22": {
    words: [["📦", "box", "方盒/方块(B)"], ["🔺", "up", "上层(U)"], ["🔢", "four", "四块(F)"]],
    phonics: ["b-o-x → box /bɒks/", "u-p → up /ʌp/"],
    sent: ["Let's count the blocks! Four blocks!", "让我们数数积木块！一共四块！"],
  },
  "pro-23": {
    words: [["🔺", "triangle", "三角形"], ["🟦", "square", "正方形"], ["👀", "look", "仔细看"]],
    phonics: ["l-oo-k → look /lʊk/", "c-ou-nt → count /kaʊnt/"],
    sent: ["How many triangles can you see?", "你能数出多少个三角形？"],
  },
  "pro-24": {
    words: [["🍎", "apple", "苹果(A)"], ["🍌", "banana", "香蕉(B)"], ["⚖️", "equal", "相等(E)"]],
    phonics: ["apple /ˈæpl/", "banana /bəˈnɑːnə/（轻-重-轻）"],
    sent: ["One big melon equals two pineapples!", "一个大西瓜等于两个菠萝一样重！"],
  },
  "pro-25": {
    words: [["1️⃣", "one", "一"], ["2️⃣", "two", "二"], ["3️⃣", "three", "三"], ["4️⃣", "four", "四"]],
    phonics: ["th-r-ee → three /θriː/（轻咬舌尖）"],
    sent: ["One, two, three, four — every row has four numbers!", "四宫数独每行都有 1 到 4！"],
  },
  "pro-26": {
    words: [["🔺", "triangle", "三角形"], ["🟦", "square", "正方形"], ["🐱", "cat", "小猫剪影"]],
    phonics: ["c-a-t → cat /kæt/", "f-i-sh → fish /fɪʃ/"],
    sent: ["I can make a cat and a rocket with seven shapes!", "我能用七巧板拼出小猫和小火箭！"],
  },
  "pro-27": {
    words: [["👀", "eyes", "眼睛(E)"], ["1️⃣", "one", "从1开始"], ["9️⃣", "nine", "找到9"]],
    phonics: ["n-i_e-n → nine /naɪn/（Magic-e）"],
    sent: ["Are you ready? Find one to nine — go!", "准备好了吗？按顺序从 1 找到 9！"],
  },
  "pro-28": {
    words: [["🐘", "big", "大圆盘"], ["🐭", "small", "小圆盘"], ["7️⃣", "seven", "最少7步"]],
    phonics: ["b-i-g → big /bɪɡ/", "seven /ˈsevn/"],
    sent: ["Small disk on the big disk — seven steps, well done!", "小盘叠在大盘上，七步通关干得漂亮！"],
  },
  "gen-01": {
    words: [["🌱", "spring", "春天(S)"], ["☀️", "summer", "夏天(S)"], ["🍂", "autumn", "秋天(A)"], ["❄️", "winter", "冬天(W)"]],
    phonics: ["spr-i-ng /sprɪŋ/（后鼻音）", "c-o-ld /kəʊld/"],
    sent: ["Spring is warm and winter is cold!", "春天暖洋洋，冬天冷飕飕！"],
  },
  "gen-02": {
    words: [["☀️", "sun", "太阳(S)"], ["🌍", "Earth", "地球(E)"], ["⭐", "star", "恒星(S)"]],
    phonics: ["s-u-n → sun /sʌn/", "st-ar → star /stɑː/"],
    sent: ["Eight planets go around the hot sun!", "八大行星围绕炽热的太阳旋转！"],
  },
  "gen-03": {
    words: [["🐦", "bird", "小鸟(B)"], ["🐟", "fish", "小鱼(F)"], ["🐼", "panda", "大熊猫(P)"]],
    phonics: ["f-i-sh → fish /fɪʃ/（sh组合）", "tr-ee → tree /triː/"],
    sent: ["Birds live in the green trees and fish swim in water!", "小鸟住在绿树上，鱼儿游在水里！"],
  },
  "gen-04": {
    words: [["👁️", "eyes", "眼睛(E)"], ["✋", "hands", "双手(H)"], ["🦷", "teeth", "牙齿(T)"]],
    phonics: ["h-a-nd → hand /hænd/", "t-ee-th → teeth /tiːθ/（咬舌收尾）"],
    sent: ["Wash your hands and brush your teeth!", "勤洗小手，早晚刷牙！"],
  },
  "gen-05": {
    words: [["🏮", "red", "喜庆红(R)"], ["🥮", "moon", "中秋月(M)"], ["🐉", "dragon", "中国龙(D)"]],
    phonics: ["r-e-d → red /red/", "m-oo-n → moon /muːn/"],
    sent: ["Happy Spring Festival! Look at the bright full moon!", "春节快乐！看中秋圆圆的明月！"],
  },
  "gen-06": {
    words: [["💧", "water", "水(W)"], ["☁️", "cloud", "云朵(C)"], ["🌧️", "rain", "雨(R)"], ["❄️", "snow", "雪(S)"]],
    phonics: ["r-ai-n → rain /reɪn/", "cl-ou-d → cloud /klaʊd/"],
    sent: ["Water drops go up into the white cloud and fall as rain!", "小水滴升上白云，又化作雨水落下！"],
  },
  "gen-07": {
    words: [["🦖", "big", "巨大的(B)"], ["🥚", "egg", "恐龙蛋(E)"], ["🦴", "bone", "骨骼化石(B)"]],
    phonics: ["e-gg → egg /eɡ/", "b-o_e-n → bone /bəʊn/（Magic-e）"],
    sent: ["Look at the dinosaur! It is very big!", "看那只恐龙！它非常巨大！"],
  },
  "gen-08": {
    words: [["🌱", "seed", "种子(S)"], ["🌳", "tree", "大树(T)"], ["🌸", "flower", "花朵(F)"]],
    phonics: ["s-ee-d → seed /siːd/", "fl-ow-er → flower /ˈflaʊə/"],
    sent: ["Seeds need water and sun to grow!", "小种子需要水和阳光才能长大！"],
  },
  "gen-09": {
    words: [["🌱", "spring", "立春(S)"], ["❄️", "snow", "大雪(S)"], ["🇨🇳", "China", "中国(C)"]],
    phonics: ["Ch-i-na → China /ˈtʃaɪnə/（ch组合）"],
    sent: ["I love China! Look at the Great Wall!", "我爱中国！看雄伟的万里长城！"],
  },
  "exp-04": {
    words: [["🔥", "hot", "烫/火(H)"], ["🛑", "stop", "停住(S)"], ["⚠️", "Watch out!", "当心"]],
    phonics: ["h-o-t → hot /hɒt/", "st-o-p → stop /stɒp/"],
    sent: ["Watch out! It's hot — don't touch!", "当心！很烫，千万别摸插座和火源！"],
  },
  "exp-05": {
    words: [["💧", "water", "水边(W)"], ["🏊", "swim", "游泳(S)"], ["🆘", "Help!", "救命求助"]],
    phonics: ["sw-i-m → swim /swɪm/", "h-e-lp → help /help/"],
    sent: ["Don't swim alone! Call an adult for help!", "绝不独自下水，遇险呼叫大人帮忙！"],
  },
  "exp-06": {
    words: [["🌧️", "rain", "暴雨(R)"], ["🌳", "tree", "远离孤树(T)"], ["🛡️", "safe", "安全的(S)"]],
    phonics: ["r-ai-n → rain /reɪn/", "s-a_e-f → safe /seɪf/（Magic-e）"],
    sent: ["Stay calm and keep your head safe!", "遇到震情雷雨保持冷静，护住头部保安全！"],
  },
  "exp-07": {
    words: [["🎒", "bag", "书包(B)"], ["📚", "book", "课本(B)"], ["✏️", "pencil", "铅笔(P)"], ["🧴", "bottle", "水壶(B)"]],
    phonics: ["b-a-g → bag /bæɡ/", "b-oo-k → book /bʊk/"],
    sent: ["What's in your bag? Books, a pencil and a bottle!", "你书包里有什么？书本、铅笔和水壶！"],
  },
  "q-01": {
    words: [["😊", "happy", "开心(H)"], ["😠", "angry", "生气(A)"], ["🌬️", "breath", "呼吸(B)"]],
    phonics: ["happy /ˈhæpi/（梅花音 /æ/）", "breath /breθ/（咬舌 /θ/）"],
    sent: ["When I feel angry, I take a deep breath!", "当我生气时，先做个深呼吸平复心情！"],
  },
  "q-02": {
    words: [["🎤", "sing", "唱歌(S)"], ["💃", "dance", "跳舞(D)"], ["🎹", "music", "音乐(M)"]],
    phonics: ["s-i-ng → sing /sɪŋ/（后鼻音）", "music /ˈmjuːzɪk/"],
    sent: ["I can sing and play sweet music!", "我会唱歌，也会弹奏美妙的音乐！"],
  },
  "q-04": {
    words: [["🔴", "red", "红(R)"], ["🟡", "yellow", "黄(Y)"], ["🔵", "blue", "蓝(B)"], ["🟠", "orange", "橙(O)"]],
    phonics: ["r-e-d /red/ · gr-ee-n /ɡriːn/ · orange /ˈɒrɪndʒ/"],
    sent: ["Red and yellow make orange! Blue and yellow make green!", "红加黄变橙，蓝加黄变绿！"],
  },
  "q-06": {
    words: [["👏", "clap", "拍手(C)"], ["🏃", "fast", "快拍(F)"], ["🐢", "slow", "慢拍(S)"]],
    phonics: ["cl-a-p → clap /klæp/", "sl-ow → slow /sləʊ/"],
    sent: ["Clap your hands — one, two, three, four!", "跟着强弱节拍拍拍手：一、二、三、四！"],
  },
  "q-08": {
    words: [["☀️", "warm", "暖色(W)"], ["❄️", "cool", "冷色(C)"], ["🎨", "colourful", "五彩缤纷"]],
    phonics: ["colourful /ˈkʌləfl/（重音在首音节）"],
    sent: ["Look at my picture! It's colourful and nice!", "看我的画！色彩丰富真好看！"],
  },
  "q-09": {
    words: [["🦋", "butterfly", "对称蝴蝶(B)"], ["✂️", "cut", "裁剪(C)"], ["🎨", "draw", "描绘(D)"]],
    phonics: ["c-u-t → cut /kʌt/", "dr-aw → draw /drɔː/"],
    sent: ["Look! A cute butterfly — left and right are the same!", "看这只可爱的剪纸蝴蝶，左右完全对称！"],
  },
  "q-10": {
    words: [["🎶", "song", "乐曲(S)"], ["🥁", "drum", "鼓点(D)"], ["👏", "Great!", "真棒"]],
    phonics: ["s-o-ng → song /sɒŋ/（后鼻音）", "dr-u-m → drum /drʌm/"],
    sent: ["Listen to the Chinese music. It's beautiful!", "听这段中国传统民乐，真优美！"],
  },
  "cn-sw-01": {
    words: [["☀️", "sun", "日(S)"], ["🌙", "moon", "月(M)"], ["💧", "water", "水(W)"], ["🌳", "tree", "木(T)"]],
    phonics: ["s-u-n → sun /sʌn/", "m-oo-n → moon /muːn/"],
    sent: ["Look at the sun, the moon and the green tree!", "古人画日月山水，英语也能同频说出它们！"],
  },
  "cn-sw-02": {
    words: [["👁️", "eyes", "目(E)"], ["✋", "hands", "手(H)"], ["🐦", "bird", "鸟(B)"]],
    phonics: ["h-a-nd → hand /hænd/", "b-ir-d → bird /bɜːd/"],
    sent: ["Look! A cute bird is singing in the bamboo!", "看！一只可爱的小鸟在翠竹间歌唱！"],
  },
  "cn-sw-03": {
    words: [["👶", "child", "孩(C)"], ["😊", "happy", "欢笑(H)"], ["🏠", "home", "家(H)"]],
    phonics: ["ch-i-ld → child /tʃaɪld/", "h-o_e-m → home /həʊm/"],
    sent: ["A happy child in a warm and safe home!", "温暖平安的家园里，住着咯咯欢笑的好孩子！"],
  },
  "cn-sw-04": {
    words: [["🌳", "trees", "林森(T)"], ["👀", "look", "手搭目看(L)"], ["🎵", "sing", "鸟鸣(S)"]],
    phonics: ["tr-ee-s → trees /triːz/", "l-oo-k → look /lʊk/"],
    sent: ["Look at the green trees! Listen to the birds!", "手搭凉棚看绿林，侧耳倾听百鸟鸣！"],
  },
  "cn-sw-05": {
    words: [["💧", "clear", "清澈(C)"], ["☀️", "sunny", "晴朗(S)"], ["💭", "think", "思考(T)"]],
    phonics: ["s-u-nn-y → sunny /ˈsʌni/", "th-i-nk → think /θɪŋk/"],
    sent: ["It's a sunny day! Let's think and be honest!", "晴朗好天气，勤于思考、真诚守信！"],
  },
  "cn-sw-06": {
    words: [["🚶", "walk", "迈步(W)"], ["🌱", "spring", "春天(S)"], ["☀️", "warm", "温暖(W)"]],
    phonics: ["w-al-k → walk /wɔːk/（l静默）", "spr-i-ng → spring /sprɪŋ/"],
    sent: ["Spring is warm! Let's walk far along the road!", "春光温暖，迈开坚定的脚步走向远方！"],
  },
  "cn-sw-07": {
    words: [["📚", "learn", "学习(L)"], ["🕊️", "fly", "振翅习飞(F)"], ["🎶", "music", "礼乐(M)"]],
    phonics: ["fl-y → fly /flaɪ/", "music /ˈmjuːzɪk/"],
    sent: ["Learn and practice every day like a little bird!", "像迎着朝阳练飞的小鸟一样天天学习与练习！"],
  },
  "cn-sw-08": {
    words: [["📚", "book", "书册(B)"], ["✏️", "pen", "笔墨(P)"], ["🇨🇳", "China", "家国(C)"]],
    phonics: ["b-oo-k → book /bʊk/", "Ch-i-na → China /ˈtʃaɪnə/"],
    sent: ["I love China! Read good books and be brave!", "胸怀家国美德，勤读好书、勇敢担当！"],
  },
};

export function clilBilingualCapsuleWidget(lesson, forceTier = "") {
  const entry = CLIL_LITERACY_MAP[lesson.id] || {
    words: [["⭐", "star", "星标(S)"], ["📚", "book", "知识(B)"], ["👏", "Great!", "太棒了"]],
    phonics: ["st-ar → star /stɑː/", "b-oo-k → book /bʊk/"],
    sent: ["Let's explore and learn together! Well done!", "让我们用双语一起探索新知识！"],
  };
  const enStage = Number(lesson.english_current_stage) || 1;
  const defaultTier = enStage >= 5 ? "t3" : enStage >= 3 ? "t2" : "t1";
  const tier = forceTier || defaultTier;

  let innerHtml = "";
  if (tier === "t1") {
    innerHtml = `<div class="chips-wrap" style="margin-top:6px">
      ${entry.words.map(([em, en, zh]) => `<button type="button" class="chip-btn" data-say-inline="${esc(en)}">${em} <b>${esc(en)}</b> <span class="muted" style="font-size:12px">${esc(zh)}</span></button>`).join("")}
    </div>`;
  } else if (tier === "t2") {
    innerHtml = `<div class="chips-wrap" style="margin-top:6px">
      ${entry.phonics.map((ph, idx) => {
        const w = (entry.words[idx] && entry.words[idx][1]) || entry.words[0][1];
        return `<button type="button" class="chip-btn" data-say-inline="${esc(w)}">🧩 <code>${esc(ph)}</code> 🔊</button>`;
      }).join("")}
    </div>`;
  } else {
    innerHtml = `<div class="row spread" style="background:#f5faff;border:1px solid #cfe1f5;border-radius:12px;padding:8px 12px;margin-top:6px;gap:8px">
      <div>
        <div style="font-weight:800;color:#123d73;font-size:15px">“${esc(entry.sent[0])}”</div>
        <div class="muted" style="font-size:12.5px">${esc(entry.sent[1])}</div>
      </div>
      <button type="button" class="btn small go" data-say-inline="${esc(entry.sent[0])}" style="min-height:34px;padding:4px 12px">🔊 听金句</button>
    </div>`;
  }

  return `<div class="vis-box" data-clil-capsule data-lesson-id="${esc(lesson.id)}" data-subject="${esc(lesson.subject || "")}" data-en-stage="${enStage}" style="margin-top:10px;border-style:dashed;border-color:#9fc2e8;background:#fbfdff">
    <div class="row spread" style="gap:6px;flex-wrap:wrap">
      <span class="vis-tag" style="background:#e6f1fc;color:#154c8a">🌐 通识英语同频角（围绕英语第 ${enStage} 阶主逻辑自动匹配）</span>
      <div class="row" style="gap:4px">
        <button type="button" class="chip-btn ${tier === "t1" ? "on" : ""}" data-clil-tier="t1" style="font-size:12px;padding:3px 8px">① 词与首音</button>
        <button type="button" class="chip-btn ${tier === "t2" ? "on" : ""}" data-clil-tier="t2" style="font-size:12px;padding:3px 8px">② 拼读音标</button>
        <button type="button" class="chip-btn ${tier === "t3" ? "on" : ""}" data-clil-tier="t3" style="font-size:12px;padding:3px 8px">③ 学科金句</button>
      </div>
    </div>
    ${innerHtml}
  </div>`;
}

export function renderEnglishSlaSpineBoard(slaInfo, enLessons = [], originQuery = "", isParent = false, gameNames = {}) {
  const curStage = Number(slaInfo?.current_stage) || 1;
  const stages = slaInfo?.stages || [];
  const campLinks = {
    1: ["#/english-quest/battle", "⚔️ 去训练营·听音词卡对战"],
    2: ["#/english-quest/album", "📒 去训练营·词卡首字母图鉴"],
    3: ["#/english-quest/chase", "🧀 去训练营·拼读与拼句追奶酪"],
    4: ["#/english-quest/speak", "🎤 去训练营·跟我说发音比对"],
    5: ["#/english-quest/talk", "🎭 去训练营·41场情景世界对话"],
    6: ["#/sector/literacy?group=" + encodeURIComponent("自然数理"), "🌐 去通识数理/科学体验CLIL双语角"],
  };

  const renderLessonChipCard = (l) => {
    const roleTag = l.en_role === "textbook"
      ? `<span class="chip" style="background:#eef5ff;color:#1b579c;border-color:#bdd6f5">📘 译林同步辅助</span>`
      : `<span class="chip" style="background:#fff4dc;color:#8a4f06;border-color:#f0cf8e">🌟 主干必修</span>`;
    const stPill = `<span class="stage-pill ${l.stage === "G1B" ? "g1b" : ""}">${esc(l.stage)}${l.early_unlocked ? " · 提前解锁" : ""}</span>`;
    if (l.unlocked || isParent) {
      const cls = l.graduated ? "graduated" : (l.stars > 0 ? "done" : "");
      return `<a class="card ${cls}" data-lesson-link="${esc(l.id)}" style="--c:#2374c7" href="#/lesson/${esc(l.id)}${originQuery}">
        <div class="row" style="gap:5px;padding-right:${l.graduated || l.stars > 0 ? "76px" : "0"}">
          ${roleTag}${stPill}
        </div>
        <div class="t" style="margin-top:6px">${esc(l.title)}</div>
        <div class="row spread" style="margin-top:4px">
          <span class="muted">${esc(gameNames[l.game] || "听力互动")}</span>
          <span class="stars">${"★".repeat(l.stars) + "☆".repeat(Math.max(0, 3 - l.stars))}</span>
        </div>
      </a>`;
    }
    const lockHint = (l.prereq && l.prereq.length)
      ? `掌握上一阶基础（${l.prereq.join("、")}）后循序解锁`
      : "完成本阶上一站主干课后循序解锁";
    return `<div class="card locked">
      <div class="row spread">
        <div class="row" style="gap:5px">${roleTag}${stPill}</div>
        <span>🔒</span>
      </div>
      <div class="t" style="margin-top:6px">${esc(l.title)}</div>
      <div class="muted" style="font-size:13px">${esc(lockHint)}</div>
    </div>`;
  };

  return `<div data-en-sla-board style="display:grid;gap:14px">
    <section class="panel" style="background:linear-gradient(135deg,#f3f9ff,#fffcf2);border:1.5px solid #bdd6f2">
      <div class="row spread" style="gap:10px;flex-wrap:wrap">
        <div>
          <span class="story-badge">🧭 英语通识 · 六阶科学习得总纲（主逻辑统领 · 课程与教材分层挂载）</span>
          <h3 style="margin:6px 0 3px;font-size:19.5px">当前处于第 ${curStage} 阶 · 循序渐进、有节奏、有规律</h3>
          <div class="muted" style="font-size:13.5px">推荐节奏：每次 10–12 分钟「听音磨耳 → 主干拼读/音标闯关 → 译林情景应用」，其余通识学科已同步开启第 ${curStage} 阶同频双语能量角 🌐</div>
        </div>
        <div class="chips-wrap">
          ${stages.map((st) => `<span class="chip" style="${st.stage === curStage
            ? "background:#2374c7;color:#fff;border-color:#2374c7;font-weight:800"
            : st.done > 0 ? "background:#dff4e8;color:#0e5a36;border-color:#9fd8b8" : ""}">${st.icon} ${esc(st.code)}（${st.done}/${st.total}）</span>`).join("")}
        </div>
      </div>
    </section>

    ${stages.map((st) => {
      const stLessons = enLessons.filter((l) => Number(l.en_stage) === Number(st.stage));
      const backbones = stLessons.filter((l) => l.en_role !== "textbook");
      const textbooks = stLessons.filter((l) => l.en_role === "textbook");
      const camp = campLinks[st.stage];
      const isActive = Number(st.stage) === curStage;
      return `<section class="panel" style="${isActive ? "border:2px solid #2374c7" : ""}">
        <div class="row spread" style="gap:8px;flex-wrap:wrap">
          <div>
            <div class="row" style="gap:8px">
              <span class="story-badge">${st.icon} 阶梯 ${st.stage} / 6 · ${esc(st.en_name)}</span>
              ${isActive ? `<span class="grad-pill">🚀 当前主修阶梯</span>` : ""}
              <span class="chip">已闯 ${st.done} / ${st.total} 站${st.graduated ? ` · 🌟 ${st.graduated} 星标` : ""}</span>
            </div>
            <h3 style="margin:6px 0 2px">${esc(st.name)}</h3>
            <div class="muted" style="font-size:13.5px"><b>本阶科学目标</b>：${esc(st.goal)}</div>
            <div class="muted" style="font-size:13px;margin-top:2px;color:#1c5a99">⏱️ <b>规律学习节奏</b>：${esc(st.rhythm)}</div>
          </div>
          ${camp ? `<a class="chip-btn" href="${camp[0]}">${esc(camp[1])} ›</a>` : ""}
        </div>

        ${backbones.length ? `<div style="margin-top:10px">
          <div style="font-weight:800;font-size:14px;color:#163d66;margin-bottom:6px">🌟 本阶核心主干课（按序稳步闯关 · 共 ${backbones.length} 站）</div>
          <div class="grid">${backbones.map(renderLessonChipCard).join("")}</div>
        </div>` : ""}

        ${textbooks.length ? `<details style="margin-top:12px;background:#f7faff;border:1px solid #d5e4f5;border-radius:14px;padding:10px 14px" ${st.stage === 5 ? "open" : ""}>
          <summary style="cursor:pointer;font-weight:800;color:#174982">📘 配套辅助 · 译林版小学《英语》一年级上册(1A) & 下册(1B) 全 ${textbooks.length} 单元情景实战舱（随时同步校内进度）</summary>
          <div class="grid" style="margin-top:10px">${textbooks.map(renderLessonChipCard).join("")}</div>
        </details>` : ""}
      </section>`;
    }).join("")}
  </div>`;
}
