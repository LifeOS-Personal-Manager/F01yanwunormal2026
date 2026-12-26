"""SQLite 数据访问层：建表、键值设置、通用查询。所有数据库读写都经过这里，便于以后更换数据库。"""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    role TEXT NOT NULL,            -- child / parent
    expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
    role TEXT PRIMARY KEY,
    fails INTEGER NOT NULL DEFAULT 0,
    locked_until REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS lesson_progress (
    lesson_id TEXT PRIMARY KEY,
    best_stars INTEGER NOT NULL DEFAULT 0,
    times INTEGER NOT NULL DEFAULT 0,
    last_at REAL NOT NULL,
    first_day TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS lesson_graduations (
    lesson_id TEXT PRIMARY KEY,
    graduated_day TEXT NOT NULL,
    spot_stage INTEGER NOT NULL DEFAULT 0,     -- 0: 待30天抽查, 1: 待90天抽查, 2: 待180天抽查, 3: 抽查全部通过
    last_spot_day TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'auto',       -- auto / parent / migration
    updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS spot_check_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id TEXT NOT NULL,
    qkey TEXT NOT NULL,
    day TEXT NOT NULL,
    correct INTEGER NOT NULL,
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id TEXT NOT NULL,
    qkey TEXT NOT NULL,
    skill TEXT NOT NULL,
    correct INTEGER NOT NULL,
    at REAL NOT NULL,
    day TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS review_items (
    lesson_id TEXT NOT NULL,
    qkey TEXT NOT NULL,
    stage INTEGER NOT NULL DEFAULT 0,
    due_day TEXT NOT NULL,
    PRIMARY KEY (lesson_id, qkey)
);
CREATE TABLE IF NOT EXISTS rewards (
    kind TEXT NOT NULL,            -- part / card
    item_id TEXT NOT NULL,
    at REAL NOT NULL,
    PRIMARY KEY (kind, item_id)
);
CREATE TABLE IF NOT EXISTS energy_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS supply_claims (
    claim_key TEXT PRIMARY KEY,
    category TEXT NOT NULL,        -- daily / badge / sector
    title TEXT NOT NULL,
    energy INTEGER NOT NULL,
    day TEXT NOT NULL,
    claimed_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS screen_time (
    day TEXT PRIMARY KEY,
    seconds INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS offline_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    day TEXT NOT NULL,
    status TEXT NOT NULL,          -- pending / approved / rejected
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS growth_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    height_cm REAL,
    weight_kg REAL,
    note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS share_tokens (
    token TEXT PRIMARY KEY,
    expires_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    provider TEXT NOT NULL,
    feature TEXT NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    cost_cny REAL NOT NULL DEFAULT 0,
    switched INTEGER NOT NULL DEFAULT 0,
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    role TEXT NOT NULL,
    prompt TEXT NOT NULL,
    reply TEXT NOT NULL,
    blocked INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT '',
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    reply TEXT NOT NULL,
    provider TEXT NOT NULL,
    at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS lesson_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lesson_id TEXT NOT NULL,
    title TEXT NOT NULL,
    sector TEXT NOT NULL,
    subject TEXT NOT NULL,
    content_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',  -- draft / published / rejected
    source TEXT NOT NULL DEFAULT 'manual', -- ai / manual
    created_at REAL NOT NULL,
    reviewed_at REAL
);
CREATE INDEX IF NOT EXISTS idx_answers_day ON answers(day);
CREATE INDEX IF NOT EXISTS idx_answers_lq ON answers(lesson_id, qkey);
CREATE INDEX IF NOT EXISTS idx_answers_skill ON answers(skill);
CREATE INDEX IF NOT EXISTS idx_offline_day_status ON offline_log(day, status);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_day ON ai_usage(day);
CREATE INDEX IF NOT EXISTS idx_ai_logs_day ON ai_logs(day);
CREATE INDEX IF NOT EXISTS idx_spot_check_day ON spot_check_log(day);
"""


class Database:
    """线程安全的 SQLite 封装（单连接 + 锁，家庭规模足够）。"""

    def __init__(self, path: Path | str) -> None:
        """打开（必要时创建）数据库文件、启用 WAL 并执行建表与兼容迁移。"""
        is_mem = str(path) == ":memory:"
        if not is_mem:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        self._tx_depth = 0
        with self._lock:
            self._conn.execute("PRAGMA busy_timeout=5000")
            if not is_mem:
                self._conn.execute("PRAGMA journal_mode=WAL")
                self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.executescript(SCHEMA)
            cols = {r["name"] for r in self._conn.execute("PRAGMA table_info(lesson_progress)").fetchall()}
            if "first_day" not in cols:
                self._conn.execute("ALTER TABLE lesson_progress ADD COLUMN first_day TEXT NOT NULL DEFAULT ''")
            gcols = {r["name"] for r in self._conn.execute("PRAGMA table_info(lesson_graduations)").fetchall()}
            if "last_spot_day" not in gcols:
                self._conn.execute("ALTER TABLE lesson_graduations ADD COLUMN last_spot_day TEXT NOT NULL DEFAULT ''")
            self._conn.commit()

    @contextmanager
    def transaction(self) -> Iterator[None]:
        """将多条写操作包裹在同一个原子事务中，异常时自动回滚。"""
        with self._lock:
            self._tx_depth += 1
            try:
                if self._tx_depth == 1:
                    self._conn.execute("BEGIN")
                yield
                if self._tx_depth == 1:
                    self._conn.commit()
            except Exception:
                if self._tx_depth == 1:
                    self._conn.rollback()
                raise
            finally:
                self._tx_depth -= 1

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        """执行写语句（非事务内自动提交），返回 lastrowid。"""
        with self._lock:
            cur = self._conn.execute(sql, params)
            if self._tx_depth == 0:
                self._conn.commit()
            return int(cur.lastrowid or 0)

    def execute_rowcount(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        """执行写语句并返回受影响行数（非事务内自动提交）。"""
        with self._lock:
            cur = self._conn.execute(sql, params)
            if self._tx_depth == 0:
                self._conn.commit()
            return int(cur.rowcount or 0)

    def all(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        """执行查询，返回字典列表。"""
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, params).fetchall()]

    def one(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        """执行查询，返回第一行或 None。"""
        rows = self.all(sql, params)
        return rows[0] if rows else None

    def get_setting(self, key: str, default: Any = None) -> Any:
        """读取 JSON 编码的设置值。"""
        row = self.one("SELECT value FROM settings WHERE key=?", (key,))
        return json.loads(row["value"]) if row else default

    def set_setting(self, key: str, value: Any) -> None:
        """写入 JSON 编码的设置值。"""
        self.execute(
            "INSERT INTO settings(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value, ensure_ascii=False)),
        )

    def backup_to(self, dest: Path) -> None:
        """使用 SQLite 在线备份 API 将当前数据库热备份到目标路径。"""
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            dst = sqlite3.connect(str(dest))
            try:
                self._conn.backup(dst)
            finally:
                dst.close()

    def close(self) -> None:
        """关闭连接。"""
        with self._lock:
            self._conn.close()
