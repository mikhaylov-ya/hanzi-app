/* ============================================================
   Вкладка «Данные»: импорт списков, экспорт, резервные копии.

   Всё локально: файл читается FileReader'ом, данные кладутся
   в localStorage через HanziStore. Ключ DeepSeek сюда не попадает.
   ============================================================ */
"use strict";

(function () {
  let els = {};
  let pendingCurrent = null;
  let pendingKnown = null;

  function str(v) { return v == null ? "" : String(v).trim(); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function shellHtml() {
    return `
<div class="gen-intro">
  <div class="lesson-line" id="data-lesson-line"></div>
</div>

<div class="data-grid">
  <section class="data-card">
    <h2>📚 Текущий изучаемый список</h2>
    <p class="hint">Заменит слова текущего урока. Можно прислать только иероглифы — пиньинь посчитается, а карточки допишет DeepSeek.</p>
    <div class="field">
      <label for="data-title">Название урока</label>
      <input id="data-title" type="text" maxlength="120" placeholder="Например: Банк и оплата">
    </div>
    <div class="field">
      <label for="data-current-file">Файл .txt / .csv / .md / .json</label>
      <input id="data-current-file" type="file" accept=".txt,.csv,.md,.json,text/plain,application/json">
    </div>
    <div class="field">
      <label for="data-current-text">Или вставь текст</label>
      <textarea id="data-current-text" rows="6" placeholder="今天 — jīntiān — сегодня&#10;医院 — yīyuàn — больница&#10;或者 просто: 今天"></textarea>
    </div>
    <div class="gen-actions" style="margin:8px 0 0">
      <button class="btn" data-import-current type="button">Импортировать в урок</button>
      <button class="btn ghost" data-export-current type="button">Скачать .txt</button>
    </div>
    <div id="data-current-preview"></div>
    <div class="import-status" id="data-current-status"></div>
  </section>

  <section class="data-card">
    <h2>🧠 Известные слова</h2>
    <p class="hint">Словарь, которым ты уже владеешь. На него опирается генератор текстов. Дубли со словами урока не страшны.</p>
    <div class="field">
      <label for="data-known-file">Файл .txt / .csv / .md / .json</label>
      <input id="data-known-file" type="file" accept=".txt,.csv,.md,.json,text/plain,application/json">
    </div>
    <div class="field">
      <label for="data-known-text">Или вставь текст</label>
      <textarea id="data-known-text" rows="6" placeholder="今天 — jīntiān — сегодня&#10;朋友 — péngyou — друг"></textarea>
    </div>
    <div class="radio-row">
      <label><input type="radio" name="data-known-mode" value="merge" checked> Добавить к текущим</label>
      <label><input type="radio" name="data-known-mode" value="replace"> Заменить всё</label>
    </div>
    <div class="gen-actions" style="margin:8px 0 0">
      <button class="btn" data-import-known type="button">Импортировать</button>
      <button class="btn ghost" data-export-known type="button">Скачать .txt</button>
    </div>
    <div id="data-known-preview"></div>
    <div class="import-status" id="data-known-status"></div>
  </section>
</div>

<section class="data-card">
  <h2>💾 Резервная копия и перенос</h2>
  <p class="hint">JSON содержит уроки и известные слова, но не API-ключ. Скачай на одном устройстве, загрузи на другом — и всё на месте.</p>
  <div class="gen-actions" style="margin:8px 0">
    <button class="btn" data-backup-download type="button">⬇️ Скачать JSON</button>
    <button class="btn ghost" data-backup-import type="button">⬆️ Загрузить JSON</button>
    <button class="btn ghost" data-reset type="button">↺ Сбросить к стартовым данным</button>
  </div>
  <input id="data-backup-file" type="file" accept=".json,application/json" style="display:none">
  <div class="import-status" id="data-backup-status"></div>
</section>

<section class="data-card">
  <h2>📄 Форматы</h2>
  <p class="hint">Одна строка — одно слово. Разделители: <code>—</code>, таб, <code>|</code>, <code>;</code>, <code>:</code>, <code>,</code> или пробелы. Markdown-жирность и списки <code>-</code> / <code>1.</code> не мешают.</p>
  <pre class="format-code">今天 — jīntiān — сегодня
医院 | yīyuàn | больница
朋友	péngyou	друг
从…到… — cóng…dào… — от… до…
今天

[{"h":"今天","p":"jīntiān","ru":"сегодня"}]</pre>
  <p class="hint">JSON-бэкап — это тот же формат, что даёт кнопка «Скачать JSON». Для автономной сборки одного HTML: <code>node build-single.mjs</code> → <code>dist/hanzi.html</code>.</p>
</section>`;
  }

  function ensure() {
    if (els.root) return;
    const root = document.getElementById("data");
    if (!root) return;
    root.innerHTML = shellHtml();
    els = {
      root: root,
      line: root.querySelector("#data-lesson-line"),
      title: root.querySelector("#data-title"),
      currentFile: root.querySelector("#data-current-file"),
      currentText: root.querySelector("#data-current-text"),
      currentPreview: root.querySelector("#data-current-preview"),
      currentStatus: root.querySelector("#data-current-status"),
      knownFile: root.querySelector("#data-known-file"),
      knownText: root.querySelector("#data-known-text"),
      knownPreview: root.querySelector("#data-known-preview"),
      knownStatus: root.querySelector("#data-known-status"),
      backupFile: root.querySelector("#data-backup-file"),
      backupStatus: root.querySelector("#data-backup-status")
    };

    els.currentFile.addEventListener("change", function () {
      readFile(els.currentFile.files[0], function (text) {
        els.currentText.value = text;
        pendingCurrent = window.HanziParsers.parseWords(text);
        showPreview(els.currentPreview, pendingCurrent);
      }, els.currentStatus);
    });
    els.knownFile.addEventListener("change", function () {
      readFile(els.knownFile.files[0], function (text) {
        els.knownText.value = text;
        pendingKnown = window.HanziParsers.parseWords(text);
        showPreview(els.knownPreview, pendingKnown);
      }, els.knownStatus);
    });
    els.backupFile.addEventListener("change", function () {
      const f = els.backupFile.files[0];
      if (f) importBackup(f);
    });

    root.addEventListener("click", function (e) {
      if (e.target.closest("[data-import-current]")) importCurrent();
      else if (e.target.closest("[data-export-current]")) exportCurrent();
      else if (e.target.closest("[data-import-known]")) importKnown();
      else if (e.target.closest("[data-export-known]")) exportKnown();
      else if (e.target.closest("[data-backup-download]")) downloadBackup();
      else if (e.target.closest("[data-backup-import]")) els.backupFile.click();
      else if (e.target.closest("[data-reset]")) reset();
    });
  }

  function setStatus(el, text, ok) {
    if (!el) return;
    el.className = "import-status " + (ok ? "ok" : "err");
    el.textContent = text;
  }

  function readFile(file, onText, statusEl) {
    if (!file) return;
    if (statusEl) setStatus(statusEl, "Читаю файл…", true);
    if (file.text) {
      file.text().then(onText).catch(function (e) {
        if (statusEl) setStatus(statusEl, "Не удалось прочитать файл: " + e.message, false);
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = function () { onText(String(reader.result || "")); };
    reader.onerror = function () { if (statusEl) setStatus(statusEl, "Не удалось прочитать файл.", false); };
    reader.readAsText(file);
  }

  function showPreview(container, result) {
    if (!container) return;
    if (!result) { container.innerHTML = ""; return; }
    const words = result.words || [];
    const errors = result.errors || [];
    let html = `<div class="preview"><div class="preview-head">Распознано: ${words.length} · дублей: ${result.duplicates || 0} · ошибок: ${errors.length}</div>`;
    if (words.length) {
      html += `<ul>` + words.slice(0, 8).map(function (w) {
        return `<li><span class="zh">${esc(w.h)}</span> <span class="py">${esc(w.p)}</span>${w.ru ? " — " + esc(w.ru) : ""}</li>`;
      }).join("") + `</ul>`;
    }
    if (errors.length) {
      html += `<ul>` + errors.slice(0, 6).map(function (x) {
        return `<li class="err">${esc(x)}</li>`;
      }).join("") + `</ul>`;
    }
    html += `</div>`;
    container.innerHTML = html;
  }

  function importCurrent() {
    const text = str(els.currentText.value);
    const result = text ? window.HanziParsers.parseWords(text) : pendingCurrent;
    if (!result || !result.words.length) {
      setStatus(els.currentStatus, "Не нашёл слов. Проверь формат: одна строка — одно слово.", false);
      showPreview(els.currentPreview, result);
      return;
    }
    const title = str(els.title.value) || "Мой урок";
    window.HanziStore.replaceActiveLesson(title, result.words);
    showPreview(els.currentPreview, result);
    setStatus(els.currentStatus, `Импортировано ${result.words.length} слов${result.duplicates ? ", склеено дублей: " + result.duplicates : ""}${result.errors.length ? ", ошибок: " + result.errors.length : ""}.`, true);
  }

  function importKnown() {
    const text = str(els.knownText.value);
    const result = text ? window.HanziParsers.parseWords(text) : pendingKnown;
    if (!result || !result.words.length) {
      setStatus(els.knownStatus, "Не нашёл слов. Проверь формат: одна строка — одно слово.", false);
      showPreview(els.knownPreview, result);
      return;
    }
    const modeEl = document.querySelector('input[name="data-known-mode"]:checked');
    const mode = modeEl ? modeEl.value : "merge";
    if (mode === "replace") window.HanziStore.setKnown(result.words);
    else window.HanziStore.mergeKnown(result.words);
    showPreview(els.knownPreview, result);
    setStatus(els.knownStatus, `${mode === "replace" ? "Заменено" : "Добавлено/обновлено"}: ${result.words.length} слов. Всего известных: ${window.HanziStore.getKnown().length}.`, true);
  }

  function download(name, text, mime) {
    const blob = new Blob([text], { type: (mime || "text/plain") + ";charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function safeName(name) {
    return String(name || "hanzi").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80);
  }

  function exportCurrent() {
    const lesson = window.HanziStore.getLesson();
    download(safeName(lesson.title) + ".txt", window.HanziParsers.toText(lesson.words), "text/plain");
  }

  function exportKnown() {
    download("known-words.txt", window.HanziParsers.toText(window.HanziStore.getKnown()), "text/plain");
  }

  function downloadBackup() {
    const data = window.HanziStore.exportBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    download("hanzi-backup-" + stamp + ".json", JSON.stringify(data, null, 2), "application/json");
    setStatus(els.backupStatus, "Резервная копия скачана.", true);
  }

  function importBackup(file) {
    readFile(file, function (text) {
      try {
        const raw = window.HanziParsers.parseBackup(text);
        if (Array.isArray(raw)) {
          window.HanziStore.replaceActiveLesson("Импорт", raw);
        } else {
          window.HanziStore.importBackup(raw);
        }
        setStatus(els.backupStatus, "Резервная копия загружена.", true);
        refresh();
      } catch (e) {
        setStatus(els.backupStatus, "Не удалось загрузить: " + e.message, false);
      }
    }, els.backupStatus);
  }

  function reset() {
    if (!window.confirm("Вернуть стартовые урок и известные слова? Текущие данные в браузере будут заменены.")) return;
    window.HanziStore.resetToSeed();
    setStatus(els.backupStatus, "Данные сброшены к стартовым.", true);
  }

  function refresh() {
    ensure();
    if (!els.root || !window.HanziStore) return;
    const lesson = window.HanziStore.getLesson();
    const stats = window.HanziStore.stats();
    els.line.innerHTML = `Урок: <b>${esc(lesson.title)}</b> · слов: ${stats.words} · известных: ${stats.known} · заполнено карточек: ${stats.complete}`;
    if (document.activeElement !== els.title) els.title.value = lesson.title || "";
  }

  window.DataPanel = { init: refresh, refresh: refresh };
})();
