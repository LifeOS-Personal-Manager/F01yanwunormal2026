// 言午文思文学馆（3 大儿童语文素养互动游戏：1.飞花令与古诗对答  2.给你一幅图·看图说话与参考模板  3.简单猜字谜）
// 纯原生 ES Module + 100% 原创暖色绘本 SVG 插画 + 本机零上传口语录音回放，严格遵守 CSP（零内联事件属性）

import { api } from "./api.js?v=20261227sw1";
import { speak, stopSpeak } from "./speech.js?v=20261227sw1";
import { playSfx } from "./sfx.js?v=20261227sw1";
import { esc } from "./games.js?v=20261227sw1";
import { xiaoyunSVG } from "./mecha.js?v=20261227sw1";
import { playNativeMedia, onAudioInterrupt, stopAllAudio } from "./audio.js?v=20261227sw1";

const STORE_KEY = "ys_literature_hall_v1";
const DEF_SAVE = {
  feihuaSeals: {},   // { moon: 4, flower: 4, ... }
  coupletBest: 0,    // 单轮最高对答数
  coupletTotal: 0,   // 累计对答通关轮次
  picturesDone: {},  // { "pic-kite": true, ... }
  riddlesSolved: {}, // { "rd-01": true, ... }
  riddleStreak: 0,
};

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    if (raw && typeof raw === "object") {
      return {
        ...DEF_SAVE,
        ...raw,
        feihuaSeals: { ...(raw.feihuaSeals || {}) },
        picturesDone: { ...(raw.picturesDone || {}) },
        riddlesSolved: { ...(raw.riddlesSolved || {}) },
      };
    }
  } catch { /* 忽略损坏存档 */ }
  return JSON.parse(JSON.stringify(DEF_SAVE));
}

function shuffle(arr) {
  const b = [...arr];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function pickSupportedRecorderMime() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const m of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"]) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch { /* 忽略 */ }
  }
  return "";
}

/** 高亮诗句中的飞花令字（先做 HTML 转义再包裹令字）。 */
function highlightToken(text, token) {
  const safeText = esc(text);
  const safeTok = esc(token);
  if (!safeTok) return safeText;
  return safeText.split(safeTok).join(`<mark class="lit-mark">${safeTok}</mark>`);
}

/** 将模板中的【填空项】渲染为醒目的绘本色块标签。 */
function formatTemplateSlots(tpl) {
  return esc(tpl).replace(/【([^】]+)】/g, '<span class="lit-slot-pill">【$1】</span>');
}

/** 渲染田字格汉字卡片 SVG + 文字叠加。 */
function renderTianzigeChar(ch, py) {
  return `<span class="lit-tzg-wrap">
    <span class="lit-py">${esc(py)}</span>
    <span class="lit-tzg-box">
      <i class="lit-tzg-h" aria-hidden="true"></i>
      <i class="lit-tzg-v" aria-hidden="true"></i>
      <b>${esc(ch)}</b>
    </span>
  </span>`;
}

