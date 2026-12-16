// 言午数学思维特训营（6 大真互动益智挑战舱，纯原生 SVG/DOM + Web Audio，100% CSP 合规）
// 包含：1.舒尔特专注方格  2.七巧板空间工坊  3.数感算式配对翻牌  4.星际数字迷宫  5.找规律侦探社  6.能量汉诺塔

import { api } from "./api.js?v=20261216a";
import { speak, stopSpeak } from "./speech.js?v=20261216a";
import { playSfx, playPianoNote } from "./sfx.js?v=20261216a";
import { esc } from "./games.js?v=20261216a";

const STORE_KEY = "ys_math_gym_v1";
const DEF_SAVE = {
  schulteBest: {},   // { "3": 8.4, "4": 19.2, "5": 36.5 }
  tangramDone: {},   // { fish: true, rocket: true, ... }
  matchWins: 0,
  mazeCleared: {},   // { "0": true, ... }
  patternStreak: 0,
  hanoiBest: {},     // { "2": 3, "3": 7, "4": 15 }
};

const SCALE_FREQS = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25];

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return {
      ...DEF_SAVE,
      ...raw,
      schulteBest: { ...(raw.schulteBest || {}) },
      tangramDone: { ...(raw.tangramDone || {}) },
      mazeCleared: { ...(raw.mazeCleared || {}) },
      hanoiBest: { ...(raw.hanoiBest || {}) },
    };
  } catch {
    return JSON.parse(JSON.stringify(DEF_SAVE));
  }
}

function persist(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* 隐私模式忽略 */ }
}

