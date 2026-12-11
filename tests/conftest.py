"""测试夹具：每个测试用临时数据目录 + 真实课程内容创建应用。"""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

os.environ["YS_NO_AUTOAPP"] = "1"

from fastapi.testclient import TestClient  # noqa: E402

from server.app import create_app  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture()
def data_dir(tmp_path: Path) -> Path:
    """临时数据目录。"""
    return tmp_path / "data"


@pytest.fixture()
def app(data_dir: Path):  # type: ignore[no-untyped-def]
    """使用真实 content/ 的应用实例；默认全天开放，避免测试结果受运行时刻影响。"""
    a = create_app(data_dir, ROOT / "content")
    a.state.ys.db.set_setting("limits", {"daily_limit_min": 30, "night_lock_hour": 24,
                                         "morning_open_hour": 0, "rest_every_min": 15})
    return a


@pytest.fixture()
def creds(app, data_dir: Path) -> dict[str, str]:  # type: ignore[no-untyped-def]
    """读取首次运行生成的初始口令。"""
    text = (data_dir / "初始密码.txt").read_text(encoding="utf-8")
    return {"parent": re.search(r"家长密码：(\S+)", text).group(1),  # type: ignore[union-attr]
            "child": re.search(r"孩子 PIN：(\d{4})", text).group(1)}  # type: ignore[union-attr]


@pytest.fixture()
def client(app) -> TestClient:  # type: ignore[no-untyped-def]
    """未登录的客户端。"""
    return TestClient(app)


@pytest.fixture()
def child(app, creds) -> TestClient:  # type: ignore[no-untyped-def]
    """已用孩子 PIN 登录的客户端。"""
    c = TestClient(app)
    assert c.post("/api/login", json={"role": "child", "secret": creds["child"]}).status_code == 200
    return c


@pytest.fixture()
def parent(app, creds) -> TestClient:  # type: ignore[no-untyped-def]
    """已用家长密码登录的客户端。"""
    c = TestClient(app)
    assert c.post("/api/login", json={"role": "parent", "secret": creds["parent"]}).status_code == 200
    return c
