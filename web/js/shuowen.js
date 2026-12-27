// 语文 · 说文解字（7–10岁从简到繁四阶梯度 · 16期64字字源演化与米字格描红练字讲堂）
// 功能：1.怎么读（拼音·声调·晓晓真人字词与故事朗读） 2.怎么组成的&学源（六书部件拆解·《说文解字》原典）
//       3.怎么演化来的（64字原创古文字象形/篆刻SVG + 甲骨→金文→小篆→隶书→楷书五体画卷）
//       4.怎么写（逐笔笔顺高亮·练字三要诀·iPad触屏/Apple Pencil米字格描红与临写板 + 分期辨源小测）
// 严格遵守 CSP（零内联 on*= 事件属性，纯原生 ES Module）

import { api } from "./api.js?v=20261227sw1";
import { speak, stopSpeak } from "./speech.js?v=20261227sw1";
import { playSfx } from "./sfx.js?v=20261227sw1";
import { esc } from "./games.js?v=20261227sw1";
import { xiaoyunSVG } from "./mecha.js?v=20261227sw1";

const STORE_KEY = "ys_shuowen_studio_v1";
const DEF_SAVE = {
  practicedChars: {}, // { "孩": true, "日": true, ... }
  quizPassed: {},     // { "sw-05": true, ... }
  lastIssueId: "sw-05",
  lastChar: "孩",
};

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    if (raw && typeof raw === "object") {
      return {
        ...DEF_SAVE,
        ...raw,
        practicedChars: { ...(raw.practicedChars || {}) },
        quizPassed: { ...(raw.quizPassed || {}) },
      };
    }
  } catch { /* 隐私模式忽略 */ }
  return JSON.parse(JSON.stringify(DEF_SAVE));
}

// ---------- 古文字通用笔件与 64 字原创甲骨/金文/篆刻象形矢量图 ----------
const G_SUN = `<circle cx="60" cy="60" r="28" fill="none"/><circle cx="60" cy="60" r="5" fill="#7c2d12"/>`;
const G_TREE = `<path d="M60 20 L60 100 M36 30 Q60 52 84 30 M34 94 Q60 72 86 94"/>`;
const G_CHILD = `<circle cx="60" cy="30" r="13" fill="none"/><path d="M30 56 Q60 48 90 56 M60 43 Q65 72 58 96"/>`;
const G_WOMAN = `<circle cx="60" cy="24" r="9" fill="none"/><path d="M46 42 L72 64 L50 84 M74 42 L46 64 M34 56 L86 54 M50 84 L68 96"/>`;
const G_HEART = `<path d="M36 52 Q36 86 60 88 Q84 86 84 52 M48 46 Q60 66 60 74 M72 46 Q64 60 60 66"/>`;
const G_FOOT = `<path d="M60 28 L60 82 M60 52 L76 42 M44 46 L44 82 M36 82 L82 82"/>`;
const G_EYE = `<path d="M24 60 Q60 32 96 60 Q60 88 24 60 Z"/><circle cx="60" cy="60" r="10" fill="none"/>`;
const G_ROOF = `<path d="M60 16 L60 28 M24 46 L28 28 L92 28 L96 46"/>`;

/**
 * 渲染全部 64 个核心汉字的原创甲骨/金文象形溯源 SVG。
 * @param {string} glyphKey
 * @param {string} charLabel
 */
