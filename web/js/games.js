// 课堂互动练习与闯关挑战模板（绘本温和解释反馈 + 听音不可用暂停不扣分并支持转文字练习 + 键盘可达）
// 每个模板签名：run(el, data, done)，返回清理函数 cleanup()，结束时调用 done(results)；
// results 每项 {qkey, correct}，qkey 为 p<i>（练习题）、b<i>（挑战题）或 "practice"（整体判定的游戏）。

import { speak, speakAsync, stopSpeak, prefetchSpeech } from "./speech.js?v=20261217p2lit";
import { mechaSVG, virusSVG } from "./mecha.js?v=20261217p2lit";
import { playSfx } from "./sfx.js?v=20261217p2lit";
import { renderQuestionVisual } from "./visuals.js?v=20261217p2lit";
import { onAudioInterrupt } from "./audio.js?v=20261217p2lit";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const GENTLE_PRAISE = ["答对啦！", "观察得真仔细！", "想得很清楚！", "找对好朋友啦！", "真棒！"];

function makeTimerPool() {
  let disposed = false;
  const timers = new Set();
  const intervals = new Set();
  const listeners = [];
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
    listenKey(fn) {
      window.addEventListener("keydown", fn);
      listeners.push(() => window.removeEventListener("keydown", fn));
    },
    addCleanup(fn) {
      if (typeof fn === "function") listeners.push(fn);
    },
    dispose() {
      disposed = true;
      timers.forEach((id) => clearTimeout(id));
      intervals.forEach((id) => clearInterval(id));
      timers.clear();
      intervals.clear();
      listeners.forEach((off) => { try { off(); } catch { /* 忽略 */ } });
      listeners.length = 0;
      stopSpeak();
    },
  };
}

