// 原创机甲 SVG：主角机随等级进化（1–5 级），四台板块机甲各有特征部件。
// 设计只借鉴“小型变形机甲战队”的风格，不使用任何现有作品的角色造型。

const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
};

/**
 * 生成机甲 SVG 字符串。
 * @param {{color?: string, level?: number, variant?: "hero"|"general"|"exp"|"pro"|"quality", cls?: string}} o
 * @returns {string}
 */
export function mechaSVG({ color = "#38e1ff", level = 1, variant = "hero", cls = "" } = {}) {
  const dark = shade(color, -70), light = shade(color, 60), steel = "#c9d6e8", steelD = "#7d8ea8";
  const accent = { general: "#3aa0ff", exp: "#38d97a", pro: "#ff5a4e", quality: "#ffc83d" }[variant] || "#ff9a3c";
  const L = variant === "hero" ? level : 3;
  let back = "", front = "", head = "";

  if (L >= 4 || variant === "quality") {
    const w = variant === "quality"
      ? ["#ff5a4e", "#ffc83d", "#38d97a", "#3aa0ff"].map((c, i) =>
          `<path d="M70 ${78 + i * 8} L${22 - i * 3} ${50 + i * 16} L64 ${96 + i * 6}Z" fill="${c}" opacity=".9"/>
           <path d="M130 ${78 + i * 8} L${178 + i * 3} ${50 + i * 16} L136 ${96 + i * 6}Z" fill="${c}" opacity=".9"/>`).join("")
      : `<path d="M70 80 L18 52 L30 98 L66 104Z" fill="${dark}" stroke="${light}" stroke-width="2"/>
         <path d="M130 80 L182 52 L170 98 L134 104Z" fill="${dark}" stroke="${light}" stroke-width="2"/>
         <path d="M26 64 L60 90 M174 64 L140 90" stroke="${accent}" stroke-width="3"/>`;
    back += w;
  }
  if (L >= 5) back = `<circle cx="100" cy="100" r="92" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="6 8" opacity=".7"/>` + back;

  // 腿
  front += `<path d="M78 128 h18 l-2 44 h-20z" fill="${steelD}"/><path d="M104 128 h18 l4 44 h-20z" fill="${steelD}"/>
    <path d="M70 168 h28 v14 h-32z" fill="${dark}"/><path d="M102 168 h28 l4 14 h-32z" fill="${dark}"/>`;
  if (L >= 3) front += `<rect x="76" y="142" width="18" height="10" fill="${accent}"/><rect x="106" y="142" width="18" height="10" fill="${accent}"/>`;
  // 手臂
  front += `<path d="M52 82 h16 l4 46 h-18z" fill="${steel}"/><path d="M132 82 h16 l-2 46 h-18z" fill="${steel}"/>
    <rect x="50" y="124" width="20" height="14" rx="4" fill="${dark}"/><rect x="130" y="124" width="20" height="14" rx="4" fill="${dark}"/>`;
  // 躯干
  front += `<path d="M70 72 L130 72 L138 100 L124 132 L76 132 L62 100Z" fill="${color}" stroke="${dark}" stroke-width="3"/>
    <path d="M84 132 L100 118 L116 132Z" fill="${dark}"/>`;
  if (L >= 3) front += `<path d="M74 78 L100 104 L126 78 L118 76 L100 94 L82 76Z" fill="${light}"/>`;
  front += `<circle cx="100" cy="102" r="11" fill="#0b1424" stroke="${light}" stroke-width="3"/>
    <circle cx="100" cy="102" r="6" fill="${accent}"><animate attributeName="opacity" values="1;.4;1" dur="2s" repeatCount="indefinite"/></circle>`;
  // 肩甲
  front += `<path d="M46 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>
    <path d="M128 70 h26 l4 18 h-34z" fill="${dark}" stroke="${light}" stroke-width="2"/>`;
  if (L >= 2) front += `<rect x="48" y="56" width="10" height="16" fill="${steelD}"/><rect x="142" y="56" width="10" height="16" fill="${steelD}"/>
    <rect x="46" y="52" width="14" height="6" fill="${accent}"/><rect x="140" y="52" width="14" height="6" fill="${accent}"/>`;
  // 头部
  head += `<path d="M80 36 L120 36 L126 56 L118 70 L82 70 L74 56Z" fill="${steel}" stroke="${dark}" stroke-width="3"/>
    <path d="M82 48 L118 48 L114 60 L86 60Z" fill="#0b1424"/>
    <path d="M86 52 L114 52 L111 57 L89 57Z" fill="${accent === "#ff9a3c" ? "#38e1ff" : accent}"><animate attributeName="opacity" values="1;.6;1" dur="3s" repeatCount="indefinite"/></path>
    <path d="M96 36 L100 22 L104 36Z" fill="${color}"/>`;
  if (L >= 5) head += `<path d="M80 38 L70 18 L90 34Z M120 38 L130 18 L110 34Z" fill="${accent}"/>`;
  // 板块特征
  if (variant === "general") head += `<path d="M118 40 L138 22" stroke="${steel}" stroke-width="3"/><path d="M128 14 a14 14 0 0 1 18 18z" fill="${accent}" stroke="${light}" stroke-width="2"/>`;
  if (variant === "exp") front += `<path d="M30 92 L52 86 L56 122 L36 134 L26 118Z" fill="${accent}" stroke="${light}" stroke-width="3"/><path d="M34 104 L48 100 M34 114 L48 110" stroke="#0b1424" stroke-width="3"/>`;
  if (variant === "pro") head += `<path d="M78 40 L64 20 L74 22 L68 8 L86 30 L76 28Z M122 40 L136 20 L126 22 L132 8 L114 30 L124 28Z" fill="${accent}"/>`;

  return `<svg class="mecha ${cls}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="机甲">
    <ellipse cx="100" cy="186" rx="52" ry="6" fill="#000" opacity=".35"/>${back}${front}${head}</svg>`;
}

/** 战斗中的“错题病毒”敌机。 */
export function virusSVG(hp = 100) {
  const c = hp > 50 ? "#b44dff" : hp > 20 ? "#ff7a1a" : "#ff3b30";
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="错题病毒">
    <g transform="translate(60 60)">
      ${Array.from({ length: 8 }, (_, i) => `<path d="M0 -50 L8 -30 L-8 -30Z" fill="${c}" transform="rotate(${i * 45})"/>`).join("")}
      <circle r="32" fill="#1a0f2e" stroke="${c}" stroke-width="5"/>
      <path d="M-16 -6 L-6 0 L-16 6Z M16 -6 L6 0 L16 6Z" fill="${c}"/>
      <path d="M-12 14 Q0 6 12 14" stroke="${c}" stroke-width="4" fill="none"/>
    </g></svg>`;
}

export const SECTOR_VARIANT = { general: "general", exp: "exp", pro: "pro", quality: "quality" };
