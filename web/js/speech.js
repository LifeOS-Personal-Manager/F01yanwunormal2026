// 双引擎语音朗读（移动/微信/PC 全端通用版）：
// 1. 优先用 fetch('/api/tts', { credentials: 'same-origin' }) 拉取本机后端合成的离线 WAV，
//    并通过 Web Audio API (AudioContext.decodeAudioData) 播放，彻底解决 Android/微信 <audio> 丢 Cookie 报 401
//    及 iOS/手机端异步 play() 被拦截的问题；
// 2. 内存缓存已解码音频，重复点击 0ms 瞬播；
// 3. 后端不可用时自动降级至浏览器本地/微软音色（排除国内不通的 Google 远程音色）并给出明确提示。

const EMOJI_RE = /[\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/gu;
const MAX_MEM_CACHE = 120;

let voices = [];
let serverTtsFailCount = 0;
let speakSeq = 0;
let activeUtterance = null;
let speakTimer = null;
let audioCtx = null;
let activeSource = null;
let activeBlobAudio = null;
let activeBlobUrl = null;
let activeFetchCtrl = null;
let errorHandler = null;
const memCache = new Map();

function refreshVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  try {
    const list = speechSynthesis.getVoices() || [];
    if (list.length) voices = list;
  } catch { /* 忽略 */ }
  return voices;
}

if (typeof window !== "undefined" && window.speechSynthesis) {
  refreshVoices();
  try {
    speechSynthesis.addEventListener("voiceschanged", refreshVoices);
  } catch {
    speechSynthesis.onvoiceschanged = refreshVoices;
  }
}

function getAudioCtx() {
  if (audioCtx) return audioCtx;
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    audioCtx = new AC();
  } catch {
    return null;
  }
  return audioCtx;
}

/** 在用户手势中同步唤醒 AudioContext，确保后续异步 fetch 回来的 WAV 也能在 iOS/Android/微信顺利播放。 */
function primeAudioCtx() {
  const c = getAudioCtx();
  if (!c) return null;
  if (c.state === "suspended") {
    try { c.resume().catch(() => {}); } catch { /* 忽略 */ }
  }
  return c;
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", primeAudioCtx, { passive: true });
  window.addEventListener("touchstart", primeAudioCtx, { passive: true });
  window.addEventListener("keydown", primeAudioCtx, { passive: true });
}

