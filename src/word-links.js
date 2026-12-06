/* ============================================================
   Внешние ссылки на Arch Chinese.

   Ссылка имеет смысл для слова из 1–2 иероглифов (одиночный
   иероглиф или двусложное слово). Для длинных фраз/конструкций
   ссылка не создаётся.
   ============================================================ */
"use strict";

(function () {
  const ONE_OR_TWO = /^[\u3400-\u9fff]{1,2}$/;
  const BASE = "https://www.archchinese.com/chinese_english_dictionary.html?find=";

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function archUrl(h) {
    const value = String(h || "").trim();
    if (!ONE_OR_TWO.test(value)) return "";
    return BASE + encodeURIComponent(value);
  }

  function archLink(h, label) {
    const url = archUrl(h);
    if (!url) return "";
    const text = label == null ? h : label;
    return `<a class="arch-link" href="${url}" target="_blank" rel="noopener noreferrer" title="Arch Chinese: ${esc(h)}" aria-label="Arch Chinese: ${esc(h)}">${esc(text)}</a>`;
  }

  window.HanziLinks = { archUrl: archUrl, archLink: archLink, esc: esc };
})();
