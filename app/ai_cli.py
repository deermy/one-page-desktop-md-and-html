"""一叶台（one-page-desktop）AI 本地 CLI 操作入口。

复用 app/note_core.py，零第三方依赖（不导入 pywebview），供外部 AI Agent / 脚本以
统一 JSON 契约读写 .md 笔记、检索笔记、列出模板与小组件，并安全插入小组件片段。
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import pathlib
import re
import sys
from typing import Any

# 允许从任意工作目录直接运行 python app/ai_cli.py
_APP_DIR = str(pathlib.Path(__file__).resolve().parent)
if _APP_DIR not in sys.path:
    sys.path.insert(0, _APP_DIR)

import note_core as core  # noqa: E402

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".trash", "venv", ".venv", "dist", "build"}
MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024


def _emit(payload: dict[str, Any], exit_code: int = 0) -> int:
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    sys.stdout.buffer.write((text + "\n").encode("utf-8"))
    sys.stdout.buffer.flush()
    return exit_code


def _find_widget(widget_id: str) -> dict[str, Any] | None:
    for w in core.load_widgets(False):
        if w["id"] == widget_id:
            return w
    return None


def _read_input_content(args: argparse.Namespace) -> str | None:
    if args.content is not None:
        return args.content
    if args.content_file:
        return pathlib.Path(args.content_file).read_text(encoding="utf-8")
    if args.stdin:
        return sys.stdin.buffer.read().decode("utf-8")
    return None


def cmd_info(_: argparse.Namespace) -> int:
    return _emit(
        core.ok(
            {
                "name": "一叶台 (one-page-desktop)",
                "root": str(core.ROOT_DIR),
                "templatesDir": str(core.TEMPLATES_DIR),
                "widgetsDir": str(core.WIDGETS_DIR),
                "dataDir": str(core.DATA_DIR),
                "commands": [
                    "info",
                    "recent",
                    "templates list",
                    "widgets list [--trash]",
                    "widgets show <id>",
                    "widgets create <id> --name <name> (--html | --html-file | --stdin) [--category] [--ver] [--pinned] [--overwrite]",
                    "widgets wrap <id> [--html-file <path>]",
                    "note read <path>",
                    "note write <path> (--content | --content-file | --stdin) [--title] [--overwrite]",
                    "note append <path> (--content | --content-file | --stdin)",
                    "note insert-widget <path> <widget_id> [--anchor <text>] [--html | --html-file | --stdin]",
                    "note search <query> [--dir <dir>] [--limit 20]",
                ],
            }
        )
    )


def cmd_recent(_: argparse.Namespace) -> int:
    items = []
    for it in core.load_recent():
        p = pathlib.Path(it.get("path", ""))
        items.append({**it, "exists": p.exists()})
    return _emit(core.ok({"items": items}))


def cmd_templates_list(_: argparse.Namespace) -> int:
    if not core.TEMPLATES_DIR.exists():
        return _emit(core.ok({"items": []}))
    items = []
    for p in sorted(core.TEMPLATES_DIR.iterdir()):
        if not p.is_file() or p.suffix.lower() not in core.VALID_TEMPLATE_EXTS:
            continue
        items.append(
            {
                "name": p.name,
                "format": "md" if p.suffix.lower() in {".md", ".markdown"} else "html",
                "sizeBytes": p.stat().st_size,
                "path": str(p.resolve()),
            }
        )
    return _emit(core.ok({"items": items}))


def cmd_widgets_list(args: argparse.Namespace) -> int:
    items = [
        {k: v for k, v in w.items() if k != "html"}
        for w in core.load_widgets(include_trash=bool(args.trash))
    ]
    return _emit(core.ok({"items": items}))


def cmd_widgets_show(args: argparse.Namespace) -> int:
    w = _find_widget(args.id)
    if not w:
        return _emit(core.err("ERR_WIDGET_NOT_FOUND", f"未找到小组件：{args.id}"), 1)
    return _emit(core.ok(w))


def _read_html_input(args: argparse.Namespace) -> str | None:
    if getattr(args, "html", None) is not None:
        return args.html
    if getattr(args, "html_file", ""):
        return pathlib.Path(args.html_file).read_text(encoding="utf-8")
    if getattr(args, "stdin", False):
        return sys.stdin.buffer.read().decode("utf-8")
    return None


def _safe_widget_id(raw_id: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "-", (raw_id or "").strip()).strip("-")


def cmd_widgets_create(args: argparse.Namespace) -> int:
    wid = _safe_widget_id(args.id)
    if not wid:
        return _emit(core.err("ERR_INVALID_ID", f"无效的小组件 ID：{args.id}"), 1)
    raw_html = _read_html_input(args)
    if raw_html is None:
        return _emit(core.err("ERR_NO_CONTENT", "请通过 --html、--html-file 或 --stdin 提供组件 HTML。"), 1)
    clean_html = core.sanitize_html(raw_html)
    if not clean_html:
        return _emit(core.err("ERR_EMPTY_HTML", "净化后的组件 HTML 为空。"), 1)

    target = core.WIDGETS_DIR / f"{wid}.widget.html"
    if target.exists() and not args.overwrite:
        return _emit(core.err("ERR_EXISTS", f"小组件已存在：{target.name}（如需覆盖请加 --overwrite）"), 1)

    meta = {
        "id": wid,
        "name": (args.name or wid).strip(),
        "category": (args.category or "自定义").strip(),
        "ver": max(1, int(args.ver or 1)),
        "pinned": bool(args.pinned),
    }
    file_content = f"<!-- widget-meta: {json.dumps(meta, ensure_ascii=False)} -->\n{clean_html}\n"
    core.atomic_write_text(target, file_content)
    return _emit(core.ok({**meta, "file": str(target.resolve())}))


def cmd_widgets_wrap(args: argparse.Namespace) -> int:
    w = _find_widget(args.id)
    if not w:
        return _emit(core.err("ERR_WIDGET_NOT_FOUND", f"未找到小组件：{args.id}"), 1)
    html = pathlib.Path(args.html_file).read_text(encoding="utf-8") if args.html_file else w["html"]
    return _emit(core.ok(core.wrap_widget_fragment(w["id"], w["ver"], html)))


def cmd_note_read(args: argparse.Namespace) -> int:
    p = pathlib.Path(args.path).expanduser()
    if not p.exists() or not p.is_file():
        return _emit(core.err("ERR_NOT_FOUND", f"文件不存在：{p}"), 1)
    content = p.read_text(encoding="utf-8")
    fmt = "md" if p.suffix.lower() in {".md", ".markdown", ".txt"} else "html"
    return _emit(
        core.ok(
            {
                "path": str(p.resolve()),
                "format": fmt,
                "title": core.extract_title(content, p.stem),
                "sizeBytes": p.stat().st_size,
                "content": content,
            }
        )
    )


def cmd_note_write(args: argparse.Namespace) -> int:
    p = pathlib.Path(args.path).expanduser()
    if core.is_inside(p, core.TEMPLATES_DIR):
        return _emit(core.err("ERR_TEMPLATE_READONLY", "templates/ 目录为只读模板源，禁止写入。"), 1)
    if p.suffix.lower() not in core.VALID_NOTE_EXTS:
        return _emit(core.err("ERR_BAD_EXT", f"仅支持写入 {sorted(core.VALID_NOTE_EXTS)} 文件。"), 1)
    if p.exists() and not args.overwrite:
        return _emit(core.err("ERR_EXISTS", f"文件已存在：{p}（如需覆盖请加 --overwrite）"), 1)

    content = _read_input_content(args)
    if content is None:
        return _emit(core.err("ERR_NO_CONTENT", "请通过 --content、--content-file 或 --stdin 提供内容。"), 1)

    if args.title and p.suffix.lower() in {".md", ".markdown"} and not content.lstrip().startswith("---"):
        date_str = dt.date.today().isoformat()
        safe_title = args.title.replace('"', '\\"')
        content = f'---\ntitle: "{safe_title}"\ndate: "{date_str}"\nstatus: "草稿"\n---\n\n# {args.title}\n\n{content}'

    core.atomic_write_text(p, content)
    title = core.extract_title(content, p.stem)
    core.record_recent(p, title)
    return _emit(core.ok({"path": str(p.resolve()), "title": title, "bytes": len(content.encode("utf-8"))}))


def cmd_note_append(args: argparse.Namespace) -> int:
    p = pathlib.Path(args.path).expanduser()
    if core.is_inside(p, core.TEMPLATES_DIR):
        return _emit(core.err("ERR_TEMPLATE_READONLY", "templates/ 目录为只读模板源，禁止写入。"), 1)
    if not p.exists() or not p.is_file():
        return _emit(core.err("ERR_NOT_FOUND", f"文件不存在：{p}"), 1)
    extra = _read_input_content(args)
    if extra is None:
        return _emit(core.err("ERR_NO_CONTENT", "请通过 --content、--content-file 或 --stdin 提供追加内容。"), 1)

    existing = p.read_text(encoding="utf-8")
    sep = "\n\n" if existing and not existing.endswith("\n\n") else ""
    if existing.endswith("\n") and not existing.endswith("\n\n"):
        sep = "\n"
    updated = existing + sep + extra.rstrip("\n") + "\n"
    core.atomic_write_text(p, updated)
    title = core.extract_title(updated, p.stem)
    core.record_recent(p, title)
    return _emit(core.ok({"path": str(p.resolve()), "title": title, "appendedBytes": len(extra.encode("utf-8"))}))


def cmd_note_insert_widget(args: argparse.Namespace) -> int:
    p = pathlib.Path(args.path).expanduser()
    if core.is_inside(p, core.TEMPLATES_DIR):
        return _emit(core.err("ERR_TEMPLATE_READONLY", "templates/ 目录为只读模板源，禁止写入。"), 1)
    if not p.exists() or not p.is_file():
        return _emit(core.err("ERR_NOT_FOUND", f"文件不存在：{p}"), 1)

    custom_html = _read_html_input(args)
    if custom_html is not None:
        wid = _safe_widget_id(args.widget_id) or "custom-widget"
        ver = 1
        html = custom_html
        source = "custom"
    else:
        w = _find_widget(args.widget_id)
        if not w:
            return _emit(core.err("ERR_WIDGET_NOT_FOUND", f"未找到小组件：{args.widget_id}（如需直接插入自定义 HTML，请加 --html / --html-file / --stdin）"), 1)
        wid = w["id"]
        ver = w["ver"]
        html = w["html"]
        source = "library"

    wrapped = core.wrap_widget_fragment(wid, ver, html)
    existing = p.read_text(encoding="utf-8")
    fragment = wrapped["fragment"]
    inserted_at = "end"

    if args.anchor:
        lines = existing.splitlines(keepends=True)
        hit = next((i for i, ln in enumerate(lines) if args.anchor in ln), None)
        if hit is not None:
            lines.insert(hit + 1, "\n" + fragment + "\n\n")
            updated = "".join(lines)
            inserted_at = f"after_line_{hit + 1}"
        else:
            return _emit(core.err("ERR_ANCHOR_NOT_FOUND", f"未找到锚点文本：{args.anchor}"), 1)
    else:
        sep = "\n\n" if existing and not existing.endswith("\n\n") else ""
        if existing.endswith("\n") and not existing.endswith("\n\n"):
            sep = "\n"
        updated = existing + sep + fragment + "\n"

    core.atomic_write_text(p, updated)
    return _emit(core.ok({"path": str(p.resolve()), "widgetId": wid, "inst": wrapped["inst"], "source": source, "insertedAt": inserted_at}))


def cmd_note_search(args: argparse.Namespace) -> int:
    query = args.query.lower()
    limit = max(1, int(args.limit or 20))
    candidates: list[pathlib.Path] = []
    if args.dir:
        base = pathlib.Path(args.dir).expanduser()
        if not base.exists() or not base.is_dir():
            return _emit(core.err("ERR_NOT_FOUND", f"目录不存在：{base}"), 1)
        for root, dirs, files in os.walk(base):
            # 提前跳过隐藏目录与缓存目录，避免 rglob 全量展开
            dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS)
            root_path = pathlib.Path(root)
            if core.is_inside(root_path, core.TEMPLATES_DIR):
                dirs[:] = []
                continue
            for fname in sorted(files):
                p = root_path / fname
                if p.suffix.lower() not in {".md", ".markdown"}:
                    continue
                try:
                    if p.stat().st_size > MAX_SEARCH_FILE_BYTES:
                        continue
                except OSError:
                    continue
                candidates.append(p)
    else:
        for it in core.load_recent():
            p = pathlib.Path(it.get("path", ""))
            if p.exists() and p.is_file():
                candidates.append(p)

    results = []
    for p in candidates:
        try:
            text = p.read_text(encoding="utf-8")
        except Exception:
            continue
        if query not in text.lower():
            continue
        matches = []
        for idx, ln in enumerate(text.splitlines(), start=1):
            if query in ln.lower():
                matches.append({"line": idx, "text": ln.strip()[:200]})
                if len(matches) >= 5:
                    break
        results.append({"path": str(p.resolve()), "title": core.extract_title(text, p.stem), "matches": matches})
        if len(results) >= limit:
            break
    return _emit(core.ok({"query": args.query, "count": len(results), "results": results}))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ai_cli", description="一叶台 AI 本地 CLI 操作入口")
    sub = parser.add_subparsers(dest="command", required=True)

    p_info = sub.add_parser("info", help="查看应用信息与路径")
    p_info.set_defaults(func=cmd_info)

    p_recent = sub.add_parser("recent", help="列出最近打开的笔记")
    p_recent.set_defaults(func=cmd_recent)

    p_tpl = sub.add_parser("templates", help="模板查询（只读）")
    tpl_sub = p_tpl.add_subparsers(dest="tpl_cmd", required=True)
    p_tpl_list = tpl_sub.add_parser("list", help="列出可用模板")
    p_tpl_list.set_defaults(func=cmd_templates_list)

    p_wgt = sub.add_parser("widgets", help="小组件查询与片段生成")
    wgt_sub = p_wgt.add_subparsers(dest="wgt_cmd", required=True)
    p_wgt_list = wgt_sub.add_parser("list", help="列出小组件")
    p_wgt_list.add_argument("--trash", action="store_true", help="查看回收站中的小组件")
    p_wgt_list.set_defaults(func=cmd_widgets_list)

    p_wgt_show = wgt_sub.add_parser("show", help="查看小组件详情与 HTML 源码")
    p_wgt_show.add_argument("id")
    p_wgt_show.set_defaults(func=cmd_widgets_show)

    p_wgt_create = wgt_sub.add_parser("create", help="创建自定义小组件并写入 widgets/")
    p_wgt_create.add_argument("id")
    p_wgt_create.add_argument("--name", required=True)
    p_wgt_create.add_argument("--category", default="自定义")
    p_wgt_create.add_argument("--ver", type=int, default=1)
    p_wgt_create.add_argument("--pinned", action="store_true")
    p_wgt_create.add_argument("--overwrite", action="store_true")
    g_wc = p_wgt_create.add_mutually_exclusive_group()
    g_wc.add_argument("--html", default=None)
    g_wc.add_argument("--html-file", default="")
    g_wc.add_argument("--stdin", action="store_true")
    p_wgt_create.set_defaults(func=cmd_widgets_create)

    p_wgt_wrap = wgt_sub.add_parser("wrap", help="生成可插入 .md 的自包含 widget 片段")
    p_wgt_wrap.add_argument("id")
    p_wgt_wrap.add_argument("--html-file", default="")
    p_wgt_wrap.set_defaults(func=cmd_widgets_wrap)

    p_note = sub.add_parser("note", help="笔记读写、检索与插入小组件")
    note_sub = p_note.add_subparsers(dest="note_cmd", required=True)

    p_read = note_sub.add_parser("read", help="读取笔记内容")
    p_read.add_argument("path")
    p_read.set_defaults(func=cmd_note_read)

    p_write = note_sub.add_parser("write", help="创建或覆写笔记")
    p_write.add_argument("path")
    g_w = p_write.add_mutually_exclusive_group()
    g_w.add_argument("--content", default=None)
    g_w.add_argument("--content-file", default="")
    g_w.add_argument("--stdin", action="store_true")
    p_write.add_argument("--title", default="")
    p_write.add_argument("--overwrite", action="store_true")
    p_write.set_defaults(func=cmd_note_write)

    p_append = note_sub.add_parser("append", help="向已有笔记末尾追加内容")
    p_append.add_argument("path")
    g_a = p_append.add_mutually_exclusive_group()
    g_a.add_argument("--content", default=None)
    g_a.add_argument("--content-file", default="")
    g_a.add_argument("--stdin", action="store_true")
    p_append.set_defaults(func=cmd_note_append)

    p_ins = note_sub.add_parser("insert-widget", help="向笔记中插入自包含小组件片段（支持库组件或直接传自定义 HTML）")
    p_ins.add_argument("path")
    p_ins.add_argument("widget_id")
    p_ins.add_argument("--anchor", default="")
    g_iw = p_ins.add_mutually_exclusive_group()
    g_iw.add_argument("--html", default=None)
    g_iw.add_argument("--html-file", default="")
    g_iw.add_argument("--stdin", action="store_true")
    p_ins.set_defaults(func=cmd_note_insert_widget)

    p_search = note_sub.add_parser("search", help="检索最近笔记或指定目录下的 .md 笔记")
    p_search.add_argument("query")
    p_search.add_argument("--dir", default="")
    p_search.add_argument("--limit", type=int, default=20)
    p_search.set_defaults(func=cmd_note_search)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        return int(args.func(args))
    except Exception as exc:
        return _emit(core.err("ERR_INTERNAL", str(exc)), 1)


if __name__ == "__main__":
    raise SystemExit(main())