// ---------- 6 幅 100% 原创暖色绘本场景 SVG（供「给你一幅图 · 看图说话」观察讲述） ----------
function renderStoryPictureSVG(sceneKey) {
  switch (sceneKey) {
    case "kite":
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="春天草地放风筝插画">
        <defs>
          <linearGradient id="skyKite" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#bce7f7"/>
            <stop offset="100%" stop-color="#eef9fd"/>
          </linearGradient>
        </defs>
        <rect width="420" height="250" rx="22" fill="url(#skyKite)"/>
        <circle cx="58" cy="48" r="24" fill="#ffd96a"/>
        <g stroke="#ffd96a" stroke-width="3" stroke-linecap="round">
          <line x1="58" y1="14" x2="58" y2="6"/><line x1="58" y1="82" x2="58" y2="90"/>
          <line x1="24" y1="48" x2="16" y2="48"/><line x1="92" y1="48" x2="100" y2="48"/>
        </g>
        <g fill="#ffffff" opacity="0.92">
          <ellipse cx="152" cy="48" rx="26" ry="13"/><ellipse cx="172" cy="46" rx="20" ry="15"/><ellipse cx="136" cy="50" rx="16" ry="11"/>
          <ellipse cx="356" cy="64" rx="24" ry="11"/><ellipse cx="372" cy="61" rx="16" ry="12"/>
        </g>
        <path d="M0 176 Q110 148 220 170 T420 164 L420 250 L0 250 Z" fill="#9be086"/>
        <path d="M0 198 Q140 175 285 194 T420 188 L420 250 L0 250 Z" fill="#73c865"/>
        <!-- 彩色小燕子风筝与飘带 -->
        <path d="M172 170 Q235 124 302 64" fill="none" stroke="#8a7968" stroke-width="1.8" stroke-dasharray="4 3"/>
        <g transform="translate(306,58) rotate(-14)">
          <polygon points="0,-24 26,0 0,24 -26,0" fill="#ff7b6b" stroke="#fff" stroke-width="2"/>
          <polygon points="0,-24 26,0 0,0" fill="#ffd166"/>
          <polygon points="0,0 -26,0 0,24" fill="#4cc9f0"/>
          <circle cx="-7" cy="-4" r="2.3" fill="#173e45"/><circle cx="7" cy="-4" r="2.3" fill="#173e45"/>
          <path d="M0 24 Q10 42 2 58 Q-6 72 8 86" fill="none" stroke="#ff7b6b" stroke-width="3" stroke-linecap="round"/>
          <circle cx="4" cy="44" r="3.5" fill="#ffd166"/><circle cx="1" cy="65" r="3.5" fill="#52b788"/>
        </g>
        <!-- 奔跑放风筝的小朋友 -->
        <g transform="translate(148,162)">
          <circle cx="0" cy="-22" r="14" fill="#ffe0bd"/>
          <path d="M-14 -25 Q0 -40 14 -24 Z" fill="#3b2f2f"/>
          <circle cx="-4" cy="-22" r="1.8" fill="#173e45"/><circle cx="5" cy="-22" r="1.8" fill="#173e45"/>
          <path d="M-4 -16 Q1 -12 6 -16" fill="none" stroke="#d95b4f" stroke-width="2" stroke-linecap="round"/>
          <rect x="-11" y="-8" width="22" height="26" rx="8" fill="#3a86ff"/>
          <line x1="-10" y1="0" x2="-24" y2="10" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="10" y1="-2" x2="25" y2="-10" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <rect x="22" y="-15" width="9" height="12" rx="2" fill="#d9822b"/>
          <line x1="-6" y1="18" x2="-15" y2="36" stroke="#264653" stroke-width="5.5" stroke-linecap="round"/>
          <line x1="6" y1="18" x2="17" y2="34" stroke="#264653" stroke-width="5.5" stroke-linecap="round"/>
        </g>
        <!-- 妹妹在旁边欢呼 -->
        <g transform="translate(88,172)">
          <circle cx="0" cy="-20" r="13" fill="#ffe0bd"/>
          <circle cx="-13" cy="-24" r="5" fill="#3b2f2f"/><circle cx="13" cy="-24" r="5" fill="#3b2f2f"/>
          <path d="M-12 -23 Q0 -36 12 -23 Z" fill="#3b2f2f"/>
          <circle cx="-4" cy="-20" r="1.7" fill="#173e45"/><circle cx="4" cy="-20" r="1.7" fill="#173e45"/>
          <path d="M-4 -14 Q0 -10 4 -14" fill="none" stroke="#d95b4f" stroke-width="2" stroke-linecap="round"/>
          <path d="M-12 16 L-8 -7 L8 -7 L12 16 Z" fill="#ff8fab"/>
          <line x1="-8" y1="-4" x2="-20" y2="-16" stroke="#ffe0bd" stroke-width="4.5" stroke-linecap="round"/>
          <line x1="8" y1="-4" x2="20" y2="-16" stroke="#ffe0bd" stroke-width="4.5" stroke-linecap="round"/>
          <line x1="-5" y1="16" x2="-7" y2="31" stroke="#ffe0bd" stroke-width="4.5" stroke-linecap="round"/>
          <line x1="5" y1="16" x2="8" y2="31" stroke="#ffe0bd" stroke-width="4.5" stroke-linecap="round"/>
        </g>
        <!-- 活泼小黄狗 -->
        <g transform="translate(222,194)">
          <ellipse cx="0" cy="0" rx="16" ry="10" fill="#f4a261"/>
          <circle cx="15" cy="-7" r="9" fill="#f4a261"/>
          <ellipse cx="11" cy="-12" rx="4" ry="6" fill="#bc6c25"/>
          <circle cx="18" cy="-8" r="1.7" fill="#173e45"/>
          <circle cx="23" cy="-5" r="2.2" fill="#3b2f2f"/>
          <path d="M-15 -3 Q-24 -14 -18 -18" fill="none" stroke="#f4a261" stroke-width="4" stroke-linecap="round"/>
          <line x1="-9" y1="8" x2="-12" y2="18" stroke="#e76f51" stroke-width="3.5" stroke-linecap="round"/>
          <line x1="8" y1="8" x2="13" y2="18" stroke="#e76f51" stroke-width="3.5" stroke-linecap="round"/>
        </g>
        <!-- 草地小野花 -->
        <circle cx="42" cy="216" r="4" fill="#fff"/><circle cx="42" cy="216" r="2" fill="#ffb703"/>
        <circle cx="348" cy="212" r="4.5" fill="#ffd6e0"/><circle cx="348" cy="212" r="2" fill="#fb8500"/>
      </svg>`;

    case "tree":
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="雨后彩虹下扶小树插画">
        <rect width="420" height="250" rx="22" fill="#dcf3fb"/>
        <!-- 七色彩虹 -->
        <g fill="none" stroke-width="7" opacity="0.78">
          <path d="M54 178 A162 142 0 0 1 368 178" stroke="#ff6b6b"/>
          <path d="M63 178 A153 133 0 0 1 359 178" stroke="#ffa94d"/>
          <path d="M72 178 A144 124 0 0 1 350 178" stroke="#ffd43b"/>
          <path d="M81 178 A135 115 0 0 1 341 178" stroke="#69db7c"/>
          <path d="M90 178 A126 106 0 0 1 332 178" stroke="#4dabf7"/>
        </g>
        <path d="M0 174 Q130 158 270 172 T420 168 L420 250 L0 250 Z" fill="#8fd682"/>
        <path d="M0 212 Q180 198 420 214 L420 250 L0 250 Z" fill="#e9d8a6"/>
        <!-- 小水洼 -->
        <ellipse cx="72" cy="226" rx="24" ry="6" fill="#90e0ef"/>
        <ellipse cx="346" cy="224" rx="20" ry="5" fill="#90e0ef"/>
        <!-- 被扶直的小树苗与支撑木棍 -->
        <g transform="translate(210,185)">
          <ellipse cx="0" cy="14" rx="26" ry="7" fill="#8d6e63"/>
          <line x1="-15" y1="12" x2="-15" y2="-48" stroke="#b07d4f" stroke-width="5" stroke-linecap="round"/>
          <path d="M0 12 Q1 -25 0 -64" fill="none" stroke="#6d4c41" stroke-width="7" stroke-linecap="round"/>
          <line x1="-17" y1="-22" x2="4" y2="-22" stroke="#e76f51" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="0" cy="-78" r="26" fill="#52b788"/>
          <circle cx="-18" cy="-68" r="18" fill="#74c69d"/>
          <circle cx="18" cy="-66" r="19" fill="#40916c"/>
          <circle cx="-8" cy="-84" r="2.5" fill="#caf0f8"/><circle cx="14" cy="-68" r="2.5" fill="#caf0f8"/>
        </g>
        <!-- 左边扶树的小男孩 -->
        <g transform="translate(148,166)">
          <circle cx="0" cy="-22" r="13.5" fill="#ffe0bd"/>
          <path d="M-13 -25 Q0 -39 14 -24 Z" fill="#3b2f2f"/>
          <circle cx="4" cy="-22" r="1.8" fill="#173e45"/>
          <path d="M0 -16 Q5 -12 8 -16" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-10" y="-8" width="20" height="26" rx="7" fill="#4ea8de"/>
          <line x1="8" y1="-2" x2="42" y2="-4" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="-5" y1="18" x2="-9" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
          <line x1="5" y1="18" x2="9" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
        </g>
        <!-- 右边系绳子的小女孩 -->
        <g transform="translate(272,168)">
          <circle cx="0" cy="-21" r="13" fill="#ffe0bd"/>
          <circle cx="14" cy="-23" r="5" fill="#3b2f2f"/>
          <path d="M-12 -24 Q0 -37 13 -23 Z" fill="#3b2f2f"/>
          <circle cx="-4" cy="-21" r="1.8" fill="#173e45"/>
          <path d="M-8 -15 Q-4 -12 0 -15" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <path d="M-11 17 L-8 -7 L8 -7 L12 17 Z" fill="#ff9f1c"/>
          <line x1="-8" y1="-1" x2="-48" y2="-3" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="-4" y1="17" x2="-7" y2="34" stroke="#3d5a80" stroke-width="5" stroke-linecap="round"/>
          <line x1="5" y1="17" x2="8" y2="34" stroke="#3d5a80" stroke-width="5" stroke-linecap="round"/>
        </g>
      </svg>`;

    case "dumpling":
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="一家人围桌包饺子插画">
        <rect width="420" height="250" rx="22" fill="#fff3d9"/>
        <!-- 温暖吊灯与窗户 -->
        <rect x="28" y="26" width="70" height="68" rx="10" fill="#cce3f0" stroke="#e0b07d" stroke-width="4"/>
        <line x1="63" y1="26" x2="63" y2="94" stroke="#e0b07d" stroke-width="3"/>
        <line x1="28" y1="60" x2="98" y2="60" stroke="#e0b07d" stroke-width="3"/>
        <line x1="210" y1="0" x2="210" y2="26" stroke="#b07d4f" stroke-width="3"/>
        <path d="M182 42 Q210 14 238 42 Z" fill="#ffb703"/>
        <!-- 家人：妈妈、孩子（鼻尖白面粉）、爸爸 -->
        <g transform="translate(122,126)">
          <circle cx="0" cy="-22" r="16" fill="#ffe0bd"/>
          <path d="M-16 -24 Q0 -44 16 -24 Q19 -10 15 -4 L-15 -4 Q-19 -10 -16 -24 Z" fill="#3b2f2f"/>
          <circle cx="-5" cy="-22" r="1.8" fill="#173e45"/><circle cx="5" cy="-22" r="1.8" fill="#173e45"/>
          <path d="M-5 -15 Q0 -11 5 -15" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-15" y="-6" width="30" height="36" rx="9" fill="#e76f51"/>
        </g>
        <g transform="translate(210,136)">
          <circle cx="0" cy="-20" r="14.5" fill="#ffe0bd"/>
          <path d="M-14 -23 Q0 -39 14 -23 Z" fill="#3b2f2f"/>
          <circle cx="-5" cy="-21" r="1.8" fill="#173e45"/><circle cx="5" cy="-21" r="1.8" fill="#173e45"/>
          <!-- 鼻尖一点白面粉 -->
          <circle cx="0" cy="-17" r="3.2" fill="#ffffff"/>
          <path d="M-5 -12 Q0 -7 5 -12" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-13" y="-5" width="26" height="30" rx="8" fill="#52b788"/>
        </g>
        <g transform="translate(298,124)">
          <circle cx="0" cy="-23" r="16.5" fill="#ffe0bd"/>
          <path d="M-16 -27 Q0 -43 16 -27 Z" fill="#2f2a2a"/>
          <circle cx="-5" cy="-23" r="1.8" fill="#173e45"/><circle cx="5" cy="-23" r="1.8" fill="#173e45"/>
          <path d="M-5 -15 Q0 -10 6 -15" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-16" y="-6" width="32" height="38" rx="9" fill="#457b9d"/>
        </g>
        <!-- 大木桌与擀面杖、馅碗、白胖元宝饺子 -->
        <rect x="44" y="154" width="332" height="82" rx="18" fill="#deb887" stroke="#c49a6c" stroke-width="3"/>
        <rect x="86" y="168" width="66" height="44" rx="10" fill="#f7ede2"/>
        <line x1="94" y1="184" x2="144" y2="174" stroke="#b07d4f" stroke-width="6" stroke-linecap="round"/>
        <circle cx="122" cy="196" r="10" fill="#fffdf9" stroke="#e5d5c5"/>
        <!-- 馅料碗 -->
        <ellipse cx="210" cy="180" rx="24" ry="12" fill="#e63946"/>
        <ellipse cx="210" cy="177" rx="21" ry="9" fill="#d97742"/>
        <!-- 一排白胖饺子托盘 -->
        <rect x="258" y="168" width="92" height="48" rx="10" fill="#fffdf7" stroke="#e2d9c8" stroke-width="2"/>
        <g fill="#fff8eb" stroke="#d8ccb8" stroke-width="1.5">
          <path d="M272 186 Q282 174 292 186 Z"/><path d="M300 186 Q310 174 320 186 Z"/><path d="M326 186 Q336 174 346 186 Z"/>
          <path d="M276 204 Q286 192 296 204 Z"/><path d="M306 204 Q316 192 326 204 Z"/>
        </g>
      </svg>`;

    case "pond":
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="夏夜荷塘小青蛙歌会插画">
        <defs>
          <linearGradient id="nightPond" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1d3557"/>
            <stop offset="55%" stop-color="#2b5876"/>
            <stop offset="56%" stop-color="#1f6f78"/>
            <stop offset="100%" stop-color="#134e5e"/>
          </linearGradient>
        </defs>
        <rect width="420" height="250" rx="22" fill="url(#nightPond)"/>
        <!-- 弯月与小星星 -->
        <path d="M74 32 A22 22 0 1 0 96 62 A17 17 0 1 1 74 32 Z" fill="#ffe680"/>
        <circle cx="150" cy="36" r="2" fill="#fff6cc"/><circle cx="248" cy="28" r="2.2" fill="#fff6cc"/>
        <circle cx="342" cy="42" r="2" fill="#fff6cc"/><circle cx="382" cy="26" r="1.8" fill="#fff6cc"/>
        <!-- 水波纹 -->
        <ellipse cx="210" cy="196" rx="95" ry="18" fill="none" stroke="#64dfdf" stroke-width="1.5" opacity="0.45"/>
        <!-- 大荷叶舞台与粉荷花 -->
        <ellipse cx="210" cy="190" rx="74" ry="24" fill="#40916c" stroke="#52b788" stroke-width="2"/>
        <ellipse cx="96" cy="206" rx="42" ry="14" fill="#2d6a4f"/>
        <g transform="translate(324,174)">
          <ellipse cx="0" cy="20" rx="36" ry="12" fill="#2d6a4f"/>
          <path d="M0 -8 Q-12 6 0 18 Q12 6 0 -8 Z" fill="#ff8fab"/>
          <path d="M-4 16 Q-18 4 -14 -4 Q-4 4 0 16 Z" fill="#ffb3c6"/>
          <path d="M4 16 Q18 4 14 -4 Q4 4 0 16 Z" fill="#ffb3c6"/>
        </g>
        <!-- 唱歌的小青蛙与音符 -->
        <g transform="translate(210,168)">
          <ellipse cx="0" cy="8" rx="22" ry="16" fill="#70e000"/>
          <ellipse cx="0" cy="11" rx="14" ry="10" fill="#d9ed92"/>
          <circle cx="-10" cy="-9" r="7" fill="#70e000"/><circle cx="10" cy="-9" r="7" fill="#70e000"/>
          <circle cx="-10" cy="-9" r="4" fill="#fff"/><circle cx="10" cy="-9" r="4" fill="#fff"/>
          <circle cx="-10" cy="-9" r="2" fill="#173e45"/><circle cx="10" cy="-9" r="2" fill="#173e45"/>
          <ellipse cx="0" cy="1" rx="7" ry="4.5" fill="#ff758f"/>
        </g>
        <text x="242" y="136" fill="#ffe680" font-size="20" font-weight="800">♪ ♫</text>
        <text x="162" y="142" fill="#ffe680" font-size="18" font-weight="800">♪</text>
        <!-- 闪闪萤火虫 -->
        <g>
          <circle cx="134" cy="112" r="7" fill="#ffe66d" opacity="0.38"/><circle cx="134" cy="112" r="3" fill="#fff3b0"/>
          <circle cx="288" cy="104" r="8" fill="#ffe66d" opacity="0.38"/><circle cx="288" cy="104" r="3.2" fill="#fff3b0"/>
          <circle cx="348" cy="126" r="6" fill="#ffe66d" opacity="0.35"/><circle cx="348" cy="126" r="2.6" fill="#fff3b0"/>
        </g>
        <!-- 小红鱼吐泡泡 -->
        <g transform="translate(114,224)">
          <ellipse cx="0" cy="0" rx="12" ry="6.5" fill="#ff7b6b"/>
          <polygon points="-11,0 -19,-6 -19,6" fill="#ff9f1c"/>
          <circle cx="6" cy="-1.5" r="1.5" fill="#173e45"/>
          <circle cx="16" cy="-6" r="2.2" fill="none" stroke="#caf0f8" stroke-width="1.4"/>
          <circle cx="21" cy="-12" r="3" fill="none" stroke="#caf0f8" stroke-width="1.4"/>
        </g>
      </svg>`;

    case "rope":
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="课间操场跳长绳插画">
        <rect width="420" height="250" rx="22" fill="#dff3fd"/>
        <!-- 教学楼与旗杆远景 -->
        <rect x="26" y="64" width="116" height="86" rx="8" fill="#fff7e6" stroke="#e2cfb0" stroke-width="2"/>
        <rect x="42" y="80" width="18" height="18" rx="3" fill="#a8dadc"/><rect x="74" y="80" width="18" height="18" rx="3" fill="#a8dadc"/><rect x="106" y="80" width="18" height="18" rx="3" fill="#a8dadc"/>
        <circle cx="84" cy="52" r="8" fill="#fff" stroke="#d9822b" stroke-width="2"/>
        <!-- 塑胶操场 -->
        <rect x="0" y="150" width="420" height="100" fill="#e89980"/>
        <path d="M0 165 L420 165" stroke="#ffffff" stroke-width="2" stroke-dasharray="10 6" opacity="0.75"/>
        <!-- 飞舞的长绳大圆弧 -->
        <path d="M78 172 Q210 42 340 172" fill="none" stroke="#ffd166" stroke-width="4.5" stroke-linecap="round"/>
        <!-- 左边摇绳同学 -->
        <g transform="translate(64,166)">
          <circle cx="0" cy="-22" r="13" fill="#ffe0bd"/>
          <path d="M-12 -25 Q0 -38 13 -24 Z" fill="#3b2f2f"/>
          <rect x="-10" y="-8" width="20" height="26" rx="7" fill="#457b9d"/>
          <line x1="9" y1="-1" x2="18" y2="6" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="-5" y1="18" x2="-8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
          <line x1="5" y1="18" x2="8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
        </g>
        <!-- 中间轻巧跃起跳绳的同学 -->
        <g transform="translate(210,142)">
          <ellipse cx="0" cy="56" rx="18" ry="5" fill="rgba(23,62,69,0.18)"/>
          <circle cx="0" cy="-22" r="13.5" fill="#ffe0bd"/>
          <path d="M-13 -25 Q0 -39 13 -24 Z" fill="#3b2f2f"/>
          <circle cx="-4" cy="-22" r="1.8" fill="#173e45"/><circle cx="4" cy="-22" r="1.8" fill="#173e45"/>
          <path d="M-4 -15 Q0 -11 5 -15" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-11" y="-8" width="22" height="25" rx="8" fill="#2a9d8f"/>
          <line x1="-10" y1="-4" x2="-24" y2="-16" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="10" y1="-4" x2="24" y2="-16" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <path d="M-5 17 L-14 29 L-4 34" fill="none" stroke="#264653" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M6 17 L15 29 L5 34" fill="none" stroke="#264653" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
        <!-- 右边摇绳同学 -->
        <g transform="translate(354,166)">
          <circle cx="0" cy="-22" r="13" fill="#ffe0bd"/>
          <circle cx="13" cy="-24" r="4.8" fill="#3b2f2f"/>
          <path d="M-12 -25 Q0 -38 13 -24 Z" fill="#3b2f2f"/>
          <rect x="-10" y="-8" width="20" height="26" rx="7" fill="#e76f51"/>
          <line x1="-9" y1="-1" x2="-16" y2="6" stroke="#ffe0bd" stroke-width="5" stroke-linecap="round"/>
          <line x1="-5" y1="18" x2="-8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
          <line x1="5" y1="18" x2="8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
        </g>
      </svg>`;

    case "snowman":
    default:
      return `<svg viewBox="0 0 420 250" class="lit-scene-svg" role="img" aria-label="冬天雪地堆雪人插画">
        <rect width="420" height="250" rx="22" fill="#d8ecf8"/>
        <!-- 飘落雪花 -->
        <g fill="#ffffff">
          <circle cx="48" cy="36" r="3.5"/><circle cx="118" cy="54" r="3"/><circle cx="188" cy="28" r="4"/>
          <circle cx="276" cy="44" r="3.2"/><circle cx="352" cy="32" r="3.8"/><circle cx="388" cy="78" r="3"/>
        </g>
        <!-- 披雪松树 -->
        <g transform="translate(64,148)">
          <rect x="-6" y="14" width="12" height="24" fill="#7f5539"/>
          <polygon points="0,-42 -28,16 28,16" fill="#40916c"/>
          <polygon points="0,-58 -22,-10 22,-10" fill="#52b788"/>
          <path d="M0 -58 L-14 -28 Q0 -22 14 -28 Z" fill="#ffffff"/>
        </g>
        <path d="M0 172 Q140 154 285 170 T420 164 L420 250 L0 250 Z" fill="#ffffff"/>
        <path d="M0 206 Q190 190 420 206 L420 250 L0 250 Z" fill="#eef6fb"/>
        <!-- 圆滚滚胖雪人（红围巾、胡萝卜鼻子、小桶帽） -->
        <g transform="translate(212,186)">
          <circle cx="0" cy="0" r="34" fill="#ffffff" stroke="#cde2ef" stroke-width="2"/>
          <circle cx="0" cy="-46" r="23" fill="#ffffff" stroke="#cde2ef" stroke-width="2"/>
          <!-- 小红桶帽 -->
          <rect x="-17" y="-84" width="34" height="20" rx="4" fill="#e63946"/>
          <rect x="-22" y="-66" width="44" height="5" rx="2.5" fill="#c1121f"/>
          <!-- 眼睛、胡萝卜鼻子、微笑与纽扣 -->
          <circle cx="-7" cy="-51" r="2.4" fill="#173e45"/><circle cx="7" cy="-51" r="2.4" fill="#173e45"/>
          <polygon points="0,-47 18,-44 0,-41" fill="#fb8500"/>
          <path d="M-7 -37 Q0 -31 7 -37" fill="none" stroke="#173e45" stroke-width="2" stroke-linecap="round"/>
          <!-- 红围巾 -->
          <rect x="-21" y="-28" width="42" height="9" rx="4.5" fill="#e63946"/>
          <rect x="7" y="-23" width="10" height="22" rx="4" fill="#e63946"/>
          <circle cx="0" cy="-6" r="3" fill="#173e45"/><circle cx="0" cy="10" r="3" fill="#173e45"/>
          <line x1="-32" y1="-12" x2="-52" y2="-28" stroke="#8d5524" stroke-width="3.5" stroke-linecap="round"/>
          <line x1="32" y1="-12" x2="52" y2="-28" stroke="#8d5524" stroke-width="3.5" stroke-linecap="round"/>
        </g>
        <!-- 戴手套欢呼的小朋友 -->
        <g transform="translate(314,176)">
          <circle cx="0" cy="-21" r="13" fill="#ffe0bd"/>
          <path d="M-14 -23 A14 14 0 0 1 14 -23 Z" fill="#ffb703"/>
          <circle cx="0" cy="-37" r="4" fill="#fff"/>
          <circle cx="-4" cy="-20" r="1.8" fill="#173e45"/><circle cx="4" cy="-20" r="1.8" fill="#173e45"/>
          <circle cx="-8" cy="-16" r="2.4" fill="#ff8fab"/><circle cx="8" cy="-16" r="2.4" fill="#ff8fab"/>
          <path d="M-4 -14 Q0 -10 4 -14" fill="none" stroke="#d95b4f" stroke-width="2"/>
          <rect x="-12" y="-7" width="24" height="27" rx="8" fill="#4ea8de"/>
          <line x1="-11" y1="-2" x2="-24" y2="-16" stroke="#4ea8de" stroke-width="6" stroke-linecap="round"/>
          <line x1="11" y1="-2" x2="24" y2="-16" stroke="#4ea8de" stroke-width="6" stroke-linecap="round"/>
          <circle cx="-25" cy="-17" r="4" fill="#e63946"/><circle cx="25" cy="-17" r="4" fill="#e63946"/>
          <line x1="-5" y1="20" x2="-8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
          <line x1="5" y1="20" x2="8" y2="36" stroke="#264653" stroke-width="5" stroke-linecap="round"/>
        </g>
      </svg>`;
  }
}

/**
 * 挂载「文思文学馆」三大互动语文游戏到指定容器，返回清理函数 cleanup()。
 * @param {HTMLElement} root
 * @param {object} data 来自 /api/literature-hall 的题库数据
 * @param {{ initialMode?: string, preview?: boolean, onReward?: (res: object) => void, onToast?: (msg: string) => void }} opts
 */
export function mountLiteratureHall(
  root,
  data,
  { initialMode = "hub", preview = false, onReward = () => {}, onToast = () => {} } = {}
) {
  const isPreview = Boolean(preview);
  const S = loadSave();
  const persist = () => {
    if (isPreview) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* 隐私模式忽略 */ }
  };

  const THEMES = data.feihua_themes || [];
  const COUPLETS = data.couplet_drills || [];
  const PICTURES = data.pictures || [];
  const RIDDLES = data.riddles || [];

  let disposed = false;
  let mediaRec = null;
  let clipBlob = null;
  let clipMime = "audio/webm";
  const timers = new Set();

  const after = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  const stopRec = () => {
    if (mediaRec && mediaRec.state === "recording") {
      mediaRec.onstop = null;
      try { mediaRec.stop(); } catch { /* 忽略 */ }
      try { mediaRec.stream?.getTracks().forEach((t) => t.stop()); } catch { /* 忽略 */ }
    }
    mediaRec = null;
  };

  const stopAudioHere = () => {
    stopSpeak();
    stopRec();
  };

  const offInterrupt = onAudioInterrupt(() => {
    stopRec();
  });

  const cleanup = () => {
    disposed = true;
    offInterrupt();
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    stopAudioHere();
    clipBlob = null;
  };

  const syncEnergy = async (mode, energy, label) => {
    if (isPreview) return;
    try {
      const r = await api("/api/literature-hall/reward", { mode, energy, label });
      onReward(r);
      if (r.energy_gained > 0) onToast(`⚡ 文思闪耀！获得基地能量 +${r.energy_gained}`);
    } catch { /* 网络波动忽略 */ }
  };

  const sealCount = () => THEMES.filter((t) => S.feihuaSeals[t.id] > 0).length;
  const picDoneCount = () => PICTURES.filter((p) => S.picturesDone[p.id]).length;
  const riddleDoneCount = () => RIDDLES.filter((r) => S.riddlesSolved[r.id]).length;

  const header = (title, backFn, badgeText = "") => `
    <div class="row spread" style="margin-bottom:10px">
      <div class="row" style="gap:10px">
        ${backFn
          ? `<button type="button" class="btn small ghost" data-lh-back>‹ 返回</button>`
          : `<a class="btn small ghost" href="${isPreview ? "#/parent" : "#/camp"}">‹ ${isPreview ? "回家长页" : "回训练营"}</a>`}
        <h2 style="margin:0">${esc(title)}</h2>
      </div>
      <div class="row" style="gap:8px">
        ${badgeText ? `<span class="chip">${esc(badgeText)}</span>` : ""}
      </div>
    </div>
    ${isPreview ? `<div class="preview-bar">🧭 家长预览模式：本次试玩仅在内存运行，不会改写浏览器本机文学馆纪录或孩子能量。</div>` : ""}`;

  const bindHeader = (backFn) => {
    const b = root.querySelector("[data-lh-back]");
    if (b && backFn) {
      b.onclick = () => {
        stopAudioHere();
        backFn();
      };
    }
  };

  // =========================================================================
  // 0. 文思文学馆总大厅 Hub
  // =========================================================================
  const showHub = () => {
    stopAudioHere();
    root.innerHTML = `
      <section class="panel" style="border-top:5px solid #c95f49">
        ${header("📖 文思文学馆 · 诗词表达游乐场", null, `🌸 令签 ${sealCount()}/${THEMES.length} · 🖼️ 看图 ${picDoneCount()}/${PICTURES.length} · 🏮 字谜 ${riddleDoneCount()}/${RIDDLES.length}`)}
        <div class="lit-hero-banner">
          <div style="width:68px;flex:none">${xiaoyunSVG({ mood: "cheer" })}</div>
          <div style="flex:1;min-width:200px">
            <span class="story-badge">吟古诗 · 练说话 · 猜汉字</span>
            <p class="muted" style="margin-top:4px;font-size:16px">和小云对决飞花令、看着绘本插画讲故事（附句式参考模板）、猜超有趣的简单汉字谜，每次过关都能赚取机甲能量 ⚡！</p>
          </div>
        </div>

        <div class="lit-hub-grid" style="margin-top:14px">
          <div class="card lit-game-card" style="--c:#c95f49">
            <div class="row spread">
              <span class="big">🌸</span>
              <span class="chip">已夺令签 ${sealCount()} / ${THEMES.length}</span>
            </div>
            <div class="t" style="margin-top:6px">1. 飞花令 · 古诗词对决与对答</div>
            <p class="muted">选「月·花·春·风·山·水·日·云」飞花令签与小云你一句我一句过招，也可以玩古诗上下句快问快答！</p>
            <div class="row" style="margin-top:12px;gap:8px">
              <button type="button" class="btn small go" data-open="feihua">🌸 飞花夺令对决</button>
              <button type="button" class="btn small milk" data-open="couplet">🎭 上下句对答</button>
            </div>
          </div>

          <div class="card lit-game-card" style="--c:#1f8f5a">
            <div class="row spread">
              <span class="big">🖼️</span>
              <span class="chip">已练习 ${picDoneCount()} / ${PICTURES.length} 幅</span>
            </div>
            <div class="t" style="margin-top:6px">2. 给你一幅图 · 看图说话</div>
            <p class="muted">${PICTURES.length} 幅原创生活绘本画，跟着 4 步小线索观察拼句、开口录音讲故事，随时展开「参考模板与范文」。</p>
            <div class="row" style="margin-top:12px">
              <button type="button" class="btn small go" data-open="picture">🖼️ 打开绘本看图说话</button>
            </div>
          </div>

          <div class="card lit-game-card" style="--c:#d48a17">
            <div class="row spread">
              <span class="big">🏮</span>
              <span class="chip">已猜中 ${riddleDoneCount()} / ${RIDDLES.length} 字</span>
            </div>
            <div class="t" style="margin-top:6px">3. 猜字谜 · 汉字小侦探</div>
            <p class="muted">专为小朋友准备的简单象形与拆字谜语！带朗读、免扣分小提示、田字格拼音大字卡与拆字公式揭秘。</p>
            <div class="row" style="margin-top:12px">
              <button type="button" class="btn small go" data-open="riddle">🏮 开始轻松猜字谜</button>
            </div>
          </div>

          <div class="card lit-game-card" style="--c:#b83322">
            <div class="row spread">
              <span class="big">📜</span>
              <span class="chip">7–10岁 · 16期64字</span>
            </div>
            <div class="t" style="margin-top:6px">4. 说文解字 · 字源演化与练字板</div>
            <p class="muted">分期讲解汉字怎么读、怎么组成的（如“孩=子+亥”）、甲骨到楷书五体怎么演化，配米字格手写描红板！</p>
            <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
              <a class="btn small go" href="#/shuowen?back=%23%2Fliterature-hall">📜 打开说文解字讲堂</a>
              <a class="btn small milk" href="#/shuowen?char=%E5%AD%A9&back=%23%2Fliterature-hall">👶 看“孩”字起源</a>
            </div>
          </div>
        </div>
      </section>`;

    bindHeader(null);
    root.querySelectorAll("[data-open]").forEach((btn) => {
      btn.onclick = () => openMode(btn.dataset.open);
    });
  };

  // =========================================================================
  // 1. 飞花令：按令字古诗对决 + 古诗上下句专项对答
  // =========================================================================
  const showFeihuaMenu = (subTab = "duel") => {
    stopAudioHere();
    root.innerHTML = `
      <section class="panel" style="border-top:5px solid #c95f49">
        ${header("🌸 飞花令 · 古诗词对决与对答", showHub, `已夺令签 ${sealCount()}/${THEMES.length}`)}
        <div class="chips-wrap" style="margin-bottom:12px">
          <button type="button" class="chip-btn ${subTab === "duel" ? "on" : ""}" data-fh-tab="duel">🌸 飞花令字对决（${THEMES.length} 枚令签）</button>
          <button type="button" class="chip-btn ${subTab === "couplet" ? "on" : ""}" data-fh-tab="couplet">🎭 古诗上下句对答（${COUPLETS.length} 联精选）</button>
          ${subTab === "duel" ? `<button type="button" class="btn small orange" data-fh-rand>🎲 随机抽一枚令签开战</button>` : ""}
        </div>

        ${subTab === "duel" ? `
          <p class="muted" style="margin-bottom:12px">挑选一枚令字签，小云先吟一句含令字的古诗，你来接下一句或完成对答，连过 4 招即可夺下飞花令签！</p>
          <div class="grid">
            ${THEMES.map((t) => {
              const best = S.feihuaSeals[t.id] || 0;
              return `<button type="button" class="card eq-tile ${best >= t.rounds.length ? "done" : ""}" style="--c:${esc(t.color)}" data-theme="${esc(t.id)}">
                <div class="row spread">
                  <span class="lit-seal-badge" style="--sc:${esc(t.color)}">${esc(t.token)}</span>
                  <span class="chip">${best ? `🏅 最佳 ${best}/${t.rounds.length}` : `${t.rounds.length} 回合`}</span>
                </div>
                <div class="t" style="margin-top:8px">${esc(t.icon)} ${esc(t.title)}</div>
                <div class="muted" style="font-size:14px">${esc(t.intro)}</div>
              </button>`;
            }).join("")}
          </div>
        ` : `
          <div class="lit-couplet-intro">
            <div style="width:74px;flex:none">${xiaoyunSVG({ mood: "happy" })}</div>
            <div style="flex:1;min-width:210px">
              <span class="story-badge">出上句对下句 · 出下句对上句</span>
              <h3 style="margin:6px 0 4px">和小云一问一答对古诗</h3>
              <p class="muted">每轮随机抽取 5 道必背古诗名句，小云念前半句或后半句，你来拍案对答！本机最佳纪录：<b>${S.coupletBest} / 5</b>（累计通关 ${S.coupletTotal} 轮）。</p>
              <div class="row" style="margin-top:12px">
                <button type="button" class="btn go" data-start-couplet>🎭 开始 5 回合古诗对答　→</button>
              </div>
            </div>
          </div>
        `}
      </section>`;

    bindHeader(showHub);
    root.querySelectorAll("[data-fh-tab]").forEach((b) => {
      b.onclick = () => showFeihuaMenu(b.dataset.fhTab);
    });
    const randBtn = root.querySelector("[data-fh-rand]");
    if (randBtn) {
      randBtn.onclick = () => {
        const unwon = THEMES.filter((t) => !S.feihuaSeals[t.id]);
        const pool = unwon.length ? unwon : THEMES;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        if (chosen) startFeihuaDuel(chosen.id);
      };
    }
    root.querySelectorAll("[data-theme]").forEach((b) => {
      b.onclick = () => startFeihuaDuel(b.dataset.theme);
    });
    const cpBtn = root.querySelector("[data-start-couplet]");
    if (cpBtn) cpBtn.onclick = () => startCoupletDrill();
  };

  const startFeihuaDuel = (themeId) => {
    stopAudioHere();
    const theme = THEMES.find((t) => t.id === themeId) || THEMES[0];
    if (!theme) { showHub(); return; }
    let rIdx = 0;
    let firstTryHits = 0;

    const renderRound = () => {
      if (disposed) return;
      stopAudioHere();
      if (rIdx >= theme.rounds.length) {
        S.feihuaSeals[theme.id] = Math.max(S.feihuaSeals[theme.id] || 0, Math.max(1, firstTryHits));
        persist();
        void playSfx("win");
        speak(`太精彩啦！恭喜夺得${theme.token}字飞花令签！`);
        void syncEnergy("feihua", 8, `飞花令·${theme.token}字令`);
        const starsCnt = firstTryHits >= theme.rounds.length ? 3 : firstTryHits >= 2 ? 2 : 1;
        root.innerHTML = `
          <section class="panel" style="border-top:5px solid ${esc(theme.color)};text-align:center">
            ${header(`🏆 夺得「${theme.token}」字飞花令签！`, () => showFeihuaMenu("duel"))}
            <div class="lit-seal-big" style="--sc:${esc(theme.color)}">${esc(theme.token)}</div>
            <div class="stars" style="font-size:34px;margin:6px 0">${"★".repeat(starsCnt)}${"☆".repeat(3 - starsCnt)}</div>
            <h3>四回合诗词过招圆满完成（一次答对 ${firstTryHits} / ${theme.rounds.length} 回合）</h3>
            <p class="muted" style="margin:6px auto 16px;max-width:460px">小云抱拳佩服：“好厉害的小诗人！下次我们再换一枚令字签切磋吧！”</p>
            <div class="row" style="justify-content:center;gap:12px">
              <button type="button" class="btn orange" data-fh-other>🌸 换一枚令字再战</button>
              <button type="button" class="btn milk" data-fh-couplet>🎭 去玩上下句对答</button>
            </div>
          </section>`;
        bindHeader(() => showFeihuaMenu("duel"));
        root.querySelector("[data-fh-other]").onclick = () => showFeihuaMenu("duel");
        root.querySelector("[data-fh-couplet]").onclick = () => startCoupletDrill();
        return;
      }

      const rd = theme.rounds[rIdx];
      const shuffledOpts = shuffle(rd.options.map((txt, idx) => ({ txt, ok: idx === rd.answer })));
      let tries = 0;
      let solved = false;
      const botCleanLine = rd.bot_line.replace(/＿+/g, "什么");

      root.innerHTML = `
        <section class="panel" style="border-top:5px solid ${esc(theme.color)}">
          ${header(`${theme.icon} ${theme.title}（第 ${rIdx + 1}/${theme.rounds.length} 回合）`, () => showFeihuaMenu("duel"), `令字：【${theme.token}】`)}
          <div class="lit-duel-stage">
            <div class="lit-duelist">
              <div style="width:54px;margin:0 auto">${xiaoyunSVG({ mood: "happy" })}</div>
              <small>出令官 · 小云</small>
            </div>
            <div class="lit-token-center" style="--sc:${esc(theme.color)}">
              <span>飞花令</span>
              <b>${esc(theme.token)}</b>
            </div>
            <div class="lit-duelist">
              <div class="lit-poet-avatar">📜</div>
              <small>接令小诗人</small>
            </div>
          </div>

          <div class="lit-bot-scroll">
            <div class="row spread">
              <span class="story-badge">${rd.kind === "couplet" ? "🎭 小云出句 · 请对答" : `🌸 小云先吟「${esc(theme.token)}」字句`}</span>
              <button type="button" class="hud-btn speech-btn" data-say-bot>▷ 听小云吟诵</button>
            </div>
            <div class="lit-poem-line">${highlightToken(rd.bot_line, theme.token)}</div>
            <div class="muted" style="font-size:14px">—— ${esc(rd.bot_poem)}</div>
          </div>

          <p style="font-weight:800;font-size:18px;margin:12px 0 10px;color:#143f47">${esc(rd.prompt)}</p>
          <div class="opts">
            ${shuffledOpts.map((o, k) => `
              <button type="button" class="opt lit-verse-opt" data-opt="${k}">${esc(o.txt)}</button>
            `).join("")}
          </div>
          <div data-fh-fb></div>
        </section>`;

      bindHeader(() => showFeihuaMenu("duel"));
      root.querySelector("[data-say-bot]").onclick = () => speak(botCleanLine);

      root.querySelectorAll("[data-opt]").forEach((btn) => {
        btn.onclick = () => {
          if (solved || disposed) return;
          const pickIdx = Number(btn.dataset.opt);
          const chosen = shuffledOpts[pickIdx];
          const fbBox = root.querySelector("[data-fh-fb]");

          if (chosen.ok) {
            solved = true;
            if (tries === 0) firstTryHits++;
            btn.classList.add("right");
            if (rd.kind === "keyword") {
              btn.innerHTML = highlightToken(chosen.txt, theme.token);
            }
            void playSfx("ok");
            speak(rd.full_couplet);
            fbBox.innerHTML = `
              <div class="feedback" style="margin-top:14px">
                <div class="row spread">
                  <b>👏 好诗！${esc(rd.poem)}</b>
                  <button type="button" class="btn small milk speech-btn" data-say-full>▷ 听全联</button>
                </div>
                <div style="font-family:var(--font-story);font-size:21px;font-weight:700;margin:6px 0 4px">${highlightToken(rd.full_couplet, theme.token)}</div>
                <div class="muted">${esc(rd.explain)}</div>
                <div style="margin-top:10px;text-align:right">
                  <button type="button" class="btn small go" data-fh-next>${rIdx + 1 < theme.rounds.length ? "下一回合 ›" : "领取飞花令签 🏆"}</button>
                </div>
              </div>`;
            fbBox.querySelector("[data-say-full]").onclick = () => speak(rd.full_couplet);
            fbBox.querySelector("[data-fh-next]").onclick = () => {
              rIdx++;
              renderRound();
            };
          } else {
            tries++;
            btn.classList.add("wrong");
            btn.disabled = true;
            void playSfx("bad");
            if (tries >= 2) {
              shuffledOpts.forEach((o, idx) => {
                if (o.ok) root.querySelector(`[data-opt="${idx}"]`)?.classList.add("right");
              });
            }
            const tipMsg = rd.kind === "keyword"
              ? `这句诗里没有藏着「${theme.token}」字哦，再找找哪一句里有「${theme.token}」吧！`
              : `差一点点！想想《${rd.poem.split("《")[1] || "这首古诗"}里是怎么对仗的，再试一次吧！`;
            fbBox.innerHTML = `<div class="feedback bad">${esc(tipMsg)}</div>`;
          }
        };
      });
    };

    renderRound();
  };

  // ---------- 1B. 古诗上下句专项快问快答 ----------
  const startCoupletDrill = () => {
    stopAudioHere();
    if (!COUPLETS.length) { showFeihuaMenu("duel"); return; }
    const queue = shuffle(COUPLETS).slice(0, Math.min(5, COUPLETS.length));
    let idx = 0;
    let firstHits = 0;

    const renderQ = () => {
      if (disposed) return;
      stopAudioHere();
      if (idx >= queue.length) {
        S.coupletBest = Math.max(S.coupletBest || 0, firstHits);
        S.coupletTotal = (S.coupletTotal || 0) + 1;
        persist();
        void playSfx("win");
        speak("对答如流！古诗功底真扎实！");
        void syncEnergy("feihua", 8, "古诗上下句对答");
        root.innerHTML = `
          <section class="panel" style="border-top:5px solid #2374c7;text-align:center">
            ${header("🎭 古诗对答通关！", () => showFeihuaMenu("couplet"))}
            <div style="font-size:56px">📜✨</div>
            <h3>5 联古诗对答完成（一次对出 ${firstHits} / ${queue.length} 联）</h3>
            <p class="muted" style="margin:6px 0 16px">无论是出上句接下句，还是出下句寻上句，你都越来越熟练啦！</p>
            <div class="row" style="justify-content:center;gap:12px">
              <button type="button" class="btn go" data-cp-again>🔁 再对答 5 联</button>
              <button type="button" class="btn milk" data-cp-back>🌸 去选飞花令字</button>
            </div>
          </section>`;
        bindHeader(() => showFeihuaMenu("couplet"));
        root.querySelector("[data-cp-again]").onclick = startCoupletDrill;
        root.querySelector("[data-cp-back]").onclick = () => showFeihuaMenu("duel");
        return;
      }

      const item = queue[idx];
      const opts = shuffle(item.options.map((txt, k) => ({ txt, ok: k === item.answer })));
      let tries = 0;
      let solved = false;
      const blank = "＿＿＿＿＿＿";
      const displayScroll = item.direction === "next"
        ? `${item.given}，${blank}。`
        : `${blank}，${item.given}。`;
      const askVoice = item.direction === "next"
        ? `${item.given}，下一句是什么？`
        : `哪一句的下一句是，${item.given}？`;

      root.innerHTML = `
        <section class="panel" style="border-top:5px solid #2374c7">
          ${header(`🎭 古诗上下句对答（${idx + 1}/${queue.length}）`, () => showFeihuaMenu("couplet"), item.direction === "next" ? "出上句 · 对下句" : "出下句 · 对上句")}
          <div class="lit-bot-scroll">
            <div class="row spread">
              <span class="story-badge">${esc(item.poem)}</span>
              <button type="button" class="hud-btn speech-btn" data-cp-hear>▷ 听题目</button>
            </div>
            <div class="lit-poem-line" data-cp-scroll>${esc(displayScroll)}</div>
          </div>
          <p class="muted" style="margin:10px 0 8px">请选择正确的${item.direction === "next" ? "下一句" : "上一句"}补全诗卷：</p>
          <div class="opts">
            ${opts.map((o, k) => `<button type="button" class="opt lit-verse-opt" data-cp-opt="${k}">${esc(o.txt)}</button>`).join("")}
          </div>
          <div data-cp-fb></div>
        </section>`;

      bindHeader(() => showFeihuaMenu("couplet"));
      root.querySelector("[data-cp-hear]").onclick = () => speak(askVoice);

      root.querySelectorAll("[data-cp-opt]").forEach((btn) => {
        btn.onclick = () => {
          if (solved || disposed) return;
          const chosen = opts[Number(btn.dataset.cpOpt)];
          const fb = root.querySelector("[data-cp-fb]");
          if (chosen.ok) {
            solved = true;
            if (tries === 0) firstHits++;
            btn.classList.add("right");
            const scrollEl = root.querySelector("[data-cp-scroll]");
            if (scrollEl) scrollEl.textContent = item.full_couplet;
            void playSfx("ok");
            speak(item.full_couplet);
            fb.innerHTML = `
              <div class="feedback" style="margin-top:14px">
                <div class="row spread">
                  <b>🎯 对答工整！${esc(item.poem)}</b>
                  <button type="button" class="btn small milk speech-btn" data-cp-full>▷ 再吟一遍</button>
                </div>
                <div style="font-family:var(--font-story);font-size:21px;font-weight:700;margin:6px 0 4px">${esc(item.full_couplet)}</div>
                <div class="muted">${esc(item.explain)}</div>
                <div style="margin-top:10px;text-align:right">
                  <button type="button" class="btn small go" data-cp-next>${idx + 1 < queue.length ? "下一联 ›" : "查看通关成绩 🏆"}</button>
                </div>
              </div>`;
            fb.querySelector("[data-cp-full]").onclick = () => speak(item.full_couplet);
            fb.querySelector("[data-cp-next]").onclick = () => { idx++; renderQ(); };
          } else {
            tries++;
            btn.classList.add("wrong");
            btn.disabled = true;
            void playSfx("bad");
            if (tries >= 2) {
              opts.forEach((o, j) => {
                if (o.ok) root.querySelector(`[data-cp-opt="${j}"]`)?.classList.add("right");
              });
            }
            fb.innerHTML = `<div class="feedback bad">再回想一下 ${esc(item.poem)} 里的句子，换一个试试看！</div>`;
          }
        };
      });
    };

    renderQ();
  };

  // =========================================================================
  // 2. 给你一幅图：看图说话 + 四步观察拼句 + 录音回放 + 参考模板与范文
  // =========================================================================
  const showPictureGallery = () => {
    stopAudioHere();
    root.innerHTML = `
      <section class="panel" style="border-top:5px solid #1f8f5a">
        ${header("🖼️ 给你一幅图 · 看图说话", showHub, `已练习 ${picDoneCount()}/${PICTURES.length} 幅`)}
        <p class="muted" style="margin-bottom:12px">选一幅喜欢的图画：先按「时间地点 → 有谁 → 做什么 → 心情」看图说一说，再点开<b>参考模板与范文</b>对照学习！</p>
        <div class="grid2">
          ${PICTURES.map((p, idx) => `
            <button type="button" class="card eq-tile lit-pic-card ${S.picturesDone[p.id] ? "done" : ""}" style="--c:#1f8f5a" data-pic-idx="${idx}">
              <div class="lit-pic-thumb">${renderStoryPictureSVG(p.scene_key)}</div>
              <div class="row spread" style="margin-top:8px">
                <span class="story-badge">${esc(p.tag)}</span>
                <span class="muted" style="font-size:13px">第 ${idx + 1} 幅</span>
              </div>
              <div class="t" style="margin-top:4px">${esc(p.title)}</div>
              <div class="muted" style="font-size:13.5px">含 4 步观察引导 + 句式填空模板 + 范文朗读</div>
            </button>
          `).join("")}
        </div>
      </section>`;

    bindHeader(showHub);
    root.querySelectorAll("[data-pic-idx]").forEach((btn) => {
      btn.onclick = () => openPictureScene(Number(btn.dataset.picIdx));
    });
  };

  const openPictureScene = (picIndex = 0) => {
    stopAudioHere();
    if (!PICTURES.length) { showHub(); return; }
    const idx = ((picIndex % PICTURES.length) + PICTURES.length) % PICTURES.length;
    const pic = PICTURES[idx];
    clipBlob = null;

    // 记录每个观察步骤选中的灵感词条（可自由点选组合）
    const pickedByStep = [pic.steps[0]?.chips[0] || "", pic.steps[1]?.chips[0] || "", "", ""];
    let templateOpen = false;
    let autoStopTimer = null;
    let rewardedThisVisit = false;

    const canRec = Boolean(
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof window !== "undefined" &&
      window.MediaRecorder
    );

    const buildDraftSentence = () => {
      const active = pickedByStep.filter(Boolean);
      if (!active.length) return "";
      return `${active.join("，")}。`;
    };

    const paintScene = () => {
      if (disposed) return;
      const draft = buildDraftSentence();

      root.innerHTML = `
        <section class="panel" style="border-top:5px solid #1f8f5a">
          ${header(`🖼️ ${pic.title}（${idx + 1}/${PICTURES.length}）`, showPictureGallery, pic.tag)}

          <div class="lit-pic-layout">
            <div class="lit-pic-stage">
              ${renderStoryPictureSVG(pic.scene_key)}
              <div class="row spread" style="margin-top:10px">
                <button type="button" class="btn small ghost" data-pic-prev>‹ 上一幅图</button>
                <span class="muted" style="font-size:13.5px">${S.picturesDone[pic.id] ? "✓ 已完成练习" : "仔细看图里的细节哦"}</span>
                <button type="button" class="btn small ghost" data-pic-next>下一幅图 ›</button>
              </div>
            </div>

            <div class="lit-pic-guide">
              <span class="story-badge">第一步 · 跟着 4 个小问题看图找线索</span>
              <div class="lit-steps-list">
                ${pic.steps.map((st, sIdx) => `
                  <div class="lit-step-box">
                    <div class="lit-step-head">
                      <b>${esc(st.label)}</b>
                      <button type="button" class="hud-btn speech-btn" data-say-step="${sIdx}" aria-label="听问题">▷</button>
                    </div>
                    <div class="muted" style="font-size:14px;margin:2px 0 6px">${esc(st.question)}</div>
                    <div class="chips-wrap" style="margin:0">
                      ${st.chips.map((ch) => `
                        <button type="button" class="chip-btn lit-chip ${pickedByStep[sIdx] === ch ? "on" : ""}" data-step-chip="${sIdx}" data-chip-val="${esc(ch)}">${esc(ch)}</button>
                      `).join("")}
                    </div>
                  </div>
                `).join("")}
              </div>
            </div>
          </div>

          <!-- 口头草稿与开口录音练习区 -->
          <div class="lit-speak-panel">
            <div class="row spread">
              <div>
                <span class="story-badge">第二步 · 看着图画大声说一说</span>
                <div class="muted" style="font-size:14px;margin-top:3px">点击上方词语卡可拼出说话小提纲，也可以自由发挥讲给小云或爸爸妈妈听：</div>
              </div>
              ${draft ? `<button type="button" class="btn small milk speech-btn" data-say-draft>▷ 听提纲连句</button>` : ""}
            </div>
            <div class="lit-draft-line">${draft ? esc(draft) : "（点选上方任意词语卡，这里会自动连成一句开头提纲～）"}</div>

            <div class="row" style="margin-top:10px;gap:10px">
              <button type="button" class="btn small orange" data-pic-rec>${canRec ? "🎤 录下我看图讲的故事" : "🗣️ 我大声讲完啦"}</button>
              <button type="button" class="btn small milk ${clipBlob ? "" : "hidden"}" data-pic-play>▶ 听我刚才讲的</button>
              <button type="button" class="btn small go" data-pic-finish>${S.picturesDone[pic.id] ? "🌟 再打卡领鼓励" : "✓ 我说好啦，完成本幅图"}</button>
            </div>
            <div class="fr-status" data-pic-stat role="status" aria-live="polite">先自己试着说 3 句话，需要启发时随时点下方展开「参考模板与范文」！</div>
          </div>

          <!-- 参考模版与范文卡片（可一键展开/收起） -->
          <div class="lit-template-panel">
            <div class="row spread">
              <div>
                <b>📝 参考句式模板 & 好词范文</b>
                <div class="muted" style="font-size:13.5px">不知道怎么组织句子？点右侧按钮看看万能填空模板和小云的参考范文吧！</div>
              </div>
              <button type="button" class="btn small ${templateOpen ? "ghost" : "milk"}" data-toggle-tpl>
                ${templateOpen ? "▲ 收起参考模板" : "📖 展开参考模板与范文"}
              </button>
            </div>

            ${templateOpen ? `
              <div class="lit-tpl-body">
                <div class="lit-tpl-block">
                  <div class="row spread">
                    <span class="story-badge">🧩 看图说话填空参考模板</span>
                    <button type="button" class="hud-btn speech-btn" data-say-tpl>▷ 听模板提示</button>
                  </div>
                  <div class="lit-tpl-text">${formatTemplateSlots(pic.template)}</div>
                </div>

                <div class="lit-tpl-block">
                  <span class="story-badge">✨ 好词百宝箱（点击词语听发音）</span>
                  <div class="chips-wrap" style="margin-top:8px">
                    ${pic.good_words.map((w) => `<button type="button" class="chip-btn speech-btn" data-good-word="${esc(w)}">🔊 ${esc(w)}</button>`).join("")}
                  </div>
                </div>

                <div class="lit-tpl-block lit-sample-block">
                  <div class="row spread">
                    <span class="story-badge">🌟 参考小范文 ·《${esc(pic.sample_title)}》</span>
                    <button type="button" class="btn small milk speech-btn" data-say-sample>▷ 听小云读范文</button>
                  </div>
                  <p class="lit-sample-p">${esc(pic.sample_text)}</p>
                </div>
              </div>
            ` : ""}
          </div>
        </section>`;

      bindHeader(showPictureGallery);
      root.querySelector("[data-pic-prev]").onclick = () => openPictureScene(idx - 1);
      root.querySelector("[data-pic-next]").onclick = () => openPictureScene(idx + 1);

      root.querySelectorAll("[data-say-step]").forEach((b) => {
        b.onclick = () => {
          const st = pic.steps[Number(b.dataset.sayStep)];
          if (st) speak(`${st.label}。${st.question}`);
        };
      });

      root.querySelectorAll("[data-step-chip]").forEach((b) => {
        b.onclick = () => {
          const sIdx = Number(b.dataset.stepChip);
          const val = b.dataset.chipVal;
          pickedByStep[sIdx] = pickedByStep[sIdx] === val ? "" : val;
          void playSfx("ok");
          paintScene();
        };
      });

      const sayDraftBtn = root.querySelector("[data-say-draft]");
      if (sayDraftBtn) sayDraftBtn.onclick = () => speak(draft);

      const statEl = root.querySelector("[data-pic-stat]");
      const recBtn = root.querySelector("[data-pic-rec]");
      const playBtn = root.querySelector("[data-pic-play]");
      const setStat = (msg) => { if (statEl && !disposed) statEl.textContent = msg; };

      recBtn.onclick = async () => {
        if (!canRec) {
          setStat("当前设备未开启麦克风也没关系！看着图画大声讲 3 句话，再点右侧「✓ 我说好啦」即可通关！");
          return;
        }
        if (mediaRec && mediaRec.state === "recording") {
          try { mediaRec.stop(); } catch { /* 忽略 */ }
          return;
        }
        stopAllAudio("lit_picture_record");
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (disposed) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          const mime = pickSupportedRecorderMime();
          const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
          const chunks = [];
          rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
          rec.onstop = () => {
            stream.getTracks().forEach((t) => t.stop());
            mediaRec = null;
            if (autoStopTimer) { clearTimeout(autoStopTimer); autoStopTimer = null; }
            if (disposed || !root.isConnected) return;
            recBtn.textContent = "🎤 再录一次";
            if (!chunks.length) {
              setStat("没有录到声音，请靠近麦克风再试一次，或直接点「✓ 我说好啦」！");
              return;
            }
            clipMime = rec.mimeType || mime || "audio/webm";
            clipBlob = new Blob(chunks, { type: clipMime });
            playBtn.classList.remove("hidden");
            setStat("录音完成（仅保存在当前页面内存，切页即自动清除）！点「▶ 听我刚才讲的」听听看吧。");
          };
          rec.start();
          mediaRec = rec;
          recBtn.textContent = "⏹ 讲完点我停止";
          setStat("🔴 正在录音（最多 25 秒），请看着图画大声讲出你的故事…");
          autoStopTimer = setTimeout(() => {
            if (rec.state === "recording") {
              try { rec.stop(); } catch { /* 忽略 */ }
            }
          }, 25000);
        } catch {
          recBtn.textContent = "🗣️ 我大声讲完啦";
          setStat("未授权麦克风也没关系，大声讲给爸爸妈妈或小云听，再点「✓ 我说好啦」同样获得奖励！");
        }
      };

      playBtn.onclick = async () => {
        if (!clipBlob) return;
        stopRec();
        setStat("正在回放你刚才讲的故事…");
        const res = await playNativeMedia(clipBlob, {
          mimeType: clipMime,
          channel: "recording",
          onEnded: () => setStat("回放结束！讲得真生动，可以展开下方参考范文对比看看哦。"),
        });
        if (!res.ok && !disposed) {
          setStat(res.reason || "录音回放未启动，请再点一次试试。");
        }
      };

      root.querySelector("[data-pic-finish]").onclick = () => {
        stopAudioHere();
        S.picturesDone[pic.id] = true;
        persist();
        void playSfx("win");
        speak("看图说话讲得真棒！画面又清楚又生动！");
        if (!rewardedThisVisit) {
          rewardedThisVisit = true;
          void syncEnergy("picture", 8, `看图说话·${pic.title}`);
        } else {
          onToast("🌟 这幅图已经领过本轮能量啦，换下一幅图继续挑战吧！");
        }
        if (!templateOpen) {
          templateOpen = true;
          paintScene();
          const s = root.querySelector("[data-pic-stat]");
          if (s) s.textContent = "🎉 已完成打卡！为你自动展开了下方「参考模板与小范文」，可以听一听小云是怎么讲的。";
        } else {
          setStat("🎉 已完成打卡！可以点上方「下一幅图 ›」继续讲新故事。");
        }
      };

      root.querySelector("[data-toggle-tpl]").onclick = () => {
        stopAudioHere();
        templateOpen = !templateOpen;
        paintScene();
      };

      const sayTplBtn = root.querySelector("[data-say-tpl]");
      if (sayTplBtn) {
        sayTplBtn.onclick = () => speak(pic.template.replace(/[【】]/g, ""));
      }
      root.querySelectorAll("[data-good-word]").forEach((b) => {
        b.onclick = () => {
          void playSfx("ok");
          speak(b.dataset.goodWord);
        };
      });
      const saySampleBtn = root.querySelector("[data-say-sample]");
      if (saySampleBtn) {
        saySampleBtn.onclick = () => speak(`${pic.sample_title}。${pic.sample_text}`);
      }
    };

    paintScene();
  };

  // =========================================================================
  // 3. 猜字谜（简单点 · 象形/会意/巧拆字 + 免扣分提示 + 田字格拼音大字卡）
  // =========================================================================
  const startRiddleGame = (levelFilter = "easy") => {
    stopAudioHere();
    if (!RIDDLES.length) { showHub(); return; }
    const filtered = levelFilter === "all"
      ? RIDDLES
      : RIDDLES.filter((r) => r.level === levelFilter);
    const pool = filtered.length ? filtered : RIDDLES;

    // 优先抽取还没猜过的字谜，每轮 5 题轻松不累
    const sorted = [...shuffle(pool)].sort((a, b) => Number(Boolean(S.riddlesSolved[a.id])) - Number(Boolean(S.riddlesSolved[b.id])));
    const queue = sorted.slice(0, Math.min(5, sorted.length));
    let qIdx = 0;
    let firstHits = 0;

    const renderRiddle = () => {
      if (disposed) return;
      stopAudioHere();
      if (qIdx >= queue.length) {
        void playSfx("win");
        speak("字谜小侦探太聪明啦，全部揭晓！");
        void syncEnergy("riddle", 8, "汉字小侦探猜字谜");
        const starsCnt = firstHits >= queue.length ? 3 : firstHits >= 3 ? 2 : 1;
        root.innerHTML = `
          <section class="panel" style="border-top:5px solid #d48a17;text-align:center">
            ${header("🏮 字谜闯关成功！", showHub, `已收集 ${riddleDoneCount()}/${RIDDLES.length} 字`)}
            <div style="font-size:56px">🏮🎉</div>
            <div class="stars" style="font-size:34px;margin:6px 0">${"★".repeat(starsCnt)}${"☆".repeat(3 - starsCnt)}</div>
            <h3>本轮 5 道字谜揭晓完毕（一次猜中 ${firstHits} / ${queue.length} 题）</h3>
            <p class="muted" style="margin:6px 0 16px">目前已累计解锁 <b>${riddleDoneCount()} / ${RIDDLES.length}</b> 个汉字谜底，最高连对 <b>${S.riddleStreak}</b> 题！</p>
            <div class="row" style="justify-content:center;gap:10px">
              <button type="button" class="btn go" data-rd-again="easy">🌱 再猜 5 题超简单字谜</button>
              <button type="button" class="btn orange" data-rd-again="fun">🌿 试试趣味巧拆字</button>
              <button type="button" class="btn milk" data-rd-hub>返回文学馆</button>
            </div>
          </section>`;
        bindHeader(showHub);
        root.querySelectorAll("[data-rd-again]").forEach((b) => {
          b.onclick = () => startRiddleGame(b.dataset.rdAgain);
        });
        root.querySelector("[data-rd-hub]").onclick = showHub;
        return;
      }

      const item = queue[qIdx];
      const cards = shuffle(item.options.map((ch, i) => ({
        ch,
        py: item.pinyins[i] || "",
        ok: i === item.answer,
      })));
      const ansChar = item.options[item.answer];
      let hintShown = false;
      let tries = 0;
      let solved = false;

      root.innerHTML = `
        <section class="panel" style="border-top:5px solid #d48a17">
          ${header(`🏮 猜字谜 · 汉字小侦探（${qIdx + 1}/${queue.length}）`, showHub, `已猜中 ${riddleDoneCount()}/${RIDDLES.length}`)}
          <div class="chips-wrap" style="margin-bottom:10px">
            <button type="button" class="chip-btn ${levelFilter === "easy" ? "on" : ""}" data-rd-lv="easy">🌱 启蒙超简单</button>
            <button type="button" class="chip-btn ${levelFilter === "fun" ? "on" : ""}" data-rd-lv="fun">🌿 趣味巧拆字</button>
            <button type="button" class="chip-btn ${levelFilter === "all" ? "on" : ""}" data-rd-lv="all">🎲 全部混合</button>
            <span class="chip">🔥 连对 ${S.riddleStreak}</span>
          </div>

          <div class="lit-lantern-card">
            <div class="row spread">
              <span class="story-badge">🏮 第 ${qIdx + 1} 盏字谜灯笼 · 猜一个字</span>
              <div class="row" style="gap:6px">
                <button type="button" class="btn small milk speech-btn" data-rd-hear>▷ 听谜面</button>
                <button type="button" class="btn small ghost" data-rd-hint>💡 小提示</button>
              </div>
            </div>
            <div class="lit-riddle-rhyme">${esc(item.rhyme)}</div>
            <div class="lit-hint-box hidden" data-hint-box>💡 提示：${esc(item.hint)}</div>
          </div>

          <p class="muted" style="text-align:center;margin:12px 0 8px">点一点下面的田字格，猜猜谜底是哪个汉字？</p>
          <div class="lit-riddle-opts">
            ${cards.map((c, k) => `
              <button type="button" class="lit-char-btn" data-char-idx="${k}">
                ${renderTianzigeChar(c.ch, c.py)}
              </button>
            `).join("")}
          </div>
          <div data-rd-fb></div>
        </section>`;

      bindHeader(showHub);
      root.querySelectorAll("[data-rd-lv]").forEach((b) => {
        b.onclick = () => startRiddleGame(b.dataset.rdLv);
      });
      root.querySelector("[data-rd-hear]").onclick = () => speak(item.rhyme);
      root.querySelector("[data-rd-hint]").onclick = () => {
        hintShown = !hintShown;
        const box = root.querySelector("[data-hint-box]");
        if (box) box.classList.toggle("hidden", !hintShown);
        if (hintShown) speak(item.hint);
      };

      root.querySelectorAll("[data-char-idx]").forEach((btn) => {
        btn.onclick = () => {
          if (solved || disposed) return;
          const chosen = cards[Number(btn.dataset.charIdx)];
          const fb = root.querySelector("[data-rd-fb]");

          if (chosen.ok) {
            solved = true;
            if (tries === 0) {
              firstHits++;
              S.riddleStreak = (S.riddleStreak || 0) + 1;
            }
            S.riddlesSolved[item.id] = true;
            persist();
            btn.classList.add("right");
            void playSfx("ok");
            speak(`答对啦！是${ansChar}字！${item.explain}`);
            fb.innerHTML = `
              <div class="feedback" style="margin-top:14px">
                <div class="row spread">
                  <b>🎉 猜中啦！谜底就是「${esc(ansChar)}」</b>
                  <span class="chip">${esc(item.formula)}</span>
                </div>
                <div style="margin:6px 0 4px;font-weight:700;color:#144a52">📖 常用组词：${esc(item.words)}</div>
                <div class="muted">${esc(item.explain)}</div>
                <div style="margin-top:10px;text-align:right">
                  <button type="button" class="btn small go" data-rd-next>${qIdx + 1 < queue.length ? "下一盏灯笼 ›" : "查看闯关奖励 🏆"}</button>
                </div>
              </div>`;
            fb.querySelector("[data-rd-next]").onclick = () => {
              qIdx++;
              renderRiddle();
            };
          } else {
            tries++;
            S.riddleStreak = 0;
            persist();
            btn.classList.add("wrong");
            btn.disabled = true;
            void playSfx("bad");
            const hBox = root.querySelector("[data-hint-box]");
            if (hBox) hBox.classList.remove("hidden");
            if (tries >= 2) {
              cards.forEach((c, idx) => {
                if (c.ok) root.querySelector(`[data-char-idx="${idx}"]`)?.classList.add("right");
              });
            }
            fb.innerHTML = `<div class="feedback bad">不是「${esc(chosen.ch)}」哦，看看上面的小提示，再猜一次吧！</div>`;
          }
        };
      });
    };

    renderRiddle();
  };

  // =========================================================================
  // 模式路由入口
  // =========================================================================
  const openMode = (mode) => {
    if (mode === "feihua") showFeihuaMenu("duel");
    else if (mode === "couplet") showFeihuaMenu("couplet");
    else if (mode === "picture") showPictureGallery();
    else if (mode === "riddle") startRiddleGame("easy");
    else showHub();
  };

  openMode(initialMode);
  return cleanup;
}
