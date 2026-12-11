// 互动游戏模板：同一套模板 + 不同题目数据 = 无限关卡。
// 每个模板签名：run(el, data, done)，返回清理函数 cleanup()，结束时调用 done(results)；
// results 每项 {qkey, correct}，qkey 为 p<i>（练习题）、b<i>（战斗题）或 "practice"（整体判定的游戏）。

import { speak, stopSpeak, prefetchSpeech } from "./speech.js?v=20261211g";
import { mechaSVG, virusSVG } from "./mecha.js?v=20261211g";
import { playSfx } from "./sfx.js?v=20261211g";
import { renderQuestionVisual } from "./visuals.js?v=20261211g";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const PRAISE = ["命中！", "漂亮！", "能量 +1！", "太棒了！", "完美一击！"];

/** 统一管理游戏内的定时器和离页清理，防止退出课程后旧回调误触发。 */
function makeTimerPool() {
  let disposed = false;
  const timers = new Set();
  const intervals = new Set();
  return {
    isDisposed: () => disposed,
    after(fn, ms) {
      const id = setTimeout(() => {
        timers.delete(id);
        if (!disposed) fn();
      }, ms);
      timers.add(id);
      return id;
    },
    every(fn, ms) {
      const id = setInterval(() => {
        if (!disposed) fn();
      }, ms);
      intervals.add(id);
      return id;
    },
    dispose() {
      disposed = true;
      timers.forEach((id) => clearTimeout(id));
      intervals.forEach((id) => clearInterval(id));
      timers.clear();
      intervals.clear();
      stopSpeak();
    },
  };
}

/** 打乱选项顺序，同时返回新的正确答案下标。 */
function shuffledOptions(q) {
  const order = shuffle(q.options.map((_, i) => i));
  return { options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

/** 选择题（choice）与听音选择（listen）；单题含 say 字段时自动启用听音朗读（兼容复习舱）。 */
function runChoice(el, data, done, { listen = false, prefix = "p" } = {}) {
  const pool = makeTimerPool();
  const qs = data.questions;
  const meta = data.meta || [];
  const results = [];
  let i = 0;
  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) { pool.dispose(); done(results); return; }
    const q = qs[i];
    const m = meta[i];
    const shouldListen = listen || Boolean(q.say);
    const { options, answer } = shuffledOptions(q);
    if (shouldListen) {
      prefetchSpeech([q.say, qs[i + 1]?.say].filter(Boolean));
    }
    el.innerHTML = `
      <div class="row spread">
        <span class="chip">第 ${i + 1} / ${qs.length} 题${m ? ` · ${esc(m.lesson_title)} · 第 ${m.stage + 1}/5 轮` : ""}</span>
        ${shouldListen ? `<button class="speak" data-say title="再听一遍" aria-label="再听一遍">🔊</button>` : ""}
      </div>
      ${shouldListen ? `<div class="q">👂 ${esc(q.q)}</div>` : `<div class="q">${esc(q.q)}</div>`}
      ${renderQuestionVisual(q.q)}
      <div class="opts">${options.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div>
      <div class="fb"></div>`;
    if (shouldListen && q.say) {
      pool.after(() => speak(q.say), 300);
      el.querySelector("[data-say]").onclick = () => speak(q.say);
    }
    let answered = false;
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (answered || pool.isDisposed()) return;
      answered = true;
      const k = +b.dataset.k, ok = k === answer;
      playSfx(ok ? "ok" : "bad");
      results.push({ qkey: `${prefix}${i}`, correct: ok });
      b.classList.add(ok ? "right" : "wrong");
      if (!ok) el.querySelectorAll(".opt")[answer].classList.add("right");
      el.querySelector(".fb").innerHTML = `
        <div class="feedback ${ok ? "" : "bad"}">${ok ? PRAISE[i % PRAISE.length] : "差一点！"} ${esc(q.explain)}</div>
        <button class="btn block" data-next>${i + 1 < qs.length ? "下一题 ▶" : "完成 ✔"}</button>`;
      el.querySelector("[data-next]").onclick = () => { i++; show(); };
    }));
  };
  show();
  return () => pool.dispose();
}

