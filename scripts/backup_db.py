"""SQLite 数据库在线热备份脚本（对应说明书第 4.1 / 9 章“每日备份”）。

用法（项目根目录）：
    uv run python scripts/backup_db.py
    # 可选参数：--db data/yanwustudy.db --out data/backups --keep 30
特性：
    - 使用 sqlite3 在线 backup API，服务运行中也可安全热备不锁库；
    - 备份完成后执行 PRAGMA integrity_check 校验完整性；
    - 自动保留最新 keep 份，清理更早的历史备份。
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TZ = timezone(timedelta(hours=8))


def backup_database(db_path: Path, out_dir: Path, keep: int = 30) -> Path:
    """将 db_path 热备份到 out_dir，校验完整性并按 keep 份轮转旧备份。"""
    if keep < 1:
        raise ValueError("保留份数 keep 至少为 1")
    if not db_path.exists():
        raise FileNotFoundError(f"数据库文件不存在：{db_path}")
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(TZ).strftime("%Y%m%d_%H%M%S_%f")
    dest = out_dir / f"{db_path.stem}_{stamp}.db"
    src = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    dst = sqlite3.connect(str(dest))
    try:
        src.backup(dst)
        check = dst.execute("PRAGMA integrity_check").fetchone()
        if not check or check[0] != "ok":
            raise RuntimeError(f"备份完整性校验失败：{check}")
    except Exception:
        dst.close()
        dest.unlink(missing_ok=True)
        raise
    finally:
        src.close()
        dst.close()

    pattern = f"{db_path.stem}_*.db"
    backups = sorted(out_dir.glob(pattern))
    for old in backups[:-keep]:
        old.unlink(missing_ok=True)
    return dest


def main(argv: list[str] | None = None) -> int:
    """命令行入口，返回退出码（0 成功，1 失败）。"""
    parser = argparse.ArgumentParser(description="言午的云学堂 SQLite 在线热备份")
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "yanwustudy.db", help="源数据库路径")
    parser.add_argument("--out", type=Path, default=ROOT / "data" / "backups", help="备份输出目录")
    parser.add_argument("--keep", type=int, default=30, help="最多保留的备份份数")
    args = parser.parse_args(argv)
    try:
        dest = backup_database(args.db, args.out, args.keep)
    except (FileNotFoundError, ValueError, RuntimeError, sqlite3.Error) as e:
        print(f"备份失败：{e}", file=sys.stderr)
        return 1
    print(f"备份成功：{dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
