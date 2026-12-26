// 言午的星航基地 · 太空探索原创角色与星际插画 SVG：
// 1. 宇航领航员小云（xiaoyunSVG / xiaoyunStorySceneSVG）：透明全景太空头盔、星航徽章与推进背包，陪伴星区探险；
// 2. 五级成长机甲与五大星区守护机甲（mechaSVG）：保留在母舰机库、星标结算与纪念卡中承载长期收藏与成就；
// 3. 星际挑战靶标（virusSVG）：迷航小陨石造型，无刺眼高频闪烁，保持清晰图形反馈。

const shade = (hex, amt) => {
  const clean = /^#[0-9a-fA-F]{6}$/.test(String(hex || "")) ? hex : "#3898a8";
  const n = parseInt(clean.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
};

/** 顶栏「星航基地」环星与探索飞船徽标（保留 brandCloudSVG 导出名兼容调用）。 */
export function brandCloudSVG() {
  return `<svg viewBox="0 0 172 96" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="sbPlanet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#4de3ff"/>
        <stop offset="55%" stop-color="#2374c7"/>
        <stop offset="100%" stop-color="#372b8a"/>
      </linearGradient>
    </defs>
    <ellipse cx="74" cy="54" rx="58" ry="17" transform="rotate(-15 74 54)" fill="none" stroke="#ffd166" stroke-width="6.5" opacity=".45"/>
    <circle cx="72" cy="52" r="30" fill="url(#sbPlanet)" stroke="#0f2d52" stroke-width="4"/>
    <path d="M45 45Q72 35 99 47" fill="none" stroke="#9bf0ff" stroke-width="4.5" stroke-linecap="round" opacity=".82"/>
    <path d="M48 61Q73 53 96 62" fill="none" stroke="#75b9ff" stroke-width="3.5" stroke-linecap="round" opacity=".68"/>
    <path d="M18 68A58 17 -15 0 0 130 39" fill="none" stroke="#ffd166" stroke-width="6.5" stroke-linecap="round"/>
    <g transform="translate(132 27) rotate(32)">
      <path d="M0 -22C10 -11 12 5 10 17H-10C-12 5 -10 -11 0 -22Z" fill="#ffffff" stroke="#123258" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M-10 7L-18 19H-9Z M10 7L18 19H9Z" fill="#ff7652" stroke="#123258" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="0" cy="-3" r="5.2" fill="#38e1ff" stroke="#123258" stroke-width="2.4"/>
      <path d="M-5 18L0 29L5 18Z" fill="#ffb84d"/>
    </g>
    <circle cx="24" cy="24" r="5.5" fill="#ffd166"/>
  </svg>`;
}

export const brandSpaceSVG = brandCloudSVG;

/**
 * 宇航领航员「小云」原创 SVG（圆润太空服机身 + 透明宇航头盔面罩 + 领航星徽 + 双推进小背包）。
 * @param {{ mood?: "happy"|"curious"|"cheer", scarf?: string, cls?: string }} opts
 */
export function xiaoyunSVG({ mood = "happy", scarf = "#ff7652", cls = "" } = {}) {
  const eyes = mood === "curious"
    ? `<circle cx="-27" cy="-21" r="7.5" fill="#7cf7ff"/><circle cx="27" cy="-21" r="7.5" fill="#7cf7ff"/><circle cx="-24.5" cy="-23.5" r="2.6" fill="#fff"/><circle cx="29.5" cy="-23.5" r="2.6" fill="#fff"/>`
    : `<path d="M-36 -19Q-27 -35 -18 -19M18 -19Q27 -35 36 -19" stroke="#7cf7ff" stroke-width="6.5" fill="none" stroke-linecap="round"/>`;
  const mouth = mood === "cheer"
    ? `<path d="M-11 -9Q0 6 11 -9Z" fill="#ffd280" stroke="#fff" stroke-width="2"/>`
    : `<path d="M-8 -8Q0 1 8 -8" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
  return `<svg class="xiaoyun ${cls}" viewBox="-165 -140 330 288" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="宇航领航员小云">
    <defs>
      <linearGradient id="xySuit" x2=".2" y2="1">
        <stop stop-color="#ffffff"/><stop offset="1" stop-color="#dce8f8"/>
      </linearGradient>
    </defs>
    <g stroke="#173a63" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
      <!-- 双侧推进喷气背包 -->
      <rect x="-106" y="18" width="28" height="62" rx="12" fill="#5b87b8"/>
      <rect x="78" y="18" width="28" height="62" rx="12" fill="#5b87b8"/>
      <path d="M-98 80L-92 98L-86 80Z M86 80L92 98L98 80Z" fill="#ffb84d" stroke="#e07a16" stroke-width="3"/>
      <!-- 宇航靴 -->
      <rect x="-46" y="92" width="37" height="44" rx="17" fill="#2374c7" transform="rotate(11 -27 92)"/>
      <rect x="10" y="92" width="37" height="44" rx="17" fill="#2374c7" transform="rotate(-13 27 92)"/>
      <!-- 宇航手臂 -->
      <path d="M-48 37Q-76 65 -105 55Q-122 42 -120 67Q-95 110 -42 82M45 41Q78 60 95 22Q98 3 115 8Q131 18 116 55Q100 85 43 86" fill="url(#xySuit)"/>
      <!-- 宇航服躯干与金属领圈 -->
      <path d="M-46 31Q-82 120 0 116Q82 120 46 31Z" fill="url(#xySuit)"/>
      <path d="M-58 26Q0 48 58 26L53 50Q0 70 -53 50Z" fill="${scarf}"/>
      <!-- 胸口星航基地核心徽章 -->
      <circle cy="80" r="16" fill="#132e54" stroke="#62c3ff" stroke-width="3.5"/>
      <path d="M0 69L3.5 76.5L11.5 77.5L5.5 83L7 91L0 87L-7 91L-5.5 83L-11.5 77.5L-3.5 76.5Z" fill="#ffd166" stroke="none"/>
      <!-- 顶部星航通讯天线 -->
      <path d="M0 -98V-122"/>
      <circle cy="-125" r="10.5" fill="#ffd166" stroke="#c97912" stroke-width="4"/>
      <!-- 头盔耳舱与内层头部 -->
      <rect x="-102" y="-45" width="204" height="52" rx="18" fill="#2b7fd9"/>
      <rect x="-82" y="-88" width="164" height="128" rx="56" fill="url(#xySuit)"/>
      <rect x="-64" y="-62" width="128" height="84" rx="36" fill="#0d2342"/>
      ${eyes}
      ${mouth}
      <path d="M-46 -5h12M34 -5h12" stroke="#ff9e7b" stroke-width="7"/>
      <!-- 透明全景太空头盔玻璃罩与高光弧线 -->
      <circle cx="0" cy="-24" r="95" fill="rgba(130, 224, 255, 0.08)" stroke="#63cdfc" stroke-width="4.5"/>
      <path d="M-64 -76A82 82 0 0 1 36 -94" fill="none" stroke="#ffffff" stroke-width="5" opacity=".72"/>
    </g>
  </svg>`;
}

/** 首页「星际轨道漫游」主舞台插画（宇航员小云飞越环状行星、星座航线、护航火箭与月球基地）。 */
export function xiaoyunStorySceneSVG() {
  const starPath = `<path d="M44 12Q50 0 56 12L66 30L87 33Q99 36 90 46L75 61L78 83Q80 95 68 89L50 80L30 90Q19 94 21 81L24 61L9 46Q0 36 14 33L35 30Z" fill="#ffd166" stroke="#d4831d" stroke-width="3.5" stroke-linejoin="round"/>`;
  return `<svg viewBox="0 0 620 380" preserveAspectRatio="xMidYMax meet" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <radialGradient id="heroNebula" cx="55%" cy="42%" r="55%">
        <stop offset="0%" stop-color="#4de3ff" stop-opacity=".34"/>
        <stop offset="55%" stop-color="#6c5ce7" stop-opacity=".16"/>
        <stop offset="100%" stop-color="#0b1630" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="ringPlanet" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#5ce6ff"/>
        <stop offset="50%" stop-color="#2979cf"/>
        <stop offset="100%" stop-color="#2a2368"/>
      </linearGradient>
      <linearGradient id="moonSurf" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3b5e94"/>
        <stop offset="100%" stop-color="#1d3561"/>
      </linearGradient>
    </defs>

    <!-- 星云辉光与星座连线 -->
    <circle cx="386" cy="168" r="176" fill="url(#heroNebula)"/>
    <path d="M56 86 L124 62 L188 94 L252 54" fill="none" stroke="#8ad8ff" stroke-width="2" stroke-dasharray="4 6" opacity=".65"/>
    <circle cx="56" cy="86" r="4" fill="#ffd166"/>
    <circle cx="124" cy="62" r="4.5" fill="#fff"/>
    <circle cx="188" cy="94" r="3.8" fill="#8ce7ff"/>
    <circle cx="252" cy="54" r="5" fill="#ffd166"/>

    <!-- 远景环状气态行星 -->
    <g transform="translate(154 156)">
      <ellipse cx="0" cy="4" rx="84" ry="23" transform="rotate(-18)" fill="none" stroke="#ffd166" stroke-width="7" opacity=".42"/>
      <circle r="46" fill="url(#ringPlanet)"/>
      <path d="M-41 -10Q0 -24 41 -8" fill="none" stroke="#9cf2ff" stroke-width="5" opacity=".7"/>
      <path d="M-38 14Q2 4 38 15" fill="none" stroke="#76baff" stroke-width="4" opacity=".55"/>
      <path d="M-81 26A84 23 -18 0 0 81 -18" fill="none" stroke="#ffd166" stroke-width="7" stroke-linecap="round"/>
    </g>

    <!-- 星际巡航虚线轨道 -->
    <path d="M26 248Q280 18 590 182" fill="none" stroke="#9be7ff" stroke-width="3.5" stroke-dasharray="3 13" stroke-linecap="round" opacity=".82"/>

    <!-- 护航探索小火箭 -->
    <g transform="translate(508 82) rotate(36) scale(.86)">
      <path d="M0 -28C13 -14 15 6 13 22H-13C-15 6 -13 -14 0 -28Z" fill="#ffffff" stroke="#163a63" stroke-width="4"/>
      <path d="M-13 9L-23 24H-11Z M13 9L23 24H11Z" fill="#ff7652" stroke="#163a63" stroke-width="3"/>
      <circle cx="0" cy="-4" r="6.5" fill="#38e1ff" stroke="#163a63" stroke-width="3"/>
      <path d="M-6 23L0 39L6 23Z" fill="#ffd166"/>
    </g>

    <!-- 底部星球弧面地平线与星航基地穹顶舱 -->
    <path d="M0 380Q150 278 335 306Q495 330 620 268V380Z" fill="url(#moonSurf)"/>
    <path d="M70 380Q260 314 455 342Q555 352 620 322V380Z" fill="#15284c"/>
    <ellipse cx="142" cy="342" rx="28" ry="9" fill="#132547" opacity=".65"/>
    <ellipse cx="472" cy="354" rx="36" ry="10" fill="#0f1e3a" opacity=".65"/>
    <!-- 星航基地穹顶与雷达 -->
    <g transform="translate(114 298)">
      <path d="M-34 16A34 28 0 0 1 34 16Z" fill="#dcebff" stroke="#173a63" stroke-width="3.5"/>
      <rect x="-42" y="14" width="84" height="11" rx="5.5" fill="#5da9e9" stroke="#173a63" stroke-width="3"/>
      <circle cx="-12" cy="4" r="5" fill="#ffd166"/>
      <circle cx="8" cy="4" r="5" fill="#38e1ff"/>
      <path d="M18 -8L28 -20M22 -22A10 10 0 0 1 34 -12" fill="none" stroke="#ffd166" stroke-width="3" stroke-linecap="round"/>
    </g>

    <!-- 零重力漂浮的宇航领航员小云 -->
    <g transform="translate(392 184) rotate(-8) scale(.8)">
      <g class="gentle-bob" stroke="#173a63" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
        <rect x="-106" y="18" width="28" height="62" rx="12" fill="#5b87b8"/>
        <rect x="78" y="18" width="28" height="62" rx="12" fill="#5b87b8"/>
        <path d="M-98 80L-92 102L-86 80Z M86 80L92 102L98 80Z" fill="#ffd166" stroke="#e07a16" stroke-width="3"/>
        <rect x="-46" y="92" width="37" height="44" rx="17" fill="#2374c7" transform="rotate(11 -27 92)"/>
        <rect x="10" y="92" width="37" height="44" rx="17" fill="#2374c7" transform="rotate(-13 27 92)"/>
        <path d="M-48 37Q-76 65 -105 55Q-122 42 -120 67Q-95 110 -42 82M45 41Q78 60 95 22Q98 3 115 8Q131 18 116 55Q100 85 43 86" fill="#ffffff"/>
        <path d="M-46 31Q-82 120 0 116Q82 120 46 31Z" fill="#eaf2fc"/>
        <path d="M-58 26Q0 48 58 26L53 50Q0 70 -53 50Z" fill="#ff7652"/>
        <circle cy="80" r="16" fill="#132e54" stroke="#62c3ff" stroke-width="3.5"/>
        <path d="M0 69L3.5 76.5L11.5 77.5L5.5 83L7 91L0 87L-7 91L-5.5 83L-11.5 77.5L-3.5 76.5Z" fill="#ffd166" stroke="none"/>
        <path d="M0 -98V-122"/><circle cy="-125" r="10.5" fill="#ffd166" stroke="#c97912" stroke-width="4"/>
        <rect x="-102" y="-45" width="204" height="52" rx="18" fill="#2b7fd9"/>
        <rect x="-82" y="-88" width="164" height="128" rx="56" fill="#ffffff"/>
        <rect x="-64" y="-62" width="128" height="84" rx="36" fill="#0d2342"/>
        <path d="M-36 -19Q-27 -35 -18 -19M18 -19Q27 -35 36 -19" stroke="#7cf7ff" stroke-width="6.5" fill="none"/>
        <path d="M-8 -8Q0 1 8 -8" stroke="#fff" stroke-width="3.2" fill="none"/>
        <path d="M-46 -5h12M34 -5h12" stroke="#ff9e7b" stroke-width="7"/>
        <circle cx="0" cy="-24" r="95" fill="rgba(130, 224, 255, 0.1)" stroke="#7ce8ff" stroke-width="4.5"/>
        <path d="M-64 -76A82 82 0 0 1 36 -94" fill="none" stroke="#ffffff" stroke-width="5" opacity=".76"/>
      </g>
    </g>

    <!-- 点亮的领航星标 -->
    <g transform="translate(514 198) rotate(11) scale(.76)">${starPath}</g>
    <g transform="translate(268 42) scale(.46)">${starPath}</g>
    <g fill="#fff6cc">
      <circle cx="48" cy="196" r="3"/><circle cx="316" cy="96" r="2.5"/><circle cx="578" cy="142" r="3.2"/><circle cx="468" cy="46" r="2.4"/>
    </g>
  </svg>`;
}

export const xiaoyunSpaceSceneSVG = xiaoyunStorySceneSVG;

/**
 * 生成十阶远征成长机甲（LV.1～LV.10）与五大星区原创机甲 SVG（星图号 / 创构号 / 疾风号 / 守护号 / 远航号）。
 * @param {{color?: string, level?: number, variant?: string, cls?: string, blueprint?: boolean}} o
 * @returns {string}
 */
export function mechaSVG({ color = "#38b6d6", level = 1, variant = "hero", cls = "", blueprint = false } = {}) {
  const effColor = blueprint ? "#38c9f5" : color;
  const dark = shade(effColor, -68), light = shade(effColor, 55);
  const steel = blueprint ? "#8ad8ff" : "#d7e2ee";
  const steelD = blueprint ? "#3b88c4" : "#7e92aa";
  const accent = blueprint ? "#7cf7ff" : ({
    literacy: "#2374c7",
    tech: "#6c5ce7",
    hoops: "#e06236",
    social: "#1f8f5a",
    family: "#d48a17",
    general: "#2b7fd9",
    exp: "#259b63",
    pro: "#e05a47",
    quality: "#e09b1b",
  }[variant] || "#f08a38");
  const L = variant === "hero" ? Math.max(1, Math.min(10, Number(level) || 1)) : 3;
  let back = "", front = "", head = "", drones = "";

  // LV.7+ 天王极光流翼披风
  if (L >= 7 && variant === "hero") {
    back += `<path d="M74 84 Q28 118 22 172 Q54 156 76 128 Z" fill="#5ef2c8" opacity=".46"/>
      <path d="M126 84 Q172 118 178 172 Q146 156 124 128 Z" fill="#8c7bff" opacity=".46"/>`;
  }

  // LV.10 银河母舰六翼星冕光轮
  if (L >= 10 && variant === "hero") {
    back += `<g opacity=".88">
      <path d="M68 74 L6 26 L26 62 L64 84 Z" fill="#ffd166" stroke="#fff" stroke-width="1.5"/>
      <path d="M132 74 L194 26 L174 62 L136 84 Z" fill="#ffd166" stroke="#fff" stroke-width="1.5"/>
      <path d="M66 106 L8 124 L36 138 L68 116 Z" fill="#4de3ff" stroke="#fff" stroke-width="1.4"/>
      <path d="M134 106 L192 124 L164 138 L132 116 Z" fill="#4de3ff" stroke="#fff" stroke-width="1.4"/>
    </g>`;
  }

  // LV.4+ 等离子飞翼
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

  // LV.5+ 行星引力光环 & LV.9+ 双层曲率折跃星门环
  if (L >= 5 && variant === "hero") {
    back = `<circle cx="100" cy="100" r="88" fill="none" stroke="${accent}" stroke-width="2.2" stroke-dasharray="6 8" opacity=".68"/>` + back;
  }
  if (L >= 9 && variant === "hero") {
    back = `<circle cx="100" cy="100" r="96" fill="none" stroke="#ffd166" stroke-width="2.6" opacity=".75"/>
      <circle cx="100" cy="4" r="4.5" fill="#ffd166"/><circle cx="196" cy="100" r="4" fill="#4de3ff"/>
      <circle cx="4" cy="100" r="4" fill="#4de3ff"/>` + back;
  }

  front += `<path d="M78 128 h18 l-2 44 h-20z" fill="${steelD}"/><path d="M104 128 h18 l4 44 h-20z" fill="${steelD}"/>
    <path d="M70 168 h28 v14 h-32z" fill="${dark}"/><path d="M102 168 h28 l4 14 h-32z" fill="${dark}"/>`;
  if (L >= 3) front += `<rect x="76" y="142" width="18" height="10" fill="${accent}"/><rect x="106" y="142" width="18" height="10" fill="${accent}"/>`;
  front += `<path d="M52 82 h16 l4 46 h-18z" fill="${steel}"/><path d="M132 82 h16 l-2 46 h-18z" fill="${steel}"/>
    <rect x="50" y="124" width="20" height="14" rx="4" fill="${dark}"/><rect x="130" y="124" width="20" height="14" rx="4" fill="${dark}"/>`;
  front += `<path d="M70 72 L130 72 L138 100 L124 132 L76 132 L62 100Z" fill="${effColor}" stroke="${dark}" stroke-width="3"/>
    <path d="M84 132 L100 118 L116 132Z" fill="${dark}"/>`;
  if (L >= 3) front += `<path d="M74 78 L100 104 L126 78 L118 76 L100 94 L82 76Z" fill="${light}"/>`;
  front += `<circle cx="100" cy="102" r="11.5" fill="#102a45" stroke="${light}" stroke-width="3"/>
    <circle cx="100" cy="102" r="6.2" fill="${L >= 8 ? "#4de3ff" : accent}"/>`;
  // LV.8+ 海王深空三叉星芒聚变纹与肩部金翼
  if (L >= 8 && variant === "hero") {
    front += `<path d="M100 88 V116 M88 102 H112" stroke="#ffffff" stroke-width="2.2" opacity=".9"/>
      <path d="M40 70 L52 56 L58 70 Z M160 70 L148 56 L142 70 Z" fill="#ffd166" stroke="${dark}" stroke-width="1.6"/>`;
  }
  front += `<path d="M46 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>
    <path d="M128 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>`;
  if (L >= 2) front += `<rect x="48" y="56" width="10" height="16" fill="${steelD}"/><rect x="142" y="56" width="10" height="16" fill="${steelD}"/>
    <rect x="46" y="52" width="14" height="6" fill="${accent}"/><rect x="140" y="52" width="14" height="6" fill="${accent}"/>`;
  head += `<path d="M80 36 L120 36 L126 56 L118 70 L82 70 L74 56Z" fill="${steel}" stroke="${dark}" stroke-width="3"/>
    <path d="M82 48 L118 48 L114 60 L86 60Z" fill="#102a45"/>
    <path d="M86 52 L114 52 L111 57 L89 57Z" fill="#7cf7ff"/>
    <path d="M96 36 L100 22 L104 36Z" fill="${effColor}"/>`;
  if (L >= 5) head += `<path d="M80 38 L70 18 L90 34Z M120 38 L130 18 L110 34Z" fill="${accent}"/>`;
  if (L >= 10 && variant === "hero") {
    head += `<path d="M100 6 L103.5 14 L112 15 L105.5 20.5 L107.5 29 L100 24.5 L92.5 29 L94.5 20.5 L88 15 L96.5 14 Z" fill="#ffd166" stroke="#b86e0b" stroke-width="1.6"/>`;
  }
  if (variant === "general" || variant === "literacy") {
    head += `<path d="M118 40 L138 22" stroke="${steel}" stroke-width="3"/><path d="M128 14 a14 14 0 0 1 18 18z" fill="${accent}" stroke="${light}" stroke-width="2"/>`;
  }
  if (variant === "tech") {
    head += `<circle cx="72" cy="28" r="6" fill="${accent}" stroke="${light}" stroke-width="2"/><circle cx="128" cy="28" r="6" fill="${accent}" stroke="${light}" stroke-width="2"/><path d="M78 36 L72 30 M122 36 L128 30" stroke="${steel}" stroke-width="2.5"/>`;
  }
  if (variant === "exp" || variant === "social") {
    front += `<path d="M30 92 L52 86 L56 122 L36 134 L26 118Z" fill="${accent}" stroke="${light}" stroke-width="3"/><path d="M34 104 L48 100 M34 114 L48 110" stroke="#102a45" stroke-width="3"/>`;
  }
  if (variant === "pro" || variant === "hoops") {
    head += `<path d="M78 40 L64 20 L74 22 L68 8 L86 30 L76 28Z M122 40 L136 20 L126 22 L132 8 L114 30 L124 28Z" fill="${accent}"/>`;
  }
  if (variant === "family") {
    head += `<circle cx="100" cy="20" r="7" fill="#ffd166" stroke="${dark}" stroke-width="2"/>`;
  }

  // LV.6+ 土星泰坦冰晶双浮游护盾无人机
  if (L >= 6 && variant === "hero") {
    drones = `<g class="gentle-bob">
      <polygon points="20,96 29,80 38,96 29,112" fill="#7cf7ff" stroke="#17528c" stroke-width="2.2"/>
      <circle cx="29" cy="96" r="3" fill="#ffffff"/>
      <polygon points="162,96 171,80 180,96 171,112" fill="#7cf7ff" stroke="#17528c" stroke-width="2.2"/>
      <circle cx="171" cy="96" r="3" fill="#ffffff"/>
    </g>`;
  }

  const bpClass = blueprint ? " is-blueprint" : "";
  return `<svg class="mecha ${cls}${bpClass}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="星航成长机甲 LV.${L}">
    <ellipse cx="100" cy="186" rx="54" ry="6.5" fill="#102a45" opacity=".18"/>${back}${front}${head}${drones}</svg>`;
}

/** 星际闯关中的“迷航小陨石”靶标 SVG（太空晶石配色）。 */
export function virusSVG(hp = 100) {
  const c = hp > 50 ? "#5b7cfa" : hp > 20 ? "#f08c3a" : "#e0564b";
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="星际陨石靶标">
    <g transform="translate(60 60)">
      <ellipse rx="48" ry="16" transform="rotate(-20)" fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="5 5" opacity=".65"/>
      ${Array.from({ length: 8 }, (_, i) => `<circle cx="0" cy="-41" r="6.5" fill="${c}" opacity=".78" transform="rotate(${i * 45})"/>`).join("")}
      <circle r="33" fill="${c}"/>
      <circle cx="-16" cy="-16" r="5" fill="#16294a" opacity=".22"/>
      <circle cx="18" cy="14" r="4" fill="#16294a" opacity=".22"/>
      <circle cx="-11" cy="-5" r="6.5" fill="#fff"/><circle cx="11" cy="-5" r="6.5" fill="#fff"/>
      <circle cx="-10" cy="-5" r="3.2" fill="#102a45"/><circle cx="12" cy="-5" r="3.2" fill="#102a45"/>
      <path d="M-11 13 Q0 ${hp > 50 ? 20 : 6} 11 13" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>
    </g></svg>`;
}
