// 「试试声音」五项分通道自检面板 + 统一跟读录音回放组件（零隐私留存、100% CSP 合规）
// 覆盖：
// 1. 静态短音（原生 <audio> 媒体通道，离线内嵌 WAV）
// 2. 合成琴声（Web Audio 振荡器通道 + 时钟推进校验）
// 3. 中文朗读（C1 晓晓已审听样音 + 实时算式口语化本机回退对照，如实标注音源）
// 4. 英语朗读（E3 Jenny 已审听样音 + 实时英语本机回退对照，如实标注音源）
// 5. 麦克风跟读录音与统一播放器回放 + 设备本地普通话音色验证

import { api } from "./api.js?v=20261217p2lit";
import {
  getAudioDiagnostics,
  getEmbeddedSoftChimeUri,
  playNativeMedia,
  stopAllAudio,
  onAudioInterrupt,
} from "./audio.js?v=20261217p2lit";
import {
  speakAsync,
  playBrowserTts,
  listLocalDeviceVoices,
  resetSpeechCooldown,
} from "./speech.js?v=20261217p2lit";
import { playPianoNote, playDrumBeat, sfxEnabled } from "./sfx.js?v=20261217p2lit";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

export const SAMPLE_ZH_C1 = "早上好！今天，我们一起数星星吧。看，这里有八颗星星。还差几颗，就能凑成十呢？";
export const SAMPLE_ZH_DYNAMIC = "8 + 2 = 10，八和二是一对凑十好朋友。";
export const SAMPLE_EN_E3 = "Good morning! Let’s count the stars together. I can see eight stars. How many more do we need to make ten?";
export const SAMPLE_EN_DYNAMIC = "Thank you so much! You're welcome!";

function pickSupportedRecorderMime() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const m of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"]) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch { /* 忽略 */ }
  }
  return "";
}

function describeSource(res) {
  if (!res || !res.ok) return "";
  if (res.source === "pregenerated") return `已命中本地预生成自然语音（${res.voice}）`;
  if (res.source === "neural-c1-e3") return `已通过脱敏自然语音合成并缓存（${res.voice}）`;
  if (res.source === "local-fallback") return `网络离线，已使用本机离线回退音色（${res.voice}，非 C1/E3）`;
  if (res.source === "browser-device") return `已使用当前设备浏览器音色（${res.voice}）`;
  return `播放器已启动（${res.channel || "audio"}）`;
}

/**
 * 挂载可复用的单句英语/普通话开口跟读框（课堂精讲页与「试试声音」共用）。
 * 录音仅驻留当前组件内存，切页即销毁，绝不上传或写入本地存储。
 */