export function renderAncientGlyphSVG(glyphKey, charLabel = "") {
  let paths = "";
  switch (glyphKey) {
    case "ri":
      paths = G_SUN;
      break;
    case "yue":
      paths = `<path d="M68 24 A34 34 0 1 0 68 96 A24 26 0 1 1 68 24 Z"/><path d="M45 52 L55 52 M44 68 L54 68"/>`;
      break;
    case "shan":
      paths = `<path d="M22 90 L38 48 L50 86 L60 24 L72 86 L84 46 L98 90 Z"/>`;
      break;
    case "shui":
      paths = `<path d="M60 18 Q48 40 62 60 Q74 80 58 102"/><path d="M36 30 L32 42 M34 72 L30 84 M84 32 L88 44 M86 72 L82 86"/>`;
      break;
    case "huo":
      paths = `<path d="M26 88 Q32 54 42 48 Q52 72 60 22 Q68 72 78 48 Q88 54 94 88 Q60 94 26 88"/>`;
      break;
    case "mu":
      paths = G_TREE;
      break;
    case "he":
      paths = `<path d="M78 20 Q56 16 36 28 M60 22 L60 100 M36 48 Q60 56 84 48 M36 94 Q60 72 84 94"/>`;
      break;
    case "tian":
      paths = `<rect x="26" y="26" width="68" height="68" rx="8" fill="none"/><path d="M60 26 L60 94 M26 60 L94 60"/>`;
      break;
    case "ren":
      paths = `<path d="M72 22 Q56 44 42 96 M56 48 L82 76"/>`;
      break;
    case "kou":
      paths = `<path d="M30 40 L90 40 L82 84 Q60 90 38 84 Z"/>`;
      break;
    case "mu_eye":
      paths = G_EYE;
      break;
    case "shou":
      paths = `<path d="M60 20 L60 98 M36 36 L60 54 L84 36 M32 54 L60 66 L88 54"/>`;
      break;
    case "zi":
      paths = G_CHILD;
      break;
    case "nv":
      paths = G_WOMAN;
      break;
    case "niao":
      paths = `<path d="M48 24 L36 30 L48 34 Q72 28 74 52 Q74 74 44 82 L88 86 M56 80 L54 98 M68 82 L70 98"/><circle cx="56" cy="34" r="2.5" fill="#7c2d12"/>`;
      break;
    case "zhu":
      paths = `<path d="M40 24 L40 96 M24 44 L40 26 L54 44 M80 24 L80 96 M64 44 L80 26 L96 44"/>`;
      break;
    case "hai":
      paths = `<g transform="translate(-22,2) scale(0.84)">${G_CHILD}</g>
        <path d="M64 26 L96 26 M78 18 L78 26 M82 26 L66 48 L88 50 L64 78 M90 54 L72 90 M84 74 L96 92"/>`;
      break;
    case "hao":
      paths = `<g transform="translate(-22,2) scale(0.82)">${G_WOMAN}</g>
        <g transform="translate(24,4) scale(0.8)">${G_CHILD}</g>`;
      break;
    case "jia":
      paths = `${G_ROOF}<path d="M46 46 L76 46 M62 46 Q42 58 36 72 M56 54 Q72 68 62 94 M56 62 L38 82 M58 72 L42 92 M66 64 L84 86"/>`;
      break;
    case "an":
      paths = `${G_ROOF}<g transform="translate(10,18) scale(0.82)">${G_WOMAN}</g>`;
      break;
    case "ben":
      paths = `${G_TREE}<line x1="42" y1="82" x2="78" y2="82"/><circle cx="60" cy="82" r="4.5" fill="#c94a38"/>`;
      break;
    case "mo":
      paths = `${G_TREE}<line x1="28" y1="24" x2="92" y2="24" stroke="#c94a38"/>`;
      break;
    case "ren_blade":
      paths = `<path d="M36 28 L84 28 Q82 78 66 94 L56 84 M58 28 Q50 64 32 90"/><circle cx="43" cy="60" r="5" fill="#c94a38"/>`;
      break;
    case "cun":
      paths = `<path d="M34 42 L68 52 L64 96 M84 36 L68 52"/><line x1="44" y1="70" x2="60" y2="70" stroke="#c94a38"/>`;
      break;
    case "ming":
      paths = `<circle cx="38" cy="58" r="18" fill="none"/><circle cx="38" cy="58" r="3" fill="#7c2d12"/>
        <path d="M84 32 A26 26 0 1 0 84 88 A18 20 0 1 1 84 32 Z"/>`;
      break;
    case "lin":
      paths = `<g transform="translate(-22,4) scale(0.82)">${G_TREE}</g><g transform="translate(22,4) scale(0.82)">${G_TREE}</g>`;
      break;
    case "sen":
      paths = `<g transform="translate(18,-10) scale(0.68)">${G_TREE}</g>
        <g transform="translate(-8,34) scale(0.66)">${G_TREE}</g>
        <g transform="translate(46,34) scale(0.66)">${G_TREE}</g>`;
      break;
    case "zhong":
      paths = `<path d="M62 18 Q52 34 44 54 M54 34 L74 52"/>
        <path d="M40 58 Q30 74 22 96 M32 74 L50 92"/>
        <path d="M82 58 Q72 74 64 96 M74 74 L94 92"/>`;
      break;
    case "xiu":
      paths = `<path d="M38 26 Q28 46 22 64 M32 48 L32 96"/>
        <g transform="translate(22,2) scale(0.84)">${G_TREE}</g>`;
      break;
    case "kan":
      paths = `<path d="M58 16 L40 44 M34 26 L78 22 M30 38 L84 34 L24 76"/>
        <g transform="translate(14,28) scale(0.78)">${G_EYE}</g>`;
      break;
    case "cai":
      paths = `<path d="M74 16 Q56 22 38 26 M42 30 L46 44 M60 28 L60 44 M78 26 L72 44"/>
        <g transform="translate(8,26) scale(0.84)">${G_TREE}</g>`;
      break;
    case "ming_bird":
      paths = `<rect x="20" y="28" width="22" height="22" rx="4" fill="none"/>
        <g transform="translate(18,4) scale(0.88)"><path d="M48 24 L36 30 L48 34 Q72 28 74 52 Q74 74 44 82 L88 86 M56 80 L54 98 M68 82 L70 98"/><circle cx="56" cy="34" r="2.5" fill="#7c2d12"/></g>`;
      break;
    case "qing":
      paths = `<path d="M60 16 L60 50 M38 30 L82 30 M44 40 L76 40 M28 50 L92 50"/>
        <rect x="42" y="58" width="36" height="38" rx="6" fill="none"/><circle cx="60" cy="76" r="4" fill="#7c2d12"/>`;
      break;
    case "qing_water":
      paths = `<path d="M28 24 Q20 48 30 66 Q36 82 24 98 M18 38 L14 48 M38 50 L42 60"/>
        <g transform="translate(22,2) scale(0.82)"><path d="M60 16 L60 50 M38 30 L82 30 M28 50 L92 50"/><rect x="42" y="58" width="36" height="38" rx="6" fill="none"/><line x1="42" y1="76" x2="78" y2="76"/></g>`;
      break;
    case "qing_sun":
      paths = `<circle cx="28" cy="50" r="14" fill="none"/><circle cx="28" cy="50" r="2.5" fill="#7c2d12"/>
        <g transform="translate(22,2) scale(0.82)"><path d="M60 16 L60 50 M38 30 L82 30 M28 50 L92 50"/><rect x="42" y="58" width="36" height="38" rx="6" fill="none"/><line x1="42" y1="76" x2="78" y2="76"/></g>`;
      break;
    case "qing_heart":
      paths = `<path d="M28 24 L28 96 M18 48 L14 62 M38 46 L42 56"/>
        <g transform="translate(22,2) scale(0.82)"><path d="M60 16 L60 50 M38 30 L82 30 M28 50 L92 50"/><rect x="42" y="58" width="36" height="38" rx="6" fill="none"/><line x1="42" y1="76" x2="78" y2="76"/></g>`;
      break;
    case "si":
      paths = `<rect x="36" y="18" width="48" height="34" rx="8" fill="none"/><path d="M44 26 L76 44 M76 26 L44 44"/>
        <g transform="translate(6,22) scale(0.9)">${G_HEART}</g>`;
      break;
    case "xiang":
      paths = `<g transform="translate(-14,-16) scale(0.62)">${G_TREE}</g>
        <rect x="64" y="18" width="24" height="34" rx="4" fill="none"/><path d="M64 29 L88 29 M64 40 L88 40"/>
        <g transform="translate(6,24) scale(0.88)">${G_HEART}</g>`;
      break;
    case "xin":
      paths = `<path d="M36 24 Q26 44 18 62 M30 46 L30 96"/>
        <path d="M68 20 L68 30 M46 34 L92 34 M52 46 L86 46 M52 58 L86 58"/><rect x="52" y="70" width="34" height="24" rx="4" fill="none"/>`;
      break;
    case "cheng":
      paths = `<path d="M28 26 L34 34 M20 46 L34 46 L34 84 L44 72"/>
        <path d="M50 40 L92 40 M54 40 Q52 74 44 92 M54 60 L68 60 L66 82 M68 20 Q74 68 94 94 M90 54 L72 84 M84 26 L90 32"/>`;
      break;
    case "bu":
      paths = `<g transform="translate(0,-20) scale(0.76)">${G_FOOT}</g>
        <g transform="translate(14,34) scale(0.76)"><path d="M60 22 L60 76 M60 44 L44 36 M76 40 L76 76 M38 22 L84 22"/></g>`;
      break;
    case "zou":
      paths = `<circle cx="60" cy="20" r="7" fill="none"/><path d="M36 38 L84 32 M60 27 L56 54 L42 66 M56 54 L74 64"/>
        <g transform="translate(6,36) scale(0.74)">${G_FOOT}</g>`;
      break;
    case "dao":
      paths = `<path d="M24 26 L32 34 M20 52 L32 52 L26 68 L34 80 M18 86 Q48 84 98 94"/>
        <path d="M56 18 L62 26 M82 18 L76 26 M48 30 L90 30 M68 30 L62 40"/><rect x="52" y="40" width="32" height="36" rx="5" fill="none"/><path d="M52 52 L84 52 M52 64 L84 64"/>`;
      break;
    case "yuan":
      paths = `<path d="M24 26 L32 34 M20 52 L32 52 L26 68 L34 80 M18 86 Q48 84 98 94"/>
        <path d="M52 30 L86 30 M46 46 L94 46 M62 46 Q56 68 46 80 M74 46 L74 72 Q74 80 92 78"/>`;
      break;
    case "chun":
      paths = `<path d="M34 18 L42 32 L50 18 M70 18 L78 32 L86 18 M32 42 L88 42 M60 32 Q56 56 30 74 M60 42 L92 72"/>
        <circle cx="60" cy="78" r="15" fill="none"/><circle cx="60" cy="78" r="2.8" fill="#7c2d12"/>`;
      break;
    case "qiu":
      paths = `<g transform="translate(-22,2) scale(0.82)"><path d="M78 20 Q56 16 36 28 M60 22 L60 100 M36 48 L84 48 M36 90 Q60 68 74 78"/></g>
        <g transform="translate(26,6) scale(0.78)"><path d="M26 88 Q32 54 42 48 Q52 72 60 22 Q68 72 78 48 Q88 54 94 88"/></g>`;
      break;
    case "xian":
      paths = `<path d="M32 20 L22 34 L44 34 L36 46"/><rect x="22" y="46" width="26" height="28" rx="3" fill="none"/><path d="M35 46 L35 74 M22 60 L48 60 M20 86 L50 78"/>
        <path d="M66 20 L72 30 M88 20 L82 30 M60 34 L94 34 M62 50 L92 50 M58 66 L96 66 M77 34 L77 98"/>`;
      break;
    case "nuan":
      paths = `<rect x="18" y="30" width="20" height="44" rx="4" fill="none"/><line x1="18" y1="52" x2="38" y2="52"/>
        <path d="M84 18 Q68 24 52 26 M54 30 L58 40 M70 28 L70 38 M86 26 L80 38 M50 46 L90 46 M48 58 L92 58 M64 46 Q56 72 44 92 M60 70 L84 70 Q76 86 54 96 M58 76 L94 96"/>`;
      break;
    case "xue":
      paths = `<path d="M32 20 L24 38 L36 40 M88 20 L96 38 L84 40 M50 18 L70 36 M70 18 L50 36"/>
        <path d="M24 46 L96 46 L90 58 M24 46 L20 58"/>
        <g transform="translate(12,34) scale(0.76)">${G_CHILD}</g>`;
      break;
    case "xi":
      paths = `<path d="M26 22 L52 22 L50 56 M32 34 L46 28 M32 46 L46 40 M66 22 L92 22 L90 56 M72 34 L86 28 M72 46 L86 40"/>
        <circle cx="60" cy="80" r="14" fill="none"/><line x1="50" y1="80" x2="70" y2="80"/>`;
      break;
    case "zhi":
      paths = `<path d="M38 18 L26 36 L48 36 Z M37 36 L37 78 M24 58 L50 58 M26 92 L37 78 L48 90"/>
        <rect x="62" y="44" width="30" height="32" rx="5" fill="none"/>`;
      break;
    case "zhi_wise":
      paths = `<g transform="translate(0,-14) scale(0.78)"><path d="M38 24 L26 40 L48 40 Z M37 40 L37 74 M24 56 L50 56"/><rect x="64" y="42" width="28" height="26" rx="4" fill="none"/></g>
        <rect x="42" y="66" width="36" height="30" rx="5" fill="none"/><line x1="42" y1="81" x2="78" y2="81"/>`;
      break;
    case "li":
      paths = `<path d="M20 32 L44 32 M16 46 L48 46 M32 46 L32 94 M22 62 L18 76 M42 62 L46 76"/>
        <path d="M62 24 L62 46 M82 24 L82 46 M56 34 L88 34 M54 50 L90 50 L84 74 L60 74 Z M64 74 L58 92 M80 74 L86 92 M52 94 L94 94"/>`;
      break;
    case "le":
      paths = `<circle cx="36" cy="30" r="8" fill="none"/><circle cx="36" cy="44" r="8" fill="none"/>
        <circle cx="84" cy="30" r="8" fill="none"/><circle cx="84" cy="44" r="8" fill="none"/>
        <ellipse cx="60" cy="38" rx="7" ry="12" fill="none"/>
        <path d="M26 62 L94 62 M60 54 L60 98 M36 94 Q60 74 84 94"/>`;
      break;
    case "xiao":
      paths = `<path d="M36 28 L76 28 M56 16 L56 42 M26 42 L88 42 M80 22 Q56 50 22 76"/>
        <g transform="translate(18,36) scale(0.72)">${G_CHILD}</g>`;
      break;
    case "jing":
      paths = `<path d="M26 20 L34 32 M48 20 L42 32 M20 34 L56 34 L52 78 Q50 88 42 84"/><rect x="26" y="50" width="18" height="18" rx="3" fill="none"/>
        <path d="M72 20 L62 46 M66 38 L92 38 M84 38 Q76 70 58 92 M64 56 L96 94"/>`;
      break;
    case "ce":
      paths = `<path d="M30 22 L30 96 M48 16 L48 102 M70 22 L70 96 M88 16 L88 102 M18 46 L102 46 M18 70 L102 70"/>`;
      break;
    case "bi":
      paths = `<path d="M36 16 L24 34 M30 26 L52 26 M40 26 L42 38 M74 16 L62 34 M68 26 L94 26 M80 26 L78 38"/>
        <path d="M76 44 L38 52 M34 64 L82 60 M28 76 L88 72 M56 48 L56 88 Q56 98 92 94"/>`;
      break;
    case "mo_ink":
      paths = `<rect x="34" y="16" width="52" height="26" rx="5" fill="none"/><path d="M60 16 L60 56 M44 24 L50 32 M76 24 L70 32 M36 52 L84 52"/>
        <path d="M32 62 L26 72 M50 62 L52 72 M68 62 L72 72 M86 62 L92 72"/>
        <path d="M38 82 L82 82 M60 74 L60 96 M24 96 L96 96"/>`;
      break;
    case "ding":
      paths = `<path d="M34 28 L34 18 L44 18 L44 28 M76 28 L76 18 L86 18 L86 28"/>
        <rect x="34" y="28" width="52" height="34" rx="8" fill="none"/><path d="M34 40 L86 40 M34 52 L86 52"/>
        <path d="M40 62 L32 96 M60 62 L60 94 M80 62 L88 96"/>`;
      break;
    case "guo":
      paths = `<rect x="20" y="18" width="80" height="84" rx="8" fill="none"/>
        <path d="M40 38 L80 38 M44 58 L76 58 M60 38 L60 80 M36 80 L84 80 M74 66 L80 73"/>`;
      break;
    case "he_peace":
      paths = `<path d="M48 22 Q34 20 22 28 M36 24 L36 96 M20 46 L52 46 M36 48 L20 76 M36 54 L48 66"/>
        <rect x="62" y="44" width="30" height="34" rx="5" fill="none"/>`;
      break;
    case "yong":
      paths = `<path d="M42 18 L76 18 L60 30 M54 26 L64 32"/><rect x="36" y="34" width="48" height="28" rx="5" fill="none"/><path d="M60 34 L60 62 M36 48 L84 48"/>
        <path d="M34 74 L84 74 L78 96 L68 90 M58 66 Q52 86 32 98"/>`;
      break;
    case "de":
    default:
      paths = `<path d="M32 22 L18 38 M34 44 L16 62 M26 52 L26 96"/>
        <path d="M68 16 L68 38 M48 28 L90 28"/>
        <rect x="46" y="38" width="44" height="18" rx="4" fill="none"/><path d="M60 38 L60 56 M74 38 L74 56 M48 64 L88 64"/>
        <path d="M48 76 Q52 94 74 96 Q88 96 86 84 M42 78 L38 88 M66 74 L70 82 M88 74 L94 82"/>`;
      break;
  }

  return `<svg viewBox="0 0 120 120" class="sw-glyph-svg" role="img" aria-label="${esc(charLabel || glyphKey)}古文字象形溯源图">
    <rect x="4" y="4" width="112" height="112" rx="20" fill="#fbf3e2" stroke="#d5b88c" stroke-width="2.5"/>
    <rect x="10" y="10" width="100" height="100" rx="14" fill="none" stroke="#e6d2b0" stroke-width="1.2" stroke-dasharray="4 3"/>
    <g stroke="#7c2d12" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" fill="none">
      ${paths}
    </g>
  </svg>`;
}

