// 统一音频底座（Web Audio 单实例 + 原生 HTMLAudio 复用播放器 + 前后台中断恢复 + 隐私安全本机诊断）
// 职责：
// 1. 全站共享唯一 AudioContext 与唯一复用 <audio>，彻底消除多上下文竞争与 iPad 主屏幕挂起死锁；
// 2. 独立管理四路通道：speech（朗读）、sfx（提示音）、instrument（钢琴/节拍鼓）、recording（跟读回放）；
// 3. 真实处理 suspended / interrupted / closed、resume 拒绝/超时、currentTime 停滞假播放、原生 play() 拒绝；
// 4. 页面隐藏/锁屏（visibilitychange / pagehide）立即停止全部旧声音，返回后不突然续播，等首次手点恢复；
// 5. 诊断信息仅保存在本机内存，绝不记录儿童原话、录音、完整 URL 或登录凭据。

const APP_AUDIO_VER = "v3.9-neural-a1";

let sharedCtx = null;
let sharedMedia = null;
let activeMediaBlobUrl = null;
let mediaPlayToken = 0;
let speechActive = false;

const activeNodes = new Set();       // Set<{ node, channel, stop }>
const interruptListeners = new Set(); // Set<(reason: string) => void>
const stateListeners = new Set();     // Set<(state: string) => void>

const diag = {
  version: APP_AUDIO_VER,
  ctxState: "uninitialized",
  ttsSource: "none",
  ttsVoice: "none",
  ttsFallback: null,
  lastChannel: "none",
  lastErrorCode: "",
  lastErrorAt: 0,
  lastLatencyMs: 0,
  returnedFromBackground: false,
};

