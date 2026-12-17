// 原创角色 SVG：
// 1. 小云（xiaoyunSVG / xiaoyunStorySceneSVG）：第二版绘本陪伴伙伴，温和笑眼与暖橙小围巾，负责首页与课堂陪学；
// 2. 五级成长机甲与四台星球基地机甲（mechaSVG）：保留在机库、勋章结算与分享卡中承载长期收藏与成就；
// 3. 挑战靶标（virusSVG）：去除刺眼高频闪烁，保持清晰图形反馈。

const shade = (hex, amt) => {
  const clean = /^#[0-9a-fA-F]{6}$/.test(String(hex || "")) ? hex : "#3898a8";
  const n = parseInt(clean.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
};

/** 顶栏品牌云朵与小金星徽标。 */
export function brandCloudSVG() {
  return `<svg viewBox="-8 -4 175 85" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M4 60Q0 34 29 34C39 -2 86 -2 99 30Q123 20 136 44Q164 43 158 60Z" fill="#fffef4" stroke="#15665e" stroke-width="6.5" stroke-linejoin="round"/>
    <g transform="translate(62,18) scale(.54)">
      <path d="M44 12Q50 0 56 12L66 30L87 33Q99 36 90 46L75 61L78 83Q80 95 68 89L50 80L30 90Q19 94 21 81L24 61L9 46Q0 36 14 33L35 30Z" fill="#ffca57" stroke="#c97428" stroke-width="4" stroke-linejoin="round"/>
    </g>
  </svg>`;
}

/**
 * 学习陪伴伙伴「小云」原创 SVG（圆润暖白机身 + 笑眼腮红 + 暖珊瑚小围巾）。
 * @param {{ mood?: "happy"|"curious"|"cheer", scarf?: string, cls?: string }} opts
 */
export function xiaoyunSVG({ mood = "happy", scarf = "#f17650", cls = "" } = {}) {
  const eyes = mood === "curious"
    ? `<circle cx="-27" cy="-21" r="7" fill="#aff9e7"/><circle cx="27" cy="-21" r="7" fill="#aff9e7"/><circle cx="-25" cy="-23" r="2.5" fill="#fff"/><circle cx="29" cy="-23" r="2.5" fill="#fff"/>`
    : `<path d="M-36 -19Q-27 -35 -18 -19M18 -19Q27 -35 36 -19" stroke="#aff9e7" stroke-width="6.5" fill="none" stroke-linecap="round"/>`;
  const mouth = mood === "cheer"
    ? `<path d="M-11 -9Q0 5 11 -9Z" fill="#ffd280" stroke="#fff" stroke-width="2"/>`
    : `<path d="M-8 -8Q0 1 8 -8" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
  return `<svg class="xiaoyun ${cls}" viewBox="-175 -130 315 275" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="学习伙伴小云">
    <defs>
      <linearGradient id="xyShell" x2=".2" y2="1">
        <stop stop-color="#fffef6"/><stop offset="1" stop-color="#e7e3cb"/>
      </linearGradient>
    </defs>
    <g stroke="#225059" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
      <path d="M-19 47Q-90 106 -160 66L-139 48L-149 22Q-92 68 -25 28" fill="${scarf}"/>
      <path d="M-114 50L-124 76M-98 56L-108 81" stroke="#ffc278"/>
      <rect x="-46" y="90" width="37" height="44" rx="17" fill="#368c91" transform="rotate(13 -27 90)"/>
      <rect x="10" y="91" width="37" height="44" rx="17" fill="#368c91" transform="rotate(-15 27 90)"/>
      <path d="M-48 37Q-70 67 -100 57Q-118 42 -117 68Q-93 114 -40 84M45 41Q77 63 92 24Q93 5 110 8Q127 17 114 55Q99 86 41 87" fill="url(#xyShell)"/>
      <path d="M-43 33Q-80 120 0 114Q78 120 43 33Z" fill="url(#xyShell)"/>
      <path d="M-54 27Q-10 47 56 27L52 53Q0 72 -54 51Z" fill="${scarf}"/>
      <circle cy="84" r="11.5" fill="#ffbf54"/>
      <path d="M-2 -78V-110"/>
      <circle cy="-112" r="11" fill="#f69949"/>
      <rect x="-97" y="-47" width="194" height="57" rx="20" fill="#489499"/>
      <rect x="-82" y="-88" width="164" height="130" rx="55" fill="url(#xyShell)"/>
      <rect x="-63" y="-62" width="126" height="84" rx="36" fill="#174653"/>
      ${eyes}
      ${mouth}
      <path d="M-46 -5h12M34 -5h12" stroke="#ff9e7b" stroke-width="7"/>
    </g>
  </svg>`;
}

/** 首页暖色绘本故事插画场景（小云乘风数星星）。 */
export function xiaoyunStorySceneSVG() {
  const starPath = `<path d="M44 12Q50 0 56 12L66 30L87 33Q99 36 90 46L75 61L78 83Q80 95 68 89L50 80L30 90Q19 94 21 81L24 61L9 46Q0 36 14 33L35 30Z" fill="#ffd166" stroke="#ce782d" stroke-width="3.5" stroke-linejoin="round"/>`;
  const cloudPath = `<path d="M0 55Q-4 31 25 31C35 -6 82 -6 95 27Q119 17 132 41Q164 40 158 55Q80 60 0 55" fill="#fffef4"/>`;
  return `<svg viewBox="0 0 620 380" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="392" cy="170" r="152" fill="#ffefb6" opacity=".68"/>
    <circle cx="392" cy="170" r="134" fill="#fff2ba"/>
    <g transform="translate(46 78) scale(.88)" opacity=".78">${cloudPath}</g>
    <g transform="translate(462 48) scale(.78)">${cloudPath}</g>
    <path d="M36 218Q290 -24 575 198" fill="none" stroke="#fffcdb" stroke-width="4" stroke-dasharray="2 13" stroke-linecap="round"/>
    <path d="M0 380Q95 252 240 310Q365 355 520 258Q600 215 640 245V380Z" fill="#78bba2"/>
    <path d="M74 380Q195 266 360 336Q515 294 640 312V380Z" fill="#388c7c"/>
    <path d="M128 380Q310 320 438 350T640 320V382Z" fill="#246c65"/>
    <g transform="translate(375 176) rotate(-7) scale(.82)">
      <g class="gentle-bob" stroke="#225059" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-19 47Q-90 106 -160 66L-139 48L-149 22Q-92 68 -25 28" fill="#f17650"/>
        <path d="M-114 50L-124 76M-98 56L-108 81" stroke="#ffc278"/>
        <rect x="-46" y="90" width="37" height="44" rx="17" fill="#368c91" transform="rotate(13 -27 90)"/>
        <rect x="10" y="91" width="37" height="44" rx="17" fill="#368c91" transform="rotate(-15 27 90)"/>
        <path d="M-48 37Q-70 67 -100 57Q-118 42 -117 68Q-93 114 -40 84M45 41Q77 63 92 24Q93 5 110 8Q127 17 114 55Q99 86 41 87" fill="#fffef5"/>
        <path d="M-43 33Q-80 120 0 114Q78 120 43 33Z" fill="#f5f1dc"/>
        <path d="M-54 27Q-10 47 56 27L52 53Q0 72 -54 51Z" fill="#f17650"/>
        <circle cy="84" r="11.5" fill="#ffbf54"/>
        <path d="M-2 -78V-110"/><circle cy="-112" r="11" fill="#f69949"/>
        <rect x="-97" y="-47" width="194" height="57" rx="20" fill="#489499"/>
        <rect x="-82" y="-88" width="164" height="130" rx="55" fill="#fffef5"/>
        <rect x="-63" y="-62" width="126" height="84" rx="36" fill="#174653"/>
        <path d="M-36 -19Q-27 -35 -18 -19M18 -19Q27 -35 36 -19" stroke="#aff9e7" stroke-width="6.5" fill="none"/>
        <path d="M-8 -8Q0 1 8 -8" stroke="#fff" stroke-width="3.2" fill="none"/>
        <path d="M-46 -5h12M34 -5h12" stroke="#ff9e7b" stroke-width="7"/>
      </g>
    </g>
    <g transform="translate(185 244) scale(2.1)">${cloudPath}</g>
    <g transform="translate(110 292) scale(1.42)">${cloudPath}</g>
    <g transform="translate(454 288) scale(1.24)">${cloudPath}</g>
    <g transform="translate(476 74) rotate(13) scale(.86)">${starPath}</g>
    <g transform="translate(172 110) scale(.52)">${starPath}</g>
    <g transform="translate(278 28) scale(.36)">${starPath}</g>
    <g fill="#ffd075"><circle cx="76" cy="316" r="6.5"/><circle cx="110" cy="332" r="5.5"/><circle cx="576" cy="278" r="6.5"/></g>
  </svg>`;
}

/**
 * 生成五级成长机甲与五大探索模块原创机甲 SVG（星图号 / 创构号 / 疾风号 / 守护号 / 远航号）。
 * @param {{color?: string, level?: number, variant?: string, cls?: string}} o
 * @returns {string}
 */
export function mechaSVG({ color = "#38b6d6", level = 1, variant = "hero", cls = "" } = {}) {
  const dark = shade(color, -68), light = shade(color, 55), steel = "#d7e2ee", steelD = "#7e92aa";
  const accent = {
    literacy: "#2374c7",
    tech: "#6c5ce7",
    hoops: "#e06236",
    social: "#1f8f5a",
    family: "#d48a17",
    general: "#2b7fd9",
    exp: "#259b63",
    pro: "#e05a47",
    quality: "#e09b1b",
  }[variant] || "#f08a38";
  const L = variant === "hero" ? level : 3;
  let back = "", front = "", head = "";

  if (L >= 4 || variant === "quality" || variant === "hoops" || variant === "family") {
    const w = variant === "quality"
      ? ["#e05a47", "#f2b830", "#259b63", "#2b7fd9"].map((c, i) =>
          `<path d="M70 ${78 + i * 8} L${22 - i * 3} ${50 + i * 16} L64 ${96 + i * 6}Z" fill="${c}" opacity=".9"/>
           <path d="M130 ${78 + i * 8} L${178 + i * 3} ${50 + i * 16} L136 ${96 + i * 6}Z" fill="${c}" opacity=".9"/>`).join("")
      : `<path d="M70 80 L18 52 L30 98 L66 104Z" fill="${dark}" stroke="${light}" stroke-width="2"/>
         <path d="M130 80 L182 52 L170 98 L134 104Z" fill="${dark}" stroke="${light}" stroke-width="2"/>
         <path d="M26 64 L60 90 M174 64 L140 90" stroke="${accent}" stroke-width="3"/>`;
    back += w;
  }
  if (L >= 5) back = `<circle cx="100" cy="100" r="92" fill="none" stroke="${accent}" stroke-width="2.2" stroke-dasharray="6 8" opacity=".65"/>` + back;

  front += `<path d="M78 128 h18 l-2 44 h-20z" fill="${steelD}"/><path d="M104 128 h18 l4 44 h-20z" fill="${steelD}"/>
    <path d="M70 168 h28 v14 h-32z" fill="${dark}"/><path d="M102 168 h28 l4 14 h-32z" fill="${dark}"/>`;
  if (L >= 3) front += `<rect x="76" y="142" width="18" height="10" fill="${accent}"/><rect x="106" y="142" width="18" height="10" fill="${accent}"/>`;
  front += `<path d="M52 82 h16 l4 46 h-18z" fill="${steel}"/><path d="M132 82 h16 l-2 46 h-18z" fill="${steel}"/>
    <rect x="50" y="124" width="20" height="14" rx="4" fill="${dark}"/><rect x="130" y="124" width="20" height="14" rx="4" fill="${dark}"/>`;
  front += `<path d="M70 72 L130 72 L138 100 L124 132 L76 132 L62 100Z" fill="${color}" stroke="${dark}" stroke-width="3"/>
    <path d="M84 132 L100 118 L116 132Z" fill="${dark}"/>`;
  if (L >= 3) front += `<path d="M74 78 L100 104 L126 78 L118 76 L100 94 L82 76Z" fill="${light}"/>`;
  front += `<circle cx="100" cy="102" r="11" fill="#173e45" stroke="${light}" stroke-width="3"/>
    <circle cx="100" cy="102" r="6" fill="${accent}"/>`;
  front += `<path d="M46 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>
    <path d="M128 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>`;
  if (L >= 2) front += `<rect x="48" y="56" width="10" height="16" fill="${steelD}"/><rect x="142" y="56" width="10" height="16" fill="${steelD}"/>
    <rect x="46" y="52" width="14" height="6" fill="${accent}"/><rect x="140" y="52" width="14" height="6" fill="${accent}"/>`;
  head += `<path d="M80 36 L120 36 L126 56 L118 70 L82 70 L74 56Z" fill="${steel}" stroke="${dark}" stroke-width="3"/>
    <path d="M82 48 L118 48 L114 60 L86 60Z" fill="#173e45"/>
    <path d="M86 52 L114 52 L111 57 L89 57Z" fill="#aff9e7"/>
    <path d="M96 36 L100 22 L104 36Z" fill="${color}"/>`;
  if (L >= 5) head += `<path d="M80 38 L70 18 L90 34Z M120 38 L130 18 L110 34Z" fill="${accent}"/>`;
  if (variant === "general" || variant === "literacy") {
    head += `<path d="M118 40 L138 22" stroke="${steel}" stroke-width="3"/><path d="M128 14 a14 14 0 0 1 18 18z" fill="${accent}" stroke="${light}" stroke-width="2"/>`;
  }
  if (variant === "tech") {
    head += `<circle cx="72" cy="28" r="6" fill="${accent}" stroke="${light}" stroke-width="2"/><circle cx="128" cy="28" r="6" fill="${accent}" stroke="${light}" stroke-width="2"/><path d="M78 36 L72 30 M122 36 L128 30" stroke="${steel}" stroke-width="2.5"/>`;
  }
  if (variant === "exp" || variant === "social") {
    front += `<path d="M30 92 L52 86 L56 122 L36 134 L26 118Z" fill="${accent}" stroke="${light}" stroke-width="3"/><path d="M34 104 L48 100 M34 114 L48 110" stroke="#173e45" stroke-width="3"/>`;
  }
  if (variant === "pro" || variant === "hoops") {
    head += `<path d="M78 40 L64 20 L74 22 L68 8 L86 30 L76 28Z M122 40 L136 20 L126 22 L132 8 L114 30 L124 28Z" fill="${accent}"/>`;
  }
  if (variant === "family") {
    head += `<circle cx="100" cy="20" r="7" fill="#ffd166" stroke="${dark}" stroke-width="2"/>`;
  }

  return `<svg class="mecha ${cls}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="成长机甲">
    <ellipse cx="100" cy="186" rx="52" ry="6" fill="#193f48" opacity=".16"/>${back}${front}${head}</svg>`;
}

/** 闯关挑战中的“迷糊小怪”靶标 SVG（温和绘本配色）。 */
export function virusSVG(hp = 100) {
  const c = hp > 50 ? "#6a7fdb" : hp > 20 ? "#e68a3e" : "#d95b4f";
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="挑战小怪">
    <g transform="translate(60 60)">
      ${Array.from({ length: 8 }, (_, i) => `<circle cx="0" cy="-42" r="7" fill="${c}" opacity=".75" transform="rotate(${i * 45})"/>`).join("")}
      <circle r="33" fill="#fffaf0" stroke="${c}" stroke-width="5"/>
      <circle cx="-11" cy="-5" r="4.5" fill="${c}"/><circle cx="11" cy="-5" r="4.5" fill="${c}"/>
      <path d="M-10 13 Q0 7 10 13" stroke="${c}" stroke-width="4" fill="none" stroke-linecap="round"/>
    </g></svg>`;
}

export const SECTOR_VARIANT = {
  literacy: "literacy",
  tech: "tech",
  hoops: "hoops",
  social: "social",
  family: "family",
  general: "literacy",
  exp: "social",
  pro: "literacy",
  quality: "literacy",
};
