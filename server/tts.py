"""零依赖本地语音合成（TTS）与磁盘缓存。

在 Windows 本机优先使用内置 PowerShell + .NET System.Speech（失败时自动回退 COM SAPI.SpVoice）
离线合成 WAV 语音并缓存至 data/tts_cache/，确保 Chrome/Edge/Safari/iOS/Android/微信全端有声。
"""

from __future__ import annotations

import base64
import hashlib
import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path

MAX_TEXT_LEN = 300
MAX_CACHE_FILES = 1500
_SYNTH_LOCK = threading.Lock()
_EMOJI_RE = re.compile(r"[\U00010000-\U0010FFFF\u2600-\u27BF\uFE0F]")
_WS_RE = re.compile(r"\s+")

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
        env = os.environ.copy()
        env["TTS_TEXT_B64"] = base64.b64encode(text.encode("utf-8")).decode("ascii")
        env["TTS_OUT_B64"] = base64.b64encode(str(out_path).encode("utf-8")).decode("ascii")
        env["TTS_LANG"] = lang
        cmd = ["powershell", "-NoProfile", "-NonInteractive", "-Command", _WIN_PS_SCRIPT]
        res = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=15, check=False)
    elif engine == "macos-say":
        voice = "Samantha" if lang.startswith("en") else "Tingting"
        cmd = ["say", "-v", voice, "-o", str(out_path), "--data-format=LEI16@16000", "--file-format=WAVE", text]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
    else:
        voice = "en-us" if lang.startswith("en") else "cmn"
        cmd = [engine, "-v", voice, "-s", "145", "-w", str(out_path), text]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)

    if res.returncode != 0 or not out_path.exists() or out_path.stat().st_size < 44:
        out_path.unlink(missing_ok=True)
        err = (res.stderr or res.stdout or "").strip()[:200]
        raise TTSUnavailableError(f"语音合成失败：{err or '无音频输出'}")


def synthesize_wav(data_dir: Path, text: str, lang: str = "auto") -> Path:
    """合成或复用缓存的 WAV 语音文件并返回路径。"""
    cleaned = clean_text(text)
    resolved = resolve_lang(cleaned, lang)
    cache_dir = data_dir / "tts_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(f"{resolved}|{cleaned}".encode("utf-8")).hexdigest()[:24]
    target = cache_dir / f"{digest}.wav"
    if target.exists() and target.stat().st_size >= 44:
        return target

    with _SYNTH_LOCK:
        if target.exists() and target.stat().st_size >= 44:
            return target
        tmp = cache_dir / f"{digest}.{os.getpid()}.{threading.get_ident()}.tmp.wav"
        try:
            _synthesize_to_file(cleaned, resolved, tmp)
            os.replace(tmp, target)
            _prune_cache(cache_dir)
        finally:
            tmp.unlink(missing_ok=True)
    return target
