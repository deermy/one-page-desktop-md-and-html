"""一叶台（one-page-desktop）共享核心模块。

统一供 app/main.py 与 app/ai_cli.py 调用，消除重复实现与行为偏差：
- 路径常量与目录初始化
- 统一 JSON 响应包 ok / err
- 原子写入（支持关闭 fsync 以提升临时草稿/会话写入性能）
- 基于 html.parser 的 HTML 净化（防正则绕过、防实体编码协议混淆）
- 标题提取、最近打开记录、小组件解析与片段封装
"""

from __future__ import annotations

import datetime as dt
import html
import html.parser
import json
import os
import pathlib
import random
import re
import string
import tempfile
from typing import Any

import sys
APP_VERSION = "1.0"
if getattr(sys, "frozen", False):
    ROOT_DIR = pathlib.Path(sys.executable).resolve().parent
else:
    ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
APP_DIR = ROOT_DIR / "app"
UI_DIR = APP_DIR / "ui"
VENDOR_MERMAID = APP_DIR / "vendor" / "mermaid.min.js"
TEMPLATES_DIR = ROOT_DIR / "templates"
WIDGETS_DIR = ROOT_DIR / "widgets"
WIDGETS_TRASH_DIR = WIDGETS_DIR / ".trash"
DATA_DIR = ROOT_DIR / "data"
DRAFTS_DIR = DATA_DIR / "drafts"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
CONFIG_PATH = DATA_DIR / "config.json"
RECENT_PATH = DATA_DIR / "recent.json"
SESSION_PATH = DATA_DIR / "session.json"
WIDGET_INDEX_PATH = DATA_DIR / "widget_index.json"

VALID_NOTE_EXTS = {".md", ".markdown", ".html", ".htm"}
VALID_WIDGET_EXTS = {".html", ".htm", ".json"}
VALID_TEMPLATE_EXTS = {".html", ".htm", ".md", ".markdown"}
MAX_RECENT_ITEMS = 20
WIDGET_META_RE = re.compile(r"<!--\s*widget-meta:\s*(\{.*?\})\s*-->", re.S | re.I)

BLOCKED_TAGS = {
    "script", "iframe", "object", "embed", "base", "form",
    "style", "meta", "link", "noscript", "template", "frame", "frameset",
}
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}
URL_ATTRS = {"href", "src", "xlink:href", "action", "formaction", "data", "poster", "srcset"}


def ok(data: Any = None) -> dict[str, Any]:
    return {"ok": True, "data": data, "error": None}


def err(code: str, message: str) -> dict[str, Any]:
    return {"ok": False, "data": None, "error": {"code": code, "message": message}}


