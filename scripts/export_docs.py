"""把项目 docs/ 下唯一的《*说明书.md》导出为带版本号的独立 HTML（范围宪法 code 类规则配套工具）。

用法（项目根目录，脚本放在 scripts/ 下）：
    uv run --no-project --with markdown python scripts/export_docs.py
    # 没有 uv 时：python -m pip install markdown 后 python scripts/export_docs.py
产物：
    docs/export/<说明书名>_v<版本>_<日期>.html   按版本保留；同名但内容不同则拒绝覆盖
    docs/export/<说明书名>_最新.html            每次刷新
说明书表头必须含两行：| 文档版本 | vX.Y |  和  | 最后更新 | YYYY-MM-DD |
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT_DIR = DOCS / "export"

CSS = """
:root{--bg:#0d1726;--panel:#13223a;--line:#24406a;--text:#e6eef9;--muted:#9fb3cc;
--accent:#38e1ff;--accent2:#ff9a3c;--code:#5be38a}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);
font:16px/1.75 "Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif}
main{max-width:980px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:28px;color:var(--accent);border-bottom:3px solid var(--accent2);padding-bottom:10px}
h2{font-size:22px;color:var(--accent);margin-top:44px;padding-left:12px;border-left:5px solid var(--accent2)}
h3{font-size:18px;color:var(--accent2);margin-top:28px}
a{color:var(--accent)}
hr{border:0;border-top:1px dashed var(--line);margin:36px 0}
table{border-collapse:collapse;width:100%;margin:14px 0;font-size:15px;display:block;overflow-x:auto}
th,td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}
th{background:#1b3152;color:var(--accent);white-space:nowrap}
tr:nth-child(even) td{background:var(--panel)}
code{background:#0a1220;border:1px solid var(--line);border-radius:4px;padding:1px 5px;
font-family:Consolas,monospace;font-size:14px;color:var(--code)}
pre{background:#0a1220;border:1px solid var(--line);border-radius:8px;padding:14px;overflow-x:auto}
pre code{border:0;padding:0;color:var(--text)}
blockquote{margin:14px 0;padding:8px 16px;border-left:4px solid var(--accent);background:var(--panel);
color:var(--muted)}
.meta{color:var(--muted);font-size:13px;margin-top:40px;text-align:center}
@media print{body{background:#fff;color:#000}h1,h2,th{color:#0b4f8a}
tr:nth-child(even) td{background:#f3f6fa}pre,code{background:#f6f8fa;color:#000}}
"""


def find_source(docs: Path) -> Path:
    """在 docs/ 下找唯一的 *说明书.md；没有或多于一个时抛 ValueError。"""
    found = sorted(docs.glob("*说明书.md")) if docs.is_dir() else []
    if len(found) != 1:
        raise ValueError(f"{docs} 下应恰好有 1 个 *说明书.md，实际 {len(found)} 个")
    return found[0]


def read_field(text: str, label: str, pattern: str) -> str:
    """读取说明书表头中“| label | 值 |”行的值，值须匹配 pattern；找不到时抛 ValueError。"""
    m = re.search(rf"\|\s*{label}\s*\|\s*({pattern})\s*\|", text)
    if not m:
        raise ValueError(f"说明书表头缺少“| {label} | … |”行或格式不对")
    return m.group(1)


def render(text: str, title: str, version: str, date: str) -> str:
    """把 Markdown 渲染为带样式的完整 HTML 文档。"""
    body = markdown.markdown(text, extensions=["tables", "fenced_code", "sane_lists"])
    return (
        "<!DOCTYPE html>\n<html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        f"<title>{title} {version}</title><style>{CSS}</style></head>"
        f"<body><main>{body}<p class=\"meta\">导出版本 {version} · {date}</p></main></body></html>\n"
    )


def export(docs: Path = DOCS, out_dir: Path = OUT_DIR) -> Path:
    """执行导出并返回带版本号的产物路径；同版本已存在且内容不同时抛 FileExistsError。"""
    src = find_source(docs)
    text = src.read_text(encoding="utf-8")
    version = read_field(text, "文档版本", r"v[\d.]+")
    date = read_field(text, "最后更新", r"\d{4}-\d{2}-\d{2}")
    m = re.search(r"^#\s+(.+)$", text, re.M)
    title = m.group(1).strip() if m else src.stem
    html = render(text, title, version, date)
    out_dir.mkdir(parents=True, exist_ok=True)
    versioned = out_dir / f"{src.stem}_{version}_{date}.html"
    if versioned.exists() and versioned.read_text(encoding="utf-8") != html:
        raise FileExistsError(f"{versioned.name} 已存在且内容不同；请先在说明书中提升文档版本号")
    versioned.write_text(html, encoding="utf-8", newline="\n")
    (out_dir / f"{src.stem}_最新.html").write_text(html, encoding="utf-8", newline="\n")
    return versioned


def main() -> int:
    """命令行入口，返回退出码（0 成功，1 失败）。"""
    try:
        path = export()
    except (ValueError, FileExistsError) as e:
        print(f"错误：{e}", file=sys.stderr)
        return 1
    print(f"已导出：{path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
