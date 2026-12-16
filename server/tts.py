"""零依赖本地语音合成（TTS）、预生成自然语音包优先命中与版本化磁盘缓存。

核心机制：
1. A 组目标音源基准：中文 C1 晓晓 `zh-CN-XiaoxiaoNeural`（语速 -7%），
   英文 E3 Jenny `en-US-JennyNeural`（语速 -12%），音高自然（+0Hz）。
2. 固定课程优先查询 `content/audio/voice_manifest.json` 中的已授权本地预生成音频；
   未收录条目与动态文本自动回退至本机离线语音（Windows 常驻 PowerShell System.Speech / SAPI），
   并在返回元数据中明确标注实际音源与回退状态（绝不冒称未生成的条目为 C1/E3）。
3. 常驻后台工作进程配备独立读取线程与严格超时（防管道挂死阻塞点读），
   缓存键纳入语言、目标音色、语速、资源版本与引擎标识，避免更换音色后命中旧缓存。
4. 中文数学算式自动口语化（如 `8 + 2 = 10` 读作 `8加2等于10`），不生硬念出符号与界面标签。
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

MAX_TEXT_LEN = 300
MAX_CACHE_FILES = 2400
ASSET_VERSION = "v3.8-a1"
WORKER_START_TIMEOUT = 5.0
WORKER_SPEAK_TIMEOUT = 6.5

TARGET_VOICES: dict[str, dict[str, str]] = {
    "zh-CN": {
        "id": "zh-CN-XiaoxiaoNeural",
        "label": "C1 晓晓",
        "rate": "-7%",
        "pitch": "+0Hz",
        "fallback_rate": "-1",
    },
    "en-US": {
        "id": "en-US-JennyNeural",
        "label": "E3 Jenny",
        "rate": "-12%",
        "pitch": "+0Hz",
        "fallback_rate": "-2",
    },
}

_SYNTH_LOCK = threading.Lock()
_MANIFEST_LOCK = threading.Lock()
_MANIFEST_CACHE: dict[str, tuple[float, dict[str, dict[str, Any]], dict[str, Any]]] = {}

_EMOJI_RE = re.compile(r"[\U00010000-\U0010FFFF\u2600-\u27BF\uFE0F]")
_WS_RE = re.compile(r"\s+")
_APOS_RE = re.compile(r"[’`]")

# 中文算式口语化正则：仅在数字或问号之间替换运算符，避免误伤普通连字符或英文
_ZH_ADD_RE = re.compile(r"(?<=[0-9？\?])\s*[+＋]\s*(?=[0-9？\?])")
_ZH_SUB_RE = re.compile(r"(?<=[0-9？\?])\s*[-−－]\s*(?=[0-9？\?])")
_ZH_MUL_RE = re.compile(r"(?<=[0-9？\?])\s*[×✕\*]\s*(?=[0-9？\?])")
_ZH_DIV_RE = re.compile(r"(?<=[0-9？\?])\s*[÷/]\s*(?=[0-9？\?])")
_ZH_EQ_Q_RE = re.compile(r"\s*[=＝]\s*[\?？]")
_ZH_EQ_RE = re.compile(r"(?<=[0-9？\?加减乘除几])\s*[=＝]\s*(?=[0-9？\?])")
_ZH_UNKNOWN_OP_RE = re.compile(r"(?<=[加减乘除等于])\s*[\?？]")
_ZH_ARROW_RE = re.compile(r"\s*[→➔➜▶]\s*")

# 常驻后台工作脚本：一次加载 System.Speech，循环读取 "B64_TEXT|B64_OUT|LANG" 毫秒级合成
_WIN_DAEMON_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding  = [System.Text.Encoding]::ASCII
[Console]::OutputEncoding = [System.Text.Encoding]::ASCII
Add-Type -AssemblyName System.Speech
$synth = New-Object -TypeName System.Speech.Synthesis.SpeechSynthesizer
$fmt = $null
try {
  $fmt = New-Object -TypeName System.Speech.AudioFormat.SpeechAudioFormatInfo -ArgumentList @(
    16000,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono
  )
} catch {
  $fmt = $null
}
$voices = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq "QUIT") { break }
  try {
    $parts = $line -split '\|', 3
    if ($parts.Length -lt 3) {
      [Console]::Out.WriteLine("ERR:bad_args")
      [Console]::Out.Flush()
      continue
    }
    $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($parts[0]))
    $out  = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($parts[1]))
    $lang = $parts[2]
    $prefix = ($lang -split '-')[0]

    $pick = $voices | Where-Object { $_.Culture.Name -ieq $lang } | Select-Object -First 1
    if (-not $pick) {
      $pick = $voices | Where-Object { $_.Culture.Name -like "$prefix*" } | Select-Object -First 1
    }
    if ($pick) { $synth.SelectVoice($pick.Name) }
    if ($prefix -ieq 'en') { $synth.Rate = -2 } else { $synth.Rate = -1 }
    $synth.Volume = 100

    if ($null -ne $fmt) {
      $synth.SetOutputToWaveFile($out, $fmt)
    } else {
      $synth.SetOutputToWaveFile($out)
    }
    $synth.Speak($text)
    $synth.SetOutputToNull()
    [Console]::Out.WriteLine("OK")
    [Console]::Out.Flush()
  } catch {
    try { $synth.SetOutputToNull() } catch {}
    $msg = ($_.Exception.Message -replace '[\r\n]+', ' ')
    [Console]::Out.WriteLine("ERR:$msg")
    [Console]::Out.Flush()
  }
}
$synth.Dispose()
"""

