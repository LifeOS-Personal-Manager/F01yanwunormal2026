"""权限：家长密码、孩子 PIN、会话令牌、登录失败锁定、只读分享令牌。"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from pathlib import Path

from .db import Database

SESSION_DAYS = {"child": 30, "parent": 7}
MAX_FAILS = 5
LOCK_SECONDS = 15 * 60
PBKDF2_ROUNDS = 200_000


class AuthError(Exception):
    """登录或权限校验失败。"""


def hash_secret(secret: str, salt: str | None = None) -> str:
    """用 PBKDF2-SHA256 生成“salt$hash”格式的哈希。"""
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", secret.encode(), salt.encode(), PBKDF2_ROUNDS).hex()
    return f"{salt}${digest}"


def verify_secret(secret: str, stored: str) -> bool:
    """校验明文与“salt$hash”是否匹配（常量时间比较）。"""
    try:
        salt, _ = stored.split("$", 1)
    except ValueError:
        return False
    return hmac.compare_digest(hash_secret(secret, salt), stored)


def ensure_credentials(db: Database, data_dir: Path) -> None:
    """首次运行时生成家长密码和孩子 PIN，明文只写入本机 data/初始密码.txt。"""
    if db.get_setting("parent_hash"):
        return
    parent_pw = secrets.token_urlsafe(8)
    child_pin = f"{secrets.randbelow(10000):04d}"
    db.set_setting("parent_hash", hash_secret(parent_pw))
    db.set_setting("child_hash", hash_secret(child_pin))
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "初始密码.txt").write_text(
        "言午的云学堂 · 初始登录信息（仅存本机，请登录家长端后修改）\n"
        f"家长密码：{parent_pw}\n孩子 PIN：{child_pin}\n",
        encoding="utf-8",
    )


def initial_password_exists(data_dir: Path) -> bool:
    """检查本机是否仍保留首次运行生成的初始密码文件（不读取其内容）。"""
    return (data_dir / "初始密码.txt").exists()


def set_secret(db: Database, role: str, secret: str, keep_token: str | None = None) -> None:
    """修改家长密码或孩子 PIN；同时吊销该角色其余旧会话并清除锁定状态。"""
    if role == "child" and not (secret.isdigit() and len(secret) == 4):
        raise AuthError("孩子 PIN 必须是 4 位数字")
    if role == "parent" and len(secret) < 8:
        raise AuthError("家长密码至少 8 位")
    if role not in ("child", "parent"):
        raise AuthError("未知角色")
    with db.transaction():
        db.set_setting(f"{role}_hash", hash_secret(secret))
        db.execute("DELETE FROM login_attempts WHERE role=?", (role,))
        if keep_token:
            db.execute("DELETE FROM sessions WHERE role=? AND token!=?", (role, keep_token))
        else:
            db.execute("DELETE FROM sessions WHERE role=?", (role,))


def login(db: Database, role: str, secret: str, now: float | None = None) -> str:
    """校验口令并创建会话，返回令牌；失败或锁定中抛 AuthError。"""
    now = now or time.time()
    if role not in ("child", "parent"):
        raise AuthError("未知角色")
    row = db.one("SELECT fails, locked_until FROM login_attempts WHERE role=?", (role,))
    if row and row["locked_until"] > now:
        mins = int((row["locked_until"] - now) // 60) + 1
        raise AuthError(f"尝试次数过多，请 {mins} 分钟后再试")
    stored = db.get_setting(f"{role}_hash", "")
    if not stored or not verify_secret(secret, stored):
        fails = (row["fails"] if row else 0) + 1
        locked = now + LOCK_SECONDS if fails >= MAX_FAILS else 0
        db.execute(
            "INSERT INTO login_attempts(role, fails, locked_until) VALUES(?,?,?) "
            "ON CONFLICT(role) DO UPDATE SET fails=excluded.fails, locked_until=excluded.locked_until",
            (role, 0 if locked else fails, locked),
        )
        raise AuthError("口令不对，再试一次")
    token = secrets.token_urlsafe(32)
    with db.transaction():
        db.execute("DELETE FROM login_attempts WHERE role=?", (role,))
        db.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
        db.execute(
            "INSERT INTO sessions(token, role, expires_at) VALUES(?,?,?)",
            (token, role, now + SESSION_DAYS[role] * 86400),
        )
    return token


def session_role(db: Database, token: str | None, now: float | None = None) -> str | None:
    """返回令牌对应的角色；无效或过期返回 None。"""
    if not token:
        return None
    row = db.one("SELECT role, expires_at FROM sessions WHERE token=?", (token,))
    if not row or row["expires_at"] < (now or time.time()):
        return None
    return str(row["role"])


def logout(db: Database, token: str | None) -> None:
    """删除会话。"""
    if token:
        db.execute("DELETE FROM sessions WHERE token=?", (token,))


def create_share_token(db: Database, days: int = 7) -> str:
    """生成只读分享令牌（默认 7 天有效），同时清理已过期令牌。"""
    now = time.time()
    token = secrets.token_urlsafe(16)
    with db.transaction():
        db.execute("DELETE FROM share_tokens WHERE expires_at <= ?", (now,))
        db.execute("INSERT INTO share_tokens(token, expires_at) VALUES(?,?)", (token, now + days * 86400))
    return token


def active_share_count(db: Database, now: float | None = None) -> int:
    """返回当前未过期的只读分享链接数量。"""
    row = db.one("SELECT COUNT(*) AS n FROM share_tokens WHERE expires_at > ?", (now or time.time(),))
    return int(row["n"]) if row else 0


def revoke_all_shares(db: Database) -> int:
    """作废所有只读分享令牌，返回作废数量。"""
    return db.execute_rowcount("DELETE FROM share_tokens")


def share_valid(db: Database, token: str) -> bool:
    """分享令牌是否存在且未过期。"""
    row = db.one("SELECT expires_at FROM share_tokens WHERE token=?", (token,))
    return bool(row and row["expires_at"] > time.time())
