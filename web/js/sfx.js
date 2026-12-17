// 柔和绘本提示音 + 音乐课彩虹钢琴/节拍鼓（共享 audio.js 唯一 Web Audio 上下文，100% CSP 合规）
// 规则：
// 1. HUD 提示音开关仅控制 playSfx（答对/思考提示/通关），绝不屏蔽课程朗读、彩虹琴键或节拍鼓；
// 2. 取消刺耳错误蜂鸣音，改用柔和双木琴提示音；小云正在朗读时自动压低提示音音量（ducking）；
// 3. 琴键与鼓点返回真实唤醒与时钟推进校验结果，供「试试声音」与课堂错误提示使用。

import {
  ensureAudioRunning,
  verifyClockAdvancing,
  registerActiveNode,
  isSpeechActive,
  recordAudioDiagnostic,
} from "./audio.js?v=20261217p2lit";

const KEY = "ys_sfx";
let sfxErrorHandler = null;

export function setSfxErrorHandler(fn) {
  sfxErrorHandler = fn;
}

/** 提示音是否开启（默认开启）。 */
export function sfxEnabled() {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

/** 切换提示音开关并返回新状态。 */
export function toggleSfx() {
  const next = !sfxEnabled();
  try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* 隐私模式忽略 */ }
  if (next) void playSfx("ok");
  return next;
}

function tone(c, freq, start, dur, type = "sine", vol = 0.2, channel = "sfx") {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0008, start);
  g.gain.exponentialRampToValueAtTime(Math.max(0.002, vol), start + 0.018);
  g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
  osc.connect(g);
  g.connect(c.destination);
  const unregister = registerActiveNode(osc, channel);
  osc.onended = unregister;
  osc.start(start);
  osc.stop(start + dur + 0.025);
}

function scheduleNotes(c, kind) {
  const duck = isSpeechActive() ? 0.36 : 1.0;
  const t = c.currentTime + 0.01;
  if (kind === "ok") {
    tone(c, 523.25, t, 0.14, "triangle", 0.18 * duck, "sfx");
    tone(c, 659.25, t + 0.09, 0.20, "triangle", 0.19 * duck, "sfx");
  } else if (kind === "bad") {
    // 温和的木琴轻敲双音，引导孩子再看一眼，不制造挫败刺耳声
    tone(c, 349.23, t, 0.13, "sine", 0.13 * duck, "sfx");
    tone(c, 311.13, t + 0.11, 0.16, "sine", 0.11 * duck, "sfx");
  } else if (kind === "win") {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(c, f, t + i * 0.1, 0.28, "triangle", 0.20 * duck, "sfx")
    );
  }
}

/**
 * 播放短提示音：ok（答对）、bad（温和重想提示）、win（完成/集星）。
 * @param {"ok"|"bad"|"win"} kind
 */
export async function playSfx(kind) {
  if (!sfxEnabled()) return { ok: false, muted: true };
  const ready = await ensureAudioRunning(1200);
  if (!ready.ok || !ready.ctx) return { ok: false, code: ready.code };
  try {
    recordAudioDiagnostic({ lastChannel: "sfx" });
    scheduleNotes(ready.ctx, kind);
    return { ok: true };
  } catch {
    return { ok: false, code: "sfx_schedule_failed" };
  }
}

/**
 * 音乐课彩虹钢琴键与「试试声音」合成琴音（不受提示音静音开关影响）。
 * @param {number} freq 赫兹（如 G4 = 392.00）
 * @param {number} dur 时长（秒）
 */
export async function playPianoNote(freq = 392.0, dur = 0.65) {
  const ready = await ensureAudioRunning(1500);
  if (!ready.ok || !ready.ctx) {
    if (sfxErrorHandler) sfxErrorHandler(ready.reason || "琴声未启动，请再点一次琴键");
    return { ok: false, code: ready.code, reason: ready.reason };
  }
  try {
    const c = ready.ctx;
    const t = c.currentTime + 0.006;
    tone(c, freq, t, dur, "triangle", 0.26, "instrument");
    tone(c, freq * 2, t, dur * 0.55, "sine", 0.08, "instrument");
    const advancing = await verifyClockAdvancing(c, 160);
    if (!advancing) {
      const msg = "琴声被系统中断，请再点一下恢复";
      if (sfxErrorHandler) sfxErrorHandler(msg);
      return { ok: false, code: "ctx_clock_stalled", reason: msg };
    }
    recordAudioDiagnostic({ lastChannel: "instrument", lastErrorCode: "" });
    return { ok: true };
  } catch {
    const msg = "琴声未能启动，请再点一次试试";
    recordAudioDiagnostic({ lastChannel: "instrument", lastErrorCode: "piano_throw" });
    if (sfxErrorHandler) sfxErrorHandler(msg);
    return { ok: false, code: "piano_throw", reason: msg };
  }
}

/** 音乐课节拍鼓点：strong=true 为强拍“咚”，false 为弱拍“哒”（不受提示音静音开关影响）。 */
export async function playDrumBeat(strong = true) {
  const ready = await ensureAudioRunning(1500);
  if (!ready.ok || !ready.ctx) {
    if (sfxErrorHandler) sfxErrorHandler(ready.reason || "鼓点未启动，请再点一次");
    return { ok: false, code: ready.code, reason: ready.reason };
  }
  try {
    const c = ready.ctx;
    const t = c.currentTime + 0.005;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = strong ? "sine" : "triangle";
    osc.frequency.setValueAtTime(strong ? 165 : 420, t);
    osc.frequency.exponentialRampToValueAtTime(strong ? 52 : 190, t + (strong ? 0.16 : 0.09));
    g.gain.setValueAtTime(strong ? 0.34 : 0.19, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (strong ? 0.18 : 0.10));
    osc.connect(g);
    g.connect(c.destination);
    const unregister = registerActiveNode(osc, "instrument");
    osc.onended = unregister;
    osc.start(t);
    osc.stop(t + 0.21);
    recordAudioDiagnostic({ lastChannel: "instrument", lastErrorCode: "" });
    return { ok: true };
  } catch {
    recordAudioDiagnostic({ lastChannel: "instrument", lastErrorCode: "drum_throw" });
    return { ok: false, code: "drum_throw" };
  }
}