function decodeAudio(ctx, arrayBuf) {
  return new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(arrayBuf.slice(0), resolve, reject);
      if (p && typeof p.then === "function") p.then(resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

function cachePut(key, audioBuf) {
  if (memCache.has(key)) memCache.delete(key);
  memCache.set(key, audioBuf);
  if (memCache.size > MAX_MEM_CACHE) {
    const oldest = memCache.keys().next().value;
    memCache.delete(oldest);
  }
}

function cleanSpeechText(text) {
  return String(text || "").replace(EMOJI_RE, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

function isEnglishText(text) {
  return /[A-Za-z]/.test(text) && !/[\u4E00-\u9FFF]/.test(text);
}

function isGoogleRemoteVoice(v) {
  return !v.localService && /^google\b/i.test(v.name || "");
}

function isMicrosoftNaturalVoice(v) {
  return /microsoft/i.test(v.name || "") && /online|natural/i.test(v.name || "");
}

function pickBrowserVoice(en) {
  const list = refreshVoices();
  if (!list.length) return null;
  const target = en ? "en-us" : "zh-cn";
  const prefix = en ? "en" : "zh";
  const usable = list.filter((v) => !isGoogleRemoteVoice(v));
  const norm = (v) => String(v.lang || "").replace("_", "-").toLowerCase();

  return (
    usable.find((v) => v.localService && norm(v).startsWith(target)) ||
    usable.find((v) => isMicrosoftNaturalVoice(v) && norm(v).startsWith(target)) ||
    usable.find((v) => v.localService && norm(v).startsWith(prefix)) ||
    usable.find((v) => isMicrosoftNaturalVoice(v) && norm(v).startsWith(prefix)) ||
    usable.find((v) => norm(v).startsWith(target)) ||
    usable.find((v) => norm(v).startsWith(prefix)) ||
    null
  );
}

function clearTimers() {
  if (speakTimer) { clearTimeout(speakTimer); speakTimer = null; }
}

function notifyError(msg) {
  if (typeof errorHandler === "function") errorHandler(msg);
}

function playDecodedBuffer(ctx, audioBuf, seq) {
  if (seq !== speakSeq) return false;
  const startNow = () => {
    if (seq !== speakSeq) return;
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 1.15;
      src.buffer = audioBuf;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.onended = () => {
        if (activeSource === src) activeSource = null;
      };
      activeSource = src;
      src.start(0);
    } catch {
      notifyError("音频播放受限，请检查手机音量或静音开关");
    }
  };
  if (ctx.state === "suspended") {
    ctx.resume().then(startNow).catch(() => notifyError("请点击小喇叭按钮播放声音"));
  } else {
    startNow();
  }
  return true;
}

function playBlobFallback(rawBuf, seq) {
  if (seq !== speakSeq || typeof Audio === "undefined") return false;
  try {
    const url = URL.createObjectURL(new Blob([rawBuf], { type: "audio/wav" }));
    const a = new Audio(url);
    activeBlobUrl = url;
    activeBlobAudio = a;
    a.onended = () => {
      if (activeBlobUrl === url) {
        URL.revokeObjectURL(url);
        activeBlobUrl = null;
        activeBlobAudio = null;
      }
    };
    const p = a.play();
    if (p && typeof p.catch === "function") {
      p.catch((err) => {
        if (seq !== speakSeq || (err && err.name === "AbortError")) return;
        if (err && err.name === "NotAllowedError") return;
        notifyError("音频播放受限，请检查手机媒体音量");
      });
    }
    return true;
  } catch {
    return false;
  }
}

function playBrowserTts(clean, en, seq, reason = "") {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    notifyError(reason || "当前浏览器不支持语音朗读，请检查音量");
    return false;
  }
  const voice = pickBrowserVoice(en);
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = en ? "en-US" : "zh-CN";
  u.rate = en ? 0.85 : 0.92;
  if (voice) u.voice = voice;

  let started = false;
  let wd = null;
  u.onstart = () => {
    started = true;
    if (wd) { clearTimeout(wd); wd = null; }
  };
  u.onend = () => {
    if (wd) { clearTimeout(wd); wd = null; }
    if (seq === speakSeq) activeUtterance = null;
  };
  u.onerror = (ev) => {
    if (wd) { clearTimeout(wd); wd = null; }
    if (seq !== speakSeq) return;
    const code = ev?.error || "";
    if (code === "canceled" || code === "interrupted") return;
    notifyError(reason || "语音播放失败，请检查设备音量或静音开关");
  };

  activeUtterance = u;
  const run = () => {
    if (seq !== speakSeq) return;
    try {
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.speak(u);
      wd = setTimeout(() => {
        if (seq === speakSeq && !started) {
          notifyError(reason || "当前设备浏览器无可用朗读音色，请刷新重试");
        }
      }, 1000);
    } catch {
      notifyError(reason || "语音播放失败，请检查设备音量");
    }
  };

  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (busy) {
    try { speechSynthesis.cancel(); } catch {}
    speakTimer = setTimeout(run, 40);
  } else {
    run();
  }
  return true;
}

async function fetchAndPlayServerTts(clean, en, seq, ctx) {
  const lang = en ? "en-US" : "zh-CN";
  const cacheKey = `${lang}|${clean}`;

  // 1. 命中内存已解码缓存，0ms 瞬播
  if (ctx && memCache.has(cacheKey)) {
    playDecodedBuffer(ctx, memCache.get(cacheKey), seq);
    return;
  }

  // 2. 用带 Cookie 的 fetch 拉取 WAV（彻底绕开 Android/微信 <audio> 丢 Cookie 401）
  const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(clean)}`;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  activeFetchCtrl = ctrl;

  try {
    const resp = await fetch(url, {
      credentials: "same-origin",
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (seq !== speakSeq) return;
    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j?.detail) detail = `${resp.status}: ${j.detail}`;
      } catch { /* 非 JSON */ }
      if (resp.status !== 401) serverTtsFailCount++;
      playBrowserTts(clean, en, seq, `语音服务异常(${detail})`);
      return;
    }

    const rawBuf = await resp.arrayBuffer();
    if (seq !== speakSeq) return;
    if (!rawBuf || rawBuf.byteLength < 44) {
      serverTtsFailCount++;
      playBrowserTts(clean, en, seq, "语音数据为空");
      return;
    }

    serverTtsFailCount = 0;
    if (ctx) {
      try {
        const decoded = await decodeAudio(ctx, rawBuf);
        if (seq !== speakSeq) return;
        cachePut(cacheKey, decoded);
        playDecodedBuffer(ctx, decoded, seq);
        return;
      } catch {
        // Web Audio 解码失败时退回到本地 blob <audio>
      }
    }
    if (!playBlobFallback(rawBuf, seq)) {
      playBrowserTts(clean, en, seq, "音频解码失败");
    }
  } catch (err) {
    if (seq !== speakSeq || (err && err.name === "AbortError")) return;
    serverTtsFailCount++;
    playBrowserTts(clean, en, seq, "语音请求失败，请检查网络连接");
  }
}

/** 注册语音播放失败提示回调（如 app.js 的 toast）。 */
export function setSpeechErrorHandler(fn) {
  errorHandler = fn;
}

/** 是否支持朗读。 */
export const canSpeak = () => true;

/**
 * 朗读一段文字：纯英文用英语音色，其余用中文音色。
 * @param {string} text
 */
export function speak(text) {
  const clean = cleanSpeechText(text);
  if (!clean) return;

  // 在用户点击的同步调用栈内立刻唤醒 AudioContext
  const ctx = primeAudioCtx();
  stopSpeak();
  const seq = ++speakSeq;
  const en = isEnglishText(clean);

  if (serverTtsFailCount < 3) {
    fetchAndPlayServerTts(clean, en, seq, ctx);
    return;
  }
  playBrowserTts(clean, en, seq);
}

export function stopSpeak() {
  speakSeq++;
  clearTimers();
  activeUtterance = null;
  if (activeFetchCtrl) {
    try { activeFetchCtrl.abort(); } catch {}
    activeFetchCtrl = null;
  }
  if (activeSource) {
    try { activeSource.onended = null; activeSource.stop(); } catch {}
    activeSource = null;
  }
  if (activeBlobAudio) {
    try { activeBlobAudio.pause(); activeBlobAudio.currentTime = 0; } catch {}
    activeBlobAudio = null;
  }
  if (activeBlobUrl) {
    try { URL.revokeObjectURL(activeBlobUrl); } catch {}
    activeBlobUrl = null;
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    try {
      if (speechSynthesis.speaking || speechSynthesis.pending) {
        speechSynthesis.cancel();
      }
    } catch { /* 忽略 */ }
  }
}
