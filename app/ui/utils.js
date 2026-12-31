/**
 * 通用纯函数工具模块（无 DOM 强依赖，供各前端模块复用）
 */
(function () {
  "use strict";

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function stripTags(s) {
    return (s || "").replace(/<[^>]+>/g, "").trim();
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16) + "_" + str.length;
  }

  function isDangerousUrl(rawVal) {
    const tmp = document.createElement("textarea");
    tmp.innerHTML = String(rawVal || "");
    const compact = tmp.value.replace(/[\s\x00-\x1f]+/g, "").toLowerCase();
    return (
      compact.startsWith("javascript:") ||
      compact.startsWith("vbscript:") ||
      compact.startsWith("data:text/html") ||
      compact.startsWith("data:image/svg+xml")
    );
  }

  function sanitizeHtml(rawHtml) {
    const tpl = document.createElement("template");
    tpl.innerHTML = rawHtml;
    const blocked = tpl.content.querySelectorAll("script, iframe, object, embed, link, meta, base, form, style, noscript, frame, frameset");
    blocked.forEach((el) => el.remove());
    tpl.content.querySelectorAll("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value || "";
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (name === "srcset") {
          const safe = val.split(",").map((s) => s.trim()).filter((s) => s && !isDangerousUrl(s.split(/\s+/)[0]));
          if (safe.length) el.setAttribute(attr.name, safe.join(", "));
          else el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "src" || name === "xlink:href" || name === "action" || name === "formaction" || name === "data" || name === "poster") &&
          isDangerousUrl(val)
        ) {
          el.removeAttribute(attr.name);
        } else if (name === "style") {
          const low = val.replace(/[\s\x00-\x1f]+/g, "").toLowerCase();
          if (low.includes("expression(") || low.includes("javascript:") || (low.includes("url(") && low.includes("data:text/html"))) {
            el.removeAttribute(attr.name);
          }
        }
      }
    });
    return tpl.innerHTML;
  }

  function nowTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function ensureLazyImages(root) {
    root.querySelectorAll("img").forEach((img) => {
      img.setAttribute("loading", "lazy");
      img.setAttribute("decoding", "async");
    });
  }

  function dataUrlToBlob(dataUrl) {
    const [meta, b64] = dataUrl.split(",");
    const mime = (meta.match(/data:([^;]+)/) || [])[1] || "image/png";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
    return { blob: new Blob([bytes], { type: mime }), ext };
  }

  function compressDataUrl(dataUrl, maxWidth = 1600, quality = 0.82) {
    return new Promise((resolve) => {
      if (!dataUrl || !dataUrl.startsWith("data:image/")) return resolve(dataUrl);
      if (dataUrl.startsWith("data:image/svg")) return resolve(dataUrl);
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (w <= maxWidth && dataUrl.length < 350000) return resolve(dataUrl);
        if (w > maxWidth) {
          h = Math.round(h * (maxWidth / w));
          w = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL("image/jpeg", quality);
        resolve(out.length < dataUrl.length ? out : dataUrl);
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function hashedImageFilename(dataUrl, fallbackIdx = 1) {
    const mime = (String(dataUrl).split(",")[0].match(/data:([^;]+)/) || [])[1] || "image/png";
    const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "png";
    const h = hashString(String(dataUrl)).split("_")[0];
    return `img_${h || String(fallbackIdx).padStart(2, "0")}.${ext}`;
  }

  window.YYTUtils = {
    escapeHtml,
    stripTags,
    hashString,
    sanitizeHtml,
    nowTimeStr,
    ensureLazyImages,
    dataUrlToBlob,
    compressDataUrl,
    hashedImageFilename
  };
})();
