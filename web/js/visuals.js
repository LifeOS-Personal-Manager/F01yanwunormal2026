// 一年级可视化交互教具、星际闯关航线图、荣誉勋章墙与家长六维能力雷达（纯原生 SVG + Web Audio，100% CSP 合规）。

import { playPianoNote, playDrumBeat, playSfx } from "./sfx.js?v=20261211g";
import { speak } from "./speech.js?v=20261211g";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const PIANO_NOTES = [
  { num: "1", sol: "do", freq: 261.63, color: "#ff5a5f" },
  { num: "2", sol: "re", freq: 293.66, color: "#ff9a3c" },
  { num: "3", sol: "mi", freq: 329.63, color: "#ffd13b" },
  { num: "4", sol: "fa", freq: 349.23, color: "#38d97a" },
  { num: "5", sol: "sol", freq: 392.00, color: "#2ce0d0" },
  { num: "6", sol: "la", freq: 440.00, color: "#3aa0ff" },
  { num: "7", sol: "si", freq: 493.88, color: "#9b6bff" },
  { num: "1̇", sol: "高do", freq: 523.25, color: "#ff6ec7" },
];

// ---------- 1. 数学：十格阵 & 凑十/破十分解图 ----------
function tenFrameSVG(a, b, mode = "add") {
  if (mode === "add") {
    const sum = a + b;
    const fill1 = Math.min(10, a);
    const borrow = Math.max(0, Math.min(10 - fill1, b));
    const rem = Math.max(0, sum - 10);
    const frame = (cells) => `
      <g>
        <rect x="0" y="0" width="160" height="68" rx="8" fill="#0b1729" stroke="#2d5488" stroke-width="2"/>
        ${[1, 2, 3, 4].map((k) => `<line x1="${k * 32}" y1="0" x2="${k * 32}" y2="68" stroke="#23426d"/>`).join("")}
        <line x1="0" y1="34" x2="160" y2="34" stroke="#23426d"/>
        ${cells.map((color, idx) => {
          if (!color) return "";
          const cx = (idx % 5) * 32 + 16;
          const cy = Math.floor(idx / 5) * 34 + 17;
          return `<circle cx="${cx}" cy="${cy}" r="11" fill="${color}"/>`;
        }).join("")}
      </g>`;
    const c1 = Array.from({ length: 10 }, (_, i) => (i < fill1 ? "#38e1ff" : i < fill1 + borrow ? "#ff9a3c" : ""));
    const c2 = Array.from({ length: 10 }, (_, i) => (i < rem ? "#ff9a3c" : ""));
    const showSecond = sum > 10;
    const w = showSecond ? 350 : 180;
    const hint = sum > 10 && a < 10 && b < 10
      ? `凑十法：把 ${b} 拆成 ${10 - a} 和 ${rem}，先凑 ${a} + ${10 - a} = 10，再算 10 + ${rem} = ${sum}`
      : `${a} 个蓝球加 ${b} 个橙球，一共 ${sum} 个`;
    return `<div class="vis-box">
      <div class="vis-tag">十格能量阵 · 一眼看懂数量</div>
      <svg viewBox="0 0 ${w} 82" class="vis-svg" style="max-width:${w}px">
        <g transform="translate(10,7)">${frame(c1)}</g>
        ${showSecond ? `<g transform="translate(180,7)">${frame(c2)}</g>` : ""}
      </svg>
      <div class="vis-caption">${esc(hint)}</div>
    </div>`;
  }
  // 减法 / 破十法
  const diff = Math.max(0, a - b);
  const c1 = Array.from({ length: 10 }, (_, i) => (a > 10 ? (i < 10 - b ? "#38e1ff" : "rgba(255,90,78,.28)") : (i < diff ? "#38e1ff" : i < a ? "rgba(255,90,78,.28)" : "")));
  const c2 = Array.from({ length: 10 }, (_, i) => (i < Math.max(0, a - 10) ? "#ffc83d" : ""));
  const showSecond = a > 10;
  const w = showSecond ? 350 : 180;
  const crossed = (cells) => `
    <g>
      <rect x="0" y="0" width="160" height="68" rx="8" fill="#0b1729" stroke="#2d5488" stroke-width="2"/>
      ${[1, 2, 3, 4].map((k) => `<line x1="${k * 32}" y1="0" x2="${k * 32}" y2="68" stroke="#23426d"/>`).join("")}
      <line x1="0" y1="34" x2="160" y2="34" stroke="#23426d"/>
      ${cells.map((color, idx) => {
        if (!color) return "";
        const cx = (idx % 5) * 32 + 16;
        const cy = Math.floor(idx / 5) * 34 + 17;
        const gone = color.startsWith("rgba");
        return `<circle cx="${cx}" cy="${cy}" r="11" fill="${color}" stroke="${gone ? "#ff5a4e" : "none"}" stroke-dasharray="${gone ? "3 2" : "none"}"/>
          ${gone ? `<line x1="${cx - 7}" y1="${cy - 7}" x2="${cx + 7}" y2="${cy + 7}" stroke="#ff5a4e" stroke-width="2.2"/>` : ""}`;
      }).join("")}
    </g>`;
  const hint = a > 10 && b < 10 && a - 10 < b
    ? `破十法：把 ${a} 分成 10 和 ${a - 10}，先算 10 − ${b} = ${10 - b}，再加 ${a - 10} = ${diff}`
    : `从 ${a} 个里划掉 ${b} 个，还剩 ${diff} 个`;
  return `<div class="vis-box">
    <div class="vis-tag">十格消去图 · 减法看得见</div>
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
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#5c85b8" stroke-width="2"/>
      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="#eaf3ff" font-size="13" font-weight="700">${n}</text>`;
  }).join("");
  return `<svg viewBox="0 0 140 140" class="vis-clock" aria-label="${esc(label || `${hour}时${minute ? minute + "分" : ""}`)}">
    <circle cx="70" cy="70" r="64" fill="#0d1c33" stroke="#38e1ff" stroke-width="3.5"/>
    <circle cx="70" cy="70" r="59" fill="none" stroke="#1e3a63" stroke-width="1"/>
    ${ticks}
    <line x1="70" y1="70" x2="70" y2="41" stroke="#ff9a3c" stroke-width="5" stroke-linecap="round" transform="rotate(${hourDeg} 70 70)"/>
    <line x1="70" y1="70" x2="70" y2="25" stroke="#38e1ff" stroke-width="3.2" stroke-linecap="round" transform="rotate(${minDeg} 70 70)"/>
    <circle cx="70" cy="70" r="4.5" fill="#ffc83d"/>
  </svg>`;
}

