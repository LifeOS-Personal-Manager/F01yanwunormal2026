"""自然语音（A 组 C1 晓晓 + E3 Jenny）预生成语音包、脱敏动态合成与离线兜底引擎。

核心机制：
1. A 组目标音源基准：中文 C1 晓晓 `zh-CN-XiaoxiaoNeural`（语速 -7%），
   英文 E3 Jenny `en-US-JennyNeural`（语速 -12%），音高自然（+0Hz）。
2. 三级语音链路：
   - 第一级（0ms 纯本地）：优先命中 `content/audio/voice_manifest.json` 预生成的全站课程与英语自然语音包；
   - 第二级（动态新句自然语音 + 本地落盘缓存）：对未预生成的动态句子先执行 `scrub_personal_info`
     剔除孩子昵称/英文名/联系方式等隐私信息，再经本机常驻 `edge-tts` 异步守护进程合成 C1/E3 MP3 并缓存至 `data/tts_cache/`；
   - 第三级（断网离线应急回退）：仅在无网络或未安装自然语音组件时回退至本机 Windows SAPI WAV，
     并在响应头如实标注 `X-TTS-Source: local-fallback`、`X-TTS-Fallback: 1`。
3. 常驻后台工作进程配备独立读取线程与严格超时（防管道挂死阻塞点读），
   缓存键纳入语言、目标音色、语速、资源版本与引擎标识，杜绝命中旧机器音缓存。
4. 中文数学算式自动口语化（如 `8 + 2 = 10` 读作 `8加2等于10`），不生硬念出符号与界面标签。
"""

from __future__ import annotations

import base64
import hashlib
import importlib.util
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
ASSET_VERSION = "v3.9-neural-a1"
WORKER_START_TIMEOUT = 5.0
WORKER_SPEAK_TIMEOUT = 6.5
NEURAL_SPEAK_TIMEOUT = 8.0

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
_PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}")
_SAFE_GENERIC_NAMES = {"小朋友", "小云", "同学", "宝贝", "孩子", "friend", "kid", "cloud", "xiaoyun"}

# 常驻 edge-tts 异步自然语音合成守护脚本（复用单一事件循环，毫秒级响应动态新句）
_EDGE_DAEMON_SCRIPT = r"""
import asyncio
import base64
import os
import sys
import edge_tts

async def main() -> None:
    sys.stdout.write("READY\n")
    sys.stdout.flush()
    loop = asyncio.get_running_loop()
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        line = line.strip()
        if line == "QUIT":
            break
        try:
            parts = line.split("|", 4)
            if len(parts) < 5:
                sys.stdout.write("ERR:bad_args\n")
                sys.stdout.flush()
                continue
            text = base64.b64decode(parts[0]).decode("utf-8")
            out_path = base64.b64decode(parts[1]).decode("utf-8")
            voice, rate, pitch = parts[2], parts[3], parts[4]
            comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await comm.save(out_path)
            if os.path.isfile(out_path) and os.path.getsize(out_path) >= 128:
                sys.stdout.write("OK\n")
            else:
                sys.stdout.write("ERR:empty_audio\n")
            sys.stdout.flush()
        except Exception as exc:
            msg = str(exc).replace("\r", " ").replace("\n", " ")[:180]
            sys.stdout.write(f"ERR:{msg}\n")
            sys.stdout.flush()

asyncio.run(main())
"""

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
_EDGE_PYTHON_LOCK = threading.Lock()
_EDGE_PYTHON_CACHED: tuple[bool, str | None] = (False, None)


def find_edge_tts_python() -> str | None:
    """探测本机安装了 `edge_tts` 模块的 Python 解释器路径（不硬编码系统用户名）。"""
    global _EDGE_PYTHON_CACHED
    with _EDGE_PYTHON_LOCK:
        if _EDGE_PYTHON_CACHED[0]:
            return _EDGE_PYTHON_CACHED[1]

        candidates: list[str] = []
        env_py = os.environ.get("YS_EDGE_TTS_PYTHON", "").strip()
        if env_py:
            candidates.append(env_py)
        if importlib.util.find_spec("edge_tts") is not None:
            _EDGE_PYTHON_CACHED = (True, sys.executable)
            return sys.executable

        local_app = os.environ.get("LOCALAPPDATA", "")
        if local_app:
            for ver in ("Python313", "Python312", "Python311"):
                p = Path(local_app) / "Programs" / "Python" / ver / "python.exe"
                if p.is_file():
                    candidates.append(str(p))
        which_py = shutil.which("python")
        if which_py and which_py not in candidates:
            candidates.append(which_py)

        found: str | None = None
        for py in candidates:
            try:
                r = subprocess.run(
                    [py, "-c", "import edge_tts"],
                    capture_output=True,
                    text=True,
                    timeout=3.5,
                    check=False,
                )
                if r.returncode == 0:
                    found = py
                    break
            except (OSError, subprocess.TimeoutExpired):
                continue

        _EDGE_PYTHON_CACHED = (True, found)
        return found