/** 翻牌配对（match）：错误翻牌次数不超过配对数即判定通过。 */
function runMatch(el, data, done) {
  const pool = makeTimerPool();
  const cards = shuffle(data.pairs.flatMap(([a, b], i) => [{ t: a, p: i }, { t: b, p: i }]));
  let open = [], hits = 0, misses = 0, busy = false;
  el.innerHTML = `<p class="muted">翻开两张卡，配成一对就锁定。</p>
    <div class="memory">${cards.map((c, k) => `<button class="mcard" data-k="${k}">${esc(c.t)}</button>`).join("")}</div>
    <p class="row spread muted"><span>已配对 <b class="hits">0</b> / ${data.pairs.length}</span><span>失误 <b class="miss">0</b></span></p>`;
  const els = el.querySelectorAll(".mcard");
  els.forEach((b) => (b.onclick = () => {
    const k = +b.dataset.k;
    if (pool.isDisposed() || busy || b.classList.contains("open") || b.classList.contains("hit")) return;
    b.classList.add("open");
    open.push(k);
    if (open.length < 2) return;
    const [x, y] = open;
    if (cards[x].p === cards[y].p) {
      playSfx("ok");
      els[x].classList.add("hit"); els[y].classList.add("hit");
      open = []; hits++;
      el.querySelector(".hits").textContent = hits;
      if (hits === data.pairs.length) {
        pool.after(() => done([{ qkey: "practice", correct: misses <= data.pairs.length }]), 600);
      }
    } else {
      playSfx("bad");
      busy = true; misses++;
      el.querySelector(".miss").textContent = misses;
      pool.after(() => { els[x].classList.remove("open"); els[y].classList.remove("open"); open = []; busy = false; }, 800);
    }
  }));
  return () => pool.dispose();
}

/** 组装线排序（sort）：按正确顺序依次点击，失误不超过 1 次判定通过。 */
function runSort(el, data, done) {
  const pool = makeTimerPool();
  const items = data.items;
  const poolItems = shuffle(items.map((t, i) => ({ t, i })));
  let next = 0, misses = 0;
  el.innerHTML = `<div class="slots">${items.map((_, i) => `<div class="slot" data-s="${i}">${i + 1}</div>`).join("")}</div>
    <div class="opts">${poolItems.map((p) => `<button class="opt" data-i="${p.i}">${esc(p.t)}</button>`).join("")}</div><div class="fb"></div>`;
  el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
    if (pool.isDisposed() || b.disabled) return;
    if (+b.dataset.i === next) {
      playSfx("ok");
      const s = el.querySelector(`[data-s="${next}"]`);
      s.textContent = items[next]; s.classList.add("fill");
      b.disabled = true; b.style.display = "none";
      next++;
      if (next === items.length) {
        el.querySelector(".fb").innerHTML = `<div class="feedback">组装完成！</div>`;
        pool.after(() => done([{ qkey: "practice", correct: misses <= 1 }]), 700);
      }
    } else {
      playSfx("bad");
      misses++;
      b.classList.remove("wrong"); void b.offsetWidth; b.classList.add("wrong");
      el.querySelector(".fb").innerHTML = `<div class="feedback bad">顺序不对，想一想下一个是什么？</div>`;
    }
  }));
  return () => pool.dispose();
}

/** 生成速算题（每题 4 个不重复选项，避免连续重复算式）。 */
export function makeSpeedQuestions(mode, max, count) {
  const out = [];
  let prevText = "";
  for (let n = 0; n < count; n++) {
    let a, b, ans, op, text;
    for (let tries = 0; tries < 6; tries++) {
      const m = mode === "mix" ? (Math.random() < 0.5 ? "add" : "sub") : mode;
      if (m === "add") {
        if (max > 10) { a = rand(2, 9); b = rand(Math.max(2, 11 - a), 9); }
        else { a = rand(1, Math.max(1, max - 1)); b = rand(1, Math.max(1, max - a)); }
        ans = a + b; op = "+";
      } else {
        a = rand(Math.min(11, max), max); b = rand(2, Math.min(9, a)); ans = a - b; op = "−";
      }
      text = `${a} ${op} ${b} = ?`;
      if (text !== prevText) break;
    }
    prevText = text;
    const opts = new Set([ans]);
    let spread = 3;
    while (opts.size < 4) {
      const d = ans + rand(-spread, spread);
      if (d >= 0 && d !== ans) opts.add(d);
      if (opts.size < 4 && spread < 8) spread++;
    }
    out.push({ text, ans, options: shuffle([...opts]) });
  }
  return out;
}