export function mountInlineFollowRead(box, {
  targetText = "Good morning! How are you?",
  subText = "先听一遍示范，再点麦克风开口读一读",
  phrases = [],
  onComplete = null,
} = {}) {
  if (!box) return () => {};
  let disposed = false;
  let mediaRec = null;
  let clipBlob = null;
  let clipMime = "audio/webm";
  let autoStopTimer = null;

  const canRec = Boolean(
    typeof navigator !== "undefined" &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function" &&
    typeof window !== "undefined" &&
    window.MediaRecorder
  );

  const stopRec = () => {
    if (autoStopTimer) { clearTimeout(autoStopTimer); autoStopTimer = null; }
    if (mediaRec && mediaRec.state === "recording") {
      mediaRec.onstop = null;
      try { mediaRec.stop(); } catch { /* 忽略 */ }
      try { mediaRec.stream?.getTracks().forEach((t) => t.stop()); } catch { /* 忽略 */ }
    }
    mediaRec = null;
  };

  const offInterrupt = onAudioInterrupt(() => {
    stopRec();
  });

  box.innerHTML = `
    <div class="follow-read-card">
      <div class="fr-header">
        <div>
          <span class="story-badge">开口跟读小练习</span>
          <div class="fr-sentence">${esc(targetText)}</div>
          ${subText ? `<div class="muted">${esc(subText)}</div>` : ""}
        </div>
      </div>
      ${phrases.length ? `<div class="chips-wrap" style="margin:8px 0">
        <span class="muted" style="font-size:14px">分短语慢听：</span>
        ${phrases.map((p) => `<button type="button" class="chip-btn speech-btn" data-fr-part="${esc(p)}">▷ ${esc(p)}</button>`).join("")}
      </div>` : ""}
      <div class="row" style="margin-top:10px">
        <button type="button" class="btn small milk speech-btn" data-fr-demo>▷ 听完整示范</button>
        <button type="button" class="btn small go" data-fr-rec>${canRec ? "🎤 录下我的声音" : "🗣️ 我大声读完啦"}</button>
        <button type="button" class="btn small milk hidden" data-fr-play>▶ 听我的回放</button>
        <button type="button" class="btn small ghost" data-fr-self>✓ 读得很清楚</button>
      </div>
      <div class="fr-status" data-fr-stat role="status" aria-live="polite">点「听完整示范」跟小云一起开口读吧。</div>
    </div>`;

  const statEl = box.querySelector("[data-fr-stat]");
  const recBtn = box.querySelector("[data-fr-rec]");
  const playBtn = box.querySelector("[data-fr-play]");
  const setStat = (msg) => { if (statEl && !disposed) statEl.textContent = msg; };

  box.querySelector("[data-fr-demo]").onclick = async () => {
    stopRec();
    setStat("正在准备示范发音…");
    const r = await speakAsync(targetText, { lang: "en-US" });
    if (disposed) return;
    setStat(r.ok ? `${describeSource(r)} · 听完可以点麦克风试一试。` : (r.message || "发音未启动，可直接看着句子大声朗读。"));
  };

  box.querySelectorAll("[data-fr-part]").forEach((b) => {
    b.onclick = async () => {
      stopRec();
      const r = await speakAsync(b.dataset.frPart, { lang: "en-US" });
      if (!disposed && !r.ok) setStat(r.message || "短语未能播放，请再点一次。");
    };
  });

  box.querySelector("[data-fr-self]").onclick = () => {
    stopRec();
    stopAllAudio("follow_read_done");
    setStat("太棒啦！勇敢开口说英语就是最棒的进步！");
    if (typeof onComplete === "function") onComplete({ selfChecked: true });
  };

  playBtn.onclick = async () => {
    if (!clipBlob) {
      setStat("还没有录到声音，先点「录下我的声音」说一句吧。");
      return;
    }
    stopRec();
    setStat("正在回放刚才的跟读录音…");
    const r = await playNativeMedia(clipBlob, {
      mimeType: clipMime,
      channel: "recording",
      onEnded: () => setStat("回放结束！可以再听一遍示范对比一下。"),
    });
    if (!r.ok && !disposed) {
      setStat(r.reason || "录音回放受阻，请再点一下「听我的回放」。");
    }
  };

  recBtn.onclick = async () => {
    if (!canRec) {
      setStat("当前浏览器未开启录音接口，直接大声读给爸爸妈妈或小云听，再点「读得很清楚」即可！");
      return;
    }
    if (mediaRec && mediaRec.state === "recording") {
      try { mediaRec.stop(); } catch { /* 忽略 */ }
      return;
    }
    stopAllAudio("start_recording");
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
        if (disposed || !box.isConnected) return;
        recBtn.textContent = "🎤 再录一次";
        if (!chunks.length) {
          setStat("没有录到声音信号，请靠近麦克风再试一次，或点「读得很清楚」继续。");
          return;
        }
        clipMime = rec.mimeType || mime || "audio/webm";
        clipBlob = new Blob(chunks, { type: clipMime });
        playBtn.classList.remove("hidden");
        setStat("录音完成！点「▶ 听我的回放」听听自己的声音吧。");
      };
      rec.start();
      mediaRec = rec;
      recBtn.textContent = "⏹ 说完点这里";
      setStat("🔴 正在录音（最多 5 秒），请大声读出上面的句子…");
      autoStopTimer = setTimeout(() => {
        if (rec.state === "recording") {
          try { rec.stop(); } catch { /* 忽略 */ }
        }
      }, 5000);
    } catch {
      recBtn.textContent = "🗣️ 我大声读完啦";
      setStat("未获得麦克风权限也没关系！看着句子大声读一遍，点「✓ 读得很清楚」同样完成练习。");
    }
  };

  return () => {
    disposed = true;
    offInterrupt();
    stopRec();
    clipBlob = null;
  };
}

