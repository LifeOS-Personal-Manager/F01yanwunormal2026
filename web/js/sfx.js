// 轻量化机甲音效 + 音乐课彩虹钢琴/节拍鼓（纯 Web Audio API 合成，零外部素材、100% CSP 合规）。

const KEY = "ys_sfx";
let ctx = null;

/** 音效是否开启（默认开启）。 */
export function sfxEnabled() {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

/** 切换音效开关并返回新状态。 */
export function toggleSfx() {
  const next = !sfxEnabled();
  try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* 隐私模式忽略 */ }
  if (next) playSfx("ok");
  return next;
}

function getCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

function unlockCtx() {
  try {
    const c = getCtx();
    if (c && c.state === "suspended") c.resume().catch(() => {});
  } catch { /* 忽略 */ }
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", unlockCtx, { passive: true, once: true });
  window.addEventListener("keydown", unlockCtx, { passive: true, once: true });
}

function tone(c, freq, start, dur, type = "sine", vol = 0.22) {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, start + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function scheduleNotes(c, kind) {
  const t = c.currentTime + 0.01;
  if (kind === "ok") {
    tone(c, 587.3, t, 0.12, "triangle", 0.24);
    tone(c, 880, t + 0.09, 0.18, "triangle", 0.24);
  } else if (kind === "bad") {
    tone(c, 260, t, 0.15, "sine", 0.22);
    tone(c, 210, t + 0.1, 0.19, "sine", 0.20);
  } else if (kind === "win") {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, t + i * 0.09, 0.26, "triangle", 0.25));
  }
}

/**
 * 播放短提示音：ok（答对）、bad（答错）、win（过关/升级）。
 * @param {"ok"|"bad"|"win"} kind
 */
export function playSfx(kind) {
  if (!sfxEnabled()) return;
  try {
    const c = getCtx();
    if (!c) return;
    if (c.state === "suspended") {
      c.resume().then(() => scheduleNotes(c, kind)).catch(() => {});
      return;
    }
    scheduleNotes(c, kind);
  } catch { /* 音频上下文受限时静默降级 */ }
}

/**
 * 音乐课彩虹钢琴键真实发声（不受 HUD 提示音静音影响，点琴键必响）。
 * @param {number} freq 赫兹（如 C4 = 261.63）
 * @param {number} dur 时长（秒）
 */
export function playPianoNote(freq, dur = 0.55) {
  try {
    const c = getCtx();
    if (!c) return;
    const fire = () => {
      const t = c.currentTime + 0.005;
      // 主音（温暖三角波）+ 泛音（正弦八度）模拟清亮童趣木琴/钢琴音色
      tone(c, freq, t, dur, "triangle", 0.30);
      tone(c, freq * 2, t, dur * 0.55, "sine", 0.09);
    };
    if (c.state === "suspended") c.resume().then(fire).catch(() => {});
    else fire();
  } catch { /* 忽略 */ }
}

/** 音乐课节拍鼓点：strong=true 为强拍“咚”，false 为弱拍“哒”。 */
export function playDrumBeat(strong = true) {
  try {
    const c = getCtx();
    if (!c) return;
    const fire = () => {
      const t = c.currentTime + 0.005;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = strong ? "sine" : "triangle";
      osc.frequency.setValueAtTime(strong ? 165 : 420, t);
      osc.frequency.exponentialRampToValueAtTime(strong ? 52 : 190, t + (strong ? 0.16 : 0.09));
      g.gain.setValueAtTime(strong ? 0.36 : 0.20, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (strong ? 0.18 : 0.10));
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    };
    if (c.state === "suspended") c.resume().then(fire).catch(() => {});
    else fire();
  } catch { /* 忽略 */ }
}
