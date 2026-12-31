"""Phase 1 Python/PyWebView host for the standalone Notion-style note app.

Implements the unified NoteHost Bridge contract defined in 笔记软件设计方案.md so
the frontend (app/ui/) can migrate to a Rust/Tauri v2 host without UI changes.
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import shutil
import sys
import tempfile
from typing import Any

import webview

APP_VERSION = "1.0"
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

VALID_TEMPLATE_EXTS = {".html", ".htm", ".md", ".markdown"}
VALID_WIDGET_EXTS = {".html", ".htm", ".json"}
VALID_HTML_EXTS = {".html", ".htm"}
VALID_MD_EXTS = {".md", ".markdown", ".txt"}
WINDOWS_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}
INVALID_FILENAME_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
MAX_SNAPSHOTS_PER_NOTE = 10
MAX_RECENT_ITEMS = 20

DEFAULT_CONFIG: dict[str, Any] = {
    "defaultTemplate": "Notion风格笔记.html",
    "theme": "light",
    "compressImagesOnExport": False,
    "lastSaveDir": "",
    "window": {"width": 1280, "height": 860, "maximized": False},
}


def _ok(data: Any = None) -> dict[str, Any]:
    return {"ok": True, "data": data, "error": None}


def _err(code: str, message: str) -> dict[str, Any]:
    return {"ok": False, "data": None, "error": {"code": code, "message": message}}


def _now_iso() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def _atomic_write_text(path: pathlib.Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _atomic_write_bytes(path: pathlib.Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _ensure_dirs() -> None:
    for d in (TEMPLATES_DIR, WIDGETS_DIR, WIDGETS_TRASH_DIR, DATA_DIR, DRAFTS_DIR, SNAPSHOTS_DIR):
        d.mkdir(parents=True, exist_ok=True)


def _sanitize_widget_html(html: str) -> str:
    """Delegate HTML sanitization to the shared html.parser sanitizer in note_core."""
    _app_dir = str(pathlib.Path(__file__).resolve().parent)
    if _app_dir not in sys.path:
        sys.path.insert(0, _app_dir)
    import note_core
    return note_core.sanitize_html(html)


def _parse_widget_file(path: pathlib.Path) -> dict[str, Any]:
    raw = path.read_text(encoding="utf-8", errors="replace")
    meta: dict[str, Any] = {
        "id": path.stem.replace(".widget", ""),
        "name": path.stem.replace(".widget", ""),
        "category": "通用",
        "ver": 1,
        "pinned": True,
    }
    html = raw
    if path.suffix.lower() == ".json":
        obj = json.loads(raw)
        if isinstance(obj, dict):
            for k in ("id", "name", "category", "ver", "pinned"):
                if k in obj:
                    meta[k] = obj[k]
            html = str(obj.get("html", ""))
    else:
        m = re.match(r"^\s*<!--\s*widget-meta:\s*(\{.*?\})\s*-->\s*", raw, flags=re.S | re.I)
        if m:
            try:
                parsed = json.loads(m.group(1))
                if isinstance(parsed, dict):
                    meta.update(parsed)
            except Exception:
                pass
            html = raw[m.end():]
    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "-", str(meta.get("id") or "widget")).strip("-") or "widget"
    return {
        "id": safe_id,
        "name": str(meta.get("name") or safe_id),
        "category": str(meta.get("category") or "通用"),
        "ver": int(meta.get("ver") or 1),
        "pinned": bool(meta.get("pinned", True)),
        "filename": path.name,
        "html": _sanitize_widget_html(html),
        "updatedAt": dt.datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec="seconds"),
    }


def _serialize_widget_file(meta: dict[str, Any], html: str) -> str:
    clean_meta = {
        "id": re.sub(r"[^a-zA-Z0-9_-]", "-", str(meta.get("id") or "widget")).strip("-") or "widget",
        "name": str(meta.get("name") or meta.get("id") or "小组件"),
        "category": str(meta.get("category") or "通用"),
        "ver": int(meta.get("ver") or 1),
        "pinned": bool(meta.get("pinned", True)),
    }
    safe_html = _sanitize_widget_html(html)
    return f"<!-- widget-meta: {json.dumps(clean_meta, ensure_ascii=False)} -->\n{safe_html}\n"


def _norm_resolved(path: pathlib.Path) -> pathlib.Path:
    try:
        return path.resolve(strict=False)
    except Exception:
        return pathlib.Path(os.path.abspath(str(path)))


def _is_inside_templates(target: pathlib.Path) -> bool:
    tpl_norm = os.path.normcase(str(_norm_resolved(TEMPLATES_DIR)))
    tgt_norm = os.path.normcase(str(_norm_resolved(target)))
    try:
        return os.path.commonpath([tpl_norm, tgt_norm]) == tpl_norm
    except ValueError:
        return False


def _validate_simple_name(name: str, ensure_ext: str | None = None) -> tuple[str | None, str | None]:
    clean = (name or "").strip()
    if not clean or clean in {".", ".."}:
        return None, "文件名不能为空"
    if INVALID_FILENAME_RE.search(clean) or "/" in clean or "\\" in clean:
        return None, "文件名不能包含路径分隔符或特殊字符 <>:\"/\\|?*"
    stem = pathlib.Path(clean).stem.upper()
    if stem in WINDOWS_RESERVED_NAMES:
        return None, f"文件名不能使用系统保留名称：{stem}"
    if ensure_ext and pathlib.Path(clean).suffix.lower() not in VALID_TEMPLATE_EXTS:
        clean = clean + ensure_ext
    return clean, None


def _note_key_for_path(path: str) -> str:
    norm = os.path.normcase(str(_norm_resolved(pathlib.Path(path))))
    return "file_" + hashlib.sha256(norm.encode("utf-8")).hexdigest()[:12]


def _safe_note_key(note_key: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]", "_", (note_key or "").strip())
    return clean[:64] if clean else "draft_default"


def _read_config_raw() -> dict[str, Any]:
    _ensure_dirs()
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if not CONFIG_PATH.exists():
        return cfg
    try:
        loaded = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            for k, v in loaded.items():
                if k == "window" and isinstance(v, dict):
                    cfg["window"].update(v)
                else:
                    cfg[k] = v
    except Exception:
        # Back up corrupted config and fall back to defaults
        backup = CONFIG_PATH.with_suffix(".json.bad")
        try:
            shutil.copy2(CONFIG_PATH, backup)
        except OSError:
            pass
    return cfg


def _save_config_raw(cfg: dict[str, Any]) -> None:
    _atomic_write_text(CONFIG_PATH, json.dumps(cfg, ensure_ascii=False, indent=2))


def _default_save_dir(cfg: dict[str, Any]) -> str:
    last_dir = cfg.get("lastSaveDir") or ""
    if last_dir and pathlib.Path(last_dir).is_dir() and not _is_inside_templates(pathlib.Path(last_dir)):
        return last_dir
    docs = pathlib.Path.home() / "Documents"
    if docs.is_dir():
        return str(docs)
    return str(pathlib.Path.home())


def _inline_mermaid_into_html(html: str) -> str:
    """Guarantee a single offline-ready HTML file containing Mermaid once."""
    if not VENDOR_MERMAID.exists():
        return html
    if re.search(r'<script[^>]*\bid=["\']inlined-mermaid["\']', html, re.I):
        return html
    mermaid_js = VENDOR_MERMAID.read_text(encoding="utf-8")
    safe_js = re.sub(r"</script", r"<\\/script", mermaid_js, flags=re.I)
    script_tag = f'<script id="inlined-mermaid">\n{safe_js}\n</script>'

    # Replace placeholder or external vendor script tag
    replaced, count = re.subn(
        r'<!--\s*MERMAID_SCRIPT_PLACEHOLDER\s*-->',
        lambda _: script_tag,
        html,
        count=1,
        flags=re.I,
    )
    if count:
        return replaced

    replaced, count = re.subn(
        r'<script[^>]+src=["\'][^"\']*mermaid\.min\.js[^"\']*["\'][^>]*>\s*</script>',
        lambda _: script_tag,
        html,
        count=1,
        flags=re.I,
    )
    if count:
        return replaced

    if "</body>" in html:
        return html.replace("</body>", f"{script_tag}\n</body>", 1)
    return html + "\n" + script_tag


def _strip_app_chrome_from_template(html: str) -> str:
    """Keep a template focused strictly on note content and styling (never sidebar/topbar/TOC)."""
    out = re.sub(
        r'<script[^>]*\bid=["\']inlined-mermaid["\'][^>]*>.*?</script>\s*',
        "",
        html,
        flags=re.S | re.I,
    )
    out = _strip_exported_marker(out)
    # Remove any legacy app shell elements if the user imported an old full-page HTML file
    for pattern in (
        r'<header\b[^>]*class=["\'][^"\']*\btopbar\b[^"\']*["\'][^>]*>.*?</header>\s*',
        r'<aside\b[^>]*class=["\'][^"\']*\bsidebar\b[^"\']*["\'][^>]*>.*?</aside>\s*',
        r'<footer\b[^>]*class=["\'][^"\']*\bstatusbar\b[^"\']*["\'][^>]*>.*?</footer>\s*',
        r'<div\b[^>]*class=["\'][^"\']*\btab-bar\b[^"\']*["\'][^>]*>.*?</div>\s*',
        r'<div\b[^>]*class=["\'][^"\']*\binsert-bar\b[^"\']*["\'][^>]*>.*?</div>\s*',
    ):
        out = re.sub(pattern, "", out, flags=re.S | re.I)
    return out


import mimetypes
import urllib.parse
import urllib.request

def _inline_local_images_into_html(body_html: str, base_dir: pathlib.Path | None) -> str:
    """Embed local relative or file:// <img> sources as Base64 data URIs for true single-file HTML."""
    img_src_re = re.compile(r'(<img\b[^>]*?\bsrc=)(["\'])([^"\']+)\2', re.I)

    def _replace(m: re.Match[str]) -> str:
        prefix, quote, src = m.group(1), m.group(2), m.group(3).strip()
        low = src.lower()
        if not src or low.startswith(("data:", "http://", "https://", "//", "blob:")):
            return m.group(0)

        candidate: pathlib.Path | None = None
        if low.startswith("file://"):
            parsed = urllib.parse.urlparse(src)
            local_path = urllib.request.url2pathname(parsed.path)
            candidate = pathlib.Path(local_path)
        else:
            decoded = urllib.parse.unquote(src)
            p = pathlib.Path(decoded)
            if p.is_absolute():
                candidate = p
            elif base_dir is not None:
                candidate = base_dir / decoded

        if not candidate or not candidate.is_file():
            return m.group(0)
        try:
            data = candidate.read_bytes()
            mime, _ = mimetypes.guess_type(str(candidate))
            if not mime or not mime.startswith("image/"):
                mime = "image/png"
            b64 = base64.b64encode(data).decode("ascii")
            return f'{prefix}{quote}data:{mime};base64,{b64}{quote}'
        except Exception:
            return m.group(0)

    return img_src_re.sub(_replace, body_html)