/**
 * 渲染五项分通道「试试声音」与 iPad 排查面板（首页与家长总览通用）。
 */
export function mountSoundCheckPanel(root, { onBack = null, showBack = true } = {}) {
  if (!root) return () => {};
  let disposed = false;
  let serverMeta = null;
  const heardState = { media: null, synth: null, zh: null, en: null, rec: null };

  root.innerHTML = `
    <section class="panel sound-check-panel">
      <div class="row spread">
        <div>
          <span class="story-badge">五路声音分项自检 · 真耳听见才算通过</span>
          <h2 style="margin:6px 0 2px">听见小云的声音了吗？</h2>
          <p class="muted" style="margin:0">每次点一项试听，并勾选「听见了 / 没听见」。软件不会把接口返回 200 当作扬声器已出声。</p>
        </div>
        <div class="row">
          <button type="button" class="btn small ghost" data-sc-stop>⏹ 停止声音</button>
          ${showBack ? `<button type="button" class="btn small milk" data-sc-back>‹ 返回</button>` : ""}
        </div>
      </div>

      <div class="sc-status-banner" data-sc-status role="status" aria-live="polite">
        点击下方任意按钮开始试听。若整台 iPad 其他应用也无声，请先按最下方步骤检查控制中心播放目标与静音开关。
      </div>

      <div class="sc-rows">
        <div class="sc-row" data-row="media">
          <div class="sc-info">
            <b>① 静态柔和短音（原生媒体通道）</b>
            <small>无需联网，使用内嵌三音风铃直接检查 HTML5 媒体播放与系统扬声器。</small>
          </div>
          <div class="sc-actions">
            <button type="button" class="btn small milk" data-test-media>▷ 播放星星声</button>
            <span class="sc-judge">
              <button type="button" class="chip-btn" data-heard="media:yes">听见了</button>
              <button type="button" class="chip-btn" data-heard="media:no">没听见</button>
            </span>
          </div>
        </div>

        <div class="sc-row" data-row="synth">
          <div class="sc-info">
            <b>② 合成琴声与鼓点（Web Audio 通道）</b>
            <small>检查音乐课彩虹钢琴、节拍鼓与提示音依赖的 Web Audio 上下文及播放时钟。</small>
          </div>
          <div class="sc-actions">
            <button type="button" class="btn small milk" data-test-piano>♪ 弹一声琴</button>
            <button type="button" class="btn small ghost" data-test-drum>🥁 敲一下鼓</button>
            <span class="sc-judge">
              <button type="button" class="chip-btn" data-heard="synth:yes">听见了</button>
              <button type="button" class="chip-btn" data-heard="synth:no">没听见</button>
            </span>
          </div>
        </div>

        <div class="sc-row" data-row="zh">
          <div class="sc-info">
            <b>③ 中文讲解（A 组 C1 晓晓自然语音）</b>
            <small>音色：<code>zh-CN-XiaoxiaoNeural</code>（语速 −7%）。全站固定课程已本地预生成，动态新句自动脱敏合成缓存，仅断网时回退离线音。</small>
          </div>
          <div class="sc-actions">
            <button type="button" class="btn small milk speech-btn" data-test-zh-sample>▷ 听 C1 晓晓故事</button>
            <button type="button" class="btn small ghost speech-btn" data-test-zh-live>▷ 测中文算式朗读</button>
            <span class="sc-judge">
              <button type="button" class="chip-btn" data-heard="zh:yes">听见了</button>
              <button type="button" class="chip-btn" data-heard="zh:no">没听见</button>
            </span>
          </div>
        </div>

        <div class="sc-row" data-row="en">
          <div class="sc-info">
            <b>④ 英语示范（A 组 E3 Jenny 自然语音）</b>
            <small>音色：<code>en-US-JennyNeural</code>（美式，语速 −12%）。全站英语单词、日常短语与情景对话均使用自然语音。</small>
          </div>
          <div class="sc-actions">
            <button type="button" class="btn small milk speech-btn" data-test-en-sample>▷ 听 E3 Jenny 示范</button>
            <button type="button" class="btn small ghost speech-btn" data-test-en-live>▷ 测日常短语朗读</button>
            <span class="sc-judge">
              <button type="button" class="chip-btn" data-heard="en:yes">听见了</button>
              <button type="button" class="chip-btn" data-heard="en:no">没听见</button>
            </span>
          </div>
        </div>

        <div class="sc-row" data-row="device">
          <div class="sc-info">
            <b>⑤ 设备本地音色（断网兜底通道）</b>
            <small>当网络中断无法连接本机服务端时，调用平板/电脑自带的离线普通话音色。</small>
          </div>
          <div class="sc-actions">
            <select data-sc-voices aria-label="设备本地普通话音色" style="max-width:220px"></select>
            <button type="button" class="btn small ghost" data-test-device>▷ 听设备音色</button>
          </div>
        </div>
      </div>

      <div data-sc-follow style="margin-top:14px"></div>

      <div class="sc-advice hidden" data-sc-advice></div>

      <div class="sc-diag-grid" style="margin-top:16px">
        <div class="sc-diag-box">
          <h3>本机音频诊断摘要（不含任何隐私与录音）</h3>
          <div class="chips-wrap" data-sc-diag-chips></div>
        </div>
        <div class="sc-diag-box">
          <h3>iPad 主屏幕无声 3 步排查清单</h3>
          <ol class="sc-steps">
            <li>先打开 iPad 自带「音乐 / 播客」播一段确认有声的曲目；从右上角下滑打开<b>控制中心</b>，确认铃铛静音未开，且播放目标选的是 <b>iPad</b>（未误连蓝牙耳机或隔空播放）。</li>
            <li>不要删除主屏幕图标或清理网站数据（避免丢失浏览器本机特训纪录）。</li>
            <li>系统有声后，分别在 <b>Safari</b> 与<b>主屏幕图标</b>点上面的 ①②③④，记录哪几项「听见了 / 没听见」。</li>
          </ol>
        </div>
      </div>
    </section>`;

  const statusEl = root.querySelector("[data-sc-status]");
  const adviceEl = root.querySelector("[data-sc-advice]");
  const diagChipsEl = root.querySelector("[data-sc-diag-chips]");
  const voiceSelect = root.querySelector("[data-sc-voices]");

  const setStatus = (msg, isWarn = false) => {
    if (!statusEl || disposed) return;
    statusEl.textContent = msg;
    statusEl.classList.toggle("warn", Boolean(isWarn));
    paintDiag();
  };

  const populateDeviceVoices = () => {
    if (!voiceSelect || disposed) return;
    const opts = listLocalDeviceVoices("zh");
    voiceSelect.replaceChildren();
    if (!opts.length) {
      voiceSelect.add(new Option("当前设备未暴露本地普通话音色", ""));
      return;
    }
    opts.forEach((v) => voiceSelect.add(new Option(`${v.name} (${v.lang})`, v.voiceURI)));
  };

  const paintDiag = () => {
    if (!diagChipsEl || disposed) return;
    const d = getAudioDiagnostics();
    const packText = serverMeta
      ? `本地自然语音包 ${serverMeta.pregenerated_ready} 条 / 动态自然语音 ${serverMeta.neural_runtime_available ? "已就绪" : "关闭"} / 离线兜底 ${serverMeta.local_fallback_engine || "无"}`
      : "正在读取音源配置…";
    const items = [
      `资源版本：${d.version}`,
      `入口模式：${d.displayMode === "standalone" ? "主屏幕应用 (standalone)" : "浏览器标签页 (browser)"}`,
      `WebAudio 状态：${d.ctxState}`,
      `最近音源：${d.ttsSource === "none" ? "尚未播放" : `${d.ttsSource} (${d.ttsVoice})`}`,
      `服务端音源：${packText}`,
      `提示音开关：${sfxEnabled() ? "开启" : "已静音（不影响朗读与琴键）"}`,
      `最近耗时：${d.lastLatencyMs ? `${d.lastLatencyMs} ms` : "—"}`,
      `最近错误码：${d.lastErrorCode || "无"}`,
    ];
    diagChipsEl.innerHTML = items.map((t) => `<span class="chip">${esc(t)}</span>`).join("");
  };

  const updateAdvice = () => {
    if (!adviceEl || disposed) return;
    const vals = Object.values(heardState).filter((v) => v !== null);
    if (!vals.length) {
      adviceEl.classList.add("hidden");
      return;
    }
    adviceEl.classList.remove("hidden");
    if (heardState.media === false && heardState.synth === false) {
      adviceEl.innerHTML = `<b>排查建议：</b>① 静态短音与 ② 合成琴声都未听见，优先检查 iPad 控制中心的<b>媒体音量、静音开关与蓝牙/隔空播放输出目标</b>，并在系统自带音乐 App 中核对扬声器是否出声。`;
    } else if (heardState.media === true && heardState.synth === false) {
      adviceEl.innerHTML = `<b>排查建议：</b>原生媒体有声但 Web Audio 琴声无声，说明 Web Audio 上下文在当前入口被挂起或中断。请锁屏再亮屏后重新点一次「♪ 弹一声琴」观察是否恢复。`;
    } else if ((heardState.media === true || heardState.synth === true) && (heardState.zh === false || heardState.en === false)) {
      adviceEl.innerHTML = `<b>排查建议：</b>本机短音/琴声正常但语音朗读未听见，请查看上方「最近错误码」（如登录 401 过期、网络超时或解码回退），再点一次朗读按钮重试。`;
    } else if (Object.values(heardState).every((v) => v === true || v === null) && vals.some(Boolean)) {
      adviceEl.innerHTML = `<b>自检记录：</b>已勾选听见的项目输出正常！如在课堂中遇到听不清的题，随时可点题目旁的「▷ 再听一遍」或切换文字提示。`;
    } else {
      adviceEl.innerHTML = `<b>自检记录：</b>已记录你的听感反馈，可继续点击其余项目逐路核对。`;
    }
  };

  populateDeviceVoices();
  if (typeof window !== "undefined" && window.speechSynthesis) {
    try { window.speechSynthesis.addEventListener("voiceschanged", populateDeviceVoices); } catch { /* 忽略 */ }
  }

  api("/api/tts/meta").then((m) => {
    serverMeta = m;
    paintDiag();
  }).catch(() => {
    paintDiag();
  });

  const cleanupFollow = mountInlineFollowRead(root.querySelector("[data-sc-follow]"), {
    targetText: "Good morning! How are you?",
    subText: "⑥ 跟读回放通道测试：先点示范，再录音并点「听我的回放」确认录音与播放链路。",
    phrases: ["Good morning!", "How are you?"],
  });

  const stopBtn = root.querySelector("[data-sc-stop]");
  if (stopBtn) stopBtn.onclick = () => { stopAllAudio("sound_check_stop"); setStatus("已停止当前播放。"); };

  const backBtn = root.querySelector("[data-sc-back]");
  if (backBtn && onBack) backBtn.onclick = () => { stopAllAudio("sound_check_back"); onBack(); };

  root.querySelector("[data-test-media]").onclick = async () => {
    setStatus("正在播放静态三音风铃…");
    const r = await playNativeMedia(getEmbeddedSoftChimeUri(), {
      mimeType: "audio/wav",
      channel: "sfx",
      onEnded: () => setStatus("① 静态短音播放结束。亲耳听到了吗？请在右侧点「听见了 / 没听见」。"),
    });
    if (!r.ok) setStatus(`① 静态短音未能启动：${r.reason || r.code}`, true);
    else setStatus("① 播放器已启动三音风铃，请以耳朵实际听感为准。");
  };

  root.querySelector("[data-test-piano]").onclick = async () => {
    stopAllAudio("piano_test");
    const r = await playPianoNote(392.0, 0.75);
    if (!r.ok) setStatus(`② 合成琴声未启动：${r.reason || r.code}`, true);
    else setStatus("② Web Audio 琴声（G4）已触发且时钟正常推进，请确认是否听见。");
  };

  root.querySelector("[data-test-drum]").onclick = async () => {
    stopAllAudio("drum_test");
    const r = await playDrumBeat(true);
    if (!r.ok) setStatus(`② 节拍鼓未启动：${r.code}`, true);
    else setStatus("② Web Audio 节拍强拍“咚”已触发，请确认是否听见。");
  };

  root.querySelector("[data-test-zh-sample]").onclick = async () => {
    resetSpeechCooldown();
    setStatus("正在请求中文 C1 晓晓预置样音…");
    const r = await speakAsync(SAMPLE_ZH_C1, { lang: "zh-CN" });
    if (!r.ok) setStatus(`③ 中文样音未启动：${r.message || r.code}`, true);
    else setStatus(`③ 中文样音正在播放 · ${describeSource(r)}`);
  };

  root.querySelector("[data-test-zh-live]").onclick = async () => {
    resetSpeechCooldown();
    setStatus("正在测试中文算式实时合成（8 + 2 = 10）…");
    const r = await speakAsync(SAMPLE_ZH_DYNAMIC, { lang: "zh-CN" });
    if (!r.ok) setStatus(`③ 中文算式朗读未启动：${r.message || r.code}`, true);
    else setStatus(`③ 中文算式正在播放 · ${describeSource(r)}`);
  };

  root.querySelector("[data-test-en-sample]").onclick = async () => {
    resetSpeechCooldown();
    setStatus("正在请求英语 E3 Jenny 预置样音…");
    const r = await speakAsync(SAMPLE_EN_E3, { lang: "en-US" });
    if (!r.ok) setStatus(`④ 英语样音未启动：${r.message || r.code}`, true);
    else setStatus(`④ 英语样音正在播放 · ${describeSource(r)}`);
  };

  root.querySelector("[data-test-en-live]").onclick = async () => {
    resetSpeechCooldown();
    setStatus("正在测试英语日常短语实时合成…");
    const r = await speakAsync(SAMPLE_EN_DYNAMIC, { lang: "en-US" });
    if (!r.ok) setStatus(`④ 英语朗读未启动：${r.message || r.code}`, true);
    else setStatus(`④ 英语短语正在播放 · ${describeSource(r)}`);
  };

  root.querySelector("[data-test-device]").onclick = async () => {
    const uri = voiceSelect ? voiceSelect.value : "";
    if (!uri) {
      setStatus("⑤ 当前浏览器没有可用的本地普通话音色，请优先使用上方服务端语音。", true);
      return;
    }
    setStatus("正在调用设备本地普通话音色…");
    const r = await playBrowserTts("看，这儿有八颗星星。还差几颗，就能凑成十呢？", { en: false, voiceURI: uri });
    if (!r.ok) setStatus(`⑤ 设备音色未启动：${r.message || r.code}`, true);
    else setStatus(`⑤ 正在使用设备本地音色（${r.voice}）。`);
  };

  root.querySelectorAll("[data-heard]").forEach((btn) => {
    btn.onclick = () => {
      const [key, val] = btn.dataset.heard.split(":");
      heardState[key] = val === "yes";
      const row = root.querySelector(`[data-row="${key}"]`);
      if (row) {
        row.querySelectorAll("[data-heard]").forEach((b) => b.classList.toggle("on", b === btn));
      }
      updateAdvice();
    };
  });

  paintDiag();

  return () => {
    disposed = true;
    cleanupFollow();
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try { window.speechSynthesis.removeEventListener("voiceschanged", populateDeviceVoices); } catch { /* 忽略 */ }
    }
  };
}