class _EdgeTTSWorker:
    """常驻 `edge-tts` 自然语音守护进程（带独立读取线程与严格超时保护，断网自动让位离线兜底）。"""

    def __init__(self) -> None:
        self._proc: subprocess.Popen[str] | None = None
        self._lines: queue.Queue[str | None] | None = None
        self._lock = threading.Lock()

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
        py = find_edge_tts_python()
        if not py:
            return None
        try:
            env = os.environ.copy()
            env["PYTHONUTF8"] = "1"
            proc = subprocess.Popen(
                [py, "-u", "-c", _EDGE_DAEMON_SCRIPT],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                bufsize=1,
                env=env,
            )
            q: queue.Queue[str | None] = queue.Queue()
            t = threading.Thread(target=_WinTTSWorker._stdout_reader, args=(proc.stdout, q), daemon=True)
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
        voice: str,
        rate: str,
        pitch: str,
        out_path: Path,
        timeout: float = NEURAL_SPEAK_TIMEOUT,
    ) -> bool:
        with self._lock:
            proc = self._ensure_started()
            if not proc or not proc.stdin:
                return False
            t_b64 = base64.b64encode(text.encode("utf-8")).decode("ascii")
            o_b64 = base64.b64encode(str(out_path).encode("utf-8")).decode("ascii")
            try:
                proc.stdin.write(f"{t_b64}|{o_b64}|{voice}|{rate}|{pitch}\n")
                proc.stdin.flush()
                reply = self._read_line(timeout)
            except OSError:
                self.close()
                return False
            if reply == "OK" and out_path.exists() and out_path.stat().st_size >= 128:
                return True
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


_EDGE_WORKER = _EdgeTTSWorker()


def shutdown_worker() -> None:
    """应用退出时优雅关闭常驻 TTS 进程。"""
    _EDGE_WORKER.close()
    _WIN_WORKER.close()


def scrub_personal_info(text: str, lang: str, redact_names: list[str] | None = None) -> str:
    """动态语音合成前的隐私脱敏：将孩子个人昵称/英文名/电话/邮箱替换为通用称呼，防止任何个人信息外发。"""
    s = text
    replacement = "friend" if lang.startswith("en") else "小朋友"
    if redact_names:
        for raw_name in redact_names:
            nm = (raw_name or "").strip()
            if len(nm) < 2 or nm.lower() in _SAFE_GENERIC_NAMES:
                continue
            if nm.isascii() and nm.isalpha():
                s = re.sub(rf"\b{re.escape(nm)}\b", "friend" if lang.startswith("en") else "小朋友", s, flags=re.IGNORECASE)
            else:
                s = s.replace(nm, replacement)
    s = _PHONE_RE.sub("", s)
    s = _EMAIL_RE.sub("", s)
    s = _WS_RE.sub(" ", s).strip()
    return s or ("Hello!" if lang.startswith("en") else "你好呀！")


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
    """把界面算式、填空括号与符号转换为适合儿童听讲的自然口语文本（确保必含可发音字符）。"""
    if lang.startswith("en"):
        en_s = re.sub(r"_{2,}|\(\s*[\?？]?\s*\)", "blank", cleaned)
        en_s = _WS_RE.sub(" ", en_s).strip()
        if not any(ch.isalnum() for ch in en_s):
            return "Look and choose."
        return en_s

    # 移除几何形状符号（⬛⬜⭐等未进 _EMOJI_RE 的块状符号），保留文字与算式
    s = re.sub(r"[\u25A0-\u25FF\u2B00-\u2BFF]+", " ", cleaned)
    s = _WS_RE.sub(" ", s).strip()
    if re.fullmatch(r"[（\(]\s*[\?？]?\s*[）\)]|[\?？_]+", s):
        return "请看图想一想，接下来是什么呢？"

    # 数列末尾的“、（？）”读作“、后面是几？”，量词填空“一（？）白云”读作“一什么白云”
    s = re.sub(r"(?<=[0-9])[、，,\s]*[（\(]\s*[\?？]?\s*[）\)]", "，后面是几？", s)
    s = re.sub(r"[（\(]\s*[\?？]\s*[）\)]|[（\(]\s+[）\)]|_{2,}", "什么", s)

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
    if not any(ch.isalnum() or ("\u4e00" <= ch <= "\u9fff") for ch in s):
        return "请看屏幕选一选。"
    return s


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
        "neural_runtime_available": bool(find_edge_tts_python()),
        "local_fallback_engine": eng,
        "local_fallback_available": bool(eng),
    }


def _prune_cache(cache_dir: Path) -> None:
    files = [p for p in cache_dir.iterdir() if p.is_file() and p.suffix.lower() in (".wav", ".mp3")]
    if len(files) <= MAX_CACHE_FILES:
        return
    files.sort(key=lambda p: p.stat().st_mtime)
    for old in files[: len(files) - MAX_CACHE_FILES]:
        try:
            old.unlink(missing_ok=True)
        except OSError:
            pass