function detectDisplayMode() {
  if (typeof window === "undefined") return "unknown";
  try {
    const standalone =
      (window.navigator && window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    return standalone ? "standalone" : "browser";
  } catch {
    return "browser";
  }
}

export function recordAudioDiagnostic(patch = {}) {
  if (patch.ttsSource !== undefined) diag.ttsSource = String(patch.ttsSource || "none");
  if (patch.ttsVoice !== undefined) diag.ttsVoice = String(patch.ttsVoice || "none");
  if (patch.ttsFallback !== undefined) diag.ttsFallback = Boolean(patch.ttsFallback);
  if (patch.lastChannel !== undefined) diag.lastChannel = String(patch.lastChannel || "none");
  if (patch.lastLatencyMs !== undefined) diag.lastLatencyMs = Math.max(0, Math.round(Number(patch.lastLatencyMs) || 0));
  if (patch.lastErrorCode !== undefined) {
    diag.lastErrorCode = String(patch.lastErrorCode || "");
    diag.lastErrorAt = diag.lastErrorCode ? Date.now() : 0;
  }
  if (sharedCtx) diag.ctxState = sharedCtx.state || "unknown";
}

export function getAudioDiagnostics() {
  if (sharedCtx) diag.ctxState = sharedCtx.state || "unknown";
  return {
    version: diag.version,
    displayMode: detectDisplayMode(),
    ctxState: diag.ctxState,
    ttsSource: diag.ttsSource,
    ttsVoice: diag.ttsVoice,
    ttsFallback: diag.ttsFallback,
    lastChannel: diag.lastChannel,
    lastErrorCode: diag.lastErrorCode,
    lastLatencyMs: diag.lastLatencyMs,
    returnedFromBackground: diag.returnedFromBackground,
  };
}

export function setSpeechActive(active) {
  speechActive = Boolean(active);
}

export function isSpeechActive() {
  return speechActive;
}

export function onAudioInterrupt(fn) {
  if (typeof fn !== "function") return () => {};
  interruptListeners.add(fn);
  return () => interruptListeners.delete(fn);
}

export function onAudioContextState(fn) {
  if (typeof fn !== "function") return () => {};
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
}

function bindCtxEvents(c) {
  c.onstatechange = () => {
    if (c !== sharedCtx) return;
    diag.ctxState = c.state || "unknown";
    stateListeners.forEach((fn) => {
      try { fn(diag.ctxState); } catch { /* 忽略 */ }
    });
    if (c.state === "interrupted" || c.state === "closed") {
      speechActive = false;
      interruptListeners.forEach((fn) => {
        try { fn(`ctx_${c.state}`); } catch { /* 忽略 */ }
      });
    }
  };
}

/** 获取唯一共享 AudioContext；create=false 时仅读取当前实例。 */
export function getSharedAudioCtx(create = true) {
  if (sharedCtx && sharedCtx.state !== "closed") {
    diag.ctxState = sharedCtx.state;
    return sharedCtx;
  }
  if (!create || typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    recordAudioDiagnostic({ lastErrorCode: "web_audio_unsupported" });
    return null;
  }
  try {
    sharedCtx = new AC();
    diag.ctxState = sharedCtx.state || "suspended";
    bindCtxEvents(sharedCtx);
    return sharedCtx;
  } catch {
    sharedCtx = null;
    recordAudioDiagnostic({ lastErrorCode: "ctx_create_failed" });
    return null;
  }
}

/**
 * 在用户真实点击手势中唤醒或重建 AudioContext，带严格超时与状态校验。
 * 绝不吞掉 resume() 拒绝，绝不把 interrupted / suspended 误判为可播放。
 */
export async function ensureAudioRunning(timeoutMs = 1500) {
  const c = getSharedAudioCtx(true);
  if (!c) {
    return {
      ok: false,
      ctx: null,
      code: "web_audio_unsupported",
      reason: "当前浏览器不支持 Web Audio 合成音频",
    };
  }
  diag.returnedFromBackground = false;
  if (c.state === "running") {
    diag.ctxState = "running";
    return { ok: true, ctx: c, code: "" };
  }
  if (c.state === "suspended" || c.state === "interrupted") {
    let timer = null;
    try {
      const resumePromise = Promise.resolve(c.resume());
      await Promise.race([
        resumePromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("resume_timeout")), timeoutMs);
        }),
      ]);
    } catch (err) {
      const code = err && err.message === "resume_timeout" ? "ctx_resume_timeout" : "ctx_resume_rejected";
      recordAudioDiagnostic({ lastErrorCode: code });
      return {
        ok: false,
        ctx: c,
        code,
        reason: "音频尚未唤醒，请再点一下按钮试听",
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  diag.ctxState = c.state || "unknown";
  if (c.state !== "running") {
    const code = `ctx_not_running_${c.state}`;
    recordAudioDiagnostic({ lastErrorCode: code });
    return {
      ok: false,
      ctx: c,
      code,
      reason: c.state === "interrupted" ? "声音被系统中断，请点一下恢复播放" : "音频尚未启动，请再点一次",
    };
  }
  return { ok: true, ctx: c, code: "" };
}

/**
 * 校验 AudioContext 的播放时钟是否真实推进（防 iOS interrupted 假运行）。
 */
export function verifyClockAdvancing(ctx, waitMs = 220) {
  if (!ctx || ctx.state !== "running") return Promise.resolve(false);
  const t0 = Number(ctx.currentTime) || 0;
  return new Promise((resolve) => {
    setTimeout(() => {
      const ok = Boolean(ctx && ctx.state === "running" && (Number(ctx.currentTime) || 0) > t0 + 0.008);
      if (!ok) recordAudioDiagnostic({ lastErrorCode: "ctx_clock_stalled" });
      resolve(ok);
    }, waitMs);
  });
}

/** 注册正在发声的 Web Audio 节点，支持按通道或全局一键停止。 */
export function registerActiveNode(node, channel = "sfx", customStop = null) {
  if (!node) return () => {};
  const entry = {
    node,
    channel,
    stop: () => {
      try {
        if (customStop) customStop();
        else node.stop();
      } catch { /* 已停止忽略 */ }
      try { node.disconnect(); } catch { /* 忽略 */ }
    },
  };
  activeNodes.add(entry);
  return () => activeNodes.delete(entry);
}

export function stopChannelNodes(channel) {
  for (const entry of [...activeNodes]) {
    if (!channel || entry.channel === channel) {
      activeNodes.delete(entry);
      entry.stop();
    }
  }
}

/** 获取唯一复用的原生 <audio> 播放器。 */
export function getSharedMediaElement() {
  if (sharedMedia) return sharedMedia;
  if (typeof Audio === "undefined") return null;
  try {
    const a = new Audio();
    a.preload = "none";
    a.playsInline = true;
    a.setAttribute("playsinline", "");
    a.setAttribute("webkit-playsinline", "");
    sharedMedia = a;
    return a;
  } catch {
    return null;
  }
}

export function stopNativeMedia() {
  mediaPlayToken++;
  if (sharedMedia) {
    sharedMedia.onended = null;
    sharedMedia.onerror = null;
    sharedMedia.ontimeupdate = null;
    sharedMedia.onplaying = null;
    try { sharedMedia.pause(); } catch { /* 忽略 */ }
    try { sharedMedia.removeAttribute("src"); sharedMedia.load(); } catch { /* 忽略 */ }
  }
  if (activeMediaBlobUrl) {
    try { URL.revokeObjectURL(activeMediaBlobUrl); } catch { /* 忽略 */ }
    activeMediaBlobUrl = null;
  }
}

/**
 * 使用唯一复用的原生 <audio> 播放 Blob 或 URL，等待播放确认并检测进度；
 * 拒绝或超时一律返回明确错误码，绝不静默吞掉 NotAllowedError。
 */
export function playNativeMedia(srcOrBlob, {
  mimeType = "audio/wav",
  channel = "speech",
  timeoutMs = 4500,
  onStarted = null,
  onEnded = null,
} = {}) {
  stopNativeMedia();
  const a = getSharedMediaElement();
  if (!a) {
    recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: "html_audio_unsupported" });
    return Promise.resolve({
      ok: false,
      code: "html_audio_unsupported",
      reason: "当前浏览器不支持原生音频播放",
    });
  }

  const token = ++mediaPlayToken;
  let srcUrl = "";
  if (typeof srcOrBlob === "string") {
    srcUrl = srcOrBlob;
  } else if (srcOrBlob instanceof Blob) {
    srcUrl = URL.createObjectURL(srcOrBlob);
    activeMediaBlobUrl = srcUrl;
  } else if (srcOrBlob instanceof ArrayBuffer || ArrayBuffer.isView(srcOrBlob)) {
    srcUrl = URL.createObjectURL(new Blob([srcOrBlob], { type: mimeType }));
    activeMediaBlobUrl = srcUrl;
  } else {
    return Promise.resolve({ ok: false, code: "bad_media_source", reason: "无效的音频数据" });
  }

  recordAudioDiagnostic({ lastChannel: channel });

  return new Promise((resolve) => {
    let settled = false;
    let startTimer = null;

    const finishStart = (res) => {
      if (settled) return;
      settled = true;
      if (startTimer) { clearTimeout(startTimer); startTimer = null; }
      resolve(res);
    };

    a.onended = () => {
      if (token !== mediaPlayToken) return;
      stopNativeMedia();
      if (typeof onEnded === "function") onEnded();
      if (!settled) finishStart({ ok: true, code: "" });
    };

    a.onerror = () => {
      if (token !== mediaPlayToken) return;
      const errCode = a.error ? `media_err_${a.error.code}` : "media_decode_error";
      recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: errCode });
      stopNativeMedia();
      finishStart({
        ok: false,
        code: errCode,
        reason: "这段声音未能播放，请再点一次或切换文字练习",
      });
    };

    startTimer = setTimeout(() => {
      if (token !== mediaPlayToken || settled) return;
      recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: "media_start_timeout" });
      stopNativeMedia();
      finishStart({
        ok: false,
        code: "media_start_timeout",
        reason: "声音启动超时，请再点一次重试",
      });
    }, timeoutMs);

    try {
      a.playbackRate = 1.0;
      a.volume = 1.0;
      a.src = srcUrl;
      const p = a.play();
      Promise.resolve(p).then(() => {
        if (token !== mediaPlayToken) {
          finishStart({ ok: false, code: "superseded", reason: "" });
          return;
        }
        // 确认未处于意外暂停状态
        if (a.paused && !a.ended) {
          recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: "media_paused_after_play" });
          stopNativeMedia();
          finishStart({
            ok: false,
            code: "NotAllowedError",
            reason: "声音准备好了，请再点一下按钮播放",
          });
          return;
        }
        if (typeof onStarted === "function") onStarted();
        finishStart({ ok: true, code: "" });
      }).catch((err) => {
        if (token !== mediaPlayToken) {
          finishStart({ ok: false, code: "superseded", reason: "" });
          return;
        }
        const name = (err && err.name) ? String(err.name) : "media_play_rejected";
        if (name === "AbortError") {
          finishStart({ ok: false, code: "AbortError", reason: "" });
          return;
        }
        recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: name });
        stopNativeMedia();
        finishStart({
          ok: false,
          code: name,
          reason: name === "NotAllowedError"
            ? "声音已经准备好，请再点一下按钮播放"
            : "音频播放受阻，请检查音量后再点一次",
        });
      });
    } catch (err) {
      const name = (err && err.name) ? String(err.name) : "media_play_exception";
      recordAudioDiagnostic({ lastChannel: channel, lastErrorCode: name });
      stopNativeMedia();
      finishStart({
        ok: false,
        code: name,
        reason: "当前无法启动音频，请再点一次试试",
      });
    }
  });
}

