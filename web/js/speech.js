// 全端极速语音引擎（移动/微信/PC 通用）：
// 1. fetch('/api/tts', { credentials: 'same-origin' }) + Web Audio API 播放，解决 Android/微信丢 Cookie 与异步播放拦截；
// 2. 支持 prefetchSpeech(texts) 进页静默预热到内存缓存，点击小喇叭 0ms 瞬响；
// 3. 实时驱动页面所有小喇叭按钮（.speak / [data-say] / [data-hear]）显示加载脉冲与动态跳动声波。

const EMOJI_RE = /[\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/gu;
const MAX_MEM_CACHE = 180;
const MAX_RAW_CACHE = 180;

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
let lastClickedBtn = null;

const memCache = new Map();     // key -> decoded AudioBuffer
const rawCache = new Map();     // key -> ArrayBuffer (供尚未初始化 AudioContext 时预存字节)
const inflight = new Map();     // key -> Promise<ArrayBuffer|null>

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

function setBtnState(state) {
  if (typeof document === "undefined") return;
  document.querySelectorAll(".speak.is-loading, .speak.is-speaking, .hud-btn.is-speaking").forEach((el) => {
    el.classList.remove("is-loading", "is-speaking");
  });
  if (!state) return;
  const target = (lastClickedBtn && lastClickedBtn.isConnected)
    ? lastClickedBtn
    : document.querySelector(".speak[data-say], .speak");
  if (target) target.classList.add(state === "loading" ? "is-loading" : "is-speaking");
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (ev) => {
    primeAudioCtx();
    const btn = ev.target && ev.target.closest ? ev.target.closest(".speak, [data-say], [data-hear], [data-say-idx]") : null;
    if (btn) lastClickedBtn = btn;
  }, { passive: true });
  window.addEventListener("touchstart", primeAudioCtx, { passive: true });
  window.addEventListener("keydown", primeAudioCtx, { passive: true });
}

export function getSharedAudioCtx() {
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

function primeAudioCtx() {
  const c = getSharedAudioCtx();
  if (!c) return null;
  if (c.state === "suspended") {
    try { c.resume().catch(() => {}); } catch { /* 忽略 */ }
  }
  return c;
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

function lruPut(map, limit, key, val) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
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
  setBtnState(null);
  if (typeof errorHandler === "function") errorHandler(msg);
}

/** 后台静默预热一组文本语音到前端内存，使孩子点击 🔊 时 0ms 瞬响。 */
export function prefetchSpeech(texts) {
  if (typeof fetch === "undefined" || serverTtsFailCount >= 3 || !Array.isArray(texts)) return;
  const list = texts.slice(0, 4);
  list.forEach((raw, idx) => {
    const clean = cleanSpeechText(raw);
    if (!clean) return;
    const en = isEnglishText(clean);
    const lang = en ? "en-US" : "zh-CN";
    const key = `${lang}|${clean}`;
    if (memCache.has(key) || rawCache.has(key) || inflight.has(key)) return;
    setTimeout(() => {
      if (memCache.has(key) || rawCache.has(key) || inflight.has(key) || serverTtsFailCount >= 3) return;
      const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(clean)}`;
      const job = fetch(url, { credentials: "same-origin" })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then(async (buf) => {
          inflight.delete(key);
          if (!buf || buf.byteLength < 44) return null;
          lruPut(rawCache, MAX_RAW_CACHE, key, buf);
          const c = audioCtx;
          if (c) {
            try {
              const dec = await decodeAudio(c, buf);
              lruPut(memCache, MAX_MEM_CACHE, key, dec);
            } catch { /* 按需再解 */ }
          }
          return buf;
        })
        .catch(() => { inflight.delete(key); return null; });
      inflight.set(key, job);
    }, idx * 140);
  });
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
      setBtnState("speaking");
      src.onended = () => {
        if (activeSource === src) {
          activeSource = null;
          setBtnState(null);
        }
      };
      activeSource = src;
      src.start(0);
    } catch {
      notifyError("音频播放受限，请检查手机音量或静音开关");
    }
  };
  if (ctx.state === "suspended") {
    ctx.resume().then(startNow).catch(() => setBtnState(null));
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
    setBtnState("speaking");
    a.onended = () => {
      if (activeBlobUrl === url) {
        URL.revokeObjectURL(url);
        activeBlobUrl = null;
        activeBlobAudio = null;
        setBtnState(null);
      }
    };
    const p = a.play();
    if (p && typeof p.catch === "function") {
      p.catch((err) => {
        setBtnState(null);
        if (seq !== speakSeq || (err && err.name === "AbortError")) return;
        if (err && err.name === "NotAllowedError") return;
        notifyError("音频播放受限，请检查手机媒体音量");
      });
    }
    return true;
  } catch {
    setBtnState(null);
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
    if (seq === speakSeq) setBtnState("speaking");
  };
  u.onend = () => {
    if (wd) { clearTimeout(wd); wd = null; }
    if (seq === speakSeq) {
      activeUtterance = null;
      setBtnState(null);
    }
  };
  u.onerror = (ev) => {
    if (wd) { clearTimeout(wd); wd = null; }
    if (seq !== speakSeq) return;
    const code = ev?.error || "";
    if (code === "canceled" || code === "interrupted") { setBtnState(null); return; }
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

  // 1. 命中已解码内存缓存：0ms 瞬播
  if (ctx && memCache.has(cacheKey)) {
    playDecodedBuffer(ctx, memCache.get(cacheKey), seq);
    return;
  }

  setBtnState("loading");

  try {
    let rawBuf = rawCache.get(cacheKey) || null;
    if (!rawBuf && inflight.has(cacheKey)) {
      rawBuf = await inflight.get(cacheKey);
    }
    if (!rawBuf) {
      const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(clean)}`;
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      activeFetchCtrl = ctrl;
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
      rawBuf = await resp.arrayBuffer();
      if (rawBuf && rawBuf.byteLength >= 44) {
        lruPut(rawCache, MAX_RAW_CACHE, cacheKey, rawBuf);
      }
    }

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
        lruPut(memCache, MAX_MEM_CACHE, cacheKey, decoded);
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
    if (seq !== speakSeq || (err && err.name === "AbortError")) { setBtnState(null); return; }
    serverTtsFailCount++;
    playBrowserTts(clean, en, seq, "语音请求失败，请检查网络连接");
  }
}

export function setSpeechErrorHandler(fn) {
  errorHandler = fn;
}

export const canSpeak = () => true;

export function speak(text) {
  const clean = cleanSpeechText(text);
  if (!clean) return;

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
  setBtnState(null);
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