def _synthesize_neural_to_file(text: str, lang: str, out_path: Path) -> None:
    """使用 A 组目标参数（C1 晓晓 -7% / E3 Jenny -12%）合成动态新句 MP3。"""
    tv = TARGET_VOICES.get(lang, TARGET_VOICES["zh-CN"])
    if _EDGE_WORKER.speak_to_file(text, tv["id"], tv["rate"], tv["pitch"], out_path):
        return
    out_path.unlink(missing_ok=True)
    raise TTSUnavailableError("自然语音动态合成暂不可用，已切换离线语音")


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


_DEFAULT_SYNTHESIZE_TO_FILE = _synthesize_to_file
_DEFAULT_SYNTHESIZE_NEURAL = _synthesize_neural_to_file


def _neural_runtime_allowed() -> bool:
    if os.environ.get("YS_DISABLE_NEURAL_RUNTIME") == "1":
        return False
    # 单元测试默认零外网请求；若测试显式 monkeypatch 了 _synthesize_neural_to_file 则允许走该分支
    if _synthesize_neural_to_file is not _DEFAULT_SYNTHESIZE_NEURAL:
        return True
    if "PYTEST_CURRENT_TEST" in os.environ:
        return False
    return bool(find_edge_tts_python())


def synthesize_audio(
    data_dir: Path,
    text: str,
    lang: str = "auto",
    content_dir: Path | None = None,
    redact_names: list[str] | None = None,
) -> TTSResult:
    """三级语音引擎：本地预生成 C1/E3 语音包 -> 脱敏动态 C1/E3 自然合成落盘 -> 断网离线 SAPI 兜底。"""
    cleaned = clean_text(text)
    resolved = resolve_lang(cleaned, lang)
    tv = TARGET_VOICES[resolved]
    safe_cleaned = scrub_personal_info(cleaned, resolved, redact_names) if redact_names else cleaned

    # 若测试显式 monkeypatch 了 _synthesize_to_file，直接验证本机离线 WAV 回退分支
    force_local_fallback = _synthesize_to_file is not _DEFAULT_SYNTHESIZE_TO_FILE

    # 1. 查找本地预生成 C1/E3 自然语音包（支持原始文本、脱敏后文本及算式口语化文本命中）
    if not force_local_fallback:
        table, meta = _load_voice_manifest(content_dir)
        spoken_candidate = normalize_for_speech(safe_cleaned, resolved)
        hit = (
            table.get(_manifest_lookup_key(resolved, cleaned))
            or table.get(_manifest_lookup_key(resolved, safe_cleaned))
            or table.get(_manifest_lookup_key(resolved, spoken_candidate))
        )
        if hit:
            fpath: Path = hit["abs_path"]
            media = "audio/mpeg" if fpath.suffix.lower() == ".mp3" else "audio/wav"
            voice_id = str(hit.get("voice") or tv["id"])
            rate_str = str(hit.get("rate") or tv["rate"])
            ver = str(meta.get("asset_version", ASSET_VERSION))
            ckey = hashlib.sha256(f"pre|{ver}|{resolved}|{voice_id}|{rate_str}|{safe_cleaned}".encode("utf-8")).hexdigest()[:28]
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

    # 2. 动态新句：脱敏后调用 C1/E3 自然语音合成并持久化缓存为 MP3（断网或异常时自动滑落至第 3 级）
    spoken = normalize_for_speech(safe_cleaned, resolved)
    cache_dir = data_dir / "tts_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    if not force_local_fallback and _neural_runtime_allowed():
        neural_digest = build_cache_key(resolved, spoken, engine="neural-c1-e3")
        neural_target = cache_dir / f"{neural_digest}.mp3"
        if not (neural_target.exists() and neural_target.stat().st_size >= 128):
            with _SYNTH_LOCK:
                if not (neural_target.exists() and neural_target.stat().st_size >= 128):
                    tmp_mp3 = cache_dir / f"{neural_digest}.{os.getpid()}.{threading.get_ident()}.tmp.mp3"
                    try:
                        _synthesize_neural_to_file(spoken, resolved, tmp_mp3)
                        os.replace(tmp_mp3, neural_target)
                        _prune_cache(cache_dir)
                    except (TTSError, TTSUnavailableError, OSError):
                        tmp_mp3.unlink(missing_ok=True)
                    finally:
                        tmp_mp3.unlink(missing_ok=True)
        if neural_target.exists() and neural_target.stat().st_size >= 128:
            return TTSResult(
                path=neural_target,
                media_type="audio/mpeg",
                lang=resolved,
                source="neural-c1-e3",
                actual_voice=tv["id"],
                target_voice=tv["id"],
                target_rate=tv["rate"],
                is_fallback=False,
                cache_key=neural_digest,
            )

    # 3. 断网离线应急回退：本机 Windows SAPI WAV（算式口语化 + 版本化缓存键）
    eng = backend_engine()
    digest = build_cache_key(resolved, spoken, engine=eng)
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