/** 速算防线（speed）：正确率 ≥ 80% 判定通过。 */
function runSpeed(el, data, done) {
  const pool = makeTimerPool();
  const qs = makeSpeedQuestions(data.mode, data.max, data.count);
  let i = 0, right = 0;
  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) {
      el.innerHTML = `<div class="feedback">防线守住了！击落 ${right} / ${qs.length} 艘敌舰。</div>`;
      pool.after(() => done([{ qkey: "practice", correct: right / qs.length >= 0.8 }]), 900);
      return;
    }
    const q = qs[i];
    el.innerHTML = `<div class="row spread"><span class="chip">🛸 敌舰 ${qs.length - i}</span><span class="chip">击落 ${right}</span></div>
      <div class="bar orange" style="margin:10px 0"><i style="width:${(i / qs.length) * 100}%"></i></div>
      <div class="q" style="font-size:36px">${q.text}</div>
      <div class="opts">${q.options.map((o) => `<button class="opt" style="text-align:center;font-size:28px" data-v="${o}">${o}</button>`).join("")}</div><div class="fb"></div>`;
    let answered = false;
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (answered || pool.isDisposed()) return;
      answered = true;
      const ok = +b.dataset.v === q.ans;
      playSfx(ok ? "ok" : "bad");
      if (ok) right++;
      b.classList.add(ok ? "right" : "wrong");
      if (!ok) {
        const rightBtn = [...el.querySelectorAll(".opt")].find((x) => +x.dataset.v === q.ans);
        if (rightBtn) rightBtn.classList.add("right");
      }
      el.querySelector(".fb").innerHTML = `<div class="feedback ${ok ? "" : "bad"}">${ok ? "💥 击落！" : `正确答案是 ${q.ans}`}</div>`;
      pool.after(() => { i++; show(); }, ok ? 550 : 1300);
    }));
  };
  show();
  return () => pool.dispose();
}

/** 场景模拟（scenario）：选错会看到提示并重新选择；全程无失误判定通过。 */
function runScenario(el, data, done) {
  const pool = makeTimerPool();
  let key = data.start, mistakes = 0;
  const show = () => {
    if (pool.isDisposed()) return;
    const node = data.nodes[key];
    if (node.end) {
      playSfx("win");
      el.innerHTML = `<div class="learn-card"><div class="emoji pop">${esc(node.emoji)}</div><p>${esc(node.text)}</p></div>
        <button class="btn block" data-fin>完成任务 ✔</button>`;
      el.querySelector("[data-fin]").onclick = () => { pool.dispose(); done([{ qkey: "practice", correct: mistakes === 0 }]); };
      return;
    }
    el.innerHTML = `<div class="learn-card" style="min-height:0"><div class="emoji">${esc(node.emoji)}</div>
      <p>${esc(node.text)}</p><div><button class="speak" data-say aria-label="朗读剧情">🔊</button></div></div>
      <div class="opts">${node.choices.map((c, k) => `<button class="opt" data-k="${k}">${esc(c.text)}</button>`).join("")}</div><div class="fb"></div>`;
    el.querySelector("[data-say]").onclick = () => speak(node.text);
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (pool.isDisposed()) return;
      const c = node.choices[+b.dataset.k];
      const fb = el.querySelector(".fb");
      if (c.good) {
        playSfx("ok");
        el.querySelectorAll(".opt").forEach((x) => (x.disabled = true));
        b.classList.add("right");
        fb.innerHTML = `<div class="feedback">✅ ${esc(c.feedback)}</div><button class="btn block" data-next>继续 ▶</button>`;
        fb.querySelector("[data-next]").onclick = () => { key = c.next; show(); };
      } else {
        playSfx("bad");
        mistakes++;
        b.classList.add("wrong");
        b.disabled = true;
        fb.innerHTML = `<div class="feedback bad">⚠️ ${esc(c.feedback)} 再选一次吧！</div>`;
      }
    }));
  };
  show();
  return () => pool.dispose();
}

