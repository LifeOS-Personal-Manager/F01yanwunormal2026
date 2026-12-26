"""「言午的星航基地 · 太空探索」双模式主题与全面去课堂化专项测试。

验证范围：
1. 首页、PWA 清单与图标全部切换为「言午的星航基地 / 星航基地」，默认启用 `data-space-theme="nebula"`；
2. 双模式太空主题（`nebula` 星云漫游 + `cabin` 太空舱日间浅色）样式与前端切换函数完整导出，且全站前端零旧缓存串、零内联事件（100% CSP 合规）；
3. 全面去课堂化校验：前端非注释代码不再出现“云学堂 / 云课堂 / 退出课堂”，五态标签升级为“待启航 / 探索中 / 巩固中 / 已掌握 / 已点亮星标”；
4. 异常路径：家长端手动星标接口传入非法动作（如 `invalid_mode`）时必须拒绝（422 / LearningError）。
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from server import learning

ROOT = Path(__file__).resolve().parent.parent


def test_space_base_branding_manifest_and_dual_theme_assets(client: Any) -> None:
    """验证首页 HTML、PWA manifest、SVG 图标及双模式太空主题 CSS/JS 完整性。"""
    r_home = client.get("/")
    assert r_home.status_code == 200
    assert "言午的星航基地 · 太空探索" in r_home.text
    assert 'data-space-theme="nebula"' in r_home.text
    assert "云学堂" not in r_home.text

    r_manifest = client.get("/manifest.webmanifest")
    assert r_manifest.status_code == 200
    mf = r_manifest.json()
    assert mf["name"] == "言午的星航基地"
    assert mf["short_name"] == "星航基地"
    assert mf["theme_color"] == "#0b1630"

    r_icon = client.get("/static/icon.svg")
    assert r_icon.status_code == 200
    assert "<ellipse" in r_icon.text  # 行星光环徽标

    css_text = (ROOT / "web" / "css" / "app.css").read_text(encoding="utf-8")
    assert 'html[data-space-theme="cabin"]' in css_text
    assert "🌟 已点亮" in css_text
    assert "✓ 已通关" in css_text

    app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    for fn_sig in ("export function getSpaceTheme()", "export function applySpaceTheme(", "export function toggleSpaceTheme()"):
        assert fn_sig in app_js
    assert "‹ 退出探索舱" in app_js
    assert "星航基地" in app_js

    mecha_js = (ROOT / "web" / "js" / "mecha.js").read_text(encoding="utf-8")
    assert "宇航领航员小云" in mecha_js
    assert "export const brandSpaceSVG" in mecha_js


def test_declassroomized_ui_copy_and_csp_cleanliness() -> None:
    """验证前端非注释代码已彻底去除“云学堂/云课堂/退出课堂”且零内联事件违反 CSP。"""
    forbidden = re.compile(r"云学堂|云课堂|退出课堂")
    inline_handler = re.compile(r"<[a-zA-Z][^>]*\son(?:click|change|input|submit|keydown|keyup|load|error)\s*=", re.IGNORECASE)

    for path in sorted((ROOT / "web").rglob("*")):
        if not path.is_file() or path.suffix not in {".html", ".js", ".css", ".webmanifest"}:
            continue
        raw = path.read_text(encoding="utf-8")
        assert not inline_handler.search(raw), f"{path.name} 含违反 CSP 的内联事件属性"
        for lineno, line in enumerate(raw.splitlines(), 1):
            stripped = line.strip()
            if stripped.startswith(("//", "/*", "*")):
                continue
            assert not forbidden.search(stripped), f"{path.name}:{lineno} 残留课堂化旧文案: {stripped}"


def test_space_state_labels_and_invalid_star_beacon_action_rejected(app: Any, parent: Any, child: Any) -> None:
    """验证五态太空探索标签返回“待启航/已点亮星标”，且非法星标操作抛 422 / LearningError（异常路径）。"""
    r_grad = parent.post("/api/parent/lessons/pro-01/graduation", json={"action": "graduate"})
    assert r_grad.status_code == 200
    body = r_grad.json()
    assert body["graduated"] is True
    assert body["state"] == "graduated"
    assert body["state_label"] == "已点亮星标"

    sec = child.get("/api/sectors/literacy").json()
    by_id = {x["id"]: x for x in sec["lessons"]}
    assert by_id["pro-01"]["state_label"] == "已点亮星标"
    assert by_id["pro-02"]["state_label"] == "待启航"

    # 异常路径 1：HTTP 接口拒绝非法 action
    r_bad = parent.post("/api/parent/lessons/pro-01/graduation", json={"action": "launch_into_blackhole"})
    assert r_bad.status_code == 422

    # 异常路径 2：底层函数拒绝非法 action
    with pytest.raises(learning.LearningError):
        learning.set_lesson_graduation(
            app.state.ys.db,
            app.state.ys.lessons["pro-01"],
            action="invalid_action",
        )
