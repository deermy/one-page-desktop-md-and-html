/**
 * 悬浮小组件面板与管理弹窗模块（window.YYTWidgetsPanel）
 * 依赖：window.YYTUtils, window.YYTDialogs, window.YYTMarkdown
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;
  const { showToast } = window.YYTDialogs;
  const { buildWidgetInstanceHtml } = window.YYTMarkdown;

  function initWidgetsPanel(opts) {
    const { insertHtmlAtCursor, scheduleSave } = opts;
    const widgetFab = document.getElementById("widgetFab");
    const widgetDock = document.getElementById("widgetDock");
    const widgetDockList = document.getElementById("widgetDockList");
    const widgetModal = document.getElementById("widgetModal");
    const widgetModalList = document.getElementById("widgetModalList");
    const widgetTrashHead = document.getElementById("widgetTrashHead");
    const widgetTrashList = document.getElementById("widgetTrashList");

    function insertWidgetInstance(w) {
      const inst = "w" + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
      const blockHtml = buildWidgetInstanceHtml(w.id, w.ver || 1, inst, w.html) + "<p><br></p>";
      insertHtmlAtCursor(blockHtml);
      if (widgetDock) widgetDock.hidden = true;
      scheduleSave();
      showToast(`已插入小组件「${w.name}」（自包含，删组件不影响本片段）`);
    }

    async function refreshWidgetLists() {
      if (!window.NoteHost || window.NoteHost.getBackend() === "browser") return;
      const res = await window.NoteHost.list_widgets();
      if (!res.ok) return;
      const active = res.data?.active || [];
      const trash = res.data?.trash || [];
      const pinned = active.filter((w) => w.pinned);

      if (widgetDockList) {
        widgetDockList.innerHTML = "";
        if (!pinned.length) {
          widgetDockList.innerHTML = '<div class="toc-empty" style="padding:10px;">暂无置顶小组件，点右上「管理」导入或置顶。</div>';
        } else {
          pinned.forEach((w) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "widget-dock-item";
            btn.innerHTML = `<span class="widget-dock-item-name">${escapeHtml(w.name)}</span><span class="widget-dock-item-meta">${escapeHtml(w.category)} · v${w.ver}</span>`;
            btn.addEventListener("click", () => insertWidgetInstance(w));
            widgetDockList.appendChild(btn);
          });
        }
      }

      if (widgetModalList) {
        widgetModalList.innerHTML = "";
        if (!active.length) {
          widgetModalList.innerHTML = '<li class="toc-empty" style="padding:12px;">小组件库为空，点击「导入小组件」添加。</li>';
        } else {
          active.forEach((w) => {
            const li = document.createElement("li");
            li.className = "tpl-item";
            li.innerHTML =
              `<div class="tpl-item-info">` +
                `<div class="tpl-item-name">${escapeHtml(w.name)}${w.pinned ? '<span class="tpl-badge">悬浮</span>' : ''}<span class="tpl-badge">v${w.ver}</span></div>` +
                `<div class="tpl-item-meta">${escapeHtml(w.id)} · ${escapeHtml(w.category)}${w.refCount ? ` · 引用 ${w.refCount} 篇` : ""}</div>` +
              `</div>` +
              `<div class="tpl-item-ops">` +
                `<button class="btn" data-wm="insert">插入</button>` +
                `<button class="btn" data-wm="pin">${w.pinned ? "隐藏" : "置顶"}</button>` +
                `<button class="btn danger-text" data-wm="del" title="仅移除组件定义，绝不删除笔记里已插入的片段">移除</button>` +
              `</div>`;
            li.querySelector('[data-wm="insert"]').addEventListener("click", () => {
              widgetModal?.classList.remove("open");
              insertWidgetInstance(w);
            });
            li.querySelector('[data-wm="pin"]').addEventListener("click", async () => {
              await window.NoteHost.set_widget_pinned({ id: w.id, pinned: !w.pinned });
              refreshWidgetLists();
            });
            li.querySelector('[data-wm="del"]').addEventListener("click", async () => {
              const r = await window.NoteHost.delete_widget({ id: w.id });
              if (!r.ok) { showToast(r.error?.message || "移除失败"); return; }
              showToast(`已移除组件「${w.name}」（笔记内已插入的片段完好保留）`, "撤销", async () => {
                await window.NoteHost.restore_widget({ id: w.id });
                refreshWidgetLists();
              }, 6000);
              refreshWidgetLists();
            });
            widgetModalList.appendChild(li);
          });
        }
      }

      if (widgetTrashHead && widgetTrashList) {
        widgetTrashHead.hidden = !trash.length;
        widgetTrashList.hidden = !trash.length;
        widgetTrashList.innerHTML = "";
        trash.forEach((w) => {
          const li = document.createElement("li");
          li.className = "tpl-item";
          li.innerHTML =
            `<div class="tpl-item-info"><div class="tpl-item-name">${escapeHtml(w.name)}</div><div class="tpl-item-meta">${escapeHtml(w.id)} · 已移入回收站</div></div>` +
            `<div class="tpl-item-ops"><button class="btn" data-wt="restore">还原</button></div>`;
          li.querySelector('[data-wt="restore"]').addEventListener("click", async () => {
            await window.NoteHost.restore_widget({ id: w.id });
            showToast(`已还原小组件「${w.name}」`);
            refreshWidgetLists();
          });
          widgetTrashList.appendChild(li);
        });
      }
    }

    async function openWidgetModal() {
      await refreshWidgetLists();
      widgetModal?.classList.add("open");
    }

    widgetFab?.addEventListener("click", async () => {
      if (!widgetDock) return;
      const willOpen = widgetDock.hidden;
      if (willOpen) await refreshWidgetLists();
      widgetDock.hidden = !willOpen;
    });
    document.getElementById("btnCloseWidgetDock")?.addEventListener("click", () => { if (widgetDock) widgetDock.hidden = true; });
    document.getElementById("btnManageWidgets")?.addEventListener("click", () => {
      if (widgetDock) widgetDock.hidden = true;
      openWidgetModal();
    });
    document.getElementById("btnCloseWidgetModal")?.addEventListener("click", () => widgetModal?.classList.remove("open"));
    widgetModal?.addEventListener("click", (e) => { if (e.target === widgetModal) widgetModal.classList.remove("open"); });
    document.getElementById("btnImportWidget")?.addEventListener("click", async () => {
      const res = await window.NoteHost.import_widget();
      if (!res.ok) {
        if (res.error?.code === "ERR_CANCELLED") return;
        showToast(res.error?.message || "导入失败");
        return;
      }
      showToast(`已导入小组件「${res.data.widget.name}」`);
      refreshWidgetLists();
    });
    document.getElementById("btnOpenWidgetsDir")?.addEventListener("click", () => window.NoteHost.open_widgets_dir());
    document.getElementById("btnRebuildWidgetIdx")?.addEventListener("click", async () => {
      await window.NoteHost.rebuild_widget_index();
      showToast("已刷新组件引用统计");
      refreshWidgetLists();
    });

    // 点击面板与入口按钮外部、或按 Esc 时自动收起悬浮小组件面板
    document.addEventListener("click", (e) => {
      if (!widgetDock || widgetDock.hidden) return;
      if (widgetDock.contains(e.target) || (widgetFab && widgetFab.contains(e.target))) return;
      widgetDock.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (widgetDock && !widgetDock.hidden) widgetDock.hidden = true;
        widgetModal?.classList.remove("open");
      }
    });

    return { insertWidgetInstance, refreshWidgetLists, openWidgetModal };
  }

  window.YYTWidgetsPanel = { initWidgetsPanel };
})();
