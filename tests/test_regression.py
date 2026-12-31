"""一叶台最小回归测试套件。

运行方式：
    python -m unittest discover -s tests -v
"""

from __future__ import annotations

import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
APP_DIR = ROOT_DIR / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import note_core  # noqa: E402


class TestNoteCoreSanitizer(unittest.TestCase):
    def test_blocks_script_style_and_event_handlers(self) -> None:
        raw = (
            '<div onclick="alert(1)">ok</div>'
            "<script>alert(2)</script>"
            "<style>body{display:none}</style>"
            '<svg/onload=alert(3)><rect/></svg>'
        )
        cleaned = note_core.sanitize_html(raw)
        self.assertNotIn("<script", cleaned.lower())
        self.assertNotIn("<style", cleaned.lower())
        self.assertNotIn("onclick", cleaned.lower())
        self.assertNotIn("onload", cleaned.lower())
        self.assertIn("ok", cleaned)

    def test_blocks_obfuscated_dangerous_protocols(self) -> None:
        samples = [
            '<a href=javascript:alert(1)>a</a>',
            '<a href="javascript&#58;alert(2)">b</a>',
            '<a href="  java\tscript:alert(3)">c</a>',
            '<img src="data:text/html,<script>alert(4)</script>" alt="x">',
            '<img srcset="javascript:alert(5) 1x, ok.png 2x" alt="y">',
        ]
        for s in samples:
            cleaned = note_core.sanitize_html(s)
            self.assertNotIn("javascript", cleaned.lower(), msg=f"failed for {s}")
            self.assertNotIn("data:text/html", cleaned.lower(), msg=f"failed for {s}")
        self.assertIn("ok.png", note_core.sanitize_html(samples[-1]))


class TestAiCli(unittest.TestCase):
    def _run(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(APP_DIR / "ai_cli.py"), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )

    def test_info_and_widgets_list(self) -> None:
        res = self._run("info")
        self.assertEqual(res.returncode, 0)
        payload = json.loads(res.stdout)
        self.assertTrue(payload["ok"])

        res_w = self._run("widgets", "list")
        self.assertEqual(res_w.returncode, 0)
        w_payload = json.loads(res_w.stdout)
        self.assertTrue(w_payload["ok"])
        self.assertGreaterEqual(len(w_payload["data"]["items"]), 1)

    def test_templates_dir_is_readonly(self) -> None:
        target = ROOT_DIR / "templates" / "_regression_should_not_exist.md"
        res = self._run("note", "write", str(target), "--content", "blocked")
        self.assertNotEqual(res.returncode, 0)
        payload = json.loads(res.stdout)
        self.assertEqual(payload["error"]["code"], "ERR_TEMPLATE_READONLY")
        self.assertFalse(target.exists())

    def test_search_skips_hidden_dirs(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = pathlib.Path(td)
            (base / "a.md").write_text("# Hello\nUniqueNeedleToken123\n", encoding="utf-8")
            hidden = base / ".hidden"
            hidden.mkdir()
            (hidden / "secret.md").write_text("UniqueNeedleToken123\n", encoding="utf-8")
            res = self._run("note", "search", "UniqueNeedleToken123", "--dir", str(base))
            self.assertEqual(res.returncode, 0)
            payload = json.loads(res.stdout)
            self.assertEqual(payload["data"]["count"], 1)
            self.assertTrue(payload["data"]["results"][0]["path"].endswith("a.md"))

    def test_insert_custom_widget_sanitizes_and_wraps(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            note_path = pathlib.Path(td) / "demo.md"
            note_path.write_text("# Demo\n\n## Section\n", encoding="utf-8")
            res = self._run(
                "note", "insert-widget", str(note_path), "ai-custom-box",
                "--anchor", "## Section",
                "--html", '<div onclick="alert(1)"><script>bad()</script>Hello</div>',
            )
            self.assertEqual(res.returncode, 0, msg=res.stderr)
            payload = json.loads(res.stdout)
            self.assertTrue(payload["ok"])
            self.assertEqual(payload["data"]["source"], "custom")
            text = note_path.read_text(encoding="utf-8")
            self.assertIn("<!-- widget:id=ai-custom-box;ver=1;", text)
            self.assertIn("<!-- /widget -->", text)
            self.assertIn("Hello", text)
            self.assertNotIn("<script", text.lower())
            self.assertNotIn("onclick", text.lower())


@unittest.skipUnless(shutil.which("node"), "node not available")
class TestMarkdownRoundTrip(unittest.TestCase):
    def test_front_matter_title_not_duplicated_as_h1(self) -> None:
        script = r"""
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const ctx = { window: {}, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 } };
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync('app/ui/utils.js', 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync('app/ui/markdown.js', 'utf8'), ctx);
const { parseMarkdownFull, inlineHtmlToMd } = ctx.YYTMarkdown;
const doc = parseMarkdownFull('---\ntitle: "My Title"\n---\n\n# My Title\n\nBody text\n');
assert.strictEqual(doc.meta.title, 'My Title');
assert.ok(!doc.html.includes('<h1>My Title</h1>'), 'leading duplicate H1 should be skipped');
assert.ok(doc.html.includes('<p>Body text</p>'));
assert.strictEqual(inlineHtmlToMd({ nodeType: 3, textContent: 'a\u200Bb' }), 'ab');
const docDiff = parseMarkdownFull('---\ntitle: "Doc"\n---\n\n# Different Section\n');
assert.ok(docDiff.html.includes('<h1>Different Section</h1>'), 'non-matching H1 should remain');
console.log('OK');
"""
        res = subprocess.run(
            ["node", "-e", script],
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(res.returncode, 0, msg=res.stderr)


if __name__ == "__main__":
    unittest.main()
