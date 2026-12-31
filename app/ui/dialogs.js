/**
 * 统一非阻塞提示条（Toast）与暖纸弹窗模块（替代原生 alert / confirm / prompt）
 */
(function () {
  "use strict";

  // Toast
  const toastBar = document.getElementById("toastBar");
  const toastMsg = document.getElementById("toastMsg");
  const toastAction = document.getElementById("toastAction");
  let toastTimer = null;

  function showToast(msg, actionLabel = "", actionFn = null, durationMs = 4200) {
    if (!toastBar || !toastMsg) return;
    toastMsg.textContent = msg;
    if (actionLabel && typeof actionFn === "function" && toastAction) {
      toastAction.textContent = actionLabel;
      toastAction.hidden = false;
      toastAction.onclick = () => {
        toastBar.hidden = true;
        actionFn();
      };
    } else if (toastAction) {
      toastAction.hidden = true;
      toastAction.onclick = null;
    }
    toastBar.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBar.hidden = true;
    }, durationMs);
  }

  // 通用确认 / 输入弹窗
  const dialogModal = document.getElementById("dialogModal");
  const dialogTitleEl = document.getElementById("dialogTitle");
  const dialogMsgEl = document.getElementById("dialogMsg");
  const dialogInputWrap = document.getElementById("dialogInputWrap");
  const dialogInputEl = document.getElementById("dialogInput");
  const btnDialogOk = document.getElementById("btnDialogOk");
  const btnDialogCancel = document.getElementById("btnDialogCancel");
  const btnCloseDialog = document.getElementById("btnCloseDialog");
  let dialogResolver = null;
  let dialogMode = "confirm";

  function settleDialog(val) {
    dialogModal?.classList.remove("open");
    if (dialogResolver) {
      const fn = dialogResolver;
      dialogResolver = null;
      fn(val);
    }
  }

  function uiConfirm(msg, title = "确认操作") {
    if (!dialogModal || !dialogMsgEl) return Promise.resolve(confirm(msg));
    dialogMode = "confirm";
    if (dialogTitleEl) dialogTitleEl.textContent = title;
    dialogMsgEl.textContent = msg;
    if (dialogInputWrap) dialogInputWrap.hidden = true;
    if (btnDialogOk) btnDialogOk.textContent = "确定";
    dialogModal.classList.add("open");
    btnDialogOk?.focus();
    return new Promise((resolve) => {
      dialogResolver = resolve;
    });
  }

  function uiPrompt(msg, defaultVal = "", title = "输入名称") {
    if (!dialogModal || !dialogMsgEl || !dialogInputEl) return Promise.resolve(prompt(msg, defaultVal));
    dialogMode = "prompt";
    if (dialogTitleEl) dialogTitleEl.textContent = title;
    dialogMsgEl.textContent = msg;
    if (dialogInputWrap) dialogInputWrap.hidden = false;
    dialogInputEl.value = defaultVal;
    if (btnDialogOk) btnDialogOk.textContent = "确定";
    dialogModal.classList.add("open");
    setTimeout(() => {
      dialogInputEl.focus();
      dialogInputEl.select();
    }, 20);
    return new Promise((resolve) => {
      dialogResolver = resolve;
    });
  }

  btnDialogOk?.addEventListener("click", () => settleDialog(dialogMode === "prompt" ? dialogInputEl.value : true));
  btnDialogCancel?.addEventListener("click", () => settleDialog(dialogMode === "prompt" ? null : false));
  btnCloseDialog?.addEventListener("click", () => settleDialog(dialogMode === "prompt" ? null : false));
  dialogModal?.addEventListener("click", (e) => {
    if (e.target === dialogModal) settleDialog(dialogMode === "prompt" ? null : false);
  });
  dialogInputEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      settleDialog(dialogInputEl.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      settleDialog(null);
    }
  });

  // 关闭脏页签三选一弹窗
  const closeTabModal = document.getElementById("closeTabModal");
  const closeTabMsg = document.getElementById("closeTabMsg");
  let closeTabResolver = null;

  function askCloseDirtyTab(title) {
    return new Promise((resolve) => {
      closeTabResolver = resolve;
      if (closeTabMsg) closeTabMsg.textContent = `「${title}」还有没保存到电脑的修改，关闭前怎么处理？`;
      closeTabModal?.classList.add("open");
    });
  }

  function settleCloseTab(choice) {
    closeTabModal?.classList.remove("open");
    if (closeTabResolver) {
      const fn = closeTabResolver;
      closeTabResolver = null;
      fn(choice);
    }
  }

  document.getElementById("btnTabSaveClose")?.addEventListener("click", () => settleCloseTab("save"));
  document.getElementById("btnTabKeepDraft")?.addEventListener("click", () => settleCloseTab("draft"));
  document.getElementById("btnTabDiscardClose")?.addEventListener("click", () => settleCloseTab("discard"));
  document.getElementById("btnTabCancelClose")?.addEventListener("click", () => settleCloseTab("cancel"));
  document.getElementById("btnCloseTabX")?.addEventListener("click", () => settleCloseTab("cancel"));
  closeTabModal?.addEventListener("click", (e) => {
    if (e.target === closeTabModal) settleCloseTab("cancel");
  });

  window.YYTDialogs = {
    showToast,
    uiConfirm,
    uiPrompt,
    askCloseDirtyTab
  };
})();