// ---------- 课程精讲页配套可视化卡片（供 cn-sw-01 .. cn-sw-08 探索站内嵌调用） ----------
const LESSON_CARD_CHARS = {
  "cn-sw-01": [
    [["日", "rì", "ri", "〇＋・＝太阳实心发光"], ["月", "yuè", "yue", "🌙弯月＋光影纹理"]],
    [["山", "shān", "shan", "⛰️三峰并立·中竖最高"], ["水", "shuǐ", "shui", "〰️中流＋两岸水珠(氵)"]],
    [["火", "huǒ", "huo", "🔥蹿升火苗·先点撇后人"], ["木", "mù", "mu", "🌳上枝下根·撇捺舒展"]],
    [["禾", "hé", "he", "🌾顶垂谷穗(短平撇)＋木"], ["田", "tián", "tian", "🟫外围田界＋十字阡陌"]],
  ],
  "cn-sw-02": [
    [["人", "rén", "ren", "🧍侧立人形·左旁变亻"], ["口", "kǒu", "kou", "👄上宽下微收似微笑"]],
    [["目", "mù", "mu_eye", "👁️横目竖立·内藏双瞳"], ["手", "shǒu", "shou", "✋五指张开·左旁变扌"]],
    [["子", "zǐ", "zi", "👶圆头挥臂襁褓宝宝"], ["女", "nǚ", "nv", "🧎‍♀️交臂端坐优雅身姿"]],
    [["鸟", "niǎo", "niao", "🐦内点为鸟眼(乌少一点)"], ["竹", "zhú", "zhu", "🎋双竹垂叶·左竖右钩"]],
  ],
  "cn-sw-03": [
    [["孩", "hái", "hai", "子(宝宝横变提)＋亥(小儿笑声)"]],
    [["好", "hǎo", "hao", "女＋子＝母子相依最美好"], ["家", "jiā", "jia", "宀(屋顶)＋豕(小猪)＝定居之家"], ["安", "ān", "an", "宀＋女＝屋下安坐平安"]],
    [["本", "běn", "ben", "木＋下短横(指树根根本)"], ["末", "mò", "mo", "上长横(指树梢)＋木"]],
    [["刃", "rèn", "ren_blade", "刀＋左刃一点(指刀锋)"], ["寸", "cùn", "cun", "手腕＋寸口脉搏一点"]],
  ],
  "cn-sw-04": [
    [["明", "míng", "ming", "日＋月＝日月同辉光明"], ["林", "lín", "lin", "双木成林(左木捺变点)"]],
    [["森", "sēn", "sen", "三木叠翠大森林"], ["众", "zhòng", "zhong", "三人同行万众一心"]],
    [["休", "xiū", "xiu", "亻(人)＋木＝靠树乘凉"], ["看", "kàn", "kan", "手(变形遮阳)＋目＝远望"]],
    [["采", "cǎi", "cai", "爫(手爪)＋木＝摘取花果"], ["鸣", "míng", "ming_bird", "口(左上对喙)＋鸟＝啼唱"]],
  ],
  "cn-sw-05": [
    [["青", "qīng", "qing", "生(草萌)＋丹(颜料井)＝青翠"], ["清", "qīng", "qing_water", "氵(形旁水净)＋青(声旁)"]],
    [["晴", "qíng", "qing_sun", "日(出太阳一横)＋青＝天晴"], ["情", "qíng", "qing_heart", "忄(左点右点中竖)＋青＝心情"]],
    [["思", "sī", "si", "田(古为头脑囟)＋心＝思考"], ["想", "xiǎng", "xiang", "相(木+目端详)＋心＝想象"]],
    [["信", "xìn", "xin", "亻＋言＝人言为信说话算数"], ["诚", "chéng", "cheng", "讠＋成＝言行一致真诚"]],
  ],
  "cn-sw-06": [
    [["步", "bù", "bu", "上止＋下反止(两脚印绝无右点！)"], ["走", "zǒu", "zou", "甩臂奔跑之人＋止(古义快跑)"]],
    [["道", "dào", "dao", "首(抬头看方向)＋辶(大路)"], ["远", "yuǎn", "yuan", "元(声)＋辶(先内后外平捺托底)"]],
    [["春", "chūn", "chun", "草屯破土＋暖日＝万物生春"], ["秋", "qiū", "qiu", "禾(捺变点)＋火＝稻熟金秋"]],
    [["鲜", "xiān", "xian", "鱼(底横变提)＋羊＝至味鲜美"], ["暖", "nuǎn", "nuan", "日(太阳)＋爰(两手相援，非爱！)"]],
  ],
  "cn-sw-07": [
    [["学", "xué", "xue", "双手算筹学堂顶＋子＝求学觉悟"], ["习", "xí", "xi", "雏鸟双羽＋朝阳＝反复振翅练飞"]],
    [["知", "zhī", "zhi", "矢(利箭捺变点)＋口＝一语中靶"], ["智", "zhì", "zhi_wise", "知＋日＝澄明融通大智慧"]],
    [["礼", "lǐ", "li", "礻(示旁仅一点！)＋礼器美玉"], ["乐", "lè", "le", "木架绷丝弦奏音乐(yuè)生快乐(lè)"]],
    [["孝", "xiào", "xiao", "耂(白发老人)＋子(晚辈搀扶)"], ["敬", "jìng", "jing", "端冠谨言＋攵(4笔反文执杖自警)"]],
  ],
  "cn-sw-08": [
    [["册", "cè", "ce", "竖排竹简＋中横皮绳编连"], ["笔", "bǐ", "bi", "⺮(竹笔杆)＋毛(兽毫笔尖)"]],
    [["墨", "mò", "mo_ink", "黑(松烟黑炱)＋土(揉压墨锭)"], ["鼎", "dǐng", "ding", "上目(鼎腹)＋下双耳三足重器"]],
    [["国", "guó", "guo", "囗(wéi四方疆界)＋玉(珍爱河山)"], ["和", "hé", "he_peace", "禾(人人有粮)＋口(温言谐和)"]],
    [["勇", "yǒng", "yong", "甬(气势奔涌)＋力(果敢担当)"], ["德", "dé", "de", "彳(正路)＋十四一(目正)＋心(善心)"]],
  ],
};