function shuffledOptions(q) {
  const order = shuffle(q.options.map((_, i) => i));
  return { options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

/** 为进位加法或退位减法自动生成温和的算理解释，帮助孩子理解为什么，不只报冷冰冰的得数。 */
function explainSpeedEquation(q) {
  if (q.op === "+" && q.a < 10 && q.b < 10 && q.ans > 10) {
    const big = Math.max(q.a, q.b);
    const small = Math.min(q.a, q.b);
    const need = 10 - big;
    const rem = small - need;
    return `${big} 还差 ${need} 凑成 10，把 ${small} 分成 ${need} 和 ${rem}，先算 ${big} + ${need} = 10，再加 ${rem} 等于 ${q.ans}。`;
  }
  if (q.op === "−" && q.a > 10 && q.b < 10 && q.a - 10 < q.b) {
    return `把 ${q.a} 分成 10 和 ${q.a - 10}，先算 10 − ${q.b} = ${10 - q.b}，再加 ${q.a - 10} 等于 ${q.ans}。`;
  }
  return `${q.a} ${q.op} ${q.b} 等于 ${q.ans}。`;
}

/** 选择题（choice）与听音题（listen）；听音受阻或无声时提供一键重试与「转为看文字练习（不扣分）」。 */
function runChoice(el, data, done, { listen = false, prefix = "p" } = {}) {
  const pool = makeTimerPool();
  const qs = data.questions;
  const meta = data.meta || [];
  const results = [];
  let i = 0;
  let currentAnswerFn = null;
  let currentNextFn = null;

  pool.listenKey((ev) => {
    if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
    if (/^[1-4]$/.test(ev.key) && currentAnswerFn) currentAnswerFn(Number(ev.key) - 1);
    else if (ev.key === "Enter" && currentNextFn) currentNextFn();
  });

  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) { pool.dispose(); done(results); return; }
    const q = qs[i];
    const m = meta[i];
    const shouldListen = listen || Boolean(q.say);
    const { options, answer } = shuffledOptions(q);
    let textMode = false;

    if (shouldListen) {
      prefetchSpeech([q.say, qs[i + 1]?.say].filter(Boolean));
    }

    const renderCard = (audioAlert = "") => {
      el.innerHTML = `
        <div class="row spread">
          <span class="chip">第 ${i + 1} / ${qs.length} 题${m ? ` · ${esc(m.lesson_title)} · ${m.spot_check ? `🎓 毕业${m.spot_days || 30}天抽查` : `第 ${m.stage + 1}/5 轮`}` : ""}</span>
          <div class="row" style="gap:6px">
            ${shouldListen ? `<button type="button" class="btn small milk speech-btn" data-say aria-label="听发音">▷ 听发音</button>
              ${!textMode ? `<button type="button" class="chip-btn" data-to-text>📖 看文字练习</button>` : ""}` : `<button type="button" class="btn small milk speech-btn" data-say-q aria-label="听题目">▷ 听题目</button>`}
          </div>
        </div>
        ${audioAlert ? `<div class="audio-fallback-bar">
          <span>${esc(audioAlert)}（本题不扣分）</span>
          <div class="row" style="gap:6px">
            <button type="button" class="btn small milk" data-retry-say>🔄 再点一下听</button>
            ${!textMode ? `<button type="button" class="btn small orange" data-reveal-text>📖 转文字练习</button>` : ""}
          </div>
        </div>` : ""}
        <div class="q">${shouldListen
          ? (textMode ? `📖 请读一读并选择：“${esc(q.say)}” — ${esc(q.q)}` : `👂 ${esc(q.q)}`)
          : esc(q.q)}</div>
        ${renderQuestionVisual(q.q)}
        <div class="opts">${options.map((o, k) => `<button type="button" class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div>
        <div class="fb"></div>`;

      const triggerListen = async () => {
        if (!q.say) return;
        const r = await speakAsync(q.say);
        if (pool.isDisposed()) return;
        if (!r.ok && r.code !== "superseded" && !textMode) {
          renderCard(r.message || "当前没有听到语音，可点右侧再试或转为文字练习");
        }
      };

      const sayBtn = el.querySelector("[data-say]");
      if (sayBtn) sayBtn.onclick = triggerListen;
      const retryBtn = el.querySelector("[data-retry-say]");
      if (retryBtn) retryBtn.onclick = triggerListen;
      const sayQBtn = el.querySelector("[data-say-q]");
      if (sayQBtn) sayQBtn.onclick = () => speak(q.q);

      const switchToText = () => {
        textMode = true;
        stopSpeak();
        renderCard("");
      };
      const toTextBtn = el.querySelector("[data-to-text]");
      if (toTextBtn) toTextBtn.onclick = switchToText;
      const revealBtn = el.querySelector("[data-reveal-text]");
      if (revealBtn) revealBtn.onclick = switchToText;

      let answered = false;
      currentNextFn = null;
      currentAnswerFn = (k) => {
        const btn = el.querySelectorAll(".opt")[k];
        if (!btn || answered || pool.isDisposed()) return;
        answered = true;
        currentAnswerFn = null;
        const ok = k === answer;
        void playSfx(ok ? "ok" : "bad");
        results.push({ qkey: `${prefix}${i}`, correct: ok });
        btn.classList.add(ok ? "right" : "wrong");
        if (!ok) el.querySelectorAll(".opt")[answer].classList.add("right");
        el.querySelector(".fb").innerHTML = `
          <div class="feedback ${ok ? "" : "bad"}">${ok ? GENTLE_PRAISE[i % GENTLE_PRAISE.length] : "我们一起看一看："} ${esc(q.explain)}</div>
          <button type="button" class="btn go block" data-next>${i + 1 < qs.length ? "下一题 →" : "完成本节练习 ✓"}</button>`;
        currentNextFn = () => { currentNextFn = null; i++; show(); };
        el.querySelector("[data-next]").onclick = currentNextFn;
      };

      el.querySelectorAll(".opt").forEach((b) => {
        b.onclick = () => currentAnswerFn && currentAnswerFn(+b.dataset.k);
      });
    };

    renderCard("");
    if (shouldListen && q.say) {
      pool.after(async () => {
        const r = await speakAsync(q.say);
        if (!pool.isDisposed() && !r.ok && r.code !== "superseded" && !textMode) {
          renderCard(r.message || "点一下「再点一下听」启动发音，或直接转文字练习");
        }
      }, 220);
    }
  };
  show();
  return () => pool.dispose();
}

/** 翻牌配对（match）：错误翻牌次数不超过配对数即判定通过。 */
function runMatch(el, data, done) {
  const pool = makeTimerPool();
  const cards = shuffle(data.pairs.flatMap(([a, b], i) => [{ t: a, p: i }, { t: b, p: i }]));
  let open = [], hits = 0, misses = 0, busy = false;
  el.innerHTML = `<p class="muted">翻开两张卡片，意思配成一对就会亮起来。</p>
    <div class="memory">${cards.map((c, k) => `<button type="button" class="mcard" data-k="${k}">${esc(c.t)}</button>`).join("")}</div>
    <p class="row spread muted" style="margin-top:8px"><span>已找对 <b class="hits">0</b> / ${data.pairs.length}</span><span>翻看次数 <b class="miss">0</b></span></p>`;
  const els = el.querySelectorAll(".mcard");
  els.forEach((b) => (b.onclick = () => {
    const k = +b.dataset.k;
    if (pool.isDisposed() || busy || b.classList.contains("open") || b.classList.contains("hit")) return;
    b.classList.add("open");
    open.push(k);
    if (open.length < 2) return;
    const [x, y] = open;
    if (cards[x].p === cards[y].p) {
      void playSfx("ok");
      els[x].classList.add("hit"); els[y].classList.add("hit");
      open = []; hits++;
      el.querySelector(".hits").textContent = hits;
      if (hits === data.pairs.length) {
        pool.after(() => done([{ qkey: "practice", correct: misses <= data.pairs.length }]), 550);
      }
    } else {
      void playSfx("bad");
      busy = true; misses++;
      el.querySelector(".miss").textContent = misses;
      pool.after(() => { els[x].classList.remove("open"); els[y].classList.remove("open"); open = []; busy = false; }, 820);
    }
  }));
  return () => pool.dispose();
}

/** 顺序排列（sort）：按正确顺序依次点击，失误不超过 1 次判定通过。 */
function runSort(el, data, done) {
  const pool = makeTimerPool();
  const items = data.items;
  const poolItems = shuffle(items.map((t, i) => ({ t, i })));
  let next = 0, misses = 0;
  el.innerHTML = `<div class="slots">${items.map((_, i) => `<div class="slot" data-s="${i}">${i + 1}</div>`).join("")}</div>
    <div class="opts">${poolItems.map((p) => `<button type="button" class="opt" data-i="${p.i}">${esc(p.t)}</button>`).join("")}</div><div class="fb"></div>`;
  el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
    if (pool.isDisposed() || b.disabled) return;
    if (+b.dataset.i === next) {
      void playSfx("ok");
      const s = el.querySelector(`[data-s="${next}"]`);
      s.textContent = items[next]; s.classList.add("fill");
      b.disabled = true; b.style.display = "none";
      next++;
      if (next === items.length) {
        el.querySelector(".fb").innerHTML = `<div class="feedback">顺序全排对啦！</div>`;
        pool.after(() => done([{ qkey: "practice", correct: misses <= 1 }]), 650);
      }
    } else {
      void playSfx("bad");
      misses++;
      b.classList.remove("wrong"); void b.offsetWidth; b.classList.add("wrong");
      el.querySelector(".fb").innerHTML = `<div class="feedback bad">想一想，排在第 ${next + 1} 个的应该是什么呢？</div>`;
    }
  }));
  return () => pool.dispose();
}

/** 生成口算练习题（每题 4 个不重复选项，保留运算分量用于算理解释）。 */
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
    out.push({ a, b, op, text, ans, options: shuffle([...opts]) });
  }
  return out;
}

/** 口算闯关（speed）：正确率 ≥ 80% 判定通过；答错时给出温和的凑十/破十拆分原因并留时间看懂。 */
function runSpeed(el, data, done) {
  const pool = makeTimerPool();
  const qs = makeSpeedQuestions(data.mode, data.max, data.count);
  let i = 0, right = 0;
  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) {
      el.innerHTML = `<div class="feedback">练习完成！一共算对了 ${right} / ${qs.length} 道题。</div>`;
      pool.after(() => done([{ qkey: "practice", correct: right / qs.length >= 0.8 }]), 800);
      return;
    }
    const q = qs[i];
    el.innerHTML = `
      <div class="row spread">
        <span class="chip">第 ${i + 1} / ${qs.length} 题</span>
        <div class="row" style="gap:6px">
          <span class="chip">已算对 ${right} 题</span>
          <button type="button" class="btn small milk speech-btn" data-say-eq>▷ 听算式</button>
        </div>
      </div>
      <div class="bar" style="margin:8px 0"><i style="width:${(i / qs.length) * 100}%"></i></div>
      <div class="q" style="font-size:32px;margin:8px 0">${q.text}</div>
      ${renderQuestionVisual(q.text)}
      <div class="opts">${q.options.map((o) => `<button type="button" class="opt" style="text-align:center;font-size:26px" data-v="${o}">${o}</button>`).join("")}</div>
      <div class="fb"></div>`;
    el.querySelector("[data-say-eq]").onclick = () => speak(q.text);
    let answered = false;
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (answered || pool.isDisposed()) return;
      answered = true;
      const ok = +b.dataset.v === q.ans;
      void playSfx(ok ? "ok" : "bad");
      if (ok) right++;
      b.classList.add(ok ? "right" : "wrong");
      if (!ok) {
        const rightBtn = [...el.querySelectorAll(".opt")].find((x) => +x.dataset.v === q.ans);
        if (rightBtn) rightBtn.classList.add("right");
      }
      const reason = explainSpeedEquation(q);
      if (ok) {
        el.querySelector(".fb").innerHTML = `<div class="feedback">✓ 算对啦！${esc(reason)}</div>`;
        pool.after(() => { i++; show(); }, 650);
      } else {
        el.querySelector(".fb").innerHTML = `
          <div class="feedback bad">没关系，这样拆就清楚啦：${esc(reason)}</div>
          <button type="button" class="btn go block" data-next-eq>看懂了，下一题 →</button>`;
        el.querySelector("[data-next-eq]").onclick = () => { i++; show(); };
      }
    }));
  };
  show();
  return () => pool.dispose();
}

/** 故事场景模拟（scenario）：选错给具体提示并重选；全程无失误判定通过。 */
function runScenario(el, data, done) {
  const pool = makeTimerPool();
  let key = data.start, mistakes = 0;
  const show = () => {
    if (pool.isDisposed()) return;
    const node = data.nodes[key];
    if (node.end) {
      void playSfx("win");
      el.innerHTML = `<div class="learn-card"><div class="emoji pop">${esc(node.emoji)}</div><p>${esc(node.text)}</p></div>
        <button type="button" class="btn go block" data-fin>完成本节练习 ✓</button>`;
      el.querySelector("[data-fin]").onclick = () => { pool.dispose(); done([{ qkey: "practice", correct: mistakes === 0 }]); };
      return;
    }
    el.innerHTML = `<div class="learn-card" style="min-height:0"><div class="emoji">${esc(node.emoji)}</div>
      <p>${esc(node.text)}</p><div><button type="button" class="btn small milk speech-btn" data-say aria-label="听故事">▷ 听小云读</button></div></div>
      <div class="opts">${node.choices.map((c, k) => `<button type="button" class="opt" data-k="${k}">${esc(c.text)}</button>`).join("")}</div><div class="fb"></div>`;
    el.querySelector("[data-say]").onclick = () => speak(node.text);
    el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
      if (pool.isDisposed()) return;
      const c = node.choices[+b.dataset.k];
      const fb = el.querySelector(".fb");
      if (c.good) {
        void playSfx("ok");
        el.querySelectorAll(".opt").forEach((x) => (x.disabled = true));
        b.classList.add("right");
        fb.innerHTML = `<div class="feedback">✓ ${esc(c.feedback)}</div><button type="button" class="btn go block" data-next>继续 →</button>`;
        fb.querySelector("[data-next]").onclick = () => { key = c.next; show(); };
      } else {
        void playSfx("bad");
        mistakes++;
        b.classList.add("wrong");
        b.disabled = true;
        fb.innerHTML = `<div class="feedback bad">想一想：${esc(c.feedback)} 再换一个办法试试看。</div>`;
      }
    }));
  };
  show();
  return () => pool.dispose();
}

export function runPractice(el, practice, done) {
  const t = practice.type;
  if (t === "choice") return runChoice(el, practice, done);
  if (t === "listen") return runChoice(el, practice, done, { listen: true });
  if (t === "match") return runMatch(el, practice, done);
  if (t === "sort") return runSort(el, practice, done);
  if (t === "speed") return runSpeed(el, practice, done);
  if (t === "scenario") return runScenario(el, practice, done);
  el.innerHTML = `<div class="feedback bad">未知的练习类型：${esc(t)}</div>`;
  return () => {};
}

/**
 * “挑战”环节：限时检验掌握度。看解析、切后台或听力异常时自动暂停倒计时，不因音频故障误扣分。
 */
export function runBattle(el, battle, hero, done) {
  const pool = makeTimerPool();
  const qs = shuffle(battle.questions.map((q, i) => ({ ...q, key: `b${i}` })));
  const results = [];
  let i = 0, hp = 100, shield = 3, left = battle.time_limit, finished = false, paused = false;
  const dmg = Math.ceil(100 / qs.length);

  // 切后台或音频中断时暂停倒计时，返回页面后继续，防止锁屏导致超时误判
  pool.addCleanup(onAudioInterrupt((reason) => {
    if (reason === "visibility_hidden" || reason === "pagehide") paused = true;
  }));
  const onVis = () => {
    if (!document.hidden && !finished && !el.querySelector("[data-battle-next]")) paused = false;
  };
  document.addEventListener("visibilitychange", onVis);
  pool.addCleanup(() => document.removeEventListener("visibilitychange", onVis));

  pool.every(() => {
    if (paused || finished || document.hidden) return;
    left--;
    const t = el.querySelector(".timer");
    if (t) t.textContent = left;
    if (left <= 0) finish("时间到啦，来看看今天的收获吧！");
  }, 1000);

  const finish = (msg) => {
    if (finished || pool.isDisposed()) return;
    finished = true;
    paused = true;
    for (let k = i; k < qs.length; k++) {
      if (!results.find((r) => r.qkey === qs[k].key)) results.push({ qkey: qs[k].key, correct: false });
    }
    if (hp <= 0) void playSfx("win");
    el.innerHTML = `<div class="learn-card"><div class="emoji pop">${hp <= 0 ? "🌟" : "⏱️"}</div><p>${esc(msg)}</p></div>`;
    pool.after(() => { pool.dispose(); done(results); }, 800);
  };

  const show = () => {
    if (pool.isDisposed()) return;
    if (i >= qs.length) { finish(hp <= 0 ? "挑战全部过关啦！" : "本轮挑战完成！"); return; }
    paused = false;
    const q = qs[i];
    const { options, answer } = shuffledOptions(q);
    let textMode = false;

    const paintQ = (audioAlert = "") => {
      el.innerHTML = `
        <div class="row spread" style="margin-bottom:6px">
          <span class="chip">小挑战 · 第 ${i + 1} / ${qs.length} 题</span>
          <div class="row" style="gap:6px">
            <span class="muted" style="font-size:13.5px">${paused ? "计时已暂停" : "看解析时自动暂停计时"}</span>
            <button type="button" class="btn small milk speech-btn" data-say-bq>▷ 听题</button>
          </div>
        </div>
        ${audioAlert ? `<div class="audio-fallback-bar">
          <span>${esc(audioAlert)}（计时已暂停，不扣分）</span>
          <div class="row" style="gap:6px">
            <button type="button" class="btn small milk" data-retry-bq>🔄 再点一次听</button>
            <button type="button" class="btn small orange" data-text-bq>📖 看文字继续答题</button>
          </div>
        </div>` : ""}
        <div class="battle-top">
          <div class="fighter">${mechaSVG({ color: hero.color, level: hero.level })}<div>能量盾 ${"🛡️".repeat(shield) || "继续加油"}</div></div>
          <div class="timer">${left}</div>
          <div class="fighter"><div class="virus">${virusSVG(hp)}</div><div class="bar red"><i style="width:${hp}%"></i></div><div>迷糊小怪</div></div>
        </div>
        <div class="q">${q.say && textMode ? `📖 “${esc(q.say)}” — ${esc(q.q)}` : esc(q.q)}</div>
        ${renderQuestionVisual(q.q)}
        <div class="opts">${options.map((o, k) => `<button type="button" class="opt" data-k="${k}">${esc(o)}</button>`).join("")}</div>
        <div class="fb"></div>`;

      const playQAudio = async () => {
        const target = q.say || q.q;
        const r = await speakAsync(target);
        if (pool.isDisposed()) return;
        if (!r.ok && r.code !== "superseded" && q.say && !textMode) {
          paused = true;
          paintQ(r.message || "语音未启动，已暂停计时");
        }
      };

      el.querySelector("[data-say-bq]").onclick = playQAudio;
      const retryBtn = el.querySelector("[data-retry-bq]");
      if (retryBtn) retryBtn.onclick = async () => { paused = false; await playQAudio(); };
      const textBtn = el.querySelector("[data-text-bq]");
      if (textBtn) textBtn.onclick = () => { textMode = true; paused = false; paintQ(""); };

      let answered = false;
      el.querySelectorAll(".opt").forEach((b) => (b.onclick = () => {
        if (answered || finished || pool.isDisposed()) return;
        answered = true;
        paused = true;
        const ok = +b.dataset.k === answer;
        void playSfx(ok ? "ok" : "bad");
        results.push({ qkey: q.key, correct: ok });
        b.classList.add(ok ? "right" : "wrong");
        if (ok) {
          hp = Math.max(0, hp - dmg);
          const barFill = el.querySelector(".bar.red > i");
          if (barFill) barFill.style.width = `${hp}%`;
          el.querySelector(".fb").innerHTML = `<div class="feedback">✓ 答对啦！${esc(q.explain)}</div>`;
          pool.after(() => { i++; show(); }, 750);
        } else {
          shield = Math.max(0, shield - 1);
          el.querySelectorAll(".opt")[answer].classList.add("right");
          el.querySelector(".fb").innerHTML = `
            <div class="feedback bad">来看看原因：${esc(q.explain)}</div>
            <button type="button" class="btn go block" data-battle-next>明白了，继续 →</button>`;
          el.querySelector("[data-battle-next]").onclick = () => { i++; show(); };
        }
      }));
    };

    paintQ("");
    if (q.say) {
      pool.after(async () => {
        const r = await speakAsync(q.say);
        if (!pool.isDisposed() && !r.ok && r.code !== "superseded" && !textMode) {
          paused = true;
          paintQ(r.message || "语音未播放，已为你暂停计时");
        }
      }, 200);
    }
  };
  show();
  return () => pool.dispose();
}
