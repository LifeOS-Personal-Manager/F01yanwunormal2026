// 双引擎语音朗读：优先使用本机可用浏览器语音（避开国内失效的 Google 远程音色），
// 在微信/手机端/无可用本地音色或浏览器朗读失败时，自动无缝切换至本机后端 /api/tts WAV 播放。

const IN_APP_BROWSER = typeof navigator !== "undefined" && /MicroMessenger|QQ\/|DingTalk|Weibo/i.test(navigator.userAgent || "");
const EMOJI_RE = /[\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/gu;

let voices = [];
let voicesLoaded = false;
let preferServerTts = false;
let serverTtsFailCount = 0;
let speakSeq = 0;
let activeUtterance = null;
let speakTimer = null;
let watchdogTimer = null;
let serverAudio = null;

function refreshVoices() {
  if (!window.speechSynthesis) return [];
  try {
    const list = speechSynthesis.getVoices() || [];
    if (list.length) {
      voices = list;
      voicesLoaded = true;
    }
  } catch { /* 忽略浏览器异常 */ }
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

function getServerAudio() {
  if (!serverAudio && typeof Audio !== "undefined") {
    serverAudio = new Audio();
    serverAudio.preload = "auto";
  }
  return serverAudio;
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

/** 挑选国内稳定可用的音色：优先本地离线音色与 Edge 微软语音，显式排除国内不通的 Google 远程音色。 */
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
  if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; }
}

function playServerTts(clean, en, seq) {
  if (serverTtsFailCount >= 3) return false;
  const audio = getServerAudio();
  if (!audio) return false;
  const lang = en ? "en-US" : "zh-CN";
  const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(clean)}`;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch { /* 忽略首次重置 */ }
  audio.onplaying = () => { serverTtsFailCount = 0; };
  audio.onerror = () => {
    if (seq !== speakSeq) return;
    serverTtsFailCount++;
  };
  audio.src = url;
  const p = audio.play();
  if (p && typeof p.catch === "function") {
    p.catch((err) => {
      if (seq !== speakSeq) return;
      if (err && (err.name === "AbortError" || err.name === "NotAllowedError")) return;
      // 其他媒体错误才静默忽略，不阻塞交互
    });
  }
  return true;
}

/** 是否支持朗读（浏览器 TTS 或后端 /api/tts 任一可用即可）。 */
export const canSpeak = () => true;

/**
 * 朗读一段文字：纯英文用英语音色，其余用中文音色。
 * @param {string} text
 */
export function speak(text) {
  const clean = cleanSpeechText(text);
  if (!clean) return;

  stopSpeak();
  const seq = ++speakSeq;
  const en = isEnglishText(clean);

  // 微信/内置浏览器、无 speechSynthesis、已检测到浏览器朗读失效、或已加载完音色却无可用本地/微软音色时直走后端 WAV
  const hasSynth = typeof window !== "undefined" && !!window.speechSynthesis;
  const voice = hasSynth ? pickBrowserVoice(en) : null;
  const mustUseServer = !hasSynth || IN_APP_BROWSER || preferServerTts || (voicesLoaded && !voice);

  if (mustUseServer && serverTtsFailCount < 3) {
    playServerTts(clean, en, seq);
    return;
  }
  if (!hasSynth) return;

  const u = new SpeechSynthesisUtterance(clean);
  u.lang = en ? "en-US" : "zh-CN";
  u.rate = en ? 0.85 : 0.92;
  if (voice) u.voice = voice;

  let started = false;
  const fallback = () => {
    if (seq !== speakSeq || started) return;
    clearTimers();
    preferServerTts = true;
    try { speechSynthesis.cancel(); } catch {}
    playServerTts(clean, en, seq);
  };

  u.onstart = () => {
    if (seq !== speakSeq) return;
    started = true;
    clearTimers();
  };
  u.onend = () => {
    if (seq === speakSeq) {
      clearTimers();
      activeUtterance = null;
    }
  };
  u.onerror = (ev) => {
    if (seq !== speakSeq) return;
    const code = ev?.error || "";
    if (code === "canceled" || code === "interrupted") return;
    fallback();
  };

  activeUtterance = u;
  const run = () => {
    if (seq !== speakSeq) return;
    try {
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.speak(u);
      // 900ms 内未触发 onstart（典型于国内被阻断的云音色或无声 WebView），自动无缝切后端 /api/tts
      if (serverTtsFailCount < 3) {
        watchdogTimer = setTimeout(fallback, 900);
      }
    } catch {
      fallback();
    }
  };

  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (busy) {
    try { speechSynthesis.cancel(); } catch {}
    speakTimer = setTimeout(run, 40);
  } else {
    run();
  }
}

export function stopSpeak() {
  speakSeq++;
  clearTimers();
  activeUtterance = null;
  if (serverAudio) {
    try {
      serverAudio.pause();
      serverAudio.currentTime = 0;
    } catch { /* 忽略 */ }
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    try {
      if (speechSynthesis.speaking || speechSynthesis.pending) {
        speechSynthesis.cancel();
      }
    } catch { /* 忽略 */ }
  }
}