/** 停止全站所有通道声音（切页、切后台、锁屏、点「停止声音」时调用）。 */
export function stopAllAudio(reason = "manual") {
  speechActive = false;
  stopChannelNodes(null);
  stopNativeMedia();
  if (typeof window !== "undefined" && window.speechSynthesis) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch { /* 忽略 */ }
  }
  interruptListeners.forEach((fn) => {
    try { fn(reason); } catch { /* 忽略 */ }
  });
}

// 生成一段纯内存柔和三音星星风铃 WAV（16kHz 16-bit 单声道），供「试试声音」离线校验原生媒体输出通道
let cachedChimeWavUri = null;
export function getEmbeddedSoftChimeUri() {
  if (cachedChimeWavUri) return cachedChimeWavUri;
  const sr = 16000;
  const dur = 0.72;
  const samples = Math.floor(sr * dur);
  const buf = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples * 2, true);

  const notes = [
    { f: 523.25, t0: 0.0, d: 0.30 },
    { f: 659.25, t0: 0.16, d: 0.32 },
    { f: 783.99, t0: 0.32, d: 0.38 },
  ];
  for (let i = 0; i < samples; i++) {
    const t = i / sr;
    let v = 0;
    for (const n of notes) {
      if (t >= n.t0 && t <= n.t0 + n.d) {
        const dt = t - n.t0;
        const env = Math.min(1, dt / 0.015) * Math.exp(-dt * 6.2);
        v += Math.sin(2 * Math.PI * n.f * dt) * env * 0.24;
      }
    }
    const clamped = Math.max(-1, Math.min(1, v));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  cachedChimeWavUri = `data:audio/wav;base64,${btoa(bin)}`;
  return cachedChimeWavUri;
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      diag.returnedFromBackground = true;
      stopAllAudio("visibility_hidden");
    }
  });
  window.addEventListener("pagehide", () => {
    diag.returnedFromBackground = true;
    stopAllAudio("pagehide");
  });
  window.addEventListener("pageshow", (ev) => {
    if (ev && ev.persisted) {
      diag.returnedFromBackground = true;
      stopAllAudio("pageshow_persisted");
    }
  });
}