def now_iso() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def atomic_write_text(path: pathlib.Path, content: str, use_fsync: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            if use_fsync:
                os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def atomic_write_bytes(path: pathlib.Path, content: bytes, use_fsync: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(content)
            f.flush()
            if use_fsync:
                os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def is_inside(path: pathlib.Path, parent: pathlib.Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def _is_dangerous_url(raw_val: str) -> bool:
    # 解码实体并去除控制字符/空白后检查危险协议
    decoded = html.unescape(raw_val or "")
    compact = re.sub(r"[\s\x00-\x1f]+", "", decoded).lower()
    if compact.startswith(("javascript:", "vbscript:", "data:text/html", "data:image/svg+xml")):
        return True
    return False


class _SafeHtmlSanitizer(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.out: list[str] = []
        self._skip_depth = 0

    def _clean_attrs(self, attrs: list[tuple[str, str | None]]) -> str:
        parts: list[str] = []
        for raw_name, raw_val in attrs:
            name = (raw_name or "").strip().lower()
            if not name or name.startswith("on"):
                continue
            val = "" if raw_val is None else raw_val
            if name in URL_ATTRS:
                if name == "srcset":
                    safe_candidates = [
                        c.strip() for c in val.split(",")
                        if c.strip() and not _is_dangerous_url(c.strip().split()[0])
                    ]
                    if not safe_candidates:
                        continue
                    val = ", ".join(safe_candidates)
                elif _is_dangerous_url(val):
                    continue
            if name == "style":
                low = re.sub(r"[\s\x00-\x1f]+", "", html.unescape(val)).lower()
                if "expression(" in low or "javascript:" in low or "url(" in low and "data:text/html" in low:
                    continue
            escaped_val = html.escape(val, quote=True)
            parts.append(f' {name}="{escaped_val}"')
        return "".join(parts)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in BLOCKED_TAGS:
            if t not in VOID_TAGS:
                self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        self.out.append(f"<{t}{self._clean_attrs(attrs)}>")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in BLOCKED_TAGS or self._skip_depth > 0:
            return
        self.out.append(f"<{t}{self._clean_attrs(attrs)} />")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in BLOCKED_TAGS:
            if self._skip_depth > 0 and t not in VOID_TAGS:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        self.out.append(f"</{t}>")

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        self.out.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth > 0:
            return
        self.out.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if self._skip_depth > 0:
            return
        self.out.append(f"&#{name};")

    def handle_comment(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        self.out.append(f"<!--{data}-->")


def sanitize_html(raw_html: str) -> str:
    if not raw_html:
        return ""
    parser = _SafeHtmlSanitizer()
    parser.feed(raw_html)
    parser.close()
    return "".join(parser.out).strip()


def extract_title(content: str, fallback: str) -> str:
    fm = re.match(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?", content)
    if fm:
        m = re.search(r'^title:\s*["\']?(.*?)["\']?\s*$', fm.group(1), flags=re.M | re.I)
        if m and m.group(1).strip():
            return m.group(1).strip()
    m_h1 = re.search(r"^#\s+(.+)$", content, flags=re.M)
    if m_h1:
        return m_h1.group(1).strip()
    return fallback


def load_recent() -> list[dict[str, Any]]:
    if not RECENT_PATH.exists():
        return []
    try:
        raw = json.loads(RECENT_PATH.read_text(encoding="utf-8"))
        return raw if isinstance(raw, list) else []
    except Exception:
        return []


def record_recent(path: pathlib.Path, title: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    abs_str = str(path.resolve())
    items = [it for it in load_recent() if str(it.get("path", "")).lower() != abs_str.lower()]
    items.insert(0, {"path": abs_str, "title": title, "openedAt": now_iso()})
    atomic_write_text(RECENT_PATH, json.dumps(items[:MAX_RECENT_ITEMS], ensure_ascii=False, indent=2), use_fsync=False)


def parse_widget_file(path: pathlib.Path) -> dict[str, Any] | None:
    try:
        raw = path.read_text(encoding="utf-8")
    except Exception:
        return None
    if path.suffix.lower() == ".json":
        try:
            obj = json.loads(raw)
        except Exception:
            return None
        wid = str(obj.get("id") or path.stem).strip()
        return {
            "id": wid,
            "name": str(obj.get("name") or wid),
            "category": str(obj.get("category") or "通用"),
            "ver": int(obj.get("ver") or 1),
            "pinned": bool(obj.get("pinned", False)),
            "file": str(path.resolve()),
            "html": sanitize_html(str(obj.get("html") or "")),
        }

    meta: dict[str, Any] = {}
    body = raw
    m = WIDGET_META_RE.search(raw)
    if m:
        try:
            meta = json.loads(m.group(1))
        except Exception:
            meta = {}
        body = (raw[: m.start()] + raw[m.end() :]).strip()
    wid = str(meta.get("id") or re.sub(r"\.widget$", "", path.stem)).strip()
    return {
        "id": wid,
        "name": str(meta.get("name") or wid),
        "category": str(meta.get("category") or "通用"),
        "ver": int(meta.get("ver") or 1),
        "pinned": bool(meta.get("pinned", False)),
        "file": str(path.resolve()),
        "html": sanitize_html(body),
    }


def load_widgets(include_trash: bool = False) -> list[dict[str, Any]]:
    target = WIDGETS_TRASH_DIR if include_trash else WIDGETS_DIR
    if not target.exists():
        return []
    out: list[dict[str, Any]] = []
    for p in sorted(target.iterdir()):
        if not p.is_file() or p.suffix.lower() not in VALID_WIDGET_EXTS:
            continue
        w = parse_widget_file(p)
        if w:
            out.append(w)
    return out


def wrap_widget_fragment(wid: str, ver: int, inner_html: str) -> dict[str, Any]:
    rand = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))
    inst = f"w{rand}"
    safe_html = sanitize_html(inner_html)
    fragment = f"<!-- widget:id={wid};ver={ver};inst={inst} -->\n{safe_html}\n<!-- /widget -->"
    return {"id": wid, "ver": ver, "inst": inst, "fragment": fragment}