/** 供 8 站说文解字探索舱精讲页调用的古今对照与米字格视觉台。 */
export function renderShuowenLessonVisual(lesson, cardIndex = 0) {
  const rows = LESSON_CARD_CHARS[lesson.id];
  if (!rows) return "";
  const items = rows[cardIndex] || rows[0];
  const firstChar = items[0][0];
  return `<div class="vis-box sw-lesson-vis" data-sw-lesson-vis>
    <div class="row spread" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
      <span class="vis-tag" style="background:#fbeee4;color:#8a2c17">📜 说文解字 · 古今字源与米字格对照台</span>
      <a class="chip-btn on" href="#/shuowen?char=${encodeURIComponent(firstChar)}">✍️ 去练字板描红「${esc(firstChar)}」 ›</a>
    </div>
    <div class="sw-lesson-cards">
      ${items.map(([ch, py, gk, formula]) => `
        <div class="sw-mini-compare">
          <div class="row" style="justify-content:center;gap:10px">
            <div style="text-align:center">
              <div style="width:68px;height:68px">${renderAncientGlyphSVG(gk, ch)}</div>
              <small class="muted" style="font-size:11.5px">古文字源</small>
            </div>
            <span style="font-weight:900;color:#b45309;font-size:18px">→</span>
            <button type="button" class="sw-mzg-btn" data-say-inline="${esc(ch)}" title="点读 ${esc(ch)}">
              <span class="sw-py-top">${esc(py)}</span>
              <svg viewBox="0 0 76 76" class="sw-mzg-mini">
                <rect x="2" y="2" width="72" height="72" rx="9" fill="#fffdf6" stroke="#c94a38" stroke-width="2.2"/>
                <line x1="2" y1="38" x2="74" y2="38" stroke="#e9a399" stroke-width="1.1" stroke-dasharray="4 3"/>
                <line x1="38" y1="2" x2="38" y2="74" stroke="#e9a399" stroke-width="1.1" stroke-dasharray="4 3"/>
                <line x1="2" y1="2" x2="74" y2="74" stroke="#f2c6bf" stroke-width="0.9" stroke-dasharray="3 3"/>
                <line x1="74" y1="2" x2="2" y2="74" stroke="#f2c6bf" stroke-width="0.9" stroke-dasharray="3 3"/>
                <text x="38" y="54" text-anchor="middle" fill="#1b2a38" font-family="'KaiTi','STKaiti','楷体',serif" font-size="44" font-weight="700">${esc(ch)}</text>
              </svg>
              <small style="font-size:11.5px;color:#8a2c17;font-weight:700">🔊 点读正楷</small>
            </button>
          </div>
          <div class="sw-mini-formula">🧩 ${esc(formula)}</div>
        </div>
      `).join("")}
    </div>
  </div>`;
}

// ---------- 五体字形展示元数据 ----------
const EVO_STEPS = [
  { key: "oracle", era: "① 商代 · 甲骨文", sub: "刀刻龟甲兽骨 · 象形图画", styleCls: "evo-oracle" },
  { key: "bronze", era: "② 周代 · 金文", sub: "铸刻青铜钟鼎 · 浑厚圆润", styleCls: "evo-bronze" },
  { key: "seal", era: "③ 秦代 · 小篆", sub: "书同文统一 · 圆转匀称", styleCls: "evo-seal" },
  { key: "clerical", era: "④ 汉代 · 隶书", sub: "隶变化圆为方 · 蚕头燕尾", styleCls: "evo-clerical" },
  { key: "regular", era: "⑤ 魏晋至今 · 正楷", sub: "横平竖直 · 田字格规范字", styleCls: "evo-regular" },
];

/**
 * 挂载「语文 · 说文解字（7–10岁四阶16期字源演化与练字讲堂）」。
 * @param {HTMLElement} root
 * @param {object} data 来自 /api/shuowen 的分期字库
 * @param {{
 *   embedded?: boolean,
 *   preview?: boolean,
 *   initialIssue?: string,
 *   initialChar?: string,
 *   initialStage?: string,
 *   backHref?: string,
 *   backLabel?: string,
 *   onReward?: (res: object) => void,
 *   onToast?: (msg: string) => void
 * }} opts
 */