# 单次兜底脚本（System.Speech + SAPI.SpVoice COM 双保险）
_WIN_PS_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:TTS_TEXT_B64))
$out  = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:TTS_OUT_B64))
$lang = $env:TTS_LANG
$prefix = ($lang -split '-')[0]
$done = $false

try {
  Add-Type -AssemblyName System.Speech
  $synth = New-Object -TypeName System.Speech.Synthesis.SpeechSynthesizer
  try {
    $voices = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo })
    $pick = $voices | Where-Object { $_.Culture.Name -ieq $lang } | Select-Object -First 1
    if (-not $pick) {
      $pick = $voices | Where-Object { $_.Culture.Name -like "$prefix*" } | Select-Object -First 1
    }
    if ($pick) { $synth.SelectVoice($pick.Name) }
    if ($prefix -ieq 'en') { $synth.Rate = -2 } else { $synth.Rate = -1 }
    $synth.Volume = 100
    $synth.SetOutputToWaveFile($out)
    $synth.Speak($text)
    $synth.SetOutputToNull()
    $done = $true
  } finally {
    $synth.Dispose()
  }
} catch {
  $done = $false
}

if (-not $done -or -not (Test-Path -LiteralPath $out) -or ((Get-Item -LiteralPath $out).Length -lt 44)) {
  $sp = New-Object -ComObject SAPI.SpVoice
  $st = New-Object -ComObject SAPI.SpFileStream
  try {
    $want = if ($prefix -ieq 'en') { '409' } else { '804' }
    foreach ($v in $sp.GetVoices()) {
      if ($v.GetAttribute('Language') -match $want) {
        $sp.Voice = $v
        break
      }
    }
    if ($prefix -ieq 'en') { $sp.Rate = -2 } else { $sp.Rate = -1 }
    $sp.Volume = 100
    $st.Open($out, 3, $false)
    $sp.AudioOutputStream = $st
    [void]$sp.Speak($text)
  } finally {
    try { $st.Close() } catch {}
  }
}
"""


class TTSError(ValueError):
    """输入不合法或合成失败。"""


class TTSUnavailableError(RuntimeError):
    """当前运行环境无可用的本机语音合成引擎。"""


@dataclass(frozen=True)
class TTSResult:
    """语音合成或预生成音频命中结果。"""

    path: Path
    media_type: str
    lang: str
    source: str          # "pregenerated" | "local-fallback"
    actual_voice: str    # e.g. "zh-CN-XiaoxiaoNeural" or "local-windows-sapi"
    target_voice: str    # "zh-CN-XiaoxiaoNeural" | "en-US-JennyNeural"
    target_rate: str     # "-7%" | "-12%"
    is_fallback: bool
    cache_key: str


class _WinTTSWorker:
    """Windows 常驻 PowerShell 语音合成守护进程（带独立读取线程与严格超时保护）。"""

    def __init__(self) -> None:
        self._proc: subprocess.Popen[str] | None = None
        self._lines: queue.Queue[str | None] | None = None
        self._lock = threading.Lock()

    @staticmethod
    def _stdout_reader(stdout: Any, out_q: queue.Queue[str | None]) -> None:
        try:
            while True:
                line = stdout.readline()
                if not line:
                    out_q.put(None)
                    break
                out_q.put(line.strip())
        except Exception:
            out_q.put(None)

    def _read_line(self, timeout: float) -> str | None:
        if self._lines is None:
            return None
        try:
            return self._lines.get(timeout=timeout)
        except queue.Empty:
            return None

    def _ensure_started(self, start_timeout: float = WORKER_START_TIMEOUT) -> subprocess.Popen[str] | None:
        if self._proc is not None and self._proc.poll() is None:
            return self._proc
        self.close()
        try:
            proc = subprocess.Popen(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WIN_DAEMON_SCRIPT],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="ascii",
                bufsize=1,
            )
            q: queue.Queue[str | None] = queue.Queue()
            t = threading.Thread(target=self._stdout_reader, args=(proc.stdout, q), daemon=True)
            t.start()
            self._proc = proc
            self._lines = q
            ready = self._read_line(start_timeout)
            if ready != "READY":
                self.close()
                return None
            return proc
        except OSError:
            self.close()
            return None

    def speak_to_file(
        self,
        text: str,
        lang: str,
        out_path: Path,
        timeout: float = WORKER_SPEAK_TIMEOUT,
    ) -> bool:
        """通过常驻管道合成 WAV；若超时或异常则终止常驻进程并返回 False 交由单次脚本兜底。"""
        with self._lock:
            proc = self._ensure_started()
            if not proc or not proc.stdin:
                return False
            t_b64 = base64.b64encode(text.encode("utf-8")).decode("ascii")
            o_b64 = base64.b64encode(str(out_path).encode("utf-8")).decode("ascii")
            try:
                proc.stdin.write(f"{t_b64}|{o_b64}|{lang}\n")
                proc.stdin.flush()
                reply = self._read_line(timeout)
            except OSError:
                self.close()
                return False
            if reply == "OK" and out_path.exists() and out_path.stat().st_size >= 44:
                return True
            # reply 为 None 表示超时或管道已断开，立即重启常驻进程防止后续请求挂起
            if reply is None:
                self.close()
            return False

    def close(self) -> None:
        proc, self._proc = self._proc, None
        self._lines = None
        if not proc:
            return
        try:
            if proc.stdin and proc.poll() is None:
                proc.stdin.write("QUIT\n")
                proc.stdin.flush()
                proc.wait(timeout=1.2)
        except Exception:
            pass
        finally:
            if proc.poll() is None:
                try:
                    proc.kill()
                except OSError:
                    pass


_WIN_WORKER = _WinTTSWorker()


def shutdown_worker() -> None:
    """应用退出时优雅关闭常驻 TTS 进程。"""
    _WIN_WORKER.close()


def clean_text(text: str) -> str:
    """清理表情符号与多余空白，并校验长度。"""
    cleaned = _WS_RE.sub(" ", _EMOJI_RE.sub(" ", text or "")).strip()
    if not cleaned:
        raise TTSError("朗读内容不能为空")
    if len(cleaned) > MAX_TEXT_LEN:
        cleaned = cleaned[:MAX_TEXT_LEN].strip()
    return cleaned


def resolve_lang(text: str, lang: str = "auto") -> str:
    """规范化语言代码：仅支持 zh-CN / en-US，auto 时按文本字符自动判断。"""
    raw = (lang or "auto").strip().lower()
    if raw in ("en", "en-us", "en-gb"):
        return "en-US"
    if raw in ("zh", "zh-cn", "zh-tw"):
        return "zh-CN"
    has_cjk = any("\u4e00" <= ch <= "\u9fff" for ch in text)
    has_latin = any(ch.isascii() and ch.isalpha() for ch in text)
    return "en-US" if (has_latin and not has_cjk) else "zh-CN"


def normalize_for_speech(cleaned: str, lang: str) -> str:
    """把界面算式与符号转换为适合儿童听讲的自然口语文本（英文保持原词句）。"""
    if lang.startswith("en"):
        return cleaned
    s = cleaned
    s = _ZH_UNKNOWN_OP_RE.sub("几", s)
    s = re.sub(r"[\?？](?=\s*[+＋\-−－×✕\*÷/=＝])", "几", s)
    s = _ZH_ADD_RE.sub("加", s)
    s = _ZH_SUB_RE.sub("减", s)
    s = _ZH_MUL_RE.sub("乘", s)
    s = _ZH_DIV_RE.sub("除以", s)
    s = _ZH_EQ_Q_RE.sub("等于几", s)
    s = _ZH_EQ_RE.sub("等于", s)
    s = _ZH_UNKNOWN_OP_RE.sub("几", s)
    s = _ZH_ARROW_RE.sub("，再到", s)
    s = _WS_RE.sub(" ", s).strip()
    return s or cleaned


def _manifest_lookup_key(lang: str, text: str) -> str:
    norm = _APOS_RE.sub("'", clean_text(text))
    return f"{lang}|{norm}"


def backend_engine() -> str | None:
    """检测当前操作系统可用的零依赖本机 TTS 引擎名称。"""
    if sys.platform == "win32":
        return "windows-sapi" if shutil.which("powershell") else None
    if sys.platform == "darwin":
        return "macos-say" if shutil.which("say") else None
    if shutil.which("espeak-ng"):
        return "espeak-ng"
    if shutil.which("espeak"):
        return "espeak"
    return None


def build_cache_key(lang: str, spoken_text: str, engine: str | None = None) -> str:
    """生成包含语言、目标音色、合成基准语速、资源版本与引擎的确定性缓存键。"""
    tv = TARGET_VOICES.get(lang, TARGET_VOICES["zh-CN"])
    eng = engine or backend_engine() or "none"
    raw_key = f"{ASSET_VERSION}|{lang}|{tv['id']}|{tv['rate']}|{eng}|{spoken_text}"
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:28]


def _load_voice_manifest(content_dir: Path | None) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    if not content_dir:
        return {}, {}
    manifest_path = content_dir / "audio" / "voice_manifest.json"
    if not manifest_path.is_file():
        return {}, {}
    key = str(manifest_path.resolve())
    try:
        mtime = manifest_path.stat().st_mtime
    except OSError:
        return {}, {}
    with _MANIFEST_LOCK:
        cached = _MANIFEST_CACHE.get(key)
        if cached and cached[0] == mtime:
            return cached[1], cached[2]
        try:
            raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}, {}
        table: dict[str, dict[str, Any]] = {}
        audio_root = content_dir / "audio"
        for it in raw.get("items", []):
            if not isinstance(it, dict) or not it.get("text") or not it.get("file"):
                continue
            lang = resolve_lang(str(it["text"]), str(it.get("lang", "auto")))
            rel = str(it["file"]).replace("\\", "/").lstrip("/")
            fpath = (audio_root / rel).resolve()
            # 严格限制在 content/audio 目录内，防止路径穿越
            if not str(fpath).startswith(str(audio_root.resolve())) or not fpath.is_file():
                continue
            if fpath.stat().st_size < 44:
                continue
            table[_manifest_lookup_key(lang, str(it["text"]))] = {
                **it,
                "lang": lang,
                "abs_path": fpath,
            }
        meta = {
            "asset_version": str(raw.get("asset_version", ASSET_VERSION)),
            "profile_name": str(raw.get("profile_name", "")),
            "pregenerated_count": len(table),
        }
        _MANIFEST_CACHE[key] = (mtime, table, meta)
        return table, meta


def voice_pack_status(content_dir: Path | None = None) -> dict[str, Any]:
    """返回当前目标音色配置、预生成音频包就绪条数与本机回退引擎状态（不含任何隐私路径）。"""
    table, meta = _load_voice_manifest(content_dir)
    eng = backend_engine()
    return {
        "asset_version": meta.get("asset_version", ASSET_VERSION),
        "profile_name": meta.get("profile_name", "A组温暖老师型（C1晓晓 + E3 Jenny）"),
        "target_voices": {
            k: {"id": v["id"], "label": v["label"], "rate": v["rate"], "pitch": v["pitch"]}
            for k, v in TARGET_VOICES.items()
        },
        "pregenerated_ready": len(table),
        "local_fallback_engine": eng,
        "local_fallback_available": bool(eng),
    }


def _prune_cache(cache_dir: Path) -> None:
    files = [p for p in cache_dir.glob("*.wav") if p.is_file()]
    if len(files) <= MAX_CACHE_FILES:
        return
    files.sort(key=lambda p: p.stat().st_mtime)
    for old in files[: len(files) - MAX_CACHE_FILES]:
        try:
            old.unlink(missing_ok=True)
        except OSError:
            pass


def _synthesize_to_file(text: str, lang: str, out_path: Path) -> None:
    engine = backend_engine()
    if not engine:
        raise TTSUnavailableError("当前服务器未安装本地语音合成引擎")

    if engine == "windows-sapi":
        # 优先使用带读取超时保护的常驻工作进程；若失败或超时则自动回退单次 PowerShell + COM SAPI 双保险
        if _WIN_WORKER.speak_to_file(text, lang, out_path):
            return
        env = os.environ.copy()
        env["TTS_TEXT_B64"] = base64.b64encode(text.encode("utf-8")).decode("ascii")
        env["TTS_OUT_B64"] = base64.b64encode(str(out_path).encode("utf-8")).decode("ascii")
        env["TTS_LANG"] = lang
        cmd = ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WIN_PS_SCRIPT]
        try:
            res = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=12, check=False)
        except subprocess.TimeoutExpired as e:
            out_path.unlink(missing_ok=True)
            raise TTSUnavailableError("本机语音合成超时，请稍后重试") from e
    elif engine == "macos-say":
        voice = "Samantha" if lang.startswith("en") else "Tingting"
        cmd = ["say", "-v", voice, "-o", str(out_path), "--data-format=LEI16@16000", "--file-format=WAVE", text]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=12, check=False)
    else:
        voice = "en-us" if lang.startswith("en") else "cmn"
        cmd = [engine, "-v", voice, "-s", "145", "-w", str(out_path), text]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=12, check=False)

    if res.returncode != 0 or not out_path.exists() or out_path.stat().st_size < 44:
        out_path.unlink(missing_ok=True)
        err = (res.stderr or res.stdout or "").strip()[:200]
        raise TTSUnavailableError(f"语音合成失败：{err or '无音频输出'}")


def synthesize_audio(
    data_dir: Path,
    text: str,
    lang: str = "auto",
    content_dir: Path | None = None,
) -> TTSResult:
    """优先命中本地预生成 C1/E3 音频；未命中时使用本机离线引擎合成版本化缓存 WAV 并明确标注回退。"""
    cleaned = clean_text(text)
    resolved = resolve_lang(cleaned, lang)
    tv = TARGET_VOICES[resolved]

    # 1. 查找已授权预生成音频清单
    table, meta = _load_voice_manifest(content_dir)
    hit = table.get(_manifest_lookup_key(resolved, cleaned))
    if hit:
        fpath: Path = hit["abs_path"]
        media = "audio/mpeg" if fpath.suffix.lower() == ".mp3" else "audio/wav"
        voice_id = str(hit.get("voice") or tv["id"])
        rate_str = str(hit.get("rate") or tv["rate"])
        ver = str(meta.get("asset_version", ASSET_VERSION))
        ckey = hashlib.sha256(f"pre|{ver}|{resolved}|{voice_id}|{rate_str}|{cleaned}".encode("utf-8")).hexdigest()[:28]
        return TTSResult(
            path=fpath,
            media_type=media,
            lang=resolved,
            source="pregenerated",
            actual_voice=voice_id,
            target_voice=tv["id"],
            target_rate=rate_str,
            is_fallback=False,
            cache_key=ckey,
        )

    # 2. 回退本机离线合成（算式口语化 + 版本化缓存键）
    spoken = normalize_for_speech(cleaned, resolved)
    eng = backend_engine()
    digest = build_cache_key(resolved, spoken, engine=eng)
    cache_dir = data_dir / "tts_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / f"{digest}.wav"

    if not (target.exists() and target.stat().st_size >= 44):
        with _SYNTH_LOCK:
            if not (target.exists() and target.stat().st_size >= 44):
                tmp = cache_dir / f"{digest}.{os.getpid()}.{threading.get_ident()}.tmp.wav"
                try:
                    _synthesize_to_file(spoken, resolved, tmp)
                    os.replace(tmp, target)
                    _prune_cache(cache_dir)
                finally:
                    tmp.unlink(missing_ok=True)

    return TTSResult(
        path=target,
        media_type="audio/wav",
        lang=resolved,
        source="local-fallback",
        actual_voice=f"local-{eng or 'tts'}-{resolved}",
        target_voice=tv["id"],
        target_rate=tv["rate"],
        is_fallback=True,
        cache_key=digest,
    )


def synthesize_wav(data_dir: Path, text: str, lang: str = "auto") -> Path:
    """向后兼容入口：合成或复用本机缓存的 WAV 文件并返回路径。"""
    cleaned = clean_text(text)
    resolved = resolve_lang(cleaned, lang)
    spoken = normalize_for_speech(cleaned, resolved)
    eng = backend_engine()
    digest = build_cache_key(resolved, spoken, engine=eng)
    cache_dir = data_dir / "tts_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / f"{digest}.wav"
    if target.exists() and target.stat().st_size >= 44:
        return target

    with _SYNTH_LOCK:
        if target.exists() and target.stat().st_size >= 44:
            return target
        tmp = cache_dir / f"{digest}.{os.getpid()}.{threading.get_ident()}.tmp.wav"
        try:
            _synthesize_to_file(spoken, resolved, tmp)
            os.replace(tmp, target)
            _prune_cache(cache_dir)
        finally:
            tmp.unlink(missing_ok=True)
    return target