// ---------- 3. 数学思维：3D 等轴测立体积木堆 ----------
function isoCube(gx, gy, gz, fill = "#38e1ff", ghost = false) {
  // 等轴测坐标投影：x向右前，y向左前，z向上
  const sx = 130 + (gx - gy) * 24;
  const sy = 104 + (gx + gy) * 13 - gz * 26;
  const op = ghost ? 'fill-opacity="0.32" stroke-dasharray="3 2"' : "";
  return `<g ${op}>
    <polygon points="${sx},${sy - 26} ${sx + 24},${sy - 13} ${sx},${sy} ${sx - 24},${sy - 13}" fill="${fill}" stroke="#091322" stroke-width="1.4"/>
    <polygon points="${sx - 24},${sy - 13} ${sx},${sy} ${sx},${sy + 26} ${sx - 24},${sy + 13}" fill="#1f9ac4" stroke="#091322" stroke-width="1.4"/>
    <polygon points="${sx},${sy} ${sx + 24},${sy - 13} ${sx + 24},${sy + 13} ${sx},${sy + 26}" fill="#126a91" stroke="#091322" stroke-width="1.4"/>
  </g>`;
}

function blocks3DWidget(xray = false) {
  // 典型一年级经典“墙角 4 块积木（底下藏着 1 块）”：底面 (0,0,0)[被挡住], (1,0,0), (0,1,0) + 顶层 (0,0,1)
  const cubes = [
    isoCube(0, 0, 0, xray ? "#ffc83d" : "#38e1ff", xray),
    isoCube(1, 0, 0, xray ? "#38e1ff" : "#38e1ff", xray),
    isoCube(0, 1, 0, xray ? "#38e1ff" : "#38e1ff", xray),
    isoCube(0, 0, 1, "#ff9a3c", false),
  ];
  return `<div class="vis-box" data-blocks-box>
    <div class="row spread" style="margin-bottom:4px">
      <span class="vis-tag">3D 立体数积木 · 按层数不漏数</span>
      <button type="button" class="chip-btn" data-toggle-xray>${xray ? "还原外观" : "👁️ 透视藏着的积木"}</button>
    </div>
    <svg viewBox="0 0 260 155" class="vis-svg" style="max-width:250px">${cubes.join("")}</svg>
    <div class="vis-caption">${xray ? "看！橙色积木正下方藏着 1 块金色积木：下层 3 块 + 上层 1 块 = 共 4 块" : "表面看到 3 块，但上层积木不会悬空，底下还压着 1 块，一共 4 块！"}</div>
  </div>`;
}

