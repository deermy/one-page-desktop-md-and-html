/**
 * Unified NoteHost Bridge Adapter (window.NoteHost)
 *
 * Phase 1: Python/PyWebView -> window.pywebview.api.<method>()
 * Phase 2: Rust/Tauri v2    -> window.__TAURI__.core.invoke('<method>', args)
 *
 * Keeps app/ui/ decoupled from the host runtime.
 */
(function () {
  "use strict";

  function detectBackend() {
    if (window.pywebview && window.pywebview.api) return "python";
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
      return "rust";
    }
    return "browser";
  }

  function waitForHostReady(timeoutMs = 3000) {
    if (detectBackend() !== "browser") return Promise.resolve(detectBackend());
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve(detectBackend());
      };
      window.addEventListener("pywebviewready", done, { once: true });
      setTimeout(done, timeoutMs);
    });
  }

  async function callHost(method, arg) {
    const backend = await waitForHostReady(2000);
    if (backend === "python") {
      const fn = window.pywebview.api[method];
      if (typeof fn !== "function") {
        return { ok: false, data: null, error: { code: "ERR_UNSUPPORTED", message: `宿主不支持接口：${method}` } };
      }
      return arg === undefined ? fn() : fn(arg);
    }
    if (backend === "rust") {
      try {
        const data = await window.__TAURI__.core.invoke(method, arg === undefined ? {} : { req: arg });
        return { ok: true, data, error: null };
      } catch (err) {
        return {
          ok: false,
          data: null,
          error: typeof err === "object" && err && err.code ? err : { code: "ERR_IO", message: String(err) }
        };
      }
    }
    return {
      ok: false,
      data: null,
      error: { code: "ERR_NO_HOST", message: "当前为纯浏览器模式，请通过 启动笔记软件.bat 运行桌面版。" }
    };
  }

  const METHODS = [
    "get_app_info",
    "get_config",
    "save_config",
    "list_templates",
    "read_template",
    "new_note_from_template",
    "import_template",
    "save_as_template",
    "rename_template",
    "delete_template",
    "open_templates_dir",
    "open_note_dir",
    "open_note_dialog",
    "open_note_path",
    "save_note",
    "save_markdown",
    "export_markdown",
    "list_recent",
    "save_draft",
    "load_latest_draft",
    "clear_draft",
    "save_session",
    "load_session",
    "list_snapshots",
    "save_snapshot",
    "restore_snapshot",
    "delete_snapshot",
    "list_widgets",
    "import_widget",
    "save_widget_from_snippet",
    "set_widget_pinned",
    "delete_widget",
    "restore_widget",
    "open_widgets_dir",
    "rebuild_widget_index"
  ];

  const host = {
    ready: waitForHostReady,
    getBackend: detectBackend
  };

  for (const m of METHODS) {
    host[m] = (arg) => callHost(m, arg);
  }

  window.NoteHost = host;
})();