/** 运行“练”环节，按类型分派到模板，返回清理函数。 */
export function runPractice(el, practice, done) {
  const t = practice.type;
  if (t === "choice") return runChoice(el, practice, done);
  if (t === "listen") return runChoice(el, practice, done, { listen: true });
  if (t === "match") return runMatch(el, practice, done);
  if (t === "sort") return runSort(el, practice, done);
  if (t === "speed") return runSpeed(el, practice, done);
  if (t === "scenario") return runScenario(el, practice, done);
  el.innerHTML = `<div class="feedback bad">未知的游戏类型：${esc(t)}</div>`;
  return () => {};
}

/**
 * “战”环节：限时击败错题病毒。答对攻击，答错护盾 -1；阅读解析时暂停计时；时间到时剩余题目记为未完成（答错）。
 * @param {HTMLElement} el
 * @param {{time_limit:number, questions:object[]}} battle
 * @param {{color:string, level:number}} hero
 * @param {(results: object[]) => void} done
 */
export function runBattle(el, battle, hero, done) {
  const pool = makeTimerPool();
  const qs = shuffle(battle.questions.map((q, i) => ({ ...q, key: `b${i}` })));
  const results = [];
  let i = 0, hp = 100, shield = 3, left = battle.time_limit, finished = false, paused = false;
  const dmg = Math.ceil(100 / qs.length);
  pool.every(() => {
    if (paused || finished) return;
    left--;
    const t = el.querySelector(".timer");
    if (t) t.textContent = left;
    if (left <= 0) finish("时间到！");
  }, 1000);
  const finish = (msg) => {
    if (finished || pool.isDisposed()) return;
    finished = true;
    paused = true;
    for (let k = i; k < qs.length; k++) if (!results.find((r) => r.qkey === qs[k].key)) results.push({ qkey: qs[k].key, correct: false });
    if (hp <= 0) playSfx("win");
    el.innerHTML = `<div class="learn-card"><div class="emoji pop">${hp <= 0 ? "🏆" : "⏱️"}</div><p>${esc(msg)}</p></div>`;
    pool.after(() => { pool.dispose(); done(results); }, 900);
  };
  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) { finish(hp <= 0 ? "错题病毒被消灭了！" : "战斗结束！"); return; }
    paused = false;
    const q = qs[i];
    const { options, answer } = shuffledOptions(q);
    el.innerHTML = `
      <div class="row spread" style="margin-bottom:6px"><span class="chip">⚔️ 第 ${i + 1} / ${qs.length} 题</span><span class="muted">阅读解析时自动暂停计时</span></div>
      <div class="battle-top" data-arena>
        <div class="fighter">${mechaSVG({ color: hero.color, level: hero.level })}<div>护盾 ${"🛡️".repeat(shield) || "已破损"}</div></div>
        <div class="timer">${left}</div>
        <div class="fighter"><div class="virus">${virusSVG(hp)}</div><div class="bar red"><i style="width:${hp}%"></i></div><div>错题病毒</div></div>
      </div>
      <div class="q">${esc(q.q)}</div>
      ${renderQuestionVisual(q.q)}
      <div class="opts">${options.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div><div class="fb"></div>`;
    let answered = false;
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (answered || finished || pool.isDisposed()) return;
      answered = true;
      paused = true;
      const ok = +b.dataset.k === answer;
      playSfx(ok ? "ok" : "bad");
      results.push({ qkey: q.key, correct: ok });
      b.classList.add(ok ? "right" : "wrong");
      if (ok) {
        hp = Math.max(0, hp - dmg);
        el.querySelector(".virus").classList.add("hit-fx");
        const barFill = el.querySelector(".bar.red > i");
        if (barFill) barFill.style.width = `${hp}%`;
        const arena = el.querySelector("[data-arena]");
        if (arena) {
          arena.insertAdjacentHTML("beforeend", `<div class="laser-beam"></div><div class="dmg-pop">−${dmg} ⚡</div>`);
        }
      } else {
        shield = Math.max(0, shield - 1);
        el.querySelectorAll(".opt")[answer].classList.add("right");
      }
      const hitMsg = ok ? "⚡ 攻击命中！" : (shield === 0 ? "护盾破损了，继续反击！" : "护盾受损！");
      el.querySelector(".fb").innerHTML = `<div class="feedback ${ok ? "" : "bad"}">${hitMsg} ${esc(q.explain)}</div>`;
      pool.after(() => { i++; show(); }, ok ? 900 : 2200);
    }));
  };
  show();
  return () => pool.dispose();
}
