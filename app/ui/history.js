/**
 * 轻量级块级撤销/重做栈（window.YYTHistory）
 * 弥补直接 DOM 操作（插入/删除小组件、斜杠插入、源码切回等）打断浏览器原生 Undo 栈的问题。
 */
(function () {
  "use strict";

  const MAX_STACK = 40;

  function createHistory(maxSteps = 10) {
    const limit = Math.max(1, Number(maxSteps) || 10);
    let undoStack = [];
    let redoStack = [];

    function push(snapshot) {
      if (typeof snapshot !== "string") return;
      if (undoStack.length && undoStack[undoStack.length - 1] === snapshot) return;
      undoStack.push(snapshot);
      if (undoStack.length > limit) undoStack.shift();
      redoStack = [];
    }

    function undo(current) {
      if (!undoStack.length) return null;
      const prev = undoStack.pop();
      if (typeof current === "string") redoStack.push(current);
      return prev;
    }

    function redo(current) {
      if (!redoStack.length) return null;
      const next = redoStack.pop();
      if (typeof current === "string") undoStack.push(current);
      return next;
    }

    function clear() {
      undoStack = [];
      redoStack = [];
    }

    function counts() {
      return { undo: undoStack.length, redo: redoStack.length };
    }

    return { push, undo, redo, clear, counts };
  }

  window.YYTHistory = { createHistory };
})();
