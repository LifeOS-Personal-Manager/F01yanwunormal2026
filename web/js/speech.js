// 语音朗读：M1 用浏览器自带 TTS；M2 起优先播放预生成的 mp3，浏览器朗读作后备。

let voices = [];
const loadVoices = () => { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; };
if (window.speechSynthesis) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}

/** 浏览器是否支持朗读。 */
export const canSpeak = () => !!window.speechSynthesis;

/**
 * 朗读一段文字：纯英文用英语音色，其余用中文音色。
 * @param {string} text
 */
export function speak(text) {
  if (!window.speechSynthesis || !text) return;
  speechSynthesis.cancel();
  const en = /^[\x00-\x7F]+$/.test(text.trim());
  const u = new SpeechSynthesisUtterance(text);
  u.lang = en ? "en-US" : "zh-CN";
  u.rate = en ? 0.8 : 0.9;
  const v = voices.find((x) => x.lang.replace("_", "-").startsWith(u.lang)) || voices.find((x) => x.lang.startsWith(en ? "en" : "zh"));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

export function stopSpeak() {
  if (window.speechSynthesis) speechSynthesis.cancel();
}