def _build_standalone_html(
    body_html: str,
    title: str = "笔记",
    date_str: str = "",
    status_str: str = "",
    theme: str = "light",
    has_mermaid: bool | None = None,
    template_style: str = "",
    base_dir: pathlib.Path | None = None,
) -> str:
    """Assemble a truly standalone, read-only offline HTML file (zero external refs).

    Inlines app.css and read-only overrides; inlines mermaid.min.js ONLY when the
    article actually contains a Mermaid block.
    """
    export_css_path = UI_DIR / "export.css"
    css_src = export_css_path if export_css_path.exists() else (UI_DIR / "app.css")
    css = css_src.read_text(encoding="utf-8") if css_src.exists() else ""
    css = re.sub(r"/\*[\s\S]*?\*/", "", css)
    css = re.sub(r"\s+", " ", css).strip()
    safe_title = (title or "笔记").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    safe_date = (date_str or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    safe_status = (status_str or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    theme_attr = ' data-theme="dark"' if theme == "dark" else ""

    if has_mermaid is None:
        has_mermaid = "mermaid-block" in body_html

    # Clean editor-only attributes inside the exported body and inline local images
    cleaned = re.sub(r'\s+contenteditable=["\'](?:true|false)["\']', "", body_html, flags=re.I)
    cleaned = _inline_local_images_into_html(cleaned, base_dir)

    mermaid_section = ""
    if has_mermaid and VENDOR_MERMAID.exists():
        mermaid_js = VENDOR_MERMAID.read_text(encoding="utf-8")
        safe_js = re.sub(r"</script", r"<\\/script", mermaid_js, flags=re.I)
        mermaid_section = (
            f'<script id="inlined-mermaid">\n{safe_js}\n</script>\n'
            "<script>\n"
            "(function(){\n"
            "  if (!window.mermaid) return;\n"
            "  var isDark = document.documentElement.getAttribute('data-theme') === 'dark';\n"
            "  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark ? 'dark' : 'neutral' });\n"
            "  var blocks = document.querySelectorAll('.mermaid-block');\n"
            "  blocks.forEach(function(b, i){\n"
            "    var src = b.querySelector('.mermaid-source');\n"
            "    var preview = b.querySelector('.mermaid-preview');\n"
            "    if (!src || !preview) return;\n"
            "    var code = (src.value || src.textContent || '').trim();\n"
            "    if (!code || preview.querySelector('svg')) return;\n"
            "    mermaid.render('mmd-exp-' + i, code).then(function(r){ preview.innerHTML = r.svg; }).catch(function(){});\n"
            "  });\n"
            "})();\n"
            "</script>\n"
        )

    meta_parts = []
    if safe_date:
        meta_parts.append(f'<span>日期：<span id="metaDate">{safe_date}</span></span>')
    if safe_status:
        meta_parts.append(f'<span>状态：<span id="metaStatus">{safe_status}</span></span>')
    meta_html = f'<div class="page-meta">{"".join(meta_parts)}</div>' if meta_parts else ""

    readonly_css = """
    body.exported-readonly {
      background: var(--bg-canvas, #F4F1EA);
      margin: 0;
      padding: 32px 16px 56px;
    }
    body.exported-readonly .export-paper {
      width: min(780px, calc(100% - 16px));
      margin: 0 auto;
      background: var(--bg, #FFFEFB);
      border: 1px solid var(--border, #DDD6C8);
      border-radius: 10px;
      padding: 40px 44px 56px;
      box-shadow: 0 2px 14px rgba(36, 34, 30, 0.05);
    }
    body.exported-readonly .mermaid-toolbar,
    body.exported-readonly .mermaid-source,
    body.exported-readonly .mermaid-error,
    body.exported-readonly .img-actions,
    body.exported-readonly .img-toolbar,
    body.exported-readonly .widget-toolbar,
    body.exported-readonly .widget-source {
      display: none !important;
    }
    body.exported-readonly .widget-instance {
      border: none !important;
      padding: 0 !important;
      background: transparent !important;
    }
    @media (max-width: 720px) {
      body.exported-readonly { padding: 12px 6px 32px; }
      body.exported-readonly .export-paper { padding: 22px 18px 32px; }
    }
    @media print {
      body.exported-readonly { background: #fff; padding: 0; }
      body.exported-readonly .export-paper { width: 100%; border: none; box-shadow: none; padding: 0; }
    }
    """

    return f"""<!DOCTYPE html>
<html lang="zh-CN"{theme_attr}>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title}</title>
  <style>
{css}
{readonly_css}
  </style>
  {f'<style id="template-style">{template_style}</style>' if template_style else ''}
</head>
<body class="exported-readonly" data-exported="1">
  <article class="page export-paper">
    <h1 class="page-title" id="pageTitle">{safe_title}</h1>
    {meta_html}
    <section class="editor" id="editor">
{cleaned}
    </section>
  </article>
{mermaid_section}</body>
</html>
"""


def _template_item(path: pathlib.Path, default_name: str) -> dict[str, Any]:
    st = path.stat()
    ext = path.suffix.lower()
    fmt = "md" if ext in {".md", ".markdown"} else "html"
    return {
        "name": path.name,
        "format": fmt,
        "sizeBytes": st.st_size,
        "updatedAt": dt.datetime.fromtimestamp(st.st_mtime).astimezone().isoformat(timespec="seconds"),
        "isDefault": path.name == default_name,
    }


def _read_recent_raw() -> list[dict[str, Any]]:
    if not RECENT_PATH.exists():
        return []
    try:
        data = json.loads(RECENT_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _record_recent(path: str, title: str = "", source_template: str = "") -> None:
    norm = str(_norm_resolved(pathlib.Path(path)))
    items = [r for r in _read_recent_raw() if os.path.normcase(r.get("path", "")) != os.path.normcase(norm)]
    items.insert(0, {
        "path": norm,
        "title": title or pathlib.Path(norm).stem,
        "sourceTemplate": source_template,
        "lastOpenedAt": _now_iso(),
    })
    _atomic_write_text(RECENT_PATH, json.dumps(items[:MAX_RECENT_ITEMS], ensure_ascii=False, indent=2))


def _strip_exported_marker(html: str) -> str:
    return re.sub(r'\sdata-exported=["\'][^"\']*["\']', "", html, flags=re.I)


def _pick_dialog_path(result: Any) -> str | None:
    if not result:
        return None
    if isinstance(result, (list, tuple)):
        return str(result[0]) if result else None
    return str(result)


class NoteHostAPI:
    """Exposed as window.pywebview.api.* to bridge.js."""

    def __init__(self) -> None:
        self._window: webview.Window | None = None

    def attach_window(self, window: webview.Window) -> None:
        self._window = window

    # -------- App & Config --------
    def get_app_info(self) -> dict[str, Any]:
        _ensure_dirs()
        return _ok({
            "version": APP_VERSION,
            "backend": "python",
            "appDir": str(APP_DIR),
            "templatesDir": str(TEMPLATES_DIR),
            "dataDir": str(DATA_DIR),
            "hasMermaidVendor": VENDOR_MERMAID.exists(),
        })

    def get_config(self) -> dict[str, Any]:
        return _ok(_read_config_raw())

    def save_config(self, patch: dict[str, Any] | None = None) -> dict[str, Any]:
        try:
            cfg = _read_config_raw()
            if isinstance(patch, dict):
                for k, v in patch.items():
                    if k == "window" and isinstance(v, dict):
                        cfg["window"].update(v)
                    else:
                        cfg[k] = v
            _save_config_raw(cfg)
            return _ok(cfg)
        except Exception as e:
            return _err("ERR_IO", f"保存配置失败：{e}")

    # -------- Templates (read-only for note editing) --------
    def list_templates(self) -> dict[str, Any]:
        _ensure_dirs()
        cfg = _read_config_raw()
        default_name = cfg.get("defaultTemplate", "")
        items = [
            _template_item(p, default_name)
            for p in sorted(TEMPLATES_DIR.iterdir(), key=lambda x: x.name.lower())
            if p.is_file() and p.suffix.lower() in VALID_TEMPLATE_EXTS
        ]
        # Default template first
        items.sort(key=lambda it: (not it["isDefault"], it["name"].lower()))
        return _ok(items)

    def read_template(self, req: dict[str, Any]) -> dict[str, Any]:
        name, err = _validate_simple_name(req.get("name", ""))
        if err:
            return _err("ERR_INVALID_NAME", err)
        path = TEMPLATES_DIR / name
        if not path.is_file() or not _is_inside_templates(path):
            return _err("ERR_NOT_FOUND", f"未找到模板：{name}")
        try:
            ext = path.suffix.lower()
            fmt = "md" if ext in {".md", ".markdown"} else "html"
            content = path.read_text(encoding="utf-8")
            return _ok({"name": path.name, "format": fmt, "content": content})
        except Exception as e:
            return _err("ERR_IO", f"读取模板失败：{e}")

    def new_note_from_template(self, req: dict[str, Any]) -> dict[str, Any]:
        res = self.read_template(req)
        if not res["ok"]:
            return res
        data = res["data"]
        return _ok({
            "sourceTemplate": data["name"],
            "format": data["format"],
            "content": data["content"],
        })

    def import_template(self) -> dict[str, Any]:
        if not self._window:
            return _err("ERR_IO", "窗口尚未就绪")
        cfg = _read_config_raw()
        result = self._window.create_file_dialog(
            webview.OPEN_DIALOG,
            directory=_default_save_dir(cfg),
            allow_multiple=False,
            file_types=("模板文件 (*.html;*.htm;*.md;*.markdown)", "所有文件 (*.*)"),
        )
        src_str = _pick_dialog_path(result)
        if not src_str:
            return _err("ERR_CANCELLED", "已取消导入")

        src = pathlib.Path(src_str)
        if not src.is_file():
            return _err("ERR_NOT_FOUND", f"找不到文件：{src}")
        if src.suffix.lower() not in VALID_TEMPLATE_EXTS:
            return _err("ERR_INVALID_NAME", "仅支持导入 .html / .htm / .md / .markdown 模板文件")

        dst = TEMPLATES_DIR / src.name
        if dst.exists():
            # Auto-append numeric suffix to avoid silently overwriting an existing template
            stem, suffix = src.stem, src.suffix
            idx = 2
            while (TEMPLATES_DIR / f"{stem}_{idx}{suffix}").exists():
                idx += 1
            dst = TEMPLATES_DIR / f"{stem}_{idx}{suffix}"

        try:
            # Copy raw file as an independent read-only copy inside templates/
            if src.suffix.lower() in {".html", ".htm"}:
                text = src.read_text(encoding="utf-8", errors="replace")
                text = _strip_app_chrome_from_template(text)
                _atomic_write_text(dst, text)
            else:
                shutil.copy2(src, dst)
            return _ok({"item": _template_item(dst, cfg.get("defaultTemplate", ""))})
        except Exception as e:
            return _err("ERR_IO", f"导入模板失败：{e}")

    def save_as_template(self, req: dict[str, Any]) -> dict[str, Any]:
        raw_name = req.get("name", "")
        html = req.get("html", "")
        overwrite = bool(req.get("overwrite", False))
        name, err = _validate_simple_name(raw_name, ensure_ext=".html")
        if err:
            return _err("ERR_INVALID_NAME", err)
        dst = TEMPLATES_DIR / name
        if dst.exists() and not overwrite:
            return _err("ERR_ALREADY_EXISTS", f"模板“{name}”已存在，请换一个名称或勾选覆盖")
        try:
            clean_html = _strip_app_chrome_from_template(html)
            _atomic_write_text(dst, clean_html)
            cfg = _read_config_raw()
            return _ok({"item": _template_item(dst, cfg.get("defaultTemplate", ""))})
        except Exception as e:
            return _err("ERR_IO", f"保存模板失败：{e}")

    def rename_template(self, req: dict[str, Any]) -> dict[str, Any]:
        old_name, err1 = _validate_simple_name(req.get("oldName", ""))
        if err1:
            return _err("ERR_INVALID_NAME", err1)
        old_path = TEMPLATES_DIR / old_name
        if not old_path.is_file():
            return _err("ERR_NOT_FOUND", f"未找到模板：{old_name}")
        new_name, err2 = _validate_simple_name(req.get("newName", ""), ensure_ext=old_path.suffix)
        if err2:
            return _err("ERR_INVALID_NAME", err2)
        new_path = TEMPLATES_DIR / new_name
        if new_path.exists() and os.path.normcase(str(new_path)) != os.path.normcase(str(old_path)):
            return _err("ERR_ALREADY_EXISTS", f"模板“{new_name}”已存在")
        try:
            old_path.rename(new_path)
            cfg = _read_config_raw()
            if cfg.get("defaultTemplate") == old_name:
                cfg["defaultTemplate"] = new_name
                _save_config_raw(cfg)
            return _ok({"item": _template_item(new_path, cfg.get("defaultTemplate", ""))})
        except Exception as e:
            return _err("ERR_IO", f"重命名模板失败：{e}")

    def delete_template(self, req: dict[str, Any]) -> dict[str, Any]:
        name, err = _validate_simple_name(req.get("name", ""))
        if err:
            return _err("ERR_INVALID_NAME", err)
        path = TEMPLATES_DIR / name
        if not path.is_file() or not _is_inside_templates(path):
            return _err("ERR_NOT_FOUND", f"未找到模板：{name}")
        try:
            path.unlink()
            cfg = _read_config_raw()
            if cfg.get("defaultTemplate") == name:
                remaining = sorted(
                    [p.name for p in TEMPLATES_DIR.iterdir() if p.is_file() and p.suffix.lower() in VALID_TEMPLATE_EXTS]
                )
                cfg["defaultTemplate"] = remaining[0] if remaining else ""
                _save_config_raw(cfg)
            return _ok({"deleted": True, "defaultTemplate": cfg.get("defaultTemplate", "")})
        except Exception as e:
            return _err("ERR_IO", f"删除模板失败：{e}")

    def _bring_new_explorer_to_front(self, before_hwnds: set[int], folder_name: str = "") -> None:
        if os.name != "nt":
            return
        try:
            import ctypes
            import time
            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32
            WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            folder_lower = (folder_name or "").strip().lower()

            def _get_title(hwnd: int) -> str:
                buf = ctypes.create_unicode_buffer(512)
                user32.GetWindowTextW(hwnd, buf, 512)
                return buf.value or ""

            def _enum_explorer_hwnds() -> list[int]:
                found: list[int] = []
                def _cb(hwnd, _):
                    cls = ctypes.create_unicode_buffer(64)
                    user32.GetClassNameW(hwnd, cls, 64)
                    if cls.value == "CabinetWClass" and user32.IsWindowVisible(hwnd):
                        found.append(int(hwnd))
                    return True
                user32.EnumWindows(WNDENUMPROC(_cb), 0)
                return found

            target_hwnd = None
            for _ in range(18):
                time.sleep(0.1)
                current = _enum_explorer_hwnds()
                new_ones = [h for h in current if h not in before_hwnds]
                if new_ones:
                    target_hwnd = new_ones[0]
                    break
                if folder_lower:
                    matched = [h for h in current if folder_lower in _get_title(h).lower()]
                    if matched:
                        target_hwnd = matched[0]
                        break
            if not target_hwnd:
                return

            # Allow Explorer to take foreground and force it above PyWebView briefly
            SW_RESTORE = 9
            HWND_TOPMOST = ctypes.c_void_p(-1)
            HWND_NOTOPMOST = ctypes.c_void_p(-2)
            SWP_NOMOVE = 0x0002
            SWP_NOSIZE = 0x0001
            SWP_SHOWWINDOW = 0x0040
            flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW
            hwnd_ptr = ctypes.c_void_p(target_hwnd)

            try:
                user32.AllowSetForegroundWindow(-1)
            except Exception:
                pass
            if user32.IsIconic(hwnd_ptr):
                user32.ShowWindow(hwnd_ptr, SW_RESTORE)
            fg_hwnd = user32.GetForegroundWindow()
            cur_tid = kernel32.GetCurrentThreadId()
            fg_tid = user32.GetWindowThreadProcessId(fg_hwnd, None) if fg_hwnd else 0
            if fg_tid and fg_tid != cur_tid:
                user32.AttachThreadInput(fg_tid, cur_tid, True)
            user32.SetWindowPos(hwnd_ptr, HWND_TOPMOST, 0, 0, 0, 0, flags)
            user32.SetWindowPos(hwnd_ptr, HWND_NOTOPMOST, 0, 0, 0, 0, flags)
            user32.BringWindowToTop(hwnd_ptr)
            user32.SetForegroundWindow(hwnd_ptr)
            if fg_tid and fg_tid != cur_tid:
                user32.AttachThreadInput(fg_tid, cur_tid, False)
        except Exception:
            pass

    def _snapshot_explorer_hwnds(self) -> set[int]:
        if os.name != "nt":
            return set()
        try:
            import ctypes
            user32 = ctypes.windll.user32
            WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
            found: set[int] = set()
            def _cb(hwnd, _):
                cls = ctypes.create_unicode_buffer(64)
                user32.GetClassNameW(hwnd, cls, 64)
                if cls.value == "CabinetWClass" and user32.IsWindowVisible(hwnd):
                    found.add(int(hwnd))
                return True
            user32.EnumWindows(WNDENUMPROC(_cb), 0)
            return found
        except Exception:
            return set()

    def open_templates_dir(self) -> dict[str, Any]:
        _ensure_dirs()
        try:
            before = self._snapshot_explorer_hwnds()
            os.startfile(str(TEMPLATES_DIR))
            self._bring_new_explorer_to_front(before, TEMPLATES_DIR.name)
            return _ok({"opened": True})
        except Exception as e:
            return _err("ERR_IO", f"无法打开模板文件夹：{e}")

    def open_note_dir(self, req: dict[str, Any]) -> dict[str, Any]:
        """Open the folder containing a saved note, select the file, and bring Explorer to front."""
        path_str = (req.get("path") or "").strip()
        if not path_str:
            return _err("ERR_INVALID_NAME", "当前笔记尚未保存为文件")
        target = pathlib.Path(path_str)
        try:
            before = self._snapshot_explorer_hwnds()
            if target.is_file():
                import subprocess
                subprocess.Popen(["explorer.exe", f"/select,{_norm_resolved(target)}"])
                self._bring_new_explorer_to_front(before, target.parent.name)
                return _ok({"opened": True, "selected": True})
            if target.parent.is_dir():
                os.startfile(str(_norm_resolved(target.parent)))
                self._bring_new_explorer_to_front(before, target.parent.name)
                return _ok({"opened": True, "selected": False})
            return _err("ERR_NOT_FOUND", f"文件夹不存在：{target.parent}")
        except Exception as e:
            return _err("ERR_IO", f"无法打开所在文件夹：{e}")

    # -------- Floating Widgets (decoupled from inserted note snippets) --------
    def _find_widget_file(self, widget_id: str, in_trash: bool = False) -> pathlib.Path | None:
        base = WIDGETS_TRASH_DIR if in_trash else WIDGETS_DIR
        if not base.is_dir():
            return None
        for p in sorted(base.iterdir(), key=lambda x: x.name.lower()):
            if not p.is_file() or p.suffix.lower() not in VALID_WIDGET_EXTS:
                continue
            try:
                if _parse_widget_file(p)["id"] == widget_id:
                    return p
            except Exception:
                continue
        return None

    def list_widgets(self) -> dict[str, Any]:
        _ensure_dirs()
        idx_map: dict[str, int] = {}
        if WIDGET_INDEX_PATH.exists():
            try:
                idx_data = json.loads(WIDGET_INDEX_PATH.read_text(encoding="utf-8"))
                for wid, refs in (idx_data.get("refs") or {}).items():
                    idx_map[wid] = len(refs) if isinstance(refs, list) else 0
            except Exception:
                pass

        active = []
        for p in sorted(WIDGETS_DIR.iterdir(), key=lambda x: x.name.lower()):
            if p.is_file() and p.suffix.lower() in VALID_WIDGET_EXTS:
                try:
                    w = _parse_widget_file(p)
                    w["refCount"] = idx_map.get(w["id"], 0)
                    active.append(w)
                except Exception:
                    continue
        active.sort(key=lambda x: (not x["pinned"], x["name"].lower()))

        trashed = []
        for p in sorted(WIDGETS_TRASH_DIR.iterdir(), key=lambda x: x.name.lower()):
            if p.is_file() and p.suffix.lower() in VALID_WIDGET_EXTS:
                try:
                    trashed.append(_parse_widget_file(p))
                except Exception:
                    continue
        return _ok({"active": active, "trash": trashed})

    def import_widget(self) -> dict[str, Any]:
        if not self._window:
            return _err("ERR_IO", "窗口尚未就绪")
        cfg = _read_config_raw()
        result = self._window.create_file_dialog(
            webview.OPEN_DIALOG,
            directory=_default_save_dir(cfg),
            allow_multiple=False,
            file_types=("小组件文件 (*.html;*.htm;*.json)", "所有文件 (*.*)"),
        )
        src_str = _pick_dialog_path(result)
        if not src_str:
            return _err("ERR_CANCELLED", "已取消导入")
        src = pathlib.Path(src_str)
        if not src.is_file():
            return _err("ERR_NOT_FOUND", f"找不到文件：{src}")
        if src.suffix.lower() not in VALID_WIDGET_EXTS:
            return _err("ERR_INVALID_NAME", "仅支持导入 .html / .htm / .json 小组件文件")
        try:
            w = _parse_widget_file(src)
            safe_stem = re.sub(r"[^a-zA-Z0-9_-]", "-", w["id"]).strip("-") or "widget"
            dst = WIDGETS_DIR / f"{safe_stem}.widget.html"
            idx = 2
            while dst.exists():
                dst = WIDGETS_DIR / f"{safe_stem}-{idx}.widget.html"
                w["id"] = f"{safe_stem}-{idx}"
                idx += 1
            _atomic_write_text(dst, _serialize_widget_file(w, w["html"]))
            return _ok({"widget": _parse_widget_file(dst)})
        except Exception as e:
            return _err("ERR_IO", f"导入小组件失败：{e}")

    def save_widget_from_snippet(self, req: dict[str, Any]) -> dict[str, Any]:
        """Rebuild/save a widget definition from an inserted or orphan snippet inside a note."""
        _ensure_dirs()
        wid = re.sub(r"[^a-zA-Z0-9_-]", "-", (req.get("id") or "custom-widget").strip()).strip("-") or "custom-widget"
        name = (req.get("name") or wid).strip()
        category = (req.get("category") or "自定义").strip()
        html = req.get("html") or ""
        pinned = bool(req.get("pinned", True))
        if not html.strip():
            return _err("ERR_INVALID_NAME", "片段内容为空")
        try:
            dst = WIDGETS_DIR / f"{wid}.widget.html"
            ver = 1
            if dst.exists():
                try:
                    ver = int(_parse_widget_file(dst).get("ver", 1)) + 1
                except Exception:
                    ver = 1
            meta = {"id": wid, "name": name, "category": category, "ver": ver, "pinned": pinned}
            _atomic_write_text(dst, _serialize_widget_file(meta, html))
            return _ok({"widget": _parse_widget_file(dst)})
        except Exception as e:
            return _err("ERR_IO", f"保存小组件失败：{e}")

    def set_widget_pinned(self, req: dict[str, Any]) -> dict[str, Any]:
        wid = (req.get("id") or "").strip()
        pinned = bool(req.get("pinned", True))
        path = self._find_widget_file(wid, in_trash=False)
        if not path:
            return _err("ERR_NOT_FOUND", f"未找到小组件：{wid}")
        try:
            w = _parse_widget_file(path)
            w["pinned"] = pinned
            _atomic_write_text(path, _serialize_widget_file(w, w["html"]))
            return _ok({"widget": _parse_widget_file(path)})
        except Exception as e:
            return _err("ERR_IO", f"更新置顶状态失败：{e}")

    def delete_widget(self, req: dict[str, Any]) -> dict[str, Any]:
        """Soft-delete ONLY the widget definition into widgets/.trash/. NEVER touches any note snippets."""
        wid = (req.get("id") or "").strip()
        path = self._find_widget_file(wid, in_trash=False)
        if not path:
            return _err("ERR_NOT_FOUND", f"未找到小组件：{wid}")
        try:
            WIDGETS_TRASH_DIR.mkdir(parents=True, exist_ok=True)
            dst = WIDGETS_TRASH_DIR / path.name
            if dst.exists():
                dst = WIDGETS_TRASH_DIR / f"{path.stem}_{int(dt.datetime.now().timestamp())}{path.suffix}"
            shutil.move(str(path), str(dst))
            return _ok({"deleted": True, "id": wid, "trashed": str(dst.name)})
        except Exception as e:
            return _err("ERR_IO", f"移除小组件失败：{e}")

    def restore_widget(self, req: dict[str, Any]) -> dict[str, Any]:
        wid = (req.get("id") or "").strip()
        path = self._find_widget_file(wid, in_trash=True)
        if not path:
            return _err("ERR_NOT_FOUND", f"回收站中未找到小组件：{wid}")
        try:
            dst = WIDGETS_DIR / f"{wid}.widget.html"
            if dst.exists():
                dst = WIDGETS_DIR / path.name
            shutil.move(str(path), str(dst))
            return _ok({"widget": _parse_widget_file(dst)})
        except Exception as e:
            return _err("ERR_IO", f"还原小组件失败：{e}")

    def open_widgets_dir(self) -> dict[str, Any]:
        _ensure_dirs()
        try:
            before = self._snapshot_explorer_hwnds()
            os.startfile(str(WIDGETS_DIR))
            self._bring_new_explorer_to_front(before, WIDGETS_DIR.name)
            return _ok({"opened": True})
        except Exception as e:
            return _err("ERR_IO", f"无法打开小组件文件夹：{e}")

    def rebuild_widget_index(self) -> dict[str, Any]:
        """Scan recent note files to map widgetId -> referencing notes (read-only scan)."""
        refs: dict[str, list[str]] = {}
        marker_re = re.compile(r"<!--\s*widget:id=([a-zA-Z0-9_-]+)")
        for item in _read_recent_raw():
            p_str = item.get("path", "")
            p = pathlib.Path(p_str)
            if not p.is_file():
                continue
            try:
                txt = p.read_text(encoding="utf-8", errors="ignore")
                for wid in set(marker_re.findall(txt)):
                    refs.setdefault(wid, []).append(p_str)
            except Exception:
                continue
        payload = {"updatedAt": _now_iso(), "refs": refs}
        _atomic_write_text(WIDGET_INDEX_PATH, json.dumps(payload, ensure_ascii=False, indent=2))
        return _ok(payload)

    # -------- Notes Open / Save / Export --------
    def open_note_dialog(self) -> dict[str, Any]:
        if not self._window:
            return _err("ERR_IO", "窗口尚未就绪")
        cfg = _read_config_raw()
        result = self._window.create_file_dialog(
            webview.OPEN_DIALOG,
            directory=_default_save_dir(cfg),
            allow_multiple=False,
            file_types=("笔记文件 (*.html;*.htm;*.md;*.markdown;*.txt)", "所有文件 (*.*)"),
        )
        path_str = _pick_dialog_path(result)
        if not path_str:
            return _err("ERR_CANCELLED", "已取消打开")
        return self.open_note_path({"path": path_str})

    def open_note_path(self, req: dict[str, Any]) -> dict[str, Any]:
        path_str = (req.get("path") or "").strip()
        if not path_str:
            return _err("ERR_INVALID_NAME", "路径为空")
        path = pathlib.Path(path_str)
        if not path.is_file():
            return _err("ERR_NOT_FOUND", f"文件不存在：{path_str}")
        if _is_inside_templates(path):
            return _err(
                "ERR_TEMPLATE_READONLY",
                "该文件位于 templates/ 模板目录，请通过「新建 / 模板管理」基于它创建新笔记，避免直接修改模板。",
            )
        try:
            content = path.read_text(encoding="utf-8")
            ext = path.suffix.lower()
            fmt = "md" if ext in {".md", ".markdown", ".txt"} else "html"
            _record_recent(str(path), title=path.stem)
            return _ok({
                "path": str(_norm_resolved(path)),
                "noteKey": _note_key_for_path(str(path)),
                "format": fmt,
                "content": content,
            })
        except Exception as e:
            return _err("ERR_IO", f"打开文件失败：{e}")

    def save_note(self, req: dict[str, Any]) -> dict[str, Any]:
        """Save note as a truly standalone single-file HTML anywhere EXCEPT templates/.

        Strictly refuses non-.html/.htm paths so Markdown files can never be overwritten with HTML.
        """
        target_str = (req.get("path") or "").strip()
        body_html = req.get("bodyHtml")
        html = req.get("html") or ""
        suggested_name = (req.get("suggestedName") or "note.html").strip()
        title = (req.get("title") or pathlib.Path(suggested_name).stem).strip()
        date_str = (req.get("date") or "").strip()
        status_str = (req.get("status") or "").strip()
        theme = (req.get("theme") or "light").strip()
        source_template = (req.get("sourceTemplate") or "").strip()
        inline_mermaid = bool(req.get("inlineMermaid", True))
        has_mermaid = req.get("hasMermaid")
        template_style = re.sub(r"</style", "", (req.get("templateStyle") or "").strip(), flags=re.I)
        source_path_str = (req.get("sourcePath") or "").strip()
        base_dir: pathlib.Path | None = None
        if source_path_str:
            sp = pathlib.Path(source_path_str)
            if sp.parent.is_dir():
                base_dir = sp.parent

        if not suggested_name.lower().endswith((".html", ".htm")):
            suggested_name = pathlib.Path(suggested_name).stem + ".html"
        suggested_name = INVALID_FILENAME_RE.sub("_", suggested_name)

        cfg = _read_config_raw()

        if not target_str:
            if not self._window:
                return _err("ERR_IO", "窗口尚未就绪")
            result = self._window.create_file_dialog(
                webview.SAVE_DIALOG,
                directory=_default_save_dir(cfg),
                save_filename=suggested_name,
                file_types=("独立 HTML 笔记 (*.html)", "所有文件 (*.*)"),
            )
            chosen = _pick_dialog_path(result)
            if not chosen:
                return _err("ERR_CANCELLED", "已取消保存")
            target_str = chosen

        target = pathlib.Path(target_str)
        if not target.suffix:
            target = target.with_suffix(".html")
        elif target.suffix.lower() not in VALID_HTML_EXTS:
            return _err(
                "ERR_INVALID_NAME",
                f"save_note 仅允许保存为 .html / .htm 文件，已拒绝覆盖非 HTML 文件：{target.name}",
            )

        # HARD GUARD: never allow saving a note into templates/
        if _is_inside_templates(target):
            return _err(
                "ERR_TEMPLATE_READONLY",
                "不能直接保存到模板文件夹（templates/），请选择其他位置生成新文件。",
            )

        try:
            if body_html is not None:
                final_html = _build_standalone_html(
                    body_html,
                    title=title,
                    date_str=date_str,
                    status_str=status_str,
                    theme=theme,
                    has_mermaid=bool(has_mermaid) if inline_mermaid else False,
                    template_style=template_style,
                    base_dir=base_dir or target.parent,
                )
            elif inline_mermaid:
                final_html = _build_standalone_html(html, title=title, date_str=date_str, status_str=status_str, theme=theme, base_dir=base_dir or target.parent)
            else:
                final_html = html

            _atomic_write_text(target, final_html)
            resolved_str = str(_norm_resolved(target))
            cfg["lastSaveDir"] = str(_norm_resolved(target.parent))
            _save_config_raw(cfg)
            _record_recent(resolved_str, title=title, source_template=source_template)
            size_bytes = target.stat().st_size
            return _ok({
                "path": resolved_str,
                "noteKey": _note_key_for_path(resolved_str),
                "format": "html",
                "sizeBytes": size_bytes,
                "savedAt": _now_iso(),
            })
        except Exception as e:
            return _err("ERR_IO", f"保存文件失败：{e}")

    def save_markdown(self, req: dict[str, Any]) -> dict[str, Any]:
        """Save Markdown content back to an existing .md/.markdown/.txt path (never inside templates/)."""
        target_str = (req.get("path") or "").strip()
        markdown = req.get("markdown") or ""
        title = (req.get("title") or "").strip()
        images = req.get("images") or []
        if not target_str:
            return self.export_markdown(req)
        target = pathlib.Path(target_str)
        if target.suffix.lower() not in VALID_MD_EXTS:
            return _err("ERR_INVALID_NAME", f"save_markdown 仅允许写入 Markdown 文件：{target.name}")
        if _is_inside_templates(target):
            return _err("ERR_TEMPLATE_READONLY", "不能直接覆盖 templates/ 中的模板文件。")
        try:
            assets_dir: pathlib.Path | None = None
            prepared_images: list[tuple[pathlib.Path, bytes]] = []
            if images:
                assets_dir = target.parent / "assets"
                for img in images:
                    filename, err = _validate_simple_name(img.get("filename", ""))
                    if err:
                        continue
                    data_url = img.get("dataUrl", "")
                    if "," in data_url:
                        b64 = data_url.split(",", 1)[1]
                        raw_bytes = base64.b64decode(b64, validate=True)
                        prepared_images.append((assets_dir / filename, raw_bytes))
            if prepared_images and assets_dir is not None:
                assets_dir.mkdir(parents=True, exist_ok=True)
                for img_path, raw_bytes in prepared_images:
                    _atomic_write_bytes(img_path, raw_bytes)
            _atomic_write_text(target, markdown)
            resolved_str = str(_norm_resolved(target))
            _record_recent(resolved_str, title=title or target.stem)
            return _ok({
                "path": resolved_str,
                "noteKey": _note_key_for_path(resolved_str),
                "format": "md",
                "sizeBytes": target.stat().st_size,
                "savedAt": _now_iso(),
                "assetsDir": str(assets_dir) if assets_dir else None,
            })
        except Exception as e:
            return _err("ERR_IO", f"保存 Markdown 失败：{e}")

    def export_markdown(self, req: dict[str, Any]) -> dict[str, Any]:
        if not self._window:
            return _err("ERR_IO", "窗口尚未就绪")
        suggested_name = INVALID_FILENAME_RE.sub("_", (req.get("suggestedName") or "note.md").strip())
        if not suggested_name.lower().endswith(".md"):
            suggested_name += ".md"
        markdown = req.get("markdown") or ""
        images = req.get("images") or []

        cfg = _read_config_raw()
        result = self._window.create_file_dialog(
            webview.SAVE_DIALOG,
            directory=_default_save_dir(cfg),
            save_filename=suggested_name,
            file_types=("Markdown 文件 (*.md)", "所有文件 (*.*)"),
        )
        chosen = _pick_dialog_path(result)
        if not chosen:
            return _err("ERR_CANCELLED", "已取消导出")

        target = pathlib.Path(chosen)
        if _is_inside_templates(target):
            return _err(
                "ERR_TEMPLATE_READONLY",
                "不能导出到模板文件夹（templates/），请选择其他位置。",
            )

        try:
            assets_dir: pathlib.Path | None = None
            prepared_images: list[tuple[pathlib.Path, bytes]] = []
            if images:
                assets_dir = target.parent / "assets"
                for img in images:
                    filename, err = _validate_simple_name(img.get("filename", ""))
                    if err:
                        continue
                    data_url = img.get("dataUrl", "")
                    if "," in data_url:
                        b64 = data_url.split(",", 1)[1]
                        raw_bytes = base64.b64decode(b64, validate=True)
                        prepared_images.append((assets_dir / filename, raw_bytes))
            if prepared_images and assets_dir is not None:
                assets_dir.mkdir(parents=True, exist_ok=True)
                for img_path, raw_bytes in prepared_images:
                    _atomic_write_bytes(img_path, raw_bytes)
            _atomic_write_text(target, markdown)
            resolved_str = str(_norm_resolved(target))
            title = (req.get("title") or target.stem).strip()
            source_template = (req.get("sourceTemplate") or "").strip()
            cfg["lastSaveDir"] = str(_norm_resolved(target.parent))
            _save_config_raw(cfg)
            _record_recent(resolved_str, title=title, source_template=source_template)
            return _ok({
                "path": resolved_str,
                "noteKey": _note_key_for_path(resolved_str),
                "format": "md",
                "sizeBytes": target.stat().st_size,
                "savedAt": _now_iso(),
                "assetsDir": str(assets_dir) if assets_dir else None,
            })
        except Exception as e:
            return _err("ERR_IO", f"导出 Markdown 失败：{e}")

    # -------- Recent / Drafts / Snapshots --------
    def list_recent(self) -> dict[str, Any]:
        items = _read_recent_raw()
        out = []
        for r in items:
            p = r.get("path", "")
            out.append({**r, "exists": bool(p and pathlib.Path(p).is_file())})
        return _ok(out)

    def save_draft(self, req: dict[str, Any]) -> dict[str, Any]:
        draft_id = _safe_note_key(req.get("draftId", "draft_default"))
        payload = req.get("payload")
        if payload is None:
            return _err("ERR_INVALID_NAME", "草稿内容为空")
        try:
            data = {"draftId": draft_id, "savedAt": _now_iso(), "payload": payload}
            import note_core
            note_core.atomic_write_text(DRAFTS_DIR / f"{draft_id}.json", json.dumps(data, ensure_ascii=False), use_fsync=False)
            return _ok({"savedAt": data["savedAt"]})
        except Exception as e:
            return _err("ERR_IO", f"保存草稿失败：{e}")

    def load_latest_draft(self) -> dict[str, Any]:
        _ensure_dirs()
        drafts = sorted(DRAFTS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not drafts:
            return _ok(None)
        try:
            return _ok(json.loads(drafts[0].read_text(encoding="utf-8")))
        except Exception:
            return _ok(None)

    def clear_draft(self, req: dict[str, Any]) -> dict[str, Any]:
        draft_id = _safe_note_key(req.get("draftId", ""))
        p = DRAFTS_DIR / f"{draft_id}.json"
        try:
            if p.exists():
                p.unlink()
            return _ok({"deleted": True})
        except Exception as e:
            return _err("ERR_IO", f"清理草稿失败：{e}")

    def save_session(self, req: dict[str, Any]) -> dict[str, Any]:
        """Persist open tabs and active tab so every launch restores the last notes."""
        _ensure_dirs()
        try:
            data = {
                "activeTabId": req.get("activeTabId", ""),
                "tabs": req.get("tabs", []),
                "savedAt": _now_iso(),
            }
            import note_core
            note_core.atomic_write_text(SESSION_PATH, json.dumps(data, ensure_ascii=False), use_fsync=False)
            return _ok({"savedAt": data["savedAt"]})
        except Exception as e:
            return _err("ERR_IO", f"保存会话失败：{e}")

    def load_session(self) -> dict[str, Any]:
        _ensure_dirs()
        if not SESSION_PATH.exists():
            return _ok(None)
        try:
            data = json.loads(SESSION_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("tabs"), list):
                return _ok(data)
            return _ok(None)
        except Exception:
            return _ok(None)

    def _snap_dir(self, note_key: str) -> pathlib.Path:
        return SNAPSHOTS_DIR / _safe_note_key(note_key)

    def list_snapshots(self, req: dict[str, Any]) -> dict[str, Any]:
        sdir = self._snap_dir(req.get("noteKey", "draft_default"))
        if not sdir.is_dir():
            return _ok([])
        items = []
        for p in sorted(sdir.glob("*.json"), key=lambda x: x.name, reverse=True):
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
                items.append({
                    "id": p.stem,
                    "label": data.get("label", "快照"),
                    "createdAt": data.get("createdAt", ""),
                })
            except Exception:
                continue
        return _ok(items)

    def save_snapshot(self, req: dict[str, Any]) -> dict[str, Any]:
        sdir = self._snap_dir(req.get("noteKey", "draft_default"))
        sdir.mkdir(parents=True, exist_ok=True)
        snap_id = dt.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        label = (req.get("label") or "自动快照").strip()
        payload = req.get("payload")
        try:
            data = {"id": snap_id, "label": label, "createdAt": _now_iso(), "payload": payload}
            _atomic_write_text(sdir / f"{snap_id}.json", json.dumps(data, ensure_ascii=False))
            # Prune beyond MAX_SNAPSHOTS_PER_NOTE
            all_snaps = sorted(sdir.glob("*.json"), key=lambda x: x.name, reverse=True)
            for old in all_snaps[MAX_SNAPSHOTS_PER_NOTE:]:
                try:
                    old.unlink()
                except OSError:
                    pass
            return _ok({"id": snap_id, "createdAt": data["createdAt"]})
        except Exception as e:
            return _err("ERR_IO", f"保存快照失败：{e}")

    def restore_snapshot(self, req: dict[str, Any]) -> dict[str, Any]:
        sdir = self._snap_dir(req.get("noteKey", "draft_default"))
        snap_id = _safe_note_key(req.get("id", ""))
        p = sdir / f"{snap_id}.json"
        if not p.is_file():
            return _err("ERR_NOT_FOUND", "未找到对应快照")
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            return _ok({"payload": data.get("payload")})
        except Exception as e:
            return _err("ERR_IO", f"读取快照失败：{e}")

    def delete_snapshot(self, req: dict[str, Any]) -> dict[str, Any]:
        sdir = self._snap_dir(req.get("noteKey", "draft_default"))
        snap_id = _safe_note_key(req.get("id", ""))
        p = sdir / f"{snap_id}.json"
        try:
            if p.is_file():
                p.unlink()
            return _ok({"deleted": True})
        except Exception as e:
            return _err("ERR_IO", f"删除快照失败：{e}")


def main() -> None:
    _ensure_dirs()
    cfg = _read_config_raw()
    win_cfg = cfg.get("window", {})
    width = int(win_cfg.get("width", 1280))
    height = int(win_cfg.get("height", 860))
    maximized = bool(win_cfg.get("maximized", False))

    api = NoteHostAPI()
    index_url = (UI_DIR / "index.html").resolve().as_uri()

    window = webview.create_window(
        title="一叶台",
        url=index_url,
        js_api=api,
        width=max(820, width),
        height=max(560, height),
        min_size=(760, 520),
        maximized=maximized,
        text_select=True,
    )
    api.attach_window(window)

    win_state = {"maximized": maximized}

    def _on_maximized() -> None:
        win_state["maximized"] = True

    def _on_restored() -> None:
        win_state["maximized"] = False

    def _on_closing() -> None:
        try:
            # 同步拉取前端最新编辑状态，防止关闭窗口前最后 450ms 的修改丢失
            flushed = window.evaluate_js("window.__YYT_FLUSH_ON_CLOSE__ && window.__YYT_FLUSH_ON_CLOSE__()")
            if isinstance(flushed, dict):
                if flushed.get("dirty") and flushed.get("payload"):
                    api.save_draft({"draftId": flushed.get("draftId") or "draft_default", "payload": flushed["payload"]})
                sess = flushed.get("session")
                if isinstance(sess, dict) and sess.get("tabs"):
                    api.save_session(sess)
        except Exception:
            pass
        try:
            latest = _read_config_raw()
            is_max = bool(win_state["maximized"] or getattr(window, "maximized", False))
            prev_win = latest.get("window", {})
            latest["window"] = {
                "width": int(prev_win.get("width", width) if is_max else (window.width or width)),
                "height": int(prev_win.get("height", height) if is_max else (window.height or height)),
                "maximized": is_max,
            }
            _save_config_raw(latest)
        except Exception:
            pass

    if hasattr(window.events, "maximized"):
        window.events.maximized += _on_maximized
    if hasattr(window.events, "restored"):
        window.events.restored += _on_restored
    window.events.closing += _on_closing
    webview.start(debug=("--debug" in sys.argv))


if __name__ == "__main__":
    main()
