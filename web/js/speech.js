// 双引擎语音朗读：默认优先走本机后端 /api/tts 离线 WAV（Chrome/Edge/Safari/iOS/Android/微信全端一致有声），
// 若后端语音不可用则自动无缝回退至浏览器本地/微软音色（显式排除国内失效的 Google 远程音色）。

const EMOJI_RE = /[\u{10000}-\u{10FFFF}\u2600-\u27BF\uFE0F]/gu;
const SILENT_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let voices = [];
let serverTtsFailCount = 0;
let audioUnlocked = false;
let speakSeq = 0;
let activeUtterance = null;
let speakTimer = null;
let serverAudio = null;
let errorHandler = null;

function refreshVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  try {
    const list = speechSynthesis.getVoices() || [];
    if (list.length) voices = list;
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

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  const audio = getServerAudio();
  if (!audio || audio.src) return;
  try {
    audio.muted = true;
    audio.src = SILENT_WAV;
    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        audio.pause();
        audio.muted = false;
      }).catch(() => {
        audio.muted = false;
      });
    } else {
      audio.muted = false;
    }
  } catch {
    audio.muted = false;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", unlockAudio, { passive: true, once: true });
  window.addEventListener("keydown", unlockAudio, { passive: true, once: true });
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

/** 挑选国内稳定可用的浏览器后备音色：优先本地离线与微软自然音色，排除国内阻断的 Google 远程音色。 */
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

function playBrowserTts(clean, en, seq, reportOnFail = true) {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    if (reportOnFail) notifyError("当前设备暂不支持语音朗读，请检查音量设置");
    return false;
  }
  const voice = pickBrowserVoice(en);
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = en ? "en-US" : "zh-CN";
  u.rate = en ? 0.85 : 0.92;
  if (voice) u.voice = voice;

  u.onend = () => {
    if (seq === speakSeq) activeUtterance = null;
  };
  u.onerror = (ev) => {
    if (seq !== speakSeq) return;
    const code = ev?.error || "";
    if (code === "canceled" || code === "interrupted") return;
    if (reportOnFail) notifyError("语音播放失败，请检查设备音量或静音开关");
  };

  activeUtterance = u;
  const run = () => {
    if (seq !== speakSeq) return;
    try {
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.speak(u);
    } catch {
      if (reportOnFail) notifyError("语音播放失败，请检查设备音量");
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

function playServerTts(clean, en, seq) {
  const audio = getServerAudio();
  if (!audio) return false;
  const lang = en ? "en-US" : "zh-CN";
  const url = `/api/tts?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(clean)}`;

  audio.muted = false;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch { /* 忽略首次重置 */ }

  audio.onplaying = () => { serverTtsFailCount = 0; };
  audio.onerror = () => {
    if (seq !== speakSeq) return;
    serverTtsFailCount++;
    // 后端合成失败时自动降级到浏览器本地语音
    playBrowserTts(clean, en, seq, true);
  };

  audio.src = url;
  const p = audio.play();
  if (p && typeof p.catch === "function") {
    p.catch((err) => {
      if (seq !== speakSeq) return;
      if (err && err.name === "AbortError") return;
      if (err && err.name === "NotAllowedError") {
        // 自动播报被浏览器策略拦截时静默等待用户手动点 🔊
        return;
      }
      serverTtsFailCount++;
      playBrowserTts(clean, en, seq, true);
    });
  }
  return true;
}

/** 注册语音播放失败提示回调（如 app.js 的 toast）。 */
export function setSpeechErrorHandler(fn) {
  errorHandler = fn;
}

/** 是否支持朗读（后端 /api/tts 或浏览器 TTS 任一可用即可）。 */
export const canSpeak = () => true;

/**
 * 朗读一段文字：纯英文用英语音色，其余用中文音色。
 * 默认优先播放本机后端 /api/tts 离线 WAV，全端（PC/手机/微信）一致稳定。
 * @param {string} text
 */
export function speak(text) {
  const clean = cleanSpeechText(text);
  if (!clean) return;

  stopSpeak();
  const seq = ++speakSeq;
  const en = isEnglishText(clean);

  if (serverTtsFailCount < 3 && playServerTts(clean, en, seq)) {
    return;
  }
  playBrowserTts(clean, en, seq, true);
}

export function stopSpeak() {
  speakSeq++;
  clearTimers();
  activeUtterance = null;
  if (serverAudio) {
    serverAudio.onerror = null;
    serverAudio.onplaying = null;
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
