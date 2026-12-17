"""P1 数据迁移与前后快照一致性核验脚本（五模块重组 + 掌握即毕业初始化）。

用法（项目根目录）：
    # 1. 先执行在线热备（家里电脑迁移真实库前必做）
    uv run python scripts/backup_db.py --db data/yanwustudy.db --out data/backups

    # 2. 执行 P1 迁移并导出迁移前后快照做逐课对比
    uv run python scripts/migrate_p1.py --db data/yanwustudy.db --snapshot-dir data/migrations

设计保证：
    1. 课程模块重组仅变更静态课程 JSON 的 sector/group，进度、星级、复习项均以 lesson_id 为主键，零丢失；
    2. 全程在单一显式 SQLite IMMEDIATE 事务内完成建表与已达标课程（三星且无未完成复习题）毕业登记，
       抽查计时从迁移当天起算；任一环节或快照校验异常立即回滚，原数据库分毫不改；
    3. 采用 INSERT OR IGNORE，支持安全重复运行（幂等），不会覆盖既有毕业日期与抽查进度。
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.content import load_lessons  # noqa: E402

TZ = timezone(timedelta(hours=8))

MIGRATION_DDL: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS lesson_graduations (
        lesson_id TEXT PRIMARY KEY,
        graduated_day TEXT NOT NULL,
        spot_stage INTEGER NOT NULL DEFAULT 0,
        last_spot_day TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'auto',
        updated_at REAL NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS spot_check_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lesson_id TEXT NOT NULL,
        qkey TEXT NOT NULL,
        day TEXT NOT NULL,
        correct INTEGER NOT NULL,
        at REAL NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_spot_check_day ON spot_check_log(day)",
)


def _read_snapshot_from_conn(conn: sqlite3.Connection) -> dict[str, Any]:
    """在已打开的连接上读取完整进度、星级、复习队列、奖励与能量快照。"""
    tables = {
        str(r[0])
        for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    progress_map: dict[str, dict[str, Any]] = {}
    if "lesson_progress" in tables:
        pcols = {str(r[1]) for r in conn.execute("PRAGMA table_info(lesson_progress)").fetchall()}
        has_first = "first_day" in pcols
        sql = (
            "SELECT lesson_id, best_stars, times, first_day FROM lesson_progress ORDER BY lesson_id"
            if has_first
            else "SELECT lesson_id, best_stars, times, '' AS first_day FROM lesson_progress ORDER BY lesson_id"
        )
        for row in conn.execute(sql).fetchall():
            progress_map[str(row[0])] = {
                "best_stars": int(row[1]),
                "times": int(row[2]),
                "first_day": str(row[3] or ""),
            }

    reviews: list[dict[str, Any]] = []
    if "review_items" in tables:
        for row in conn.execute(
            "SELECT lesson_id, qkey, stage, due_day FROM review_items ORDER BY lesson_id, qkey"
        ).fetchall():
            reviews.append({
                "lesson_id": str(row[0]),
                "qkey": str(row[1]),
                "stage": int(row[2]),
                "due_day": str(row[3]),
            })

    rewards: dict[str, list[str]] = {"part": [], "card": []}
    if "rewards" in tables:
        for row in conn.execute("SELECT kind, item_id FROM rewards ORDER BY kind, item_id").fetchall():
            rewards.setdefault(str(row[0]), []).append(str(row[1]))

    energy_sum = 0
    if "energy_log" in tables:
        erow = conn.execute("SELECT COALESCE(SUM(amount), 0) FROM energy_log").fetchone()
        energy_sum = int(erow[0]) if erow else 0

    answers_cnt = 0
    if "answers" in tables:
        arow = conn.execute("SELECT COUNT(*) FROM answers").fetchone()
        answers_cnt = int(arow[0]) if arow else 0

    graduations: dict[str, dict[str, Any]] = {}
    if "lesson_graduations" in tables:
        for row in conn.execute(
            "SELECT lesson_id, graduated_day, spot_stage, source FROM lesson_graduations ORDER BY lesson_id"
        ).fetchall():
            graduations[str(row[0])] = {
                "graduated_day": str(row[1]),
                "spot_stage": int(row[2]),
                "source": str(row[3]),
            }

    return {
        "lesson_progress": progress_map,
        "review_items": reviews,
        "rewards": rewards,
        "energy_total": energy_sum,
        "answers_count": answers_cnt,
        "graduations": graduations,
    }


def export_snapshot(db_path: Path) -> dict[str, Any]:
    """以只读方式导出数据库的学习进度、星级与复习项快照。"""
    if not db_path.is_file():
        raise FileNotFoundError(f"数据库文件不存在：{db_path}")
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        return _read_snapshot_from_conn(conn)
    finally:
        conn.close()


def verify_snapshots(before: dict[str, Any], after: dict[str, Any]) -> None:
    """逐课严格对比迁移前后的课程进度、星级、复习项、奖励与能量；不一致时抛 RuntimeError。"""
    if before["lesson_progress"] != after["lesson_progress"]:
        raise RuntimeError("迁移前后 lesson_progress（课程进度与星级）不一致")
    if before["review_items"] != after["review_items"]:
        raise RuntimeError("迁移前后 review_items（待复习项与轮次）不一致")
    if before["rewards"] != after["rewards"]:
        raise RuntimeError("迁移前后 rewards（零件与卡牌）不一致")
    if before["energy_total"] != after["energy_total"]:
        raise RuntimeError("迁移前后 energy_total（累计能量）不一致")
    if before["answers_count"] != after["answers_count"]:
        raise RuntimeError("迁移前后 answers_count（答题流水条数）不一致")


def migrate_database(
    db_path: Path,
    *,
    content_dir: Path = ROOT / "content",
    migration_day: str | None = None,
    before_json: Path | None = None,
    after_json: Path | None = None,
    fail_hook: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """在单一原子事务内执行 P1 数据库升级与已达标课程毕业初始化，并执行前后快照对比校验。"""
    if not db_path.is_file():
        raise FileNotFoundError(f"数据库文件不存在：{db_path}")
    lessons = load_lessons(content_dir)
    valid_ids = set(lessons.keys())
    day = migration_day or datetime.now(TZ).date().isoformat()
    now_ts = time.time()

    conn = sqlite3.connect(str(db_path), isolation_level=None)
    try:
        conn.execute("PRAGMA busy_timeout=5000")
        before = _read_snapshot_from_conn(conn)
        if before_json is not None:
            before_json.parent.mkdir(parents=True, exist_ok=True)
            before_json.write_text(json.dumps(before, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        conn.execute("BEGIN IMMEDIATE")
        try:
            tables = {
                str(r[0])
                for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            if "lesson_progress" in tables:
                pcols = {str(r[1]) for r in conn.execute("PRAGMA table_info(lesson_progress)").fetchall()}
                if "first_day" not in pcols:
                    conn.execute("ALTER TABLE lesson_progress ADD COLUMN first_day TEXT NOT NULL DEFAULT ''")

            for stmt in MIGRATION_DDL:
                conn.execute(stmt)

            gcols = {str(r[1]) for r in conn.execute("PRAGMA table_info(lesson_graduations)").fetchall()}
            if "last_spot_day" not in gcols:
                conn.execute("ALTER TABLE lesson_graduations ADD COLUMN last_spot_day TEXT NOT NULL DEFAULT ''")

            newly_graduated: list[str] = []
            if "lesson_progress" in tables:
                active_rev = (
                    {str(r[0]) for r in conn.execute("SELECT DISTINCT lesson_id FROM review_items").fetchall()}
                    if "review_items" in tables
                    else set()
                )
                existing_grad = {
                    str(r[0]) for r in conn.execute("SELECT lesson_id FROM lesson_graduations").fetchall()
                }
                rows = conn.execute(
                    "SELECT lesson_id, best_stars FROM lesson_progress WHERE best_stars >= 3 ORDER BY lesson_id"
                ).fetchall()
                for row in rows:
                    lid = str(row[0])
                    if lid in valid_ids and lid not in active_rev and lid not in existing_grad:
                        conn.execute(
                            "INSERT OR IGNORE INTO lesson_graduations"
                            "(lesson_id, graduated_day, spot_stage, last_spot_day, source, updated_at) "
                            "VALUES(?, ?, 0, '', 'migration', ?)",
                            (lid, day, now_ts),
                        )
                        newly_graduated.append(lid)

            if fail_hook is not None:
                fail_hook()

            chk = conn.execute("PRAGMA integrity_check").fetchone()
            if not chk or chk[0] != "ok":
                raise RuntimeError(f"数据库完整性校验未通过：{chk}")

            after = _read_snapshot_from_conn(conn)
            verify_snapshots(before, after)
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()

    if after_json is not None:
        after_json.parent.mkdir(parents=True, exist_ok=True)
        after_json.write_text(json.dumps(after, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return {
        "ok": True,
        "migration_day": day,
        "lessons_in_progress": len(after["lesson_progress"]),
        "review_items_count": len(after["review_items"]),
        "newly_graduated": newly_graduated,
        "total_graduated": len(after["graduations"]),
    }


def main(argv: list[str] | None = None) -> int:
    """命令行入口，返回退出码（0 成功，1 失败）。"""
    parser = argparse.ArgumentParser(description="言午的云学堂 P1 数据迁移与逐课快照校验")
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "yanwustudy.db", help="SQLite 数据库路径")
    parser.add_argument("--content", type=Path, default=ROOT / "content", help="课程内容目录")
    parser.add_argument("--day", type=str, default=None, help="迁移基准日期 YYYY-MM-DD（默认今天）")
    parser.add_argument("--snapshot-dir", type=Path, default=None, help="可选：保存 before.json / after.json 的目录")
    args = parser.parse_args(argv)

    before_path = (args.snapshot_dir / "before.json") if args.snapshot_dir else None
    after_path = (args.snapshot_dir / "after.json") if args.snapshot_dir else None
    try:
        summary = migrate_database(
            args.db,
            content_dir=args.content,
            migration_day=args.day,
            before_json=before_path,
            after_json=after_path,
        )
    except Exception as e:
        print(f"迁移失败（原库已回滚保护）：{e}", file=sys.stderr)
        return 1
    print(json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