export function mountShuowenStudio(
  root,
  data,
  {
    embedded = false,
    preview = false,
    initialIssue = "",
    initialChar = "",
    initialStage = "ALL",
    backHref = "#/sector/literacy?group=%E8%AF%AD%E8%A8%80%E8%A1%A8%E8%BE%BE&sub=%E8%AF%AD%E6%96%87",
    backLabel = "回语文星区",
    onReward = () => {},
    onToast = () => {},
  } = {}
) {
  const isPreview = Boolean(preview);
  const S = loadSave();
  const persist = () => {
    if (isPreview) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* 忽略 */ }
  };

  const STAGES = data.stages || [];
  const ISSUES = data.issues || [];
  if (!ISSUES.length) {
    root.innerHTML = `<div class="panel"><p class="muted">说文解字字库尚未加载。</p></div>`;
    return () => {};
  }

  // 构建全量单字索引
  const charIndexMap = new Map();
  ISSUES.forEach((iss) => {
    iss.chars.forEach((c) => {
      charIndexMap.set(c.char, { issue: iss, charObj: c });
    });
  });

  let activeStage = initialStage && (initialStage === "ALL" || STAGES.some((s) => s.id === initialStage))
    ? initialStage
    : "ALL";
  let curIssue = ISSUES.find((x) => x.id === initialIssue)
    || (initialChar && charIndexMap.get(initialChar)?.issue)
    || ISSUES.find((x) => x.id === S.lastIssueId)
    || ISSUES.find((x) => x.id === "sw-05")
    || ISSUES[0];
  let curCharObj = (initialChar && curIssue.chars.find((c) => c.char === initialChar))
    || curIssue.chars.find((c) => c.char === S.lastChar)
    || curIssue.chars[0];

  let activeEvoKey = "oracle";
  let activeStrokeIdx = -1;
  let traceGuideOn = true;
  let quizOpen = false;
  let quizIdx = 0;
  let quizHits = 0;
  let searchQuery = "";
  let disposed = false;
  let strokeHistory = []; // Array<Array<{x:number,y:number}>>

  const cleanup = () => {
    disposed = true;
    stopSpeak();
  };

  const syncReward = async (mode, energy, label) => {
    if (isPreview) {
      onToast("🧭 指挥舱预览模式：体验操作不会改动孩子的练字印章或星核能量。");
      return;
    }
    try {
      const r = await api("/api/shuowen/reward", { mode, energy, label });
      onReward(r);
      if (r.energy_gained > 0) {
        onToast(`💮 识字练笔有成！获得星核能量 +${r.energy_gained}⚡`);
      }
    } catch { /* 离线或网络抖动忽略 */ }
  };

  const totalChars = ISSUES.reduce((n, iss) => n + iss.chars.length, 0);
  const practicedTotal = () => [...charIndexMap.keys()].filter((ch) => S.practicedChars[ch]).length;
  const issuePracticedCnt = (iss) => iss.chars.filter((c) => S.practicedChars[c.char]).length;

  const selectCharacter = (charStr) => {
    const found = charIndexMap.get(charStr);
    if (!found) return false;
    curIssue = found.issue;
    curCharObj = found.charObj;
    if (activeStage !== "ALL" && activeStage !== curIssue.stage_id) {
      activeStage = "ALL";
    }
    activeEvoKey = "oracle";
    activeStrokeIdx = -1;
    quizOpen = false;
    strokeHistory = [];
    S.lastIssueId = curIssue.id;
    S.lastChar = curCharObj.char;
    persist();
    paint();
    return true;
  };

  const selectIssue = (issueId) => {
    const iss = ISSUES.find((x) => x.id === issueId);
    if (!iss) return;
    curIssue = iss;
    curCharObj = iss.chars[0];
    activeEvoKey = "oracle";
    activeStrokeIdx = -1;
    quizOpen = false;
    strokeHistory = [];
    S.lastIssueId = curIssue.id;
    S.lastChar = curCharObj.char;
    persist();
    paint();
  };

  // ---------- 米字格手写描红 Canvas 渲染与触屏笔迹绑定 ----------
  const bindCalligraphyCanvas = () => {
    const canvas = root.querySelector("[data-sw-canvas]");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const SIZE = 260;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(SIZE * dpr);
    canvas.height = Math.round(SIZE * dpr);

    const redraw = () => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, SIZE, SIZE);

      // 宣纸暖白底与朱砂米字格线
      ctx.fillStyle = "#fffdf7";
      ctx.fillRect(0, 0, SIZE, SIZE);

      ctx.strokeStyle = "#f2cfc9";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(8, 8); ctx.lineTo(SIZE - 8, SIZE - 8);
      ctx.moveTo(SIZE - 8, 8); ctx.lineTo(8, SIZE - 8);
      ctx.stroke();

      ctx.strokeStyle = "#e5988e";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(SIZE / 2, 6); ctx.lineTo(SIZE / 2, SIZE - 6);
      ctx.moveTo(6, SIZE / 2); ctx.lineTo(SIZE - 6, SIZE / 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = "#c94a38";
      ctx.lineWidth = 3;
      ctx.strokeRect(5, 5, SIZE - 10, SIZE - 10);

      // 描红浅朱砂底字
      if (traceGuideOn) {
        ctx.fillStyle = "rgba(201, 74, 56, 0.20)";
        ctx.font = "700 186px 'KaiTi', 'STKaiti', 'KaiTi_GB2312', '楷体', 'DFKai-SB', serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(curCharObj.char, SIZE / 2, SIZE / 2 + 8);
      }

      // 绘制手写浓墨笔迹
      ctx.strokeStyle = "#172536";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const pts of strokeHistory) {
        if (!pts.length) continue;
        if (pts.length === 1) {
          ctx.fillStyle = "#172536";
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        ctx.lineWidth = 10.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const cur = pts[i];
          ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) / 2, (prev.y + cur.y) / 2);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();

      const cntEl = root.querySelector("[data-sw-drawn-cnt]");
      if (cntEl) {
        cntEl.textContent = `已写 ${strokeHistory.length} / 标准 ${curCharObj.stroke_count} 笔`;
      }
    };

    const getPos = (ev) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = SIZE / Math.max(1, rect.width);
      const scaleY = SIZE / Math.max(1, rect.height);
      return {
        x: (ev.clientX - rect.left) * scaleX,
        y: (ev.clientY - rect.top) * scaleY,
      };
    };

    let drawing = false;
    let currentPts = [];

    canvas.addEventListener("pointerdown", (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
      drawing = true;
      currentPts = [getPos(ev)];
      strokeHistory.push(currentPts);
      redraw();
    });

    canvas.addEventListener("pointermove", (ev) => {
      if (!drawing) return;
      ev.preventDefault();
      const pt = getPos(ev);
      const prev = currentPts[currentPts.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 2.2) {
        currentPts.push(pt);
        redraw();
      }
    });

    const endStroke = (ev) => {
      if (!drawing) return;
      drawing = false;
      try { canvas.releasePointerCapture(ev.pointerId); } catch { /* 忽略 */ }
      redraw();
    };
    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointercancel", endStroke);

    const undoBtn = root.querySelector("[data-sw-undo]");
    if (undoBtn) {
      undoBtn.onclick = () => {
        if (strokeHistory.length) {
          strokeHistory.pop();
          redraw();
        }
      };
    }

    const clearBtn = root.querySelector("[data-sw-clear]");
    if (clearBtn) {
      clearBtn.onclick = () => {
        strokeHistory = [];
        redraw();
      };
    }

    redraw();
  };

  // ---------- 主界面渲染 ----------
  const paint = () => {
    if (disposed) return;

    const stageMeta = STAGES.find((s) => s.id === curIssue.stage_id) || STAGES[0];
    const visibleIssues = activeStage === "ALL"
      ? ISSUES
      : ISSUES.filter((iss) => iss.stage_id === activeStage);

    const qTrim = searchQuery.trim().toLowerCase();
    const searchHits = qTrim
      ? [...charIndexMap.values()].filter(({ issue, charObj }) =>
          charObj.char.includes(qTrim)
          || charObj.pinyin.toLowerCase().includes(qTrim)
          || charObj.pinyin.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(qTrim)
          || charObj.radical.toLowerCase().includes(qTrim)
          || charObj.family_chars.includes(qTrim)
          || issue.title.toLowerCase().includes(qTrim)
        ).slice(0, 12)
      : [];

    const curEvoMeta = EVO_STEPS.find((e) => e.key === activeEvoKey) || EVO_STEPS[0];
    const curEvoDesc = curCharObj.evolution?.[activeEvoKey] || "";
    const isCharPracticed = Boolean(S.practicedChars[curCharObj.char]);
    const isIssueQuizDone = Boolean(S.quizPassed[curIssue.id]);

    const readPronounceText = `${curCharObj.char}，拼音 ${curCharObj.pinyin}，${curCharObj.structure}，共${curCharObj.stroke_count}画。组词：${curCharObj.words.join("、")}。${curCharObj.sentence}`;
    const readOriginText = `${curCharObj.char}字是怎么来的呢？${curCharObj.origin_story}`;
    const readStrokesText = `${curCharObj.char}字共${curCharObj.stroke_count}画，笔顺依次是：${curCharObj.strokes.join("、")}。练字秘诀：${curCharObj.write_tips[0]}。`;

    const quickHotChars = [
      ["孩", "👶 孩（怎么组成的）"],
      ["子", "👶 子（宝宝字根）"],
      ["好", "❤️ 好（女+子）"],
      ["家", "🏠 家（屋下有豕）"],
      ["休", "🌳 休（人靠大树）"],
      ["看", "👁️ 看（手搭目望）"],
      ["青", "🌿 青（形声母字）"],
      ["步", "👣 步（防多点错）"],
      ["暖", "☀️ 暖（防写成爱）"],
      ["德", "🌟 德（目正心直）"],
    ];

    const topShellHtml = embedded
      ? `<section class="panel sw-embed-hero">
          <div class="row spread" style="gap:10px;flex-wrap:wrap">
            <div class="row" style="gap:12px">
              <div style="width:62px;flex:none">${xiaoyunSVG({ mood: "cheer" })}</div>
              <div>
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  <span class="story-badge">📜 语文识字与练字专馆 · 许慎《说文解字》儿童分级版</span>
                  <span class="grad-pill">💮 已练熟 ${practicedTotal()} / ${totalChars} 字</span>
                </div>
                <h3 style="margin:5px 0 2px;font-size:20.5px">说文解字 · 7–10岁汉字起源、五体演化与米字格练字讲堂（第 1–16 期）</h3>
                <div class="muted" style="font-size:13.5px">平时陪孩子练字时随点随讲：每个字怎么读、怎么组成的、有什么字源故事、从甲骨文怎么演化而来、田字格笔顺怎么写一目了然！</div>
              </div>
            </div>
            <a class="btn small milk" href="#/shuowen?issue=${encodeURIComponent(curIssue.id)}&char=${encodeURIComponent(curCharObj.char)}">⛶ 全屏打开练字讲堂</a>
          </div>
        </section>`
      : `<section class="panel" style="border-top:5px solid #c94a38">
          <div class="row spread" style="gap:10px;flex-wrap:wrap">
            <div class="row" style="gap:10px">
              <a class="btn small ghost" href="${esc(isPreview ? "#/parent" : backHref)}">‹ ${esc(isPreview ? "回指挥舱" : backLabel)}</a>
              <div>
                <h2 style="margin:0">📜 说文解字 · 7–10岁汉字起源与练字梯度讲堂</h2>
                <div class="muted" style="font-size:13.5px">按年龄与识字难度分 4 大梯度、共 16 期（64 个高频核心母字，辐射 180+ 同源字族）</div>
              </div>
            </div>
            <div class="row" style="gap:8px">
              <span class="grad-pill">💮 已练熟 ${practicedTotal()} / ${totalChars} 字</span>
              <span class="chip">🏅 分期印章 ${Object.keys(S.quizPassed).length} / ${ISSUES.length} 期</span>
            </div>
          </div>
          ${isPreview ? `<div class="preview-bar" style="margin-top:8px">🧭 指挥舱只读预览：可自由体验全部 16 期字源播报、米字格手写描红与拆字小测，不会改写孩子本机印章或能量。</div>` : ""}
        </section>`;

    // 小测面板（当点击“考考本期字源”时展开）
    let quizHtml = "";
    if (quizOpen) {
      const qs = curIssue.quiz || [];
      if (quizIdx >= qs.length) {
        quizHtml = `<section class="panel sw-quiz-panel" style="text-align:center;border:2px solid #d97706">
          <span class="grad-pill" style="font-size:14.5px;padding:4px 14px">💮 本期博古通今印章已点亮！</span>
          <h3 style="margin:8px 0 4px">${esc(curIssue.title)} · 拆字辨源小测圆满通关（答对 ${quizHits} / ${qs.length} 题）</h3>
          <p class="muted" style="margin-bottom:12px">现在拿出田字格写字本，把本期的「${curIssue.chars.map((c) => c.char).join("、")}」工整练写一行，还可以去任务页打卡再领 +20⚡ 能量哦！</p>
          <div class="row" style="justify-content:center;gap:10px">
            <button type="button" class="btn small go" data-sw-close-quiz>‹ 返回单字练字讲台</button>
            ${curIssue.issue_no < ISSUES.length
              ? `<button type="button" class="btn small orange" data-sw-pick-issue="${esc(ISSUES[curIssue.issue_no].id)}">进入下一期（第 ${curIssue.issue_no + 1} 期） →</button>`
              : ""}
          </div>
        </section>`;
      } else {
        const curQ = qs[quizIdx];
        quizHtml = `<section class="panel sw-quiz-panel" style="border:2px solid ${esc(stageMeta.color)}">
          <div class="row spread">
            <span class="story-badge">🎯 ${esc(curIssue.title)} · 字源快问快答（第 ${quizIdx + 1} / ${qs.length} 题）</span>
            <button type="button" class="btn small ghost" data-sw-close-quiz>✕ 收起小测</button>
          </div>
          <p style="font-weight:800;font-size:18px;margin:10px 0;color:#14385c">${esc(curQ.q)}</p>
          <div class="opts">
            ${curQ.options.map((opt, idx) => `<button type="button" class="opt" data-sw-qopt="${idx}">${esc(opt)}</button>`).join("")}
          </div>
          <div data-sw-qfb></div>
        </section>`;
      }
    }

    root.innerHTML = `
      <div class="sw-studio-wrap">
        ${topShellHtml}

        <!-- 1. 快速查字与 7–10 岁四阶梯度导航 -->
        <section class="panel">
          <div class="row spread" style="gap:10px;flex-wrap:wrap">
            <div class="row" style="gap:8px;flex:1;min-width:240px">
              <input type="search" data-sw-search value="${esc(searchQuery)}" maxlength="20" placeholder="🔍 搜汉字 / 拼音 / 偏旁（如输入 孩、步、暖、氵）…" style="flex:1;min-width:190px">
              ${searchQuery ? `<button type="button" class="btn small ghost" data-sw-clear-search>清除</button>` : ""}
            </div>
            <div class="chips-wrap">
              <span class="muted" style="font-size:12.5px;font-weight:700">练字热搜直达：</span>
              ${quickHotChars.map(([chStr, lb]) => `<button type="button" class="chip-btn ${curCharObj.char === chStr ? "on" : ""}" data-sw-jump-char="${esc(chStr)}">${esc(lb)}</button>`).join("")}
            </div>
          </div>

          ${qTrim ? `<div class="sw-search-results" style="margin-top:10px">
            ${searchHits.length
              ? `<div class="chips-wrap">${searchHits.map(({ issue, charObj }) =>
                  `<button type="button" class="chip-btn ${charObj.char === curCharObj.char ? "on" : ""}" data-sw-jump-char="${esc(charObj.char)}">
                    <b>${esc(charObj.char)}</b>（${esc(charObj.pinyin)}）· ${esc(issue.title)}
                  </button>`).join("")}</div>`
              : `<p class="muted" style="margin:4px 0 0;font-size:13.5px">未在 64 个核心母字中直接命中“${esc(searchQuery)}”，可点下方四阶期次浏览同源偏旁家族。</p>`}
          </div>` : ""}

          <div class="chips-wrap" style="margin-top:12px">
            <button type="button" class="chip-btn ${activeStage === "ALL" ? "on" : ""}" data-sw-stage="ALL">📚 全部 16 期（7–10岁全梯度）</button>
            ${STAGES.map((st) => `<button type="button" class="chip-btn ${activeStage === st.id ? "on" : ""}" data-sw-stage="${esc(st.id)}">${esc(st.icon)} ${esc(st.name)}（${esc(st.age_band)}）</button>`).join("")}
          </div>

          <div class="sw-stage-banner" style="--swc:${esc(stageMeta.color)};margin-top:10px">
            <div>
              <b>${esc(stageMeta.icon)} 当前所属梯度：${esc(stageMeta.name)} · ${esc(stageMeta.age_band)}</b>
              <div class="muted" style="font-size:13.5px;margin-top:2px">🎯 <b>识字目标</b>：${esc(stageMeta.goal)}</div>
              <div class="muted" style="font-size:13px;color:#7c2d12;margin-top:2px">✍️ <b>本阶练字总诀</b>：${esc(stageMeta.calligraphy_rule)}</div>
            </div>
          </div>

          <!-- 一期一期书架 -->
          <div class="sw-issue-shelf" style="margin-top:12px">
            ${visibleIssues.map((iss) => {
              const on = iss.id === curIssue.id;
              const pCnt = issuePracticedCnt(iss);
              const qWon = Boolean(S.quizPassed[iss.id]);
              return `<button type="button" class="sw-issue-pill ${on ? "on" : ""} ${pCnt === 4 ? "done" : ""}" data-sw-pick-issue="${esc(iss.id)}">
                <div class="row spread" style="gap:4px;width:100%">
                  <span class="sw-issue-no">第 ${iss.issue_no} 期</span>
                  <span class="sw-issue-meta">${qWon ? "💮" : ""}${pCnt}/4字</span>
                </div>
                <div class="sw-issue-chars">${iss.chars.map((c) => esc(c.char)).join(" · ")}</div>
                <div class="sw-issue-sub">${esc(iss.title.replace(/^第\s*\d+\s*期\s*·\s*/, ""))}</div>
              </button>`;
            }).join("")}
          </div>
        </section>

        ${quizHtml}

        <!-- 2. 本期导学条与 4 字切换卡 -->
        <section class="panel" style="border-top:4px solid ${esc(stageMeta.color)}">
          <div class="row spread" style="gap:10px;flex-wrap:wrap">
            <div>
              <div class="row" style="gap:8px;flex-wrap:wrap">
                <span class="story-badge">${esc(curIssue.age_band)}</span>
                <h3 style="margin:0;font-size:21px">${esc(curIssue.title)}：${esc(curIssue.subtitle)}</h3>
              </div>
              <div class="muted" style="font-size:13.5px;margin-top:4px">🖌️ <b>本期练字焦点</b>：${esc(curIssue.calligraphy_focus)}</div>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <button type="button" class="btn small orange" data-sw-open-quiz>🎯 考考本期4字字源${isIssueQuizDone ? "（已夺印💮）" : ""}</button>
              ${curIssue.lesson_id ? `<a class="btn small milk" href="#/lesson/${esc(curIssue.lesson_id)}?from=${encodeURIComponent("#/shuowen?issue=" + curIssue.id)}">🚀 闯配套探索站 ›</a>` : ""}
            </div>
          </div>

          <!-- 本期 4 个汉字大选项卡 -->
          <div class="sw-char-tabs" style="margin-top:12px">
            ${curIssue.chars.map((c) => {
              const active = c.char === curCharObj.char;
              const done = Boolean(S.practicedChars[c.char]);
              return `<button type="button" class="sw-char-tab ${active ? "on" : ""}" data-sw-pick-char="${esc(c.char)}">
                <span class="sw-tab-py">${esc(c.pinyin)}</span>
                <span class="sw-tab-hanzi">${esc(c.char)}</span>
                <span class="sw-tab-tag">${done ? "💮 已练" : `${c.stroke_count}画·${esc(c.method.slice(0, 2))}`}</span>
              </button>`;
            }).join("")}
          </div>

          <!-- 3. 单字说文解字核心双栏工作台 -->
          <div class="sw-workbench" style="margin-top:14px">
            <!-- 左栏：①怎么读 + ②怎么组成的&学源 + ③怎么演化来的 -->
            <div class="sw-col-left">
              <!-- ① 怎么读：米字格正楷大字 + 档案属性 + 语音点读 + 组词造句 -->
              <div class="sw-card-block">
                <div class="sw-section-label">① 怎么读 · 字音、结构与日常运用</div>
                <div class="sw-read-hero">
                  <div class="sw-big-mzg-wrap">
                    <div class="sw-big-pinyin">${esc(curCharObj.pinyin)}</div>
                    <svg viewBox="0 0 130 130" class="sw-big-mzg" role="img" aria-label="米字格正楷 ${esc(curCharObj.char)}">
                      <rect x="3" y="3" width="124" height="124" rx="14" fill="#fffdf6" stroke="#c94a38" stroke-width="3"/>
                      <line x1="5" y1="5" x2="125" y2="125" stroke="#f2cfc9" stroke-width="1.2" stroke-dasharray="4 4"/>
                      <line x1="125" y1="5" x2="5" y2="125" stroke="#f2cfc9" stroke-width="1.2" stroke-dasharray="4 4"/>
                      <line x1="65" y1="4" x2="65" y2="126" stroke="#e4948a" stroke-width="1.5" stroke-dasharray="5 4"/>
                      <line x1="4" y1="65" x2="126" y2="65" stroke="#e4948a" stroke-width="1.5" stroke-dasharray="5 4"/>
                      <text x="65" y="92" text-anchor="middle" fill="#152331" font-family="'KaiTi','STKaiti','楷体',serif" font-size="84" font-weight="700">${esc(curCharObj.char)}</text>
                    </svg>
                    ${isCharPracticed ? `<span class="sw-seal-stamp">💮 已练熟</span>` : ""}
                  </div>

                  <div style="flex:1;min-width:210px">
                    <div class="chips-wrap" style="margin-bottom:8px">
                      <span class="chip" style="background:#fdece8;color:#992515;border-color:#f4beb5;font-weight:800">造字法：${esc(curCharObj.method)}</span>
                      <span class="chip">部首：${esc(curCharObj.radical)}</span>
                      <span class="chip">结构：${esc(curCharObj.structure)}</span>
                      <span class="chip">共 ${curCharObj.stroke_count} 画</span>
                    </div>
                    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
                      <button type="button" class="btn small go speech-btn" data-sw-say="${esc(readPronounceText)}">🔊 听读音与组词</button>
                      <button type="button" class="btn small orange speech-btn" data-sw-say="${esc(readOriginText)}">📖 听小云说文解字</button>
                    </div>
                    <div class="muted" style="font-size:12.5px;margin-bottom:4px">👇 点词语卡片可单独听晓晓老师示范读词：</div>
                    <div class="chips-wrap" style="margin-bottom:8px">
                      ${curCharObj.words.map((w) => `<button type="button" class="chip-btn" data-sw-say="${esc(w)}">🔊 ${esc(w)}</button>`).join("")}
                    </div>
                    <div class="sw-sentence-bar">💬 <b>例句</b>：${esc(curCharObj.sentence)}</div>
                  </div>
                </div>
              </div>

              <!-- ② 怎么组成的 & 有什么学源 -->
              <div class="sw-card-block" style="margin-top:12px">
                <div class="sw-section-label">② 怎么组成的 & 有什么学源 · 六书构字拆解</div>
                <div class="sw-formula-banner">🧩 构字公式：<b>${esc(curCharObj.formula)}</b></div>
                <div class="sw-comp-grid">
                  ${curCharObj.components.map((cp) => `
                    <div class="sw-comp-card">
                      <div class="row spread" style="gap:6px">
                        <b class="sw-comp-part">${esc(cp.part)}</b>
                        <span class="chip" style="font-size:12px">${esc(cp.role)}</span>
                      </div>
                      <div class="muted" style="font-size:13.5px;margin-top:4px">${esc(cp.meaning)}</div>
                    </div>
                  `).join("")}
                </div>
                <div class="sw-classic-quote">📜 ${esc(curCharObj.classic_quote)}</div>
                <p class="sw-story-p">${esc(curCharObj.origin_story)}</p>
                <div class="sw-family-bar">🌱 <b>同源字族举一反三</b>：${esc(curCharObj.family_chars)}</div>
              </div>

              <!-- ③ 怎么演化来的：原创古文字象形图 + 甲骨→金文→小篆→隶书→楷书五体时间轴 -->
              <div class="sw-card-block" style="margin-top:12px">
                <div class="row spread" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
                  <span class="sw-section-label" style="margin:0">③ 怎么演化来的 · 三千年五体演变画卷（点朝代看变化）</span>
                  <button type="button" class="chip-btn" data-sw-say="${esc(`${curCharObj.char}字的演化过程：商代甲骨文，${curCharObj.evolution.oracle}；周代金文，${curCharObj.evolution.bronze}；秦代小篆，${curCharObj.evolution.seal}；汉代隶书，${curCharObj.evolution.clerical}；一直变到今天我们写的规范楷书。`)}">▷ 听三千年演变</button>
                </div>
                <div class="sw-evo-layout">
                  <div class="sw-ancient-pod">
                    ${renderAncientGlyphSVG(curCharObj.glyph_key, curCharObj.char)}
                    <span>古文字溯源图</span>
                  </div>
                  <div class="sw-evo-track">
                    ${EVO_STEPS.map((st, idx) => `
                      <button type="button" class="sw-evo-node ${activeEvoKey === st.key ? "on" : ""}" data-sw-evo="${esc(st.key)}">
                        <small>阶段 ${idx + 1}</small>
                        <span class="sw-evo-glyph ${st.styleCls}">${idx === 0
                          ? `<span class="sw-evo-mini-svg">${renderAncientGlyphSVG(curCharObj.glyph_key, curCharObj.char)}</span>`
                          : esc(curCharObj.char)}</span>
                        <b>${esc(st.era.replace(/^[①②③④⑤]\s*/, ""))}</b>
                      </button>
                    `).join("")}
                  </div>
                </div>
                <div class="sw-evo-detail">
                  <b>${esc(curEvoMeta.era)}（${esc(curEvoMeta.sub)}）：</b>${esc(curEvoDesc)}
                </div>
              </div>
            </div>

            <!-- 右栏：④ 怎么写（逐笔笔顺拆解 + 纸上练字三要诀 + iPad/触屏米字格描红练字板） -->
            <div class="sw-col-right">
              <div class="sw-card-block">
                <div class="row spread" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
                  <span class="sw-section-label" style="margin:0">④ 怎么写 · 国家规范笔顺与练字三要诀</span>
                  <button type="button" class="chip-btn" data-sw-say="${esc(readStrokesText)}">🔊 播报笔顺与要诀</button>
                </div>

                <div class="muted" style="font-size:12.5px;margin-bottom:6px">👇 共 <b>${curCharObj.stroke_count}</b> 画，点任意一笔可高亮核对先后顺序：</div>
                <div class="sw-strokes-wrap">
                  ${curCharObj.strokes.map((stName, idx) => `
                    <button type="button" class="sw-stroke-pill ${activeStrokeIdx === idx ? "on" : ""}" data-sw-stroke="${idx}">
                      <em>${idx + 1}</em>${esc(stName)}
                    </button>
                  `).join("")}
                </div>

                <div class="sw-tips-box" style="margin-top:10px">
                  <b>🖌️ 陪孩子纸上练字三要诀（占格 · 主笔 · 避错）：</b>
                  <ul class="sw-tips-list">
                    ${curCharObj.write_tips.map((tip) => `<li>${esc(tip)}</li>`).join("")}
                  </ul>
                </div>

                <!-- 触屏米字格手写描红与临写板 -->
                <div class="sw-pad-box" style="margin-top:12px">
                  <div class="row spread" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
                    <span style="font-weight:800;font-size:14.5px;color:#7c2d12">✍️ 米字格手写练习板（手指 / Apple Pencil / 鼠标）</span>
                    <span class="chip" data-sw-drawn-cnt>已写 ${strokeHistory.length} / 标准 ${curCharObj.stroke_count} 笔</span>
                  </div>

                  <div class="sw-canvas-stage">
                    <canvas data-sw-canvas width="260" height="260" class="sw-canvas" aria-label="米字格手写描红板"></canvas>
                  </div>

                  <div class="chips-wrap" style="justify-content:center;margin-top:10px">
                    <button type="button" class="chip-btn ${traceGuideOn ? "on" : ""}" data-sw-toggle-guide>${traceGuideOn ? "🖍️ 描红底字：开" : "📝 空白临写模式"}</button>
                    <button type="button" class="chip-btn" data-sw-undo>↩ 撤回一笔</button>
                    <button type="button" class="chip-btn" data-sw-clear>🗑️ 擦净重写</button>
                  </div>

                  <div style="margin-top:10px;text-align:center">
                    <button type="button" class="btn small go" data-sw-mark-done style="width:100%;justify-content:center">
                      ${isCharPracticed ? `💮 「${esc(curCharObj.char)}」已盖练熟印章（再练一次巩固）` : `💮 写好「${esc(curCharObj.char)}」字啦 · 盖章领星核能量 (+6⚡)`}
                    </button>
                  </div>
                </div>
              </div>

              <!-- 下一字 / 下一期顺滑衔接条 -->
              <div class="row spread" style="margin-top:10px;gap:8px">
                <button type="button" class="btn small milk" data-sw-prev-char>‹ 上一字</button>
                <a class="chip-btn" href="#/offline">🌍 纸上写完去任务页打卡 (+20⚡)</a>
                <button type="button" class="btn small go" data-sw-next-char>下一字 ›</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;

    // ---------- 绑定全部交互事件（零内联属性） ----------
    const searchInp = root.querySelector("[data-sw-search]");
    if (searchInp) {
      searchInp.addEventListener("input", () => {
        searchQuery = searchInp.value;
        const caret = searchInp.selectionStart || searchQuery.length;
        paint();
        const nextInp = root.querySelector("[data-sw-search]");
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(caret, caret); } catch { /* 忽略 */ }
        }
      });
    }
    const clearSearchBtn = root.querySelector("[data-sw-clear-search]");
    if (clearSearchBtn) {
      clearSearchBtn.onclick = () => {
        searchQuery = "";
        paint();
      };
    }

    root.querySelectorAll("[data-sw-jump-char]").forEach((btn) => {
      btn.onclick = () => {
        searchQuery = "";
        selectCharacter(btn.dataset.swJumpChar);
      };
    });

    root.querySelectorAll("[data-sw-stage]").forEach((btn) => {
      btn.onclick = () => {
        activeStage = btn.dataset.swStage;
        const pool = activeStage === "ALL" ? ISSUES : ISSUES.filter((x) => x.stage_id === activeStage);
        if (pool.length && !pool.some((x) => x.id === curIssue.id)) {
          curIssue = pool[0];
          curCharObj = curIssue.chars[0];
          strokeHistory = [];
        }
        paint();
      };
    });

    root.querySelectorAll("[data-sw-pick-issue]").forEach((btn) => {
      btn.onclick = () => selectIssue(btn.dataset.swPickIssue);
    });

    root.querySelectorAll("[data-sw-pick-char]").forEach((btn) => {
      btn.onclick = () => selectCharacter(btn.dataset.swPickChar);
    });

    root.querySelectorAll("[data-sw-say]").forEach((btn) => {
      btn.onclick = () => speak(btn.dataset.swSay);
    });

    root.querySelectorAll("[data-sw-evo]").forEach((btn) => {
      btn.onclick = () => {
        activeEvoKey = btn.dataset.swEvo;
        void playSfx("ok");
        const stepMeta = EVO_STEPS.find((x) => x.key === activeEvoKey);
        const desc = curCharObj.evolution?.[activeEvoKey];
        if (stepMeta && desc) {
          speak(`${stepMeta.era.replace(/^[①②③④⑤]\s*/, "")}：${desc}`);
        }
        paint();
      };
    });

    root.querySelectorAll("[data-sw-stroke]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.swStroke);
        activeStrokeIdx = idx;
        void playSfx("ok");
        speak(`第${idx + 1}笔，${curCharObj.strokes[idx]}`);
        paint();
      };
    });

    const guideBtn = root.querySelector("[data-sw-toggle-guide]");
    if (guideBtn) {
      guideBtn.onclick = () => {
        traceGuideOn = !traceGuideOn;
        paint();
      };
    }

    const markBtn = root.querySelector("[data-sw-mark-done]");
    if (markBtn) {
      markBtn.onclick = () => {
        if (strokeHistory.length === 0) {
          onToast(`✍️ 先在上方米字格里手写描红一遍「${curCharObj.char}」再盖章吧！`);
          return;
        }
        const firstTime = !S.practicedChars[curCharObj.char];
        S.practicedChars[curCharObj.char] = true;
        persist();
        void playSfx("win");
        speak(`写得真端正！恭喜把${curCharObj.char}字练熟盖章啦！`);
        if (firstTime || isPreview) {
          void syncReward("char", 6, `练字盖章·${curCharObj.char}`);
        } else {
          onToast(`💮 「${curCharObj.char}」再次临写巩固完成！`);
        }
        paint();
      };
    }

    // 上一字 / 下一字（跨期无缝翻页）
    const allCharsSeq = ISSUES.flatMap((iss) => iss.chars.map((c) => c.char));
    const curGlobalIdx = allCharsSeq.indexOf(curCharObj.char);
    const prevBtn = root.querySelector("[data-sw-prev-char]");
    const nextBtn = root.querySelector("[data-sw-next-char]");
    if (prevBtn) {
      prevBtn.onclick = () => {
        const nextIdx = (curGlobalIdx - 1 + allCharsSeq.length) % allCharsSeq.length;
        selectCharacter(allCharsSeq[nextIdx]);
      };
    }
    if (nextBtn) {
      nextBtn.onclick = () => {
        const nextIdx = (curGlobalIdx + 1) % allCharsSeq.length;
        selectCharacter(allCharsSeq[nextIdx]);
      };
    }

    // 本期字源小测开关与判题
    const openQuizBtn = root.querySelector("[data-sw-open-quiz]");
    if (openQuizBtn) {
      openQuizBtn.onclick = () => {
        quizOpen = true;
        quizIdx = 0;
        quizHits = 0;
        paint();
        const qp = root.querySelector(".sw-quiz-panel");
        if (qp) qp.scrollIntoView({ behavior: "smooth", block: "nearest" });
      };
    }
    const closeQuizBtn = root.querySelector("[data-sw-close-quiz]");
    if (closeQuizBtn) {
      closeQuizBtn.onclick = () => {
        quizOpen = false;
        paint();
      };
    }

    const qOpts = root.querySelectorAll("[data-sw-qopt]");
    if (qOpts.length) {
      const curQ = (curIssue.quiz || [])[quizIdx];
      let answered = false;
      qOpts.forEach((btn) => {
        btn.onclick = () => {
          if (answered || !curQ) return;
          const pick = Number(btn.dataset.swQopt);
          const fb = root.querySelector("[data-sw-qfb]");
          if (pick === curQ.answer) {
            answered = true;
            quizHits++;
            btn.classList.add("right");
            void playSfx("ok");
            speak(`答对啦！${curQ.explain}`);
            if (fb) {
              fb.innerHTML = `<div class="feedback" style="margin-top:10px">
                <b>👏 字源小博士！</b> ${esc(curQ.explain)}
                <div style="text-align:right;margin-top:8px">
                  <button type="button" class="btn small go" data-sw-qnext>${quizIdx + 1 < curIssue.quiz.length ? "下一题 ›" : "点亮本期金印章 💮"}</button>
                </div>
              </div>`;
              fb.querySelector("[data-sw-qnext]").onclick = () => {
                quizIdx++;
                if (quizIdx >= curIssue.quiz.length) {
                  const firstPass = !S.quizPassed[curIssue.id];
                  S.quizPassed[curIssue.id] = true;
                  persist();
                  void playSfx("win");
                  if (firstPass || isPreview) {
                    void syncReward("quiz", 8, `说文解字·${curIssue.title}`);
                  }
                }
                paint();
              };
            }
          } else {
            btn.classList.add("wrong");
            btn.disabled = true;
            void playSfx("bad");
            if (fb) {
              fb.innerHTML = `<div class="feedback" style="margin-top:10px;background:#fff8ec">💡 再想想这期讲的造字画面和部件偏旁，换个选项试试看！</div>`;
            }
          }
        };
      });
    }

    bindCalligraphyCanvas();
  };

  paint();
  return cleanup;
}