// ---------- 4. 数学思维：天平代换 / 四宫数独 / 几何图形 / 人民币 ----------
function balanceSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">等量代换天平 · 两边一样重</div>
    <svg viewBox="0 0 320 118" class="vis-svg" style="max-width:320px">
      <polygon points="160,82 146,110 174,110" fill="#3aa0ff"/>
      <line x1="48" y1="68" x2="272" y2="68" stroke="#ffc83d" stroke-width="4" stroke-linecap="round"/>
      <circle cx="160" cy="68" r="5" fill="#fff"/>
      <path d="M24,68 Q62,84 100,68" fill="none" stroke="#38e1ff" stroke-width="3"/>
      <path d="M220,68 Q258,84 296,68" fill="none" stroke="#38e1ff" stroke-width="3"/>
      <text x="62" y="56" text-anchor="middle" font-size="34">🍉</text>
      <text x="242" y="56" text-anchor="middle" font-size="27">🍍</text>
      <text x="274" y="56" text-anchor="middle" font-size="27">🍍</text>
      <text x="160" y="26" text-anchor="middle" fill="#eaf3ff" font-size="13" font-weight="700">1 个西瓜 = 2 个菠萝</text>
    </svg>
    <div class="vis-caption">把等式里的“中间朋友”替换掉，就能推出 1 个大水果等于几个小水果！</div>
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
    return `<rect x="${x}" y="${y}" width="42" height="42" fill="${isQ ? "rgba(255,154,60,.25)" : "#0d1d34"}" stroke="#284b7a"/>
      <text x="${x + 21}" y="${y + 28}" text-anchor="middle" fill="${isQ ? "#ffc83d" : "#eaf3ff"}" font-size="20" font-weight="800">${v}</text>`;
  })).join("");
  return `<div class="vis-box">
    <div class="vis-tag">四宫数独 · 每行每列每宫 1~4 不重复</div>
    <svg viewBox="0 0 200 192" class="vis-svg" style="max-width:190px">
      ${cells}
      <rect x="16" y="12" width="168" height="168" fill="none" stroke="#38e1ff" stroke-width="3"/>
      <line x1="100" y1="12" x2="100" y2="180" stroke="#38e1ff" stroke-width="2.5"/>
      <line x1="16" y1="96" x2="184" y2="96" stroke="#38e1ff" stroke-width="2.5"/>
    </svg>
    <div class="vis-caption">看第 2 行已经有 3、4、1，只缺数字 2，所以“?”处填 2！</div>
  </div>`;
}

function shapesSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">平面图形观察台</div>
    <svg viewBox="0 0 340 94" class="vis-svg" style="max-width:340px">
      <rect x="12" y="18" width="64" height="42" rx="3" fill="rgba(56,225,255,.2)" stroke="#38e1ff" stroke-width="2.5"/>
      <text x="44" y="80" text-anchor="middle" fill="#eaf3ff" font-size="12">长方形</text>
      <rect x="98" y="16" width="46" height="46" rx="3" fill="rgba(56,217,122,.2)" stroke="#38d97a" stroke-width="2.5"/>
      <text x="121" y="80" text-anchor="middle" fill="#eaf3ff" font-size="12">正方形</text>
      <polygon points="190,15 164,62 216,62" fill="rgba(255,154,60,.2)" stroke="#ff9a3c" stroke-width="2.5"/>
      <text x="190" y="80" text-anchor="middle" fill="#eaf3ff" font-size="12">三角形</text>
      <circle cx="256" cy="39" r="23" fill="rgba(255,200,61,.2)" stroke="#ffc83d" stroke-width="2.5"/>
      <text x="256" y="80" text-anchor="middle" fill="#eaf3ff" font-size="12">圆形</text>
      <polygon points="302,18 334,18 322,60 290,60" fill="rgba(168,107,255,.2)" stroke="#a86bff" stroke-width="2.5"/>
      <text x="312" y="80" text-anchor="middle" fill="#eaf3ff" font-size="11">平行四边形</text>
    </svg>
  </div>`;
}

function rmbNotesSVG() {
  const bills = [
    { v: "1 元", sub: "10 角", bg: "#2e6b4e", bd: "#6be2a3" },
    { v: "5 元", sub: "5 个 1 元", bg: "#5a3b7c", bd: "#c49bff" },
    { v: "10 元", sub: "2 张 5 元", bg: "#1f5487", bd: "#66c7ff" },
    { v: "5 角", sub: "2 张凑 1 元", bg: "#6e4b2a", bd: "#ffca7a" },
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

// ---------- 5. 语文：四线三格声调卡 & 田字格大字卡 ----------
function pinyinTonesWidget() {
  const tones = [
    { sym: "ā", label: "一声平", speak: "一声平，阿", path: "M18,38 L74,38" },
    { sym: "á", label: "二声扬", speak: "二声扬，昂", path: "M18,52 L74,28" },
    { sym: "ǎ", label: "三声拐弯", speak: "三声拐弯，袄", path: "M18,32 L46,56 L74,26" },
    { sym: "à", label: "四声降", speak: "四声降，爱", path: "M18,26 L74,54" },
  ];
  return `<div class="vis-box">
    <div class="vis-tag">四线三格与四声调滑梯（点击卡片听发音）</div>
    <div class="tone-grid">${tones.map((t) => `
      <button type="button" class="tone-card" data-say-inline="${esc(t.speak)}">
        <svg viewBox="0 0 92 78" class="tone-svg">
          <line x1="6" y1="14" x2="86" y2="14" stroke="#355a8a" stroke-width="1.2"/>
          <line x1="6" y1="32" x2="86" y2="32" stroke="#4c7ab3" stroke-width="1.4"/>
          <line x1="6" y1="54" x2="86" y2="54" stroke="#4c7ab3" stroke-width="1.4"/>
          <line x1="6" y1="70" x2="86" y2="70" stroke="#355a8a" stroke-width="1.2"/>
          <path d="${t.path}" fill="none" stroke="#ff5a4e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>
          <text x="46" y="51" text-anchor="middle" fill="#eaf3ff" font-size="28" font-weight="700">${t.sym}</text>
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
    <div class="vis-tag">标准田字格 · 点击汉字听标准读音</div>
    <div class="tzg-row">${chars.map((ch) => `
      <button type="button" class="tzg-cell" data-say-inline="${esc(ch)}" title="点读 ${esc(ch)}">
        <svg viewBox="0 0 72 72">
          <rect x="2" y="2" width="68" height="68" rx="4" fill="#0d1b30" stroke="#ff6b6b" stroke-width="2.2"/>
          <line x1="36" y1="2" x2="36" y2="70" stroke="#ff6b6b" stroke-width="1" stroke-dasharray="4 3" opacity="0.6"/>
          <line x1="2" y1="36" x2="70" y2="36" stroke="#ff6b6b" stroke-width="1" stroke-dasharray="4 3" opacity="0.6"/>
          <text x="36" y="49" text-anchor="middle" fill="#eaf3ff" font-size="38" font-weight="700">${esc(ch)}</text>
        </svg>
      </button>`).join("")}
    </div>
  </div>`;
}

// ---------- 6. 音乐：真声可弹奏 7 音彩虹钢琴 + 节拍鼓 ----------
export function rainbowPianoWidget() {
  return `<div class="vis-box">
    <div class="row spread" style="margin-bottom:6px">
      <span class="vis-tag">真声互动彩虹琴键 · 用手指弹一弹高低音！</span>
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

// ---------- 7. 科学 / 安全可视化图 ----------
function waterCycleSVG() {
  return `<div class="vis-box">
    <div class="vis-tag">大自然水循环示意图</div>
    <svg viewBox="0 0 320 116" class="vis-svg" style="max-width:320px">
      <rect x="8" y="88" width="304" height="22" rx="6" fill="#1565a8"/>
      <text x="86" y="103" fill="#bfe6ff" font-size="12" font-weight="700">江河大海</text>
      <circle cx="54" cy="28" r="16" fill="#ffc83d"/>
      <ellipse cx="215" cy="28" rx="42" ry="16" fill="#d8ecff"/>
      <text x="215" y="32" text-anchor="middle" fill="#0d223d" font-size="12" font-weight="700">云朵凝结</text>
      <path d="M92,84 C88,56 124,36 166,30" fill="none" stroke="#38e1ff" stroke-width="2.5" stroke-dasharray="5 3"/>
      <text x="86" y="56" fill="#38e1ff" font-size="12" font-weight="700">① 蒸发上升 ↑</text>
      <line x1="205" y1="48" x2="198" y2="82" stroke="#66c7ff" stroke-width="2.4" stroke-dasharray="4 4"/>
      <line x1="225" y1="48" x2="218" y2="82" stroke="#66c7ff" stroke-width="2.4" stroke-dasharray="4 4"/>
      <text x="236" y="68" fill="#9fd8ff" font-size="12" font-weight="700">② 降雨落回 ↓</text>
    </svg>
  </div>`;
}

function emergencyCardWidget() {
  const nums = [
    { code: "110", label: "警察叔叔（报警求助）", color: "#3aa0ff" },
    { code: "119", label: "消防员（火警救援）", color: "#ff5a4e" },
    { code: "120", label: "救护车（急救医生）", color: "#38d97a" },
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

// ---------- 自动匹配课程「学」精讲页可视化教具 ----------
export function renderLessonVisual(lesson, cardIndex = 0) {
  const c = lesson.learn[cardIndex] || {};
  const text = `${lesson.title} ${c.title || ""} ${c.text || ""}`;
  const sub = lesson.subject || "";

  if (sub === "音乐") return rainbowPianoWidget();

  if (sub === "数学") {
    // 1. 钟表
    if (lesson.id === "pro-04" || /钟表|时针|分针|整点|半点/.test(text)) {
      const m = text.match(/(\d{1,2})\s*[点时](?:(\d{1,2})\s*分|(半))?/);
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
    // 2. 立体积木
    if (lesson.id === "pro-22" || /积木|正方体堆|几块/.test(text)) return blocks3DWidget(false);
    // 3. 天平代换
    if (lesson.id === "pro-24" || /天平|代换|一样重/.test(text)) return balanceSVG();
    // 4. 数独
    if (/数独|四宫/.test(text)) return sudoku4SVG();
    // 5. 人民币
    if (lesson.id === "pro-17" || /人民币|元.*角|10\s*角/.test(text)) return rmbNotesSVG();
    // 6. 七巧板拼组
    if (lesson.id === "pro-26" || /七巧板/.test(text)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:4px">
          <span class="vis-tag">标准七巧板 7 块大家族（5 三角 + 1 正方 + 1 平行四边）</span>
          <a class="chip-btn" href="#/math-gym/tangram" style="text-decoration:none">📐 去七巧板工坊亲手拼 ▶</a>
        </div>
        <svg viewBox="0 0 180 140" class="vis-svg" style="max-width:190px">
          <polygon points="30,10 150,10 90,70" fill="#ff5a5f" stroke="#081222" stroke-width="1.8"/>
          <polygon points="30,10 90,70 30,130" fill="#ff9a3c" stroke="#081222" stroke-width="1.8"/>
          <polygon points="150,10 150,70 120,40" fill="#38d97a" stroke="#081222" stroke-width="1.8"/>
          <polygon points="120,40 150,70 120,100 90,70" fill="#3aa0ff" stroke="#081222" stroke-width="1.8"/>
          <polygon points="90,70 120,100 60,100" fill="#2ce0d0" stroke="#081222" stroke-width="1.8"/>
          <polygon points="30,130 60,100 120,100 90,130" fill="#a86bff" stroke="#081222" stroke-width="1.8"/>
          <polygon points="150,70 150,130 90,130" fill="#ffd13b" stroke="#081222" stroke-width="1.8"/>
        </svg>
      </div>`;
    }
    // 7. 舒尔特与迷宫
    if (lesson.id === "pro-27" || /舒尔特|走迷宫/.test(text)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:6px">
          <span class="vis-tag">中心视野专注训练 · 余光扫四周</span>
          <div class="row" style="gap:6px">
            <a class="chip-btn" href="#/math-gym/schulte" style="text-decoration:none">🔢 玩舒尔特</a>
            <a class="chip-btn" href="#/math-gym/maze" style="text-decoration:none">🧭 闯迷宫</a>
          </div>
        </div>
        <svg viewBox="0 0 180 126" class="vis-svg" style="max-width:185px">
          ${[7, 2, 9, 4, 5, 1, 8, 3, 6].map((v, idx) => {
            const x = 33 + (idx % 3) * 38, y = 10 + Math.floor(idx / 3) * 36;
            const mid = idx === 4;
            return `<rect x="${x}" y="${y}" width="34" height="32" rx="6" fill="${mid ? "rgba(255,200,61,.25)" : "#0e203a"}" stroke="${mid ? "#ffc83d" : "#2f578d"}" stroke-width="2"/>
              <text x="${x + 17}" y="${y + 22}" text-anchor="middle" fill="#eaf3ff" font-size="16" font-weight="700">${v}</text>`;
          }).join("")}
        </svg>
      </div>`;
    }
    // 8. 汉诺塔
    if (lesson.id === "pro-28" || /汉诺塔/.test(text)) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:4px">
          <span class="vis-tag">能量汉诺塔 · 大盘绝不压小盘</span>
          <a class="chip-btn" href="#/math-gym/hanoi" style="text-decoration:none">🗼 亲手搬汉诺塔 ▶</a>
        </div>
        <svg viewBox="0 0 300 108" class="vis-svg" style="max-width:300px">
          <rect x="18" y="88" width="264" height="8" rx="4" fill="#274b7a"/>
          ${[62, 150, 238].map((x, i) => `<rect x="${x - 3}" y="22" width="6" height="66" rx="3" fill="#3a669e"/>
            <text x="${x}" y="105" text-anchor="middle" fill="#97b0d1" font-size="11">${["A 起点", "B 中转", "C 目标"][i]}</text>`).join("")}
          <rect x="24" y="72" width="76" height="15" rx="7" fill="#ffd13b"/>
          <rect x="34" y="55" width="56" height="15" rx="7" fill="#ff9a3c"/>
          <rect x="44" y="38" width="36" height="15" rx="7" fill="#ff5a5f"/>
          <path d="M84,36 Q150,4 226,64" fill="none" stroke="#38e1ff" stroke-width="2.2" stroke-dasharray="4 3"/>
        </svg>
      </div>`;
    }
    // 9. 几何图形
    if (lesson.id === "pro-07" || lesson.id === "pro-23" || /长方形|正方形|三角形|平行四边形/.test(text)) return shapesSVG();
    // 7. 算式十格阵（凑十 / 破十 / 加减）
    const eqAdd = text.match(/(\d{1,2})\s*[+＋]\s*(\d{1,2})/);
    if (eqAdd && +eqAdd[1] <= 10 && +eqAdd[2] <= 10) return tenFrameSVG(+eqAdd[1], +eqAdd[2], "add");
    const eqSub = text.match(/(\d{1,2})\s*[-−－]\s*(\d{1,2})/);
    if (eqSub && +eqSub[1] <= 20 && +eqSub[2] <= 10 && +eqSub[1] >= +eqSub[2]) return tenFrameSVG(+eqSub[1], +eqSub[2], "sub");
    if (/凑十/.test(text)) return tenFrameSVG(8, 5, "add");
    if (/破十/.test(text)) return tenFrameSVG(15, 8, "sub");
  }

  if (sub === "语文") {
    if (lesson.id === "pro-03" || lesson.id === "pro-19" || /声母|韵母|四声|声调|拼音/.test(text)) {
      return pinyinTonesWidget();
    }
    return tianzigeWidget(extractChineseChars(c.title || lesson.title, c.text || ""));
  }

  if (sub === "英语启蒙") {
    const quotes = [...String(c.text || "").matchAll(/[“"]([^”"A-Za-z]*[A-Za-z][^”"]*)[”"]/g)].map((m) => m[1].trim());
    if (quotes.length) {
      return `<div class="vis-box">
        <div class="row spread" style="margin-bottom:6px">
          <span class="vis-tag">英语口语点读卡 · 点击气泡听地道发音</span>
          <a class="chip-btn" href="#/english-quest/phrases" style="text-decoration:none">💬 48句短语特训 ▶</a>
        </div>
        <div class="chips-wrap" style="justify-content:center">
          ${quotes.slice(0, 5).map((ph) => `<button type="button" class="btn small ghost" data-say-inline="${esc(ph)}" style="text-transform:none">🔊 ${esc(ph)}</button>`).join("")}
        </div>
      </div>`;
    }
  }

  if (sub === "科学" && /水循环|蒸发|变成雨/.test(text)) return waterCycleSVG();
  if (sub === "安全" && /110|119|120|报警|火警/.test(text)) return emergencyCardWidget();
  return "";
}

