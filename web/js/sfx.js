// 轻量化机甲音效（纯 Web Audio API 合成，零外部素材、完全符合 CSP）。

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

function tone(c, freq, start, dur, type = "sine", vol = 0.08) {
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
    tone(c, 587.3, t, 0.11, "triangle", 0.09);
    tone(c, 880, t + 0.09, 0.16, "triangle", 0.09);
  } else if (kind === "bad") {
    tone(c, 260, t, 0.14, "sine", 0.08);
    tone(c, 210, t + 0.1, 0.18, "sine", 0.07);
  } else if (kind === "win") {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, t + i * 0.09, 0.22, "triangle", 0.09));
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