function shuffle(arr) {
  const b = [...arr];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------- 七巧板标准几何定义与 6 大关卡蓝图 ----------
// 每块基于 (0,0) 中心的局部多边形顶点；放置时通过 translate(x,y) rotate(deg) 构成目标图案
const TANGRAM_PIECES = [
  { id: "lg1", kind: "lg", name: "大三角①", color: "#ff5a5f", pts: "-40,-20 40,-20 0,20", sym: 360 },
  { id: "lg2", kind: "lg", name: "大三角②", color: "#ff9a3c", pts: "-40,-20 40,-20 0,20", sym: 360 },
  { id: "md",  kind: "md", name: "中三角",   color: "#ffd13b", pts: "-28,-14 28,-14 0,14", sym: 360 },
  { id: "sm1", kind: "sm", name: "小三角①", color: "#38d97a", pts: "-20,-10 20,-10 0,10", sym: 360 },
  { id: "sm2", kind: "sm", name: "小三角②", color: "#2ce0d0", pts: "-20,-10 20,-10 0,10", sym: 360 },
  { id: "sq",  kind: "sq", name: "正方形",   color: "#3aa0ff", pts: "-14,-14 14,-14 14,14 -14,14", sym: 90 },
  { id: "pl",  kind: "pl", name: "平行四边形", color: "#a86bff", pts: "-24,-10 8,-10 24,10 -8,10", sym: 180 },
];

const TANGRAM_PUZZLES = [
  {
    id: "fish", name: "深海机甲鱼", icon: "🐟",
    slots: [
      { kind: "sq", x: 78,  y: 110, deg: 45 },
      { kind: "lg", x: 118, y: 82,  deg: 90 },
      { kind: "lg", x: 118, y: 138, deg: 270 },
      { kind: "md", x: 158, y: 110, deg: 270 },
      { kind: "pl", x: 196, y: 92,  deg: 0 },
      { kind: "sm", x: 204, y: 126, deg: 90 },
      { kind: "sm", x: 60,  y: 110, deg: 270 },
    ],
  },
  {
    id: "rocket", name: "星际小火箭", icon: "🚀",
    slots: [
      { kind: "md", x: 140, y: 38,  deg: 180 },
      { kind: "sq", x: 140, y: 66,  deg: 0 },
      { kind: "lg", x: 140, y: 100, deg: 0 },
      { kind: "lg", x: 140, y: 140, deg: 180 },
      { kind: "sm", x: 102, y: 156, deg: 90 },
      { kind: "sm", x: 178, y: 156, deg: 270 },
      { kind: "pl", x: 140, y: 176, deg: 0 },
    ],
  },
  {
    id: "house", name: "太空能量屋", icon: "🏠",
    slots: [
      { kind: "lg", x: 120, y: 68,  deg: 180 },
      { kind: "md", x: 168, y: 74,  deg: 180 },
      { kind: "sq", x: 176, y: 44,  deg: 0 },
      { kind: "lg", x: 122, y: 128, deg: 0 },
      { kind: "pl", x: 168, y: 120, deg: 90 },
      { kind: "sm", x: 112, y: 156, deg: 180 },
      { kind: "sm", x: 146, y: 156, deg: 180 },
    ],
  },
  {
    id: "boat", name: "追风小帆船", icon: "⛵",
    slots: [
      { kind: "lg", x: 124, y: 82,  deg: 270 },
      { kind: "md", x: 162, y: 94,  deg: 90 },
      { kind: "sm", x: 140, y: 42,  deg: 180 },
      { kind: "lg", x: 136, y: 146, deg: 0 },
      { kind: "pl", x: 184, y: 144, deg: 0 },
      { kind: "sq", x: 96,  y: 142, deg: 45 },
      { kind: "sm", x: 74,  y: 142, deg: 0 },
    ],
  },
  {
    id: "cat", name: "好奇机械猫", icon: "🐱",
    slots: [
      { kind: "sq", x: 110, y: 64,  deg: 45 },
      { kind: "sm", x: 96,  y: 40,  deg: 180 },
      { kind: "sm", x: 124, y: 40,  deg: 180 },
      { kind: "md", x: 122, y: 100, deg: 0 },
      { kind: "lg", x: 138, y: 136, deg: 270 },
      { kind: "lg", x: 166, y: 148, deg: 180 },
      { kind: "pl", x: 204, y: 162, deg: 45 },
    ],
  },
  {
    id: "swan", name: "星河白天鹅", icon: "🦢",
    slots: [
      { kind: "sm", x: 92,  y: 44,  deg: 270 },
      { kind: "pl", x: 106, y: 72,  deg: 90 },
      { kind: "sq", x: 114, y: 106, deg: 45 },
      { kind: "lg", x: 148, y: 124, deg: 0 },
      { kind: "lg", x: 168, y: 102, deg: 180 },
      { kind: "md", x: 194, y: 134, deg: 270 },
      { kind: "sm", x: 214, y: 116, deg: 180 },
    ],
  },
];

// ---------- 星际数字迷宫关卡定义（必须按顺序经过 1->2->3 能量信标再抵达终点 E） ----------
const MAZE_LEVELS = [
  {
    name: "第 1 关 · 双数能量门（按 2 → 4 → 6 顺序前进）",
    rule: "依次经过 2 → 4 → 6 号信标，最后进入 🏁 虫洞！",
    gates: ["2", "4", "6"],
    grid: [
      "S..#...",
      "##.1.#.",
      "...#...",
      ".###2#.",
      ".....#.",
      ".#.###.",
      ".#..3.E",
    ],
  },
  {
    name: "第 2 关 · 五个五个数（按 5 → 10 → 15 顺序前进）",
    rule: "依次点亮 5 → 10 → 15 三个能量站，再冲向 🏁 终点！",
    gates: ["5", "10", "15"],
    grid: [
      "S.#...1",
      "..#.##.",
      ".##....",
      "....##.",
      ".##.2..",
      "..#.##.",
      "3.....E",
    ],
  },
  {
    name: "第 3 关 · 算式密码门（按得数从小到大：7 → 10 → 13）",
    rule: "先算一算！按 7 → 10 → 13 从小到大的顺序解锁信标！",
    gates: ["3+4", "6+4", "8+5"],
    grid: [
      "S...#..",
      ".##.#1.",
      "..#....",
      "2.#.##.",
      "..#..#.",
      ".###...",
      "....3.E",
    ],
  },
  {
    name: "第 4 关 · 倒数推进器（按 9 → 6 → 3 从大到小前进）",
    rule: "每次减 3！按 9 → 6 → 3 的顺序收集燃料，抵达 🏁！",
    gates: ["9", "6", "3"],
    grid: [
      "S.#.1..",
      "..#.##.",
      "....#..",
      "###...#",
      "..2.##.",
      ".##....",
      ".....3E",
    ],
  },
];

export function mountMathGym(root, opts = {}) {
  const isPreview = Boolean(opts.preview);
  const S = loadSave();
  const persist = (st) => {
    if (isPreview) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch { /* 隐私模式忽略 */ }
  };
  let disposed = false;
  let keyHandler = null;
  const timers = new Set();
  const intervals = new Set();

  const after = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms);
    timers.add(id);
    return id;
  };
  const every = (fn, ms) => {
    const id = setInterval(() => { if (!disposed) fn(); }, ms);
    intervals.add(id);
    return id;
  };
  const clearLoops = () => {
    timers.forEach((id) => clearTimeout(id));
    intervals.forEach((id) => clearInterval(id));
    timers.clear();
    intervals.clear();
    if (keyHandler) {
      window.removeEventListener("keydown", keyHandler);
      keyHandler = null;
    }
    stopSpeak();
  };
  const cleanup = () => {
    disposed = true;
    clearLoops();
  };

  const toast = (msg) => { if (opts.onToast) opts.onToast(msg); };
  const grantEnergy = async (mode, energy, label) => {
    if (isPreview) return;
    try {
      const r = await api("/api/math-gym/reward", { mode, energy, label });
      if (opts.onReward) opts.onReward(r);
    } catch { /* 离线或预览忽略 */ }
  };

  const previewBanner = () => (isPreview
    ? `<div class="preview-bar">🧭 家长预览模式：本次特训仅在内存试玩，不会改写浏览器本机最佳纪录或孩子能量。</div>`
    : "");

  const navHeader = (title) => `
    <div class="row spread" style="margin-bottom:10px">
      <button type="button" class="btn small ghost" data-mg-back>◀ 返回特训营</button>
      <h2 style="margin:0;color:var(--cyan)">${title}</h2>
      <a class="btn small ghost" href="${isPreview ? "#/parent" : "#/sector/pro?sub=%E6%95%B0%E5%AD%A6"}">${isPreview ? "回家长页" : "数学目录"}</a>
    </div>${previewBanner()}`;

  const bindNav = (onBack) => {
    const b = root.querySelector("[data-mg-back]");
    if (b) b.onclick = () => { clearLoops(); onBack(); };
  };

  // ==================== 总大厅 Hub ====================
  const showHub = () => {
    clearLoops();
    const b3 = S.schulteBest["3"] ? `${S.schulteBest["3"]}s` : "未挑战";
    const b4 = S.schulteBest["4"] ? `${S.schulteBest["4"]}s` : "未挑战";
    const tgCnt = Object.keys(S.tangramDone).length;
    const mzCnt = Object.keys(S.mazeCleared).length;
    const h3 = S.hanoiBest["3"] ? `${S.hanoiBest["3"]}步` : "未挑战";

    const modes = [
      { id: "schulte", icon: "🔢", color: "#38e1ff", title: "舒尔特专注方格", sub: `3×3 (${b3}) · 4×4 (${b4}) · 5×5`, desc: "按 1→2→3 顺序极速点按，训练视觉搜索与注意力广度" },
      { id: "tangram", icon: "📐", color: "#ff9a3c", title: "七巧板空间工坊", sub: `已拼出 ${tgCnt} / ${TANGRAM_PUZZLES.length} 款图形`, desc: "旋转与拼合七块几何板，点亮小鱼、火箭、天鹅与机械猫" },
      { id: "match",   icon: "🃏", color: "#38d97a", title: "数感算式配对翻牌", sub: `累计通关 ${S.matchWins} 局`, desc: "动态生成算式与得数、人民币与钟表记忆翻牌，心算记忆双修" },
      { id: "maze",    icon: "🧭", color: "#ffc83d", title: "星际数字迷宫", sub: `已突破 ${mzCnt} / ${MAZE_LEVELS.length} 关`, desc: "规划路线按规律顺序解锁数字信标，穿过虫洞抵达终点" },
      { id: "pattern", icon: "🔍", color: "#a86bff", title: "找规律侦探社", sub: `最高连对 ${S.patternStreak} 题`, desc: "图形串珠、旋转方向、跳跳数与递增差无限随机推理挑战" },
      { id: "hanoi",   icon: "🗼", color: "#ff6b57", title: "能量汉诺塔", sub: `3 层最佳：${h3}`, desc: "大盘不压小盘，用最少步数把整座能量塔搬到目标柱" },
    ];

    root.innerHTML = `<div class="panel" style="border-color:var(--pro)">
      <div class="row spread">
        <div>
          <h2 style="margin:0;color:var(--gold)">🧠 言午数学思维特训营</h2>
          <p class="muted" style="margin:4px 0 0">6 大无限重玩互动挑战舱 · 每次通关自动充能机甲 ⚡</p>
        </div>
        <a class="btn small ghost" href="${isPreview ? "#/parent" : "#/sector/pro?sub=%E6%95%B0%E5%AD%A6"}">◀ ${isPreview ? "回家长页" : "返回数学"}</a>
      </div>
      ${previewBanner()}
      <div class="grid2" style="margin-top:12px">
        ${modes.map((m) => `<button type="button" class="card eq-tile" data-open="${m.id}" style="--c:${m.color}">
          <div class="row spread"><span class="big">${m.icon}</span><span class="chip" style="border-color:${m.color};color:${m.color}">${esc(m.sub)}</span></div>
          <div class="t" style="margin-top:6px;color:${m.color}">${esc(m.title)}</div>
          <div class="muted">${esc(m.desc)}</div>
        </button>`).join("")}
      </div>
    </div>`;

    root.querySelectorAll("[data-open]").forEach((b) => {
      b.onclick = () => openMode(b.dataset.open);
    });
  };

  // ==================== 1. 舒尔特专注方格 ====================
  const startSchulte = (size = 4) => {
    clearLoops();
    const total = size * size;
    const nums = shuffle(Array.from({ length: total }, (_, i) => i + 1));
    let next = 1;
    let startAt = 0;
    let elapsed = 0;
    let finished = false;

    const targetSec = size === 3 ? 10 : size === 4 ? 24 : 45;
    const best = S.schulteBest[String(size)];

    root.innerHTML = `<div class="panel" style="border-color:#38e1ff">
      ${navHeader("🔢 舒尔特专注方格", showHub)}
      <div class="chips-wrap">
        ${[3, 4, 5].map((n) => `<button type="button" class="chip-btn" data-sz="${n}" style="${n === size ? "border-color:var(--cyan);color:var(--cyan)" : ""}">${n}×${n}（1~${n * n}）</button>`).join("")}
        <button type="button" class="chip-btn" data-reset>🔄 重新洗牌</button>
      </div>
      <div class="mg-bar">
        <span>下一个点：<b class="mg-target" data-next>1</b></span>
        <span>用时：<b data-time>0.0</b> 秒</span>
        <span class="muted">最佳：${best ? `${best} 秒` : "—"}</span>
      </div>
      <div class="schulte-grid" style="--n:${size}">
        ${nums.map((v) => `<button type="button" class="schulte-cell" data-v="${v}">${v}</button>`).join("")}
      </div>
      <p class="muted" style="text-align:center;margin:8px 0 0">眼睛盯住方格中心，按 1 → ${total} 顺序快速点击！</p>
    </div>`;

    bindNav(showHub);
    root.querySelectorAll("[data-sz]").forEach((b) => (b.onclick = () => startSchulte(+b.dataset.sz)));
    root.querySelector("[data-reset]").onclick = () => startSchulte(size);

    const timeEl = root.querySelector("[data-time]");
    const nextEl = root.querySelector("[data-next]");

    every(() => {
      if (!startAt || finished) return;
      elapsed = (performance.now() - startAt) / 1000;
      if (timeEl) timeEl.textContent = elapsed.toFixed(1);
    }, 100);

    root.querySelectorAll(".schulte-cell").forEach((cell) => {
      cell.onclick = () => {
        if (finished) return;
        const v = +cell.dataset.v;
        if (!startAt) startAt = performance.now();
        if (v === next) {
          playPianoNote(SCALE_FREQS[(v - 1) % SCALE_FREQS.length], 0.18);
          cell.classList.add("done");
          next++;
          if (next > total) {
            finished = true;
            clearLoops();
            const sec = Math.max(0.5, +(((performance.now() - startAt) / 1000).toFixed(1)));
            const isRecord = !best || sec < best;
            if (isRecord) { S.schulteBest[String(size)] = sec; persist(S); }
            const st = sec <= targetSec ? 3 : sec <= targetSec * 1.45 ? 2 : 1;
            const reward = size === 3 ? 6 : size === 4 ? 9 : 12;
            playSfx("win");
            speak(`太棒啦！${size}乘${size}方格用了${sec}秒！`);
            grantEnergy("schulte", reward, `舒尔特${size}x${size} ${sec}秒`);
            toast(`⚡ 专注力爆发！获得能量 +${reward}`);
            if (nextEl) nextEl.textContent = `✔ ${sec}s ${"★".repeat(st)}${isRecord ? " 新纪录！" : ""}`;
          } else if (nextEl) {
            nextEl.textContent = String(next);
          }
        } else {
          playSfx("bad");
          cell.classList.remove("wrong");
          void cell.offsetWidth;
          cell.classList.add("wrong");
        }
      };
    });
  };

  // ==================== 2. 七巧板空间工坊 ====================
  const startTangram = (pIdx = 0) => {
    clearLoops();
    const puzzle = TANGRAM_PUZZLES[pIdx % TANGRAM_PUZZLES.length];
    const placed = new Array(puzzle.slots.length).fill(null); // slotIdx -> pieceObj
    const usedIds = new Set();
    let selId = TANGRAM_PIECES[0].id;
    let selDeg = 0;

    const angleMatch = (degA, degB, sym) => {
      const diff = (((degA - degB) % sym) + sym) % sym;
      return diff === 0;
    };

    const paint = (hintMsg = "第 1 步：选一块七巧板并旋转方向 → 第 2 步：点击上方虚线轮廓放入！") => {
      const selPiece = TANGRAM_PIECES.find((p) => p.id === selId) || TANGRAM_PIECES.find((p) => !usedIds.has(p.id)) || TANGRAM_PIECES[0];
      if (usedIds.has(selId) && TANGRAM_PIECES.some((p) => !usedIds.has(p.id))) {
        const free = TANGRAM_PIECES.find((p) => !usedIds.has(p.id));
        selId = free.id;
      }
      const curPiece = TANGRAM_PIECES.find((p) => p.id === selId) || selPiece;
      const doneAll = placed.every(Boolean);

      root.innerHTML = `<div class="panel" style="border-color:#ff9a3c">
        ${navHeader("📐 七巧板空间工坊", showHub)}
        <div class="chips-wrap">
          ${TANGRAM_PUZZLES.map((pz, idx) => `<button type="button" class="chip-btn" data-pz="${idx}" style="${idx === pIdx ? "border-color:var(--orange);color:var(--orange)" : ""}">
            ${pz.icon} ${esc(pz.name)}${S.tangramDone[pz.id] ? " ✔" : ""}</button>`).join("")}
        </div>
        <div class="tangram-layout">
          <div class="tangram-board-wrap">
            <svg viewBox="0 0 280 210" class="tangram-svg">
              ${puzzle.slots.map((sl, sIdx) => {
                const tpl = TANGRAM_PIECES.find((p) => p.kind === sl.kind);
                const got = placed[sIdx];
                return `<g class="tg-slot ${got ? "filled" : ""}" data-slot="${sIdx}" transform="translate(${sl.x},${sl.y}) rotate(${sl.deg})">
                  <polygon points="${tpl.pts}" fill="${got ? got.color : "rgba(19,102,95,.09)"}"
                    stroke="${got ? "#173e45" : "#13665f"}" stroke-width="${got ? "1.6" : "2"}"
                    stroke-dasharray="${got ? "none" : "5 3"}"/>
                </g>`;
              }).join("")}
            </svg>
            <div class="vis-caption">${esc(hintMsg)}</div>
          </div>

          <div class="tangram-ctrl">
            ${doneAll ? `<div class="feedback" style="text-align:center">
              🎉 <b>${puzzle.icon} ${esc(puzzle.name)}</b> 拼装完成！<br>
              <button type="button" class="btn orange small" data-next-pz style="margin-top:8px">挑战下一个图形 ▶</button>
            </div>` : `
            <div class="tg-preview-box">
              <div class="row spread">
                <span class="muted">当前选中：<b style="color:${curPiece.color}">${esc(curPiece.name)}</b>（${selDeg}°）</span>
                <div class="row" style="gap:6px">
                  <button type="button" class="btn small ghost" data-rot>🔄 旋转 45°</button>
                  <button type="button" class="btn small ghost" data-hint>💡 提示一块</button>
                </div>
              </div>
              <svg viewBox="-50 -42 100 84" class="tg-mini-svg">
                <polygon points="${curPiece.pts}" fill="${curPiece.color}" stroke="#173e45" stroke-width="1.6" transform="rotate(${selDeg})"/>
              </svg>
            </div>
            <div class="tg-tray">
              ${TANGRAM_PIECES.map((p) => {
                const used = usedIds.has(p.id);
                const on = p.id === curPiece.id && !used;
                return `<button type="button" class="tg-piece-btn ${used ? "used" : ""} ${on ? "on" : ""}" data-pick="${p.id}" ${used ? "disabled" : ""} style="--pc:${p.color}">
                  <span>${esc(p.name)}</span>
                </button>`;
              }).join("")}
            </div>`}
          </div>
        </div>
      </div>`;

      bindNav(showHub);
      root.querySelectorAll("[data-pz]").forEach((b) => (b.onclick = () => startTangram(+b.dataset.pz)));

      const rotBtn = root.querySelector("[data-rot]");
      if (rotBtn) {
        rotBtn.onclick = () => {
          selDeg = (selDeg + 45) % 360;
          playPianoNote(440, 0.12);
          paint("方向已旋转 45°，点击上方对应的虚线轮廓试试看！");
        };
      }

      const hintBtn = root.querySelector("[data-hint]");
      if (hintBtn) {
        hintBtn.onclick = () => {
          const emptyIdx = placed.findIndex((x) => !x);
          if (emptyIdx < 0) return;
          const sl = puzzle.slots[emptyIdx];
          const freePiece = TANGRAM_PIECES.find((p) => p.kind === sl.kind && !usedIds.has(p.id));
          if (!freePiece) return;
          placed[emptyIdx] = freePiece;
          usedIds.add(freePiece.id);
          playSfx("ok");
          checkVictory("💡 已为你自动示范拼好一块！");
        };
      }

      root.querySelectorAll("[data-pick]").forEach((b) => {
        b.onclick = () => {
          selId = b.dataset.pick;
          selDeg = 0;
          playPianoNote(349.23, 0.12);
          paint();
        };
      });

      const nextPz = root.querySelector("[data-next-pz]");
      if (nextPz) nextPz.onclick = () => startTangram((pIdx + 1) % TANGRAM_PUZZLES.length);

      root.querySelectorAll("[data-slot]").forEach((g) => {
        g.onclick = () => {
          const idx = +g.dataset.slot;
          if (placed[idx] || doneAll) return;
          const sl = puzzle.slots[idx];
          if (curPiece.kind !== sl.kind) {
            playSfx("bad");
            paint(`这个位置需要「${TANGRAM_PIECES.find((x) => x.kind === sl.kind)?.name.replace(/[①②]/, "")}」，换一块试试！`);
            return;
          }
          if (!angleMatch(selDeg, sl.deg, curPiece.sym)) {
            playSfx("bad");
            paint("形状选对啦！点一下【🔄 旋转 45°】把角度转到吻合就能吸进去！");
            return;
          }
          placed[idx] = curPiece;
          usedIds.add(curPiece.id);
          selDeg = 0;
          playPianoNote(SCALE_FREQS[usedIds.size % SCALE_FREQS.length], 0.25);
          checkVictory("严丝合缝！继续拼下一块吧！");
        };
      });
    };

    const checkVictory = (msg) => {
      if (placed.every(Boolean)) {
        S.tangramDone[puzzle.id] = true;
        persist(S);
        playSfx("win");
        speak(`太棒了！你用七巧板拼出了${puzzle.name}！`);
        grantEnergy("tangram", 10, `七巧板 ${puzzle.name}`);
        toast("⚡ 七巧板拼装成功！能量 +10");
        paint(`🏆 恭喜拼出「${puzzle.name}」！`);
      } else {
        paint(msg);
      }
    };

    paint();
  };

  // ==================== 3. 数感算式配对翻牌 ====================
  const makeMatchPairs = (theme) => {
    if (theme === "ten") {
      // 10以内加减（6对，答案互不相同：4, 6, 7, 8, 9, 10）
      return [
        ["2 + 2", "4"], ["9 − 3", "6"], ["4 + 3", "7"],
        ["10 − 2", "8"], ["5 + 4", "9"], ["6 + 4", "10"],
      ];
    }
    if (theme === "twenty") {
      // 20以内凑十/破十（6对，答案互不相同：11, 12, 13, 14, 15, 16）
      const answers = shuffle([11, 12, 13, 14, 15, 16, 17]).slice(0, 6);
      return answers.map((ans) => {
        if (Math.random() < 0.65) {
          const a = rand(Math.max(6, ans - 9), 9);
          const b = ans - a;
          return [`${a} + ${b}`, String(ans)];
        }
        const big = Math.min(18, ans + rand(2, 4));
        return [`${big} − ${big - ans}`, String(ans)];
      });
    }
    // 生活数学：钟表与人民币（6对，完全唯一）
    return [
      ["1 元", "10 角"], ["2 张 5 元", "10 元"], ["1 元 5 角", "15 角"],
      ["7 点整", "7:00"], ["8 点半", "8:30"], ["12 点半", "12:30"],
    ];
  };

  const startMatch = (theme = "twenty") => {
    clearLoops();
    const pairs = makeMatchPairs(theme);
    const deck = shuffle(pairs.flatMap(([a, b], idx) => [{ text: a, pid: idx }, { text: b, pid: idx }]));
    let open = [];
    let matched = 0;
    let moves = 0;
    let busy = false;

    root.innerHTML = `<div class="panel" style="border-color:#38d97a">
      ${navHeader("🃏 数感算式配对翻牌", showHub)}
      <div class="chips-wrap">
        <button type="button" class="chip-btn" data-th="ten" style="${theme === "ten" ? "border-color:var(--good);color:var(--good)" : ""}">🌱 10 以内口算</button>
        <button type="button" class="chip-btn" data-th="twenty" style="${theme === "twenty" ? "border-color:var(--good);color:var(--good)" : ""}">⚡ 20 以内进退位</button>
        <button type="button" class="chip-btn" data-th="life" style="${theme === "life" ? "border-color:var(--good);color:var(--good)" : ""}">🕒 人民币与钟表</button>
        <button type="button" class="chip-btn" data-again>🔄 换一局新牌</button>
      </div>
      <div class="mg-bar">
        <span>已配对：<b data-hit>0</b> / ${pairs.length}</span>
        <span>翻牌步数：<b data-mv>0</b></span>
      </div>
      <div class="memory">
        ${deck.map((c, k) => `<button type="button" class="mcard" data-k="${k}">${esc(c.text)}</button>`).join("")}
      </div>
    </div>`;

    bindNav(showHub);
    root.querySelectorAll("[data-th]").forEach((b) => (b.onclick = () => startMatch(b.dataset.th)));
    root.querySelector("[data-again]").onclick = () => startMatch(theme);

    const cardsEl = root.querySelectorAll(".mcard");
    const hitEl = root.querySelector("[data-hit]");
    const mvEl = root.querySelector("[data-mv]");

    cardsEl.forEach((btn) => {
      btn.onclick = () => {
        const k = +btn.dataset.k;
        if (busy || btn.classList.contains("open") || btn.classList.contains("hit")) return;
        playPianoNote(392, 0.12);
        btn.classList.add("open");
        open.push(k);
        if (open.length < 2) return;
        moves++;
        if (mvEl) mvEl.textContent = String(moves);
        const [x, y] = open;
        if (deck[x].pid === deck[y].pid) {
          playSfx("ok");
          cardsEl[x].classList.add("hit");
          cardsEl[y].classList.add("hit");
          open = [];
          matched++;
          if (hitEl) hitEl.textContent = String(matched);
          if (matched === pairs.length) {
            S.matchWins++;
            persist(S);
            playSfx("win");
            speak("全部配对成功！心算又快又准！");
            grantEnergy("match", 8, "数感配对翻牌");
            toast("⚡ 配对成功！获得能量 +8");
          }
        } else {
          busy = true;
          playSfx("bad");
          after(() => {
            cardsEl[x].classList.remove("open");
            cardsEl[y].classList.remove("open");
            open = [];
            busy = false;
          }, 720);
        }
      };
    });
  };

  // ==================== 4. 星际数字迷宫 ====================
  const startMaze = (lvIdx = 0) => {
    clearLoops();
    const lv = MAZE_LEVELS[lvIdx % MAZE_LEVELS.length];
    const rows = lv.grid.length;
    const cols = lv.grid[0].length;
    let pr = 0, pc = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (lv.grid[r][c] === "S") { pr = r; pc = c; }
      }
    }
    let gateStep = 0; // 0 -> need '1', 1 -> need '2', 2 -> need '3', 3 -> can enter 'E'
    let steps = 0;
    let won = false;

    const paint = (msg = lv.rule) => {
      const nextTarget = gateStep < 3 ? `下一个目标信标：${lv.gates[gateStep]}` : "信标全亮！快冲向 🏁 终点！";
      root.innerHTML = `<div class="panel" style="border-color:#ffc83d">
        ${navHeader("🧭 星际数字迷宫", showHub)}
        <div class="chips-wrap">
          ${MAZE_LEVELS.map((m, idx) => `<button type="button" class="chip-btn" data-mlv="${idx}" style="${idx === lvIdx ? "border-color:var(--gold);color:var(--gold)" : ""}">
            第 ${idx + 1} 关${S.mazeCleared[String(idx)] ? " ✔" : ""}</button>`).join("")}
          <button type="button" class="chip-btn" data-mreset>🔄 重走本关</button>
        </div>
        <div class="mg-bar">
          <span><b>${esc(nextTarget)}</b></span>
          <span>步数：<b>${steps}</b></span>
        </div>
        <div class="maze-board" style="--mc:${cols}">
          ${lv.grid.map((rowStr, r) => [...rowStr].map((ch, c) => {
            const isHero = r === pr && c === pc;
            const isWall = ch === "#";
            let label = "";
            let cls = isWall ? "wall" : "road";
            if (ch === "1" || ch === "2" || ch === "3") {
              const gIdx = +ch - 1;
              label = lv.gates[gIdx];
              cls += gateStep > gIdx ? " gate-done" : gateStep === gIdx ? " gate-next" : " gate-wait";
            } else if (ch === "E") {
              label = "🏁";
              cls += gateStep >= 3 ? " exit-open" : " exit-lock";
            }
            if (isHero) label = "🤖";
            return `<button type="button" class="maze-cell ${cls} ${isHero ? "hero" : ""}" data-mr="${r}" data-mc="${c}" ${isWall ? "disabled" : ""}>${esc(label)}</button>`;
          }).join("")).join("")}
        </div>
        <div class="vis-caption" style="text-align:center">${esc(msg)}</div>
        <div class="maze-dpad">
          <div></div><button type="button" class="btn small ghost" data-dir="-1,0">▲</button><div></div>
          <button type="button" class="btn small ghost" data-dir="0,-1">◀</button>
          <button type="button" class="btn small ghost" data-dir="1,0">▼</button>
          <button type="button" class="btn small ghost" data-dir="0,1">▶</button>
        </div>
      </div>`;

      bindNav(showHub);
      root.querySelectorAll("[data-mlv]").forEach((b) => (b.onclick = () => startMaze(+b.dataset.mlv)));
      root.querySelector("[data-mreset]").onclick = () => startMaze(lvIdx);
      root.querySelectorAll("[data-dir]").forEach((b) => {
        b.onclick = () => {
          const [dr, dc] = b.dataset.dir.split(",").map(Number);
          move(dr, dc);
        };
      });
      // 支持直接点击相邻格子（或同一直线无墙格子）移动
      root.querySelectorAll("[data-mr]").forEach((cell) => {
        cell.onclick = () => {
          const tr = +cell.dataset.mr, tc = +cell.dataset.mc;
          if (Math.abs(tr - pr) + Math.abs(tc - pc) === 1) {
            move(tr - pr, tc - pc);
          } else if (tr === pr || tc === pc) {
            const dr = Math.sign(tr - pr), dc = Math.sign(tc - pc);
            let cr = pr, cc = pc;
            while (cr !== tr || cc !== tc) {
              if (lv.grid[cr + dr]?.[cc + dc] === "#") break;
              move(dr, dc);
              cr += dr; cc += dc;
              if (won) break;
            }
          }
        };
      });
    };

    const move = (dr, dc) => {
      if (won) return;
      const nr = pr + dr, nc = pc + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) return;
      const ch = lv.grid[nr][nc];
      if (ch === "#") { playSfx("bad"); return; }
      pr = nr; pc = nc; steps++;
      playPianoNote(329.63, 0.09);

      if (ch === "1" || ch === "2" || ch === "3") {
        const gIdx = +ch - 1;
        if (gIdx === gateStep) {
          gateStep++;
          playSfx("ok");
          paint(`✅ 成功解锁信标「${lv.gates[gIdx]}」！`);
          return;
        }
        if (gIdx > gateStep) {
          paint(`⚠️ 要按规律顺序来哦！请先找「${lv.gates[gateStep]}」！`);
          return;
        }
      }
      if (ch === "E") {
        if (gateStep < 3) {
          playSfx("bad");
          paint(`🔒 虫洞还没开启！请先去点亮信标「${lv.gates[gateStep]}」！`);
          return;
        }
        won = true;
        S.mazeCleared[String(lvIdx)] = true;
        persist(S);
        playSfx("win");
        speak("迷宫突围成功！路线规划太聪明了！");
        grantEnergy("maze", 9, `星际迷宫第${lvIdx + 1}关`);
        toast("⚡ 迷宫突破成功！获得能量 +9");
        paint(`🏆 用了 ${steps} 步成功穿越虫洞！点上方关卡可挑战下一关！`);
        return;
      }
      paint();
    };

    keyHandler = (ev) => {
      const map = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], w: [-1, 0], s: [1, 0], a: [0, -1], d: [0, 1] };
      const d = map[ev.key];
      if (d) { ev.preventDefault(); move(d[0], d[1]); }
    };
    window.addEventListener("keydown", keyHandler);
    paint();
  };

  // ==================== 5. 找规律侦探社（无限动态出题） ====================
  const makePatternQuestion = () => {
    const kind = rand(1, 5);
    if (kind === 1) {
      // 形状颜色周期（ABAB / ABCABC / AABB）
      const sets = [
        { seq: ["🔴", "🔵", "🔴", "🔵", "🔴"], ans: "🔵", opts: ["🔵", "🔴", "🟢", "🟡"], exp: "红、蓝两个一组重复（ABAB 规律），红色后面是蓝色！" },
        { seq: ["⭐", "⭐", "🌙", "⭐", "⭐"], ans: "🌙", opts: ["🌙", "⭐", "☀️", "⚡"], exp: "两颗星、一个月亮为一组（AAB 规律），接下来是月亮！" },
        { seq: ["🔺", "🟦", "🟢", "🔺", "🟦"], ans: "🟢", opts: ["🟢", "🔺", "🟦", "🟣"], exp: "三角、方格、圆圈三个一组循环（ABC 规律）！" },
        { seq: ["🍎", "🍌", "🍌", "🍎", "🍌"], ans: "🍌", opts: ["🍌", "🍎", "🍇", "🍉"], exp: "1 个苹果配 2 个香蕉重复（ABB 规律）！" },
      ];
      return sets[rand(0, sets.length - 1)];
    }
    if (kind === 2) {
      // 方向顺时针旋转
      const arrows = ["⬆️", "➡️", "⬇️", "⬅️"];
      const st = rand(0, 3);
      const seq = Array.from({ length: 5 }, (_, i) => arrows[(st + i) % 4]);
      const ans = arrows[(st + 5) % 4];
      return { seq, ans, opts: shuffle([...arrows]), exp: "箭头每次顺时针转一下（上→右→下→左）！" };
    }
    if (kind === 3) {
      // 等差递增
      const step = rand(2, 5);
      const start = rand(1, 6);
      const seq = Array.from({ length: 5 }, (_, i) => String(start + i * step));
      const ans = String(start + 5 * step);
      const opts = shuffle([ans, String(+ans + 1), String(+ans - 1), String(+ans + step)]);
      return { seq, ans, opts, exp: `每次往后加 ${step}（+${step} 跳跳数），${seq[4]} + ${step} = ${ans}！` };
    }
    if (kind === 4) {
      // 等差递减
      const step = rand(2, 3);
      const start = rand(16, 20);
      const seq = Array.from({ length: 5 }, (_, i) => String(start - i * step));
      const ans = String(start - 5 * step);
      const opts = shuffle([ans, String(+ans + 1), String(Math.max(0, +ans - 1)), String(+ans + step)]);
      return { seq, ans, opts, exp: `每次减少 ${step}（−${step} 倒着跳），${seq[4]} − ${step} = ${ans}！` };
    }
    // 相邻差递增 (+1, +2, +3, +4, +5)
    const base = rand(1, 3);
    const nums = [base, base + 1, base + 3, base + 6, base + 10];
    const ans = String(base + 15);
    return {
      seq: nums.map(String),
      ans,
      opts: shuffle([ans, String(base + 14), String(base + 13), String(base + 16)]),
      exp: `相邻两个数的差依次是 +1、+2、+3、+4，下一步要 +5：${base + 10} + 5 = ${ans}！`,
    };
  };

  const startPattern = () => {
    clearLoops();
    const total = 5;
    let idx = 0, right = 0, streak = 0;

    const showQ = () => {
      if (idx >= total) {
        playSfx("win");
        speak(`破案成功！五道规律题答对了${right}道！`);
        if (right >= 4) grantEnergy("pattern", 8, `找规律侦探 ${right}/${total}`);
        root.innerHTML = `<div class="panel" style="border-color:#a86bff;text-align:center">
          ${navHeader("🔍 找规律侦探社", showHub)}
          <div style="font-size:56px">🕵️✨</div>
          <h3>本轮破案：${right} / ${total} 题 · 历史最高连对 ${S.patternStreak} 题</h3>
          <div class="row" style="justify-content:center">
            <button type="button" class="btn orange" data-more>再来一轮新规律 ▶</button>
            <button type="button" class="btn ghost" data-hub>返回特训营</button>
          </div>
        </div>`;
        bindNav(showHub);
        root.querySelector("[data-more]").onclick = startPattern;
        root.querySelector("[data-hub]").onclick = showHub;
        return;
      }

      const q = makePatternQuestion();
      const opts = shuffle([...new Set(q.opts)]);
      let locked = false;

      root.innerHTML = `<div class="panel" style="border-color:#a86bff">
        ${navHeader(`🔍 找规律侦探社 (${idx + 1}/${total})`, showHub)}
        <div class="mg-bar">
          <span>观察序列，找出问号处藏着谁？</span>
          <span>最高连对：<b>${S.patternStreak}</b></span>
        </div>
        <div class="pattern-train">
          ${q.seq.map((item) => `<div class="pt-box">${esc(item)}</div>`).join(`<span class="pt-arrow">→</span>`)}
          <span class="pt-arrow">→</span>
          <div class="pt-box ask" data-slot>?</div>
        </div>
        <div class="opts" style="margin-top:14px">
          ${opts.map((o, k) => `<button type="button" class="opt" style="text-align:center;font-size:24px" data-k="${k}">${esc(o)}</button>`).join("")}
        </div>
        <div class="fb"></div>
      </div>`;

      bindNav(showHub);
      root.querySelectorAll(".opt").forEach((b) => {
        b.onclick = () => {
          if (locked) return;
          locked = true;
          const chosen = opts[+b.dataset.k];
          const ok = chosen === q.ans;
          const slot = root.querySelector("[data-slot]");
          if (slot) slot.textContent = q.ans;
          if (ok) {
            right++; streak++;
            if (streak > S.patternStreak) { S.patternStreak = streak; persist(S); }
            playSfx("ok");
            b.classList.add("right");
          } else {
            streak = 0;
            playSfx("bad");
            b.classList.add("wrong");
            root.querySelectorAll(".opt").forEach((x, j) => { if (opts[j] === q.ans) x.classList.add("right"); });
          }
          root.querySelector(".fb").innerHTML = `
            <div class="feedback ${ok ? "" : "bad"}">${ok ? "🎯 一眼看穿规律！" : "💡 侦探提示："} ${esc(q.exp)}</div>
            <button type="button" class="btn block" data-next>${idx + 1 < total ? "下一题 ▶" : "查看破案成绩 ✔"}</button>`;
          root.querySelector("[data-next]").onclick = () => { idx++; showQ(); };
        };
      });
    };
    showQ();
  };

  // ==================== 6. 能量汉诺塔 ====================
  const DISC_COLORS = ["#ff5a5f", "#ff9a3c", "#ffd13b", "#38d97a", "#38e1ff"];

  const startHanoi = (n = 3) => {
    clearLoops();
    const minSteps = (1 << n) - 1;
    const pegs = [Array.from({ length: n }, (_, i) => n - i), [], []]; // 盘号 1(最小)..n(最大)，栈尾为顶层
    const history = [];
    let selectedPeg = null;
    let steps = 0;
    let won = false;

    const paint = (msg = "点击一根柱子拿起最上面的圆盘，再点目标柱放下（大盘不能压小盘哦）！") => {
      const best = S.hanoiBest[String(n)];
      root.innerHTML = `<div class="panel" style="border-color:#ff6b57">
        ${navHeader("🗼 能量汉诺塔", showHub)}
        <div class="chips-wrap">
          ${[2, 3, 4, 5].map((k) => `<button type="button" class="chip-btn" data-hn="${k}" style="${k === n ? "border-color:#ff6b57;color:#ff6b57" : ""}">
            ${k} 层（最少 ${(1 << k) - 1} 步）</button>`).join("")}
          <button type="button" class="chip-btn" data-undo ${history.length && !won ? "" : "disabled"}>↩️ 撤回一步</button>
          <button type="button" class="chip-btn" data-hreset>🔄 重来</button>
        </div>
        <div class="mg-bar">
          <span>已走步数：<b>${steps}</b> / 最少完美步数 <b>${minSteps}</b></span>
          <span class="muted">最佳纪录：${best ? `${best} 步` : "—"}</span>
        </div>
        <div class="hanoi-stage">
          ${pegs.map((stack, pIdx) => {
            const isSel = selectedPeg === pIdx;
            const labels = ["A 起点塔", "B 中转塔", "C 目标塔"];
            return `<button type="button" class="hanoi-peg ${isSel ? "sel" : ""}" data-peg="${pIdx}">
              <div class="peg-rod"></div>
              <div class="peg-discs">
                ${stack.map((d, sIdx) => {
                  const isTop = sIdx === stack.length - 1;
                  const lifted = isSel && isTop;
                  const widthPct = 34 + (d / n) * 58;
                  return `<div class="hanoi-disc ${lifted ? "lifted" : ""}" style="width:${widthPct}%;background:${DISC_COLORS[(d - 1) % DISC_COLORS.length]}">${d}</div>`;
                }).join("")}
              </div>
              <div class="peg-base">${labels[pIdx]}</div>
            </button>`;
          }).join("")}
        </div>
        <div class="vis-caption" style="text-align:center">${esc(msg)}</div>
      </div>`;

      bindNav(showHub);
      root.querySelectorAll("[data-hn]").forEach((b) => (b.onclick = () => startHanoi(+b.dataset.hn)));
      root.querySelector("[data-hreset]").onclick = () => startHanoi(n);
      const undoBtn = root.querySelector("[data-undo]");
      if (undoBtn) {
        undoBtn.onclick = () => {
          if (!history.length || won) return;
          const [from, to] = history.pop();
          pegs[from].push(pegs[to].pop());
          steps = Math.max(0, steps - 1);
          selectedPeg = null;
          playPianoNote(329.63, 0.12);
          paint("已撤回上一步");
        };
      }

      root.querySelectorAll("[data-peg]").forEach((pegEl) => {
        pegEl.onclick = () => {
          if (won) return;
          const p = +pegEl.dataset.peg;
          if (selectedPeg === null) {
            if (!pegs[p].length) {
              paint("这根柱子上还没有能量盘，点有圆盘的柱子吧！");
              return;
            }
            selectedPeg = p;
            playPianoNote(440, 0.14);
            paint("已拿起顶层圆盘，点击另一根柱子放下！");
            return;
          }
          if (selectedPeg === p) {
            selectedPeg = null;
            paint("已放回原位");
            return;
          }
          const moving = pegs[selectedPeg][pegs[selectedPeg].length - 1];
          const topDest = pegs[p][pegs[p].length - 1];
          if (topDest !== undefined && moving > topDest) {
            playSfx("bad");
            selectedPeg = null;
            paint(`⚠️ ${moving} 号大盘不能压在 ${topDest} 号小盘上面哦！先把小盘移到中转塔试试！`);
            return;
          }
          pegs[p].push(pegs[selectedPeg].pop());
          history.push([selectedPeg, p]);
          selectedPeg = null;
          steps++;
          playPianoNote(SCALE_FREQS[(n - moving) % SCALE_FREQS.length], 0.2);

          if (pegs[2].length === n) {
            won = true;
            if (!best || steps < best) { S.hanoiBest[String(n)] = steps; persist(S); }
            const perfect = steps === minSteps;
            const reward = n === 2 ? 6 : n === 3 ? 9 : n === 4 ? 12 : 15;
            playSfx("win");
            speak(perfect ? `太神啦！只用了最少${steps}步完美通关汉诺塔！` : `汉诺塔挑战成功，一共用了${steps}步！`);
            grantEnergy("hanoi", reward, `汉诺塔${n}层 ${steps}步`);
            toast(`⚡ 汉诺塔通关！获得能量 +${reward}`);
            paint(perfect ? `🏆 完美三星！仅用最少 ${steps} 步把 ${n} 层能量塔全部移到 C 塔！` : `🎉 通关成功（${steps} 步）！挑战一下能不能用 ${minSteps} 步完美通关？`);
            return;
          }
          paint();
        };
      });
    };

    paint();
  };

  const openMode = (m) => {
    if (m === "schulte") startSchulte(4);
    else if (m === "tangram") startTangram(0);
    else if (m === "match") startMatch("twenty");
    else if (m === "maze") startMaze(0);
    else if (m === "pattern") startPattern();
    else if (m === "hanoi") startHanoi(3);
    else showHub();
  };

  openMode(opts.initialMode || "hub");
  return cleanup;
}