// ---------- 自动匹配题目（练 / 战）可视化辅助图 ----------
export function renderQuestionVisual(qText) {
  const t = String(qText || "");
  // 钟表题（但注意不能直接剧透“几点”答案——只有当题目问“指针指向哪”才不画，若题目给表盘读时间或认识时针分针则安全）
  const addM = t.match(/^[^=？?]*?(\d{1,2})\s*[+＋]\s*(\d{1,2})\s*[=＝]\s*[?？]/);
  if (addM && +addM[1] <= 10 && +addM[2] <= 10) {
    return tenFrameSVG(+addM[1], +addM[2], "add");
  }
  const subM = t.match(/^[^=？?]*?(\d{1,2})\s*[-−－]\s*(\d{1,2})\s*[=＝]\s*[?？]/);
  if (subM && +subM[1] <= 18 && +subM[2] <= 9 && +subM[1] >= +subM[2]) {
    return tenFrameSVG(+subM[1], +subM[2], "sub");
  }
  return "";
}

// ---------- 绑定可视化教具交互事件（零内联脚本，完全符合 CSP） ----------
export function bindVisualInteractions(root) {
  if (!root) return;
  root.querySelectorAll("[data-piano-freq]").forEach((btn) => {
    btn.onclick = () => {
      playPianoNote(+btn.dataset.pianoFreq, 0.55);
      btn.classList.remove("pressed");
      void btn.offsetWidth;
      btn.classList.add("pressed");
    };
  });

  const twinkleBtn = root.querySelector("[data-play-twinkle]");
  if (twinkleBtn) {
    twinkleBtn.onclick = () => {
      // 小星星前奏：1 1 5 5 6 6 5
      const seq = [0, 0, 4, 4, 5, 5, 4];
      const keys = root.querySelectorAll("[data-piano-freq]");
      seq.forEach((kIdx, step) => {
        setTimeout(() => {
          if (!root.isConnected) return;
          const note = PIANO_NOTES[kIdx];
          playPianoNote(note.freq, step === 6 ? 0.75 : 0.36);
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
        setTimeout(() => { if (root.isConnected) playDrumBeat(strong); }, step * 380);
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
      playSfx("ok");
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
      playSfx("ok");
    };
  }
}

// ---------- 8. 星际闯关航线图（蜿蜒推进路线 + 当前脉冲信标 + 关底 Boss 徽标） ----------
export function renderStarRouteMap(list, sectorColor, isParent, gameNameMap) {
  const offsets = ["left", "center", "right", "center"];
  return `<div class="star-map" style="--sc:${sectorColor}">
    ${list.map((l, i) => {
      const open = l.unlocked || isParent;
      const isCurrent = open && l.stars === 0 && (i === 0 || list[i - 1].stars > 0);
      const isBoss = i === list.length - 1 && list.length >= 3;
      const pos = offsets[i % offsets.length];
      const starStr = "★".repeat(l.stars) + "☆".repeat(3 - l.stars);
      const tag = isBoss ? "👑 章节王牌关" : `第 ${i + 1} 关 · ${gameNameMap[l.game] || "闯关"}`;
      const inner = `
        <div class="snode-orb ${l.stars > 0 ? "cleared" : ""} ${isCurrent ? "current" : ""} ${!open ? "locked" : ""}">
          <span class="snode-num">${!open ? "🔒" : isBoss ? "👑" : i + 1}</span>
          ${open ? `<span class="snode-stars">${starStr}</span>` : ""}
        </div>
        <div class="snode-card ${isCurrent ? "current" : ""}">
          <div class="snode-meta">${esc(tag)}${isCurrent && !isParent ? ` <b class="snode-now">🚀 当前出动</b>` : ""}</div>
          <div class="snode-title">${esc(l.title)}</div>
          <div class="snode-desc">${esc(open ? l.intro : "完成上一关自动点亮航线")}</div>
        </div>`;
      return `<div class="snode-row pos-${pos}">
        ${i > 0 ? `<div class="snode-link ${open ? "lit" : ""}"></div>` : ""}
        ${open
          ? `<a class="snode" href="#/lesson/${l.id}">${inner}</a>`
          : `<div class="snode is-locked">${inner}</div>`}
      </div>`;
    }).join("")}
  </div>`;
}

// ---------- 9. 机库：12 枚荣誉成就勋章墙 ----------
export function renderAchievementBadges(st, totalPartsOwned, totalCardsOwned) {
  const lv = st.level || 1;
  const energy = st.energy || 0;
  const streak = st.streak_days || 0;
  const badges = [
    { icon: "🚀", name: "初次出动", desc: "完成第 1 节课程挑战", ok: totalCardsOwned >= 1 },
    { icon: "🔥", name: "三日连航", desc: "连续出动学习满 3 天", ok: streak >= 3 },
    { icon: "⚡", name: "百能核心", desc: "累计获得 100 点能量", ok: energy >= 100 },
    { icon: "🔩", name: "机甲改装师", desc: "收集满 5 个机甲零件", ok: totalPartsOwned >= 5 },
    { icon: "🛡️", name: "强化形态", desc: "机甲升至 LV.3 强化形态", ok: lv >= 3 },
    { icon: "🃏", name: "十卡收藏家", desc: "点亮 10 张知识荣誉卡", ok: totalCardsOwned >= 10 },
    { icon: "🌟", name: "半程先锋", desc: "累计点亮 25 张知识卡", ok: totalCardsOwned >= 25 },
    { icon: "👑", name: "终极战神", desc: "机甲进化至 LV.5 终极形态", ok: lv >= 5 },
  ];
  const unlockedCount = badges.filter((b) => b.ok).length;
  return `<div class="panel">
    <div class="row spread"><h2>荣誉勋章馆</h2><span class="chip">已点亮 ${unlockedCount} / ${badges.length} 枚</span></div>
    <div class="badge-grid">${badges.map((b) => `
      <div class="badge-item ${b.ok ? "on" : "off"}">
        <div class="badge-medal">${b.icon}</div>
        <div class="badge-name">${esc(b.name)}</div>
        <div class="muted" style="font-size:12px">${esc(b.desc)}</div>
      </div>`).join("")}
    </div>
  </div>`;
}

// ---------- 10. 家长指挥中心：六维学科能力雷达图（结论先行 SVG） ----------
export function renderParentRadarSVG(d) {
  const skillAcc = Object.fromEntries((d.skills || []).map((s) => [s.id, s]));
  const dims = [
    { label: "数学与思维", match: (g) => g.subject === "数学" },
    { label: "语文与表达", match: (g) => g.subject === "语文" },
    { label: "英语启蒙", match: (g) => g.subject === "英语启蒙" },
    { label: "科学百科", match: (g) => g.sector === "general" },
    { label: "安全与自我", match: (g) => g.sector === "exp" },
    { label: "艺体创造", match: (g) => g.sector === "quality" },
  ];

  const scores = dims.map((dim) => {
    const groups = (d.skill_groups || []).filter(dim.match);
    const ids = groups.flatMap((g) => g.skills.map((s) => s.id));
    const answered = ids.map((id) => skillAcc[id]).filter(Boolean);
    if (!answered.length) return { label: dim.label, val: 20, raw: null };
    const avg = Math.round(answered.reduce((a, x) => a + x.accuracy, 0) / answered.length);
    return { label: dim.label, val: Math.max(18, avg), raw: avg };
  });

  const withData = scores.filter((s) => s.raw !== null);
  let headline = "尚未积累足够答题样本，完成任意关卡后自动生成六维能力画像";
  if (withData.length) {
    const best = [...withData].sort((a, b) => b.raw - a.raw)[0];
    const weak = [...withData].sort((a, b) => a.raw - b.raw)[0];
    headline = best.label === weak.label
      ? `${best.label}当前正确率 ${best.raw}%，其余学科待拓展`
      : `${best.label}表现领跑（${best.raw}%），${weak.label}可重点巩固（${weak.raw}%）`;
  }

  const cx = 150, cy = 122, R = 78;
  const pt = (idx, ratio) => {
    const ang = ((-90 + idx * 60) * Math.PI) / 180;
    return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
  };
  const rings = [0.33, 0.66, 1].map((r) => {
    const poly = dims.map((_, i) => pt(i, r).map((n) => n.toFixed(1)).join(",")).join(" ");
    return `<polygon points="${poly}" fill="none" stroke="#23426d" stroke-width="1"/>`;
  }).join("");
  const axes = dims.map((_, i) => {
    const [x, y] = pt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#23426d" stroke-width="1"/>`;
  }).join("");
  const dataPoly = scores.map((s, i) => pt(i, s.val / 100).map((n) => n.toFixed(1)).join(",")).join(" ");
  const labels = scores.map((s, i) => {
    const [x, y] = pt(i, 1.27);
    const [dx, dy] = pt(i, s.val / 100);
    return `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="4" fill="#38e1ff"/>
      <text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" fill="#eaf3ff" font-size="11.5" font-weight="700">
        ${esc(s.label)} ${s.raw !== null ? `${s.raw}%` : "待测"}
      </text>`;
  }).join("");

  return `<div class="radar-wrap">
    <div class="radar-title">${esc(headline)}</div>
    <div class="muted" style="font-size:12.5px;margin-bottom:6px">口径：各学科能力点历史答题平均正确率（单位：%，源自本机答题记录）</div>
    <svg viewBox="0 0 300 244" class="vis-svg" style="max-width:310px">
      ${rings}${axes}
      <polygon points="${dataPoly}" fill="rgba(56,225,255,.24)" stroke="#38e1ff" stroke-width="2.4"/>
      ${labels}
    </svg>
  </div>`;
}
