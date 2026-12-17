// 全端可靠语音朗读引擎（A 组 C1 晓晓 / E3 Jenny 预生成音源优先 + 本机回退 + 严格播放确认）
// 核心修复：
// 1. 复用 audio.js 唯一 AudioContext 与原生 <audio>，真实 click 手势内直接唤醒；
// 2. 修复三条无声无提示路径：
//    - resume() 被拒或超时 -> 尝试原生播放器，仍受阻则明确提示「再点一下播放」；
//    - AudioContext 处于 interrupted 或 currentTime 未推进 -> 立即取消 is-speaking 并提示恢复；
//    - 解码失败回退原生 play() 被拒（NotAllowedError） -> 缓存已就绪音频并显式提示点按，绝不静默吞错；
// 3. 缓存键纳入 VOICE_CACHE_VER、语言、音色与语速，合成基准已含语速（C1 -7% / E3 -12%），播放保持 1.0 倍不重复降速，取消 1.15 倍增益削波；
// 4. 三次服务异常后采用 20 秒短暂退避（联网恢复或手点重试立即重探），非永久锁死；预热队列串行限流不阻塞手点。

import {
  getSharedAudioCtx,
  ensureAudioRunning,
  verifyClockAdvancing,
  registerActiveNode,
  stopChannelNodes,
  playNativeMedia,
  stopNativeMedia,
  setSpeechActive,
  recordAudioDiagnostic,
  onAudioInterrupt,
} from "./audio.js?v=20261217p2lit";

export { getSharedAudioCtx };

export const VOICE_CACHE_VER = "v3.9-neural-a1";
const EMOJI_RE = /[\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/gu;
const MAX_MEM_CACHE = 180;
const MAX_RAW_CACHE = 180;
const FETCH_TIMEOUT_MS = 8000;
const PREFETCH_TIMEOUT_MS = 4000;
const COOLDOWN_MS = 20000;

let voices = [];
let serverTtsFailCount = 0;
let serverCooldownUntil = 0;
let speakSeq = 0;
let activeSpeakFetch = false;
let activeFetchCtrl = null;
let speakTimer = null;
let errorHandler = null;
let lastClickedBtn = null;

const memCache = new Map(); // key -> { buffer: AudioBuffer, meta }
const rawCache = new Map(); // key -> { bytes: ArrayBuffer, mime: string, meta }
const inflight = new Map(); // key -> Promise<{ bytes, mime, meta }|null>

let prefetchQueue = [];
let prefetchRunning = false;

function refreshVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  try {
    const list = window.speechSynthesis.getVoices() || [];
    if (list.length) voices = list;
  } catch { /* 忽略 */ }
  return voices;
}

