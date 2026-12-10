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
  let lastImportTitle = "";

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
    <p class="hint">Список слов с переводом или без. Пиньинь посчитается сам, а словарные блоки можно разобрать в «Словаре».</p>
    <div class="field">
      <label for="data-title">Название списка</label>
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
    <div class="radio-row">
      <label><input type="radio" name="data-current-mode" value="add" checked> Добавить как новый список</label>
      <label><input type="radio" name="data-current-mode" value="replace"> Заменить текущий список</label>
    </div>
    <label class="check-row" for="data-archive-prev">
      <input type="checkbox" id="data-archive-prev" checked>
      <span>Прошлый список выучен — добавить его слова в известные</span>
    </label>
    <div class="hint" id="data-archive-hint">Если снять галочку, прошлый список останется в статусе «Изучается».</div>
    <div class="gen-actions" style="margin:8px 0 0">
      <button class="btn" data-import-current type="button">Импортировать в список</button>
      <button class="btn ghost" data-export-current type="button">Скачать .txt</button>
    </div>
    <div id="data-current-preview"></div>
    <div id="data-current-next"></div>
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
  <p class="hint">JSON v2 хранит списки, словарные блоки, статусы, даты и известные слова, но не ключ API. Данные живут только в этом браузере (localStorage), не на GitHub; для второго устройства скачай JSON и загрузи там.</p>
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
      currentNext: root.querySelector("#data-current-next"),
      currentStatus: root.querySelector("#data-current-status"),
      importCurrentBtn: root.querySelector("[data-import-current]"),
      archive: root.querySelector("#data-archive-prev"),
      archiveHint: root.querySelector("#data-archive-hint"),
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
      else if (e.target.closest("[data-research-current]")) startResearch();
      else if (e.target.closest("[data-import-known]")) importKnown();
      else if (e.target.closest("[data-export-known]")) exportKnown();
      else if (e.target.closest("[data-backup-download]")) downloadBackup();
      else if (e.target.closest("[data-backup-import]")) els.backupFile.click();
      else if (e.target.closest("[data-reset]")) reset();
    });
    root.addEventListener("change", function (e) {
      if (e.target.name === "data-current-mode") updateArchiveHint();
    });
  }

  function currentMode() {
    const el = document.querySelector('input[name="data-current-mode"]:checked');
    return el ? el.value : "add";
  }

  function updateArchiveHint() {
    if (!els.archiveHint) return;
    if (currentMode() === "replace") {
      els.archiveHint.textContent = "Если снять галочку, слова заменяемого списка не попадут в известные.";
    } else {
      els.archiveHint.textContent = "Если снять галочку, прошлый список останется в статусе «Изучается».";
    }
    if (els.archive) els.archive.disabled = !currentWordCount();
  }

  function currentWordCount() {
    if (!window.HanziStore) return 0;
    const l = window.HanziStore.getLesson();
    return l && l.words ? l.words.length : 0;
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

  function uniqueTitle(base) {
    const used = new Set(window.HanziStore.getLessons().map(function (l) { return l.title; }));
    let title = base;
    let n = 2;
    while (used.has(title)) title = base + " (" + (n++) + ")";
    return title;
  }

  function isComplete(w) {
    return window.HanziEnricher ? window.HanziEnricher.isComplete(w) : false;
  }

  function incompleteCount(lesson) {
    return ((lesson && lesson.words) || []).filter(function (w) { return !isComplete(w); }).length;
  }

  function renderNext() {
    if (!els.currentNext) return;
    const lesson = window.HanziStore ? window.HanziStore.getLesson() : null;
    if (!lesson || !lastImportTitle || lesson.title !== lastImportTitle) {
      els.currentNext.innerHTML = "";
      return;
    }
    const missing = incompleteCount(lesson);
    if (!missing) {
      els.currentNext.innerHTML = `<div class="import-next ok">✅ Словарные блоки для этого списка готовы.</div>`;
      return;
    }
    els.currentNext.innerHTML = `<div class="import-next">
      <span>Не хватает словарных блоков: <b>${missing}</b>.</span>
      <button class="btn ghost btn-sm" data-research-current type="button">✨ Разобрать в «Словаре»</button>
    </div>`;
  }

  function startResearch() {
    if (window.switchPanel) window.switchPanel("dict");
    if (window.HanziDictEnrich) window.HanziDictEnrich.start();
  }

  function importCurrent() {
    const dictBusy = !!(window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy());
    const cardsBusy = !!(window.CardGenerator && window.CardGenerator.isBusy && window.CardGenerator.isBusy());
    if (dictBusy || cardsBusy) {
      setStatus(els.currentStatus, "Сначала дождитесь окончания разбора списка.", false);
      return;
    }
    const text = str(els.currentText.value);
    const result = text ? window.HanziParsers.parseWords(text) : pendingCurrent;
    if (!result || !result.words.length) {
      setStatus(els.currentStatus, "Не нашёл слов. Проверь формат: одна строка — одно слово.", false);
      showPreview(els.currentPreview, result);
      return;
    }

    const mode = currentMode();
    const base = str(els.title.value);
    const prev = window.HanziStore.getLesson();
    const prevWords = (prev && prev.words) || [];
    const shouldArchive = !!(els.archive && els.archive.checked);

    if (mode === "replace" && !shouldArchive && prevWords.length && prev.status !== "learned") {
      if (!window.confirm(`Заменить список «${prev.title}»? Его слова (${prevWords.length}) не попадут в известные.`)) return;
    }

    let archived = null;
    if (shouldArchive && prevWords.length && prev.status !== "learned") {
      archived = window.HanziStore.markLessonLearned(window.HanziStore.getActiveIndex());
    }

    let lesson;
    if (mode === "replace") {
      lesson = window.HanziStore.replaceActiveLesson(base || "Мой урок", result.words);
    } else {
      const fallback = "Список " + (window.HanziStore.getLessons().length + 1);
      lesson = window.HanziStore.addLesson(uniqueTitle(base || fallback), result.words);
    }

    lastImportTitle = lesson.title;
    showPreview(els.currentPreview, result);

    let msg = `${mode === "replace" ? "Заменён" : "Добавлен"} список «${lesson.title}»: ${result.words.length} слов`;
    if (result.duplicates) msg += `, склеено дублей: ${result.duplicates}`;
    if (result.errors.length) msg += `, ошибок: ${result.errors.length}`;
    if (archived) msg += `. Прошлый список: +${archived.added} в известные (всего ${archived.total})`;
    msg += ".";
    setStatus(els.currentStatus, msg, true);
    refresh();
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
        lastImportTitle = "";
        setStatus(els.backupStatus, "Резервная копия загружена.", true);
        refresh();
      } catch (e) {
        setStatus(els.backupStatus, "Не удалось загрузить: " + e.message, false);
      }
    }, els.backupStatus);
  }

  function reset() {
    if (!window.confirm("Вернуть стартовые списки и известные слова? Текущие данные в браузере будут заменены.")) return;
    lastImportTitle = "";
    window.HanziStore.resetToSeed();
    setStatus(els.backupStatus, "Данные сброшены к стартовым.", true);
  }

  function refresh() {
    ensure();
    if (!els.root || !window.HanziStore) return;
    const lesson = window.HanziStore.getLesson();
    const stats = window.HanziStore.stats();
    els.line.innerHTML = `Списков: <b>${stats.lessons}</b> · выучено: ${stats.learned} · известно: ${stats.known} · сейчас: «${esc(lesson.title)}» (${stats.words} слов)`;
    if (document.activeElement !== els.title) els.title.value = lesson.title || "";
    if (els.archive) els.archive.disabled = !currentWordCount();
    if (els.importCurrentBtn) {
      const busy = !!((window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy()) ||
        (window.CardGenerator && window.CardGenerator.isBusy && window.CardGenerator.isBusy()));
      els.importCurrentBtn.disabled = busy;
    }
    updateArchiveHint();
    renderNext();
  }

  window.DataPanel = { init: refresh, refresh: refresh };
})();