if (typeof window !== "undefined") {
  if (window.speechSynthesis) {
    refreshVoices();
    try {
      window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
    } catch {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }
  window.addEventListener("online", () => {
    serverTtsFailCount = 0;
    serverCooldownUntil = 0;
  });
  window.addEventListener("pointerdown", (ev) => {
    const btn = ev.target && ev.target.closest
      ? ev.target.closest(".speak, .speech-btn, [data-say], [data-hear], [data-say-idx], [data-say-inline], [data-say-ph]")
      : null;
    if (btn) lastClickedBtn = btn;
  }, { passive: true });
}

function setBtnState(state) {
  if (typeof document === "undefined") return;
  document.querySelectorAll(".is-loading, .is-speaking, .is-ready").forEach((el) => {
    el.classList.remove("is-loading", "is-speaking", "is-ready");
  });
  if (!state) {
    setSpeechActive(false);
    return;
  }
  const target = (lastClickedBtn && lastClickedBtn.isConnected)
    ? lastClickedBtn
    : document.querySelector(".speak[data-say], .speech-btn[data-say], .speak");
  if (target) {
    if (state === "loading") target.classList.add("is-loading");
    else if (state === "ready") target.classList.add("is-ready");
    else if (state === "speaking") target.classList.add("is-speaking");
  }
  setSpeechActive(state === "speaking");
}

function lruPut(map, limit, key, val) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

export function cleanSpeechText(text) {
  return String(text || "").replace(EMOJI_RE, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

export function isEnglishText(text) {
  return /[A-Za-z]/.test(text) && !/[\u4E00-\u9FFF]/.test(text);
}

function makeCacheKey(lang, clean) {
  const voiceProfile = lang === "en-US" ? "en-US-JennyNeural@-12%" : "zh-CN-XiaoxiaoNeural@-7%";
  return `${VOICE_CACHE_VER}|${lang}|${voiceProfile}|${clean}`;
}

function isGoogleRemoteVoice(v) {
  return !v.localService && /^google\b/i.test(v.name || "");
}

function isMicrosoftNaturalVoice(v) {
  return /microsoft/i.test(v.name || "") && /online|natural|xiaoxiao|jenny/i.test(v.name || "");
}

export function listLocalDeviceVoices(langPrefix = "zh") {
  const list = refreshVoices();
  const norm = (v) => String(v.lang || "").replace("_", "-").toLowerCase();
  return list.filter((v) => v.localService && norm(v).startsWith(langPrefix.toLowerCase()));
}

function pickBrowserVoice(en, preferredVoiceURI = "") {
  const list = refreshVoices();
  if (!list.length) return null;
  if (preferredVoiceURI) {
    const exact = list.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return exact;
  }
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

function clearTimers() {
  if (speakTimer) {
    clearTimeout(speakTimer);
    speakTimer = null;
  }
}

function notifyError(msg, detail = {}) {
  setBtnState(detail.code === "NotAllowedError" || detail.code === "gesture_needed" ? "ready" : null);
  if (detail.code) recordAudioDiagnostic({ lastChannel: "speech", lastErrorCode: detail.code });
  if (typeof errorHandler === "function" && msg) errorHandler(msg, detail);
}

export function resetSpeechCooldown() {
  serverTtsFailCount = 0;
  serverCooldownUntil = 0;
}

function markServerFailure() {
  serverTtsFailCount++;
  if (serverTtsFailCount >= 3) {
    serverCooldownUntil = Date.now() + COOLDOWN_MS;
  }
}

function isServerAvailable() {
  if (serverTtsFailCount < 3) return true;
  if (Date.now() >= serverCooldownUntil) {
    // 退避窗口结束，允许重新探测一次
    serverTtsFailCount = 2;
    return true;
  }
  return false;
}

async function runPrefetchLoop() {
  if (prefetchRunning) return;
  prefetchRunning = true;
  while (prefetchQueue.length > 0) {
    if (activeSpeakFetch || !isServerAvailable()) {
      await new Promise((r) => setTimeout(r, 240));
      if (!isServerAvailable()) {
        prefetchQueue = [];
        break;
      }
      continue;
    }
    const item = prefetchQueue.shift();
    if (!item) continue;
    const { clean, lang, key } = item;
    if (memCache.has(key) || rawCache.has(key) || inflight.has(key)) continue;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, PREFETCH_TIMEOUT_MS);
    try {
      const url = `/api/tts?lang=${encodeURIComponent(lang)}&v=${encodeURIComponent(VOICE_CACHE_VER)}&text=${encodeURIComponent(clean)}`;
      const r = await fetch(url, { credentials: "same-origin", signal: ctrl ? ctrl.signal : undefined });
      if (r.ok) {
        const mime = r.headers.get("content-type") || "audio/wav";
        const meta = {
          source: r.headers.get("x-tts-source") || "local-fallback",
          voice: r.headers.get("x-tts-voice") || "local-sapi",
          fallback: r.headers.get("x-tts-fallback") !== "0",
        };
        const bytes = await r.arrayBuffer();
        if (bytes && bytes.byteLength >= 44) {
          lruPut(rawCache, MAX_RAW_CACHE, key, { bytes, mime, meta });
          const c = getSharedAudioCtx(false);
          if (c && c.state !== "closed" && !activeSpeakFetch) {
            try {
              const buffer = await decodeAudio(c, bytes);
              lruPut(memCache, MAX_MEM_CACHE, key, { buffer, meta });
            } catch { /* 点击时再解码或走原生回退 */ }
          }
        }
      }
    } catch { /* 静默忽略预热取消或失败 */ }
    finally {
      clearTimeout(timer);
    }
  }
  prefetchRunning = false;
}

/** 串行限流静默预热文本语音，手点朗读进行中时自动让路，绝不阻塞实时点击。 */
export function prefetchSpeech(texts) {
  if (typeof fetch === "undefined" || !Array.isArray(texts) || !isServerAvailable()) return;
  for (const raw of texts.slice(0, 4)) {
    const clean = cleanSpeechText(raw);
    if (!clean) continue;
    const lang = isEnglishText(clean) ? "en-US" : "zh-CN";
    const key = makeCacheKey(lang, clean);
    if (memCache.has(key) || rawCache.has(key) || inflight.has(key)) continue;
    if (!prefetchQueue.some((x) => x.key === key)) {
      prefetchQueue.push({ clean, lang, key });
    }
  }
  if (prefetchQueue.length > 6) prefetchQueue = prefetchQueue.slice(-6);
  runPrefetchLoop();
}

async function playBufferVerified(ctx, audioBuf, meta, seq) {
  if (seq !== speakSeq) return { ok: false, code: "superseded" };
  if (!ctx || ctx.state !== "running") {
    return { ok: false, code: `ctx_${ctx ? ctx.state : "none"}` };
  }
  stopChannelNodes("speech");
  try {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    // 合成基准已做响度校准与目标语速（C1 -7% / E3 -12%），此处保持 1.0 原速与 1.0 增益，避免削波或二次降速
    gain.gain.value = 1.0;
    src.playbackRate.value = 1.0;
    src.buffer = audioBuf;
    src.connect(gain);
    gain.connect(ctx.destination);
    const unregister = registerActiveNode(src, "speech");
    src.onended = () => {
      unregister();
      if (seq === speakSeq) setBtnState(null);
    };
    src.start(0);

    // 校验播放时钟真实推进，杜绝 iOS WebKit interrupted 状态下假亮灯
    const advancing = await verifyClockAdvancing(ctx, Math.min(220, Math.max(90, audioBuf.duration * 500)));
    if (seq !== speakSeq) return { ok: false, code: "superseded" };
    if (!advancing) {
      unregister();
      try { src.onended = null; src.stop(); } catch { /* 忽略 */ }
      setBtnState(null);
      return {
        ok: false,
        code: "ctx_clock_stalled",
        reason: "声音被系统暂停了，请再点一下喇叭恢复",
      };
    }

    setBtnState("speaking");
    recordAudioDiagnostic({
      lastChannel: "speech",
      ttsSource: meta?.source || "local-fallback",
      ttsVoice: meta?.voice || "local-sapi",
      ttsFallback: meta?.fallback ?? true,
      lastErrorCode: "",
    });
    return {
      ok: true,
      channel: "webaudio",
      source: meta?.source || "local-fallback",
      voice: meta?.voice || "local-sapi",
      isFallback: Boolean(meta?.fallback ?? true),
    };
  } catch {
    setBtnState(null);
    return { ok: false, code: "webaudio_start_error", reason: "音频启动受限，正在尝试备用播放器" };
  }
}

export function playBrowserTts(rawText, { en = null, voiceURI = "", reason = "" } = {}, internalSeq = null) {
  const clean = cleanSpeechText(rawText);
  if (!clean) return Promise.resolve({ ok: false, code: "empty_text", message: "" });
  const seq = internalSeq ?? (++speakSeq);
  const isEn = en === null ? isEnglishText(clean) : Boolean(en);

  if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    const msg = reason || "当前设备暂不支持语音朗读，请看屏幕文字练习";
    notifyError(msg, { code: "browser_tts_unsupported" });
    return Promise.resolve({ ok: false, code: "browser_tts_unsupported", message: msg });
  }

  const voice = pickBrowserVoice(isEn, voiceURI);
  if (voiceURI && !voice) {
    const msg = "未找到所选本地音色，可先试听上方的预置样音";
    notifyError(msg, { code: "device_voice_missing" });
    return Promise.resolve({ ok: false, code: "device_voice_missing", message: msg });
  }

  const u = new SpeechSynthesisUtterance(clean);
  u.lang = voice?.lang || (isEn ? "en-US" : "zh-CN");
  u.rate = isEn ? 0.88 : 0.93;
  if (voice) u.voice = voice;

  return new Promise((resolve) => {
    let started = false;
    let settled = false;
    let wd = null;

    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (wd) { clearTimeout(wd); wd = null; }
      resolve(res);
    };

    u.onstart = () => {
      started = true;
      if (wd) { clearTimeout(wd); wd = null; }
      if (seq === speakSeq) {
        setBtnState("speaking");
        recordAudioDiagnostic({
          lastChannel: "speech",
          ttsSource: "browser-device",
          ttsVoice: voice ? voice.name : u.lang,
          ttsFallback: true,
          lastErrorCode: "",
        });
      }
      finish({
        ok: true,
        channel: "speechSynthesis",
        source: "browser-device",
        voice: voice ? voice.name : u.lang,
        isFallback: true,
      });
    };

    u.onend = () => {
      if (wd) { clearTimeout(wd); wd = null; }
      if (seq === speakSeq) setBtnState(null);
      if (!settled) finish({ ok: true, channel: "speechSynthesis", source: "browser-device", isFallback: true });
    };

    u.onerror = (ev) => {
      if (wd) { clearTimeout(wd); wd = null; }
      if (seq !== speakSeq) {
        finish({ ok: false, code: "superseded" });
        return;
      }
      const code = ev?.error || "utterance_error";
      if (code === "canceled" || code === "interrupted") {
        setBtnState(null);
        finish({ ok: false, code });
        return;
      }
      const msg = reason || "语音播放未启动，请检查设备静音开关或切换文字练习";
      notifyError(msg, { code: `browser_tts_${code}` });
      finish({ ok: false, code: `browser_tts_${code}`, message: msg });
    };

    const launch = () => {
      if (seq !== speakSeq) {
        finish({ ok: false, code: "superseded" });
        return;
      }
      try {
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        window.speechSynthesis.speak(u);
        wd = setTimeout(() => {
          if (seq === speakSeq && !started) {
            try { window.speechSynthesis.cancel(); } catch { /* 忽略 */ }
            const msg = reason || "设备本地音色未响应，可再点一次或看文字完成练习";
            notifyError(msg, { code: "browser_tts_timeout" });
            finish({ ok: false, code: "browser_tts_timeout", message: msg });
          }
        }, 1800);
      } catch {
        const msg = reason || "当前无法启动朗读，请检查音量或直接看文字答题";
        notifyError(msg, { code: "browser_tts_throw" });
        finish({ ok: false, code: "browser_tts_throw", message: msg });
      }
    };

    const busy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    if (busy) {
      try { window.speechSynthesis.cancel(); } catch { /* 忽略 */ }
      speakTimer = setTimeout(launch, 45);
    } else {
      launch();
    }
  });
}

async function fetchTtsBytes(clean, lang, cacheKey, seq) {
  if (rawCache.has(cacheKey)) return { ...rawCache.get(cacheKey), status: 200 };
  if (inflight.has(cacheKey)) {
    const shared = await inflight.get(cacheKey);
    if (shared) return { ...shared, status: 200 };
  }

  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  activeFetchCtrl = ctrl;
  activeSpeakFetch = true;
  const timeoutId = setTimeout(() => {
    if (ctrl) ctrl.abort();
  }, FETCH_TIMEOUT_MS);

  const url = `/api/tts?lang=${encodeURIComponent(lang)}&v=${encodeURIComponent(VOICE_CACHE_VER)}&text=${encodeURIComponent(clean)}`;
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

  const job = (async () => {
    try {
      const resp = await fetch(url, {
        credentials: "same-origin",
        signal: ctrl ? ctrl.signal : undefined,
      });
      const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
      recordAudioDiagnostic({ lastLatencyMs: dt });
      if (!resp.ok) {
        let detail = `HTTP ${resp.status}`;
        try {
          const j = await resp.json();
          if (j?.detail) detail = String(j.detail);
        } catch { /* 非 JSON */ }
        return { bytes: null, status: resp.status, detail };
      }
      const mime = resp.headers.get("content-type") || "audio/wav";
      const meta = {
        source: resp.headers.get("x-tts-source") || "local-fallback",
        voice: resp.headers.get("x-tts-voice") || "local-sapi",
        target: resp.headers.get("x-tts-target") || "",
        fallback: resp.headers.get("x-tts-fallback") !== "0",
      };
      const bytes = await resp.arrayBuffer();
      if (!bytes || bytes.byteLength < 44) {
        return { bytes: null, status: 502, detail: "音频数据为空" };
      }
      const entry = { bytes, mime, meta };
      lruPut(rawCache, MAX_RAW_CACHE, cacheKey, entry);
      return { ...entry, status: 200 };
    } finally {
      clearTimeout(timeoutId);
      activeSpeakFetch = false;
      if (activeFetchCtrl === ctrl) activeFetchCtrl = null;
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, job.then((r) => (r && r.bytes ? { bytes: r.bytes, mime: r.mime, meta: r.meta } : null)).catch(() => null));
  const res = await job;
  if (seq !== speakSeq) return { bytes: null, status: 0, superseded: true };
  return res;
}

/**
 * 异步朗读主入口，返回完整播放确认结果，供课堂、听音题与「试试声音」判断实际状态。
 */
export async function speakAsync(text, opts = {}) {
  const clean = cleanSpeechText(text);
  if (!clean) return { ok: false, code: "empty_text", message: "" };

  stopSpeak();
  const seq = ++speakSeq;
  const en = opts.lang ? String(opts.lang).toLowerCase().startsWith("en") : isEnglishText(clean);
  const lang = en ? "en-US" : "zh-CN";
  const cacheKey = makeCacheKey(lang, clean);

  // 1. 在用户点击同一轮调用栈内直接发起 AudioContext 启动/恢复，不等网络返回
  const ctxReadyPromise = ensureAudioRunning(1500);

  // 2. 若已命中解码后内存缓存：恢复成功后立即播放
  if (memCache.has(cacheKey)) {
    const { buffer, meta } = memCache.get(cacheKey);
    const ready = await ctxReadyPromise;
    if (seq !== speakSeq) return { ok: false, code: "superseded" };
    if (ready.ok && ready.ctx) {
      const played = await playBufferVerified(ready.ctx, buffer, meta, seq);
      if (played.ok || played.code === "superseded") return played;
    }
    // Web Audio 被系统拦截时，若有原始字节立即尝试唯一原生 <audio>
    if (rawCache.has(cacheKey)) {
      const raw = rawCache.get(cacheKey);
      const mediaRes = await playNativeMedia(raw.bytes, {
        mimeType: raw.mime,
        channel: "speech",
        onStarted: () => { if (seq === speakSeq) setBtnState("speaking"); },
        onEnded: () => { if (seq === speakSeq) setBtnState(null); },
      });
      if (seq !== speakSeq) return { ok: false, code: "superseded" };
      if (mediaRes.ok) {
        recordAudioDiagnostic({
          lastChannel: "speech",
          ttsSource: raw.meta?.source || "local-fallback",
          ttsVoice: raw.meta?.voice || "local-sapi",
          ttsFallback: raw.meta?.fallback ?? true,
          lastErrorCode: "",
        });
        return {
          ok: true,
          channel: "html-audio",
          source: raw.meta?.source || "local-fallback",
          voice: raw.meta?.voice || "local-sapi",
          isFallback: Boolean(raw.meta?.fallback ?? true),
        };
      }
      notifyError(mediaRes.reason || ready.reason || "声音未启动，请再点一下喇叭", { code: mediaRes.code || ready.code });
      return { ok: false, code: mediaRes.code || ready.code, message: mediaRes.reason || ready.reason };
    }
  }

  // 3. 服务端可用时拉取 /api/tts（优先返回预生成 C1/E3 MP3，未收录返回本机 SAPI WAV）
  if (isServerAvailable() && !opts.forceDeviceVoice) {
    setBtnState("loading");
    try {
      const fetched = await fetchTtsBytes(clean, lang, cacheKey, seq);
      if (seq !== speakSeq || fetched.superseded) return { ok: false, code: "superseded" };

      if (!fetched.bytes) {
        if (fetched.status === 401) {
          const msg = "登录已过期，请重新登录后再听声音";
          notifyError(msg, { code: "tts_auth_401" });
          return { ok: false, code: "tts_auth_401", message: msg };
        }
        markServerFailure();
        return await playBrowserTts(clean, { en, reason: `语音服务暂不可用（${fetched.detail || fetched.status}），已尝试设备音色` }, seq);
      }

      serverTtsFailCount = 0;
      serverCooldownUntil = 0;

      const ready = await ctxReadyPromise;
      if (seq !== speakSeq) return { ok: false, code: "superseded" };

      // 优先走 Web Audio 解码播放
      const c = ready.ctx || getSharedAudioCtx(false);
      if (c && ready.ok) {
        try {
          const decoded = await decodeAudio(c, fetched.bytes);
          if (seq !== speakSeq) return { ok: false, code: "superseded" };
          lruPut(memCache, MAX_MEM_CACHE, cacheKey, { buffer: decoded, meta: fetched.meta });
          const played = await playBufferVerified(c, decoded, fetched.meta, seq);
          if (played.ok || played.code === "superseded") return played;
        } catch {
          // 解码失败转入下方原生 <audio> 回退
        }
      }

      // 解码失败或 AudioContext 恢复受阻时，回退到唯一复用的原生 <audio>
      const mediaRes = await playNativeMedia(fetched.bytes, {
        mimeType: fetched.mime,
        channel: "speech",
        onStarted: () => { if (seq === speakSeq) setBtnState("speaking"); },
        onEnded: () => { if (seq === speakSeq) setBtnState(null); },
      });
      if (seq !== speakSeq) return { ok: false, code: "superseded" };
      if (mediaRes.ok) {
        recordAudioDiagnostic({
          lastChannel: "speech",
          ttsSource: fetched.meta?.source || "local-fallback",
          ttsVoice: fetched.meta?.voice || "local-sapi",
          ttsFallback: fetched.meta?.fallback ?? true,
          lastErrorCode: "",
        });
        return {
          ok: true,
          channel: "html-audio",
          source: fetched.meta?.source || "local-fallback",
          voice: fetched.meta?.voice || "local-sapi",
          isFallback: Boolean(fetched.meta?.fallback ?? true),
        };
      }

      // 关键修复：若因首次异步网络加载跨越 iOS 手势窗口导致 NotAllowedError，字节已缓存，明确提示再点一下即可瞬播！
      if (mediaRes.code === "NotAllowedError" || (!ready.ok && ready.code)) {
        const msg = "声音准备好了，请再点一下按钮播放";
        notifyError(msg, { code: mediaRes.code || ready.code || "gesture_needed" });
        return { ok: false, code: mediaRes.code || ready.code || "gesture_needed", message: msg };
      }

      // 其他解码/格式异常再尝试设备本地语音兜底
      return await playBrowserTts(clean, { en, reason: mediaRes.reason || "音频播放失败，请检查设备音量" }, seq);
    } catch (err) {
      if (seq !== speakSeq) return { ok: false, code: "superseded" };
      const isAbort = err && err.name === "AbortError";
      markServerFailure();
      const reason = isAbort ? "语音请求超时，已切换设备音色或文字练习" : "网络连接异常，已切换设备音色或文字练习";
      return await playBrowserTts(clean, { en, reason }, seq);
    }
  }

  return await playBrowserTts(clean, { en, voiceURI: opts.voiceURI || "" }, seq);
}

export function setSpeechErrorHandler(fn) {
  errorHandler = fn;
}

export const canSpeak = () => true;

export function speak(text, opts = {}) {
  void speakAsync(text, opts);
}

export function stopSpeak() {
  speakSeq++;
  clearTimers();
  setBtnState(null);
  if (activeFetchCtrl) {
    try { activeFetchCtrl.abort(); } catch { /* 忽略 */ }
    activeFetchCtrl = null;
  }
  activeSpeakFetch = false;
  stopChannelNodes("speech");
  stopNativeMedia();
  if (typeof window !== "undefined" && window.speechSynthesis) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch { /* 忽略 */ }
  }
}

onAudioInterrupt((reason) => {
  if (reason === "manual") return;
  speakSeq++;
  clearTimers();
  setBtnState(null);
  if (activeFetchCtrl) {
    try { activeFetchCtrl.abort(); } catch { /* 忽略 */ }
    activeFetchCtrl = null;
  }
  activeSpeakFetch = false;
});
