/* ============================================================
   Разбор словарных блоков прямо во вкладке «Словарь».

   UI-обёртка над HanziEnricher: прогресс, партии, отмена,
   ключ DeepSeek. Сами данные сохраняются в HanziStore.
   ============================================================ */
"use strict";

(function () {
  let root = null;
  let busy = false;
  let abortCtl = null;
  let progress = null;
  let batchSize = 3;
  let limit = 0;
  let overwrite = false;
  let lastError = "";
  let lastRaw = "";
  let lastStatus = "";
  let lastLessonTitle = "";

  function str(v) { return v == null ? "" : String(v).trim(); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function store() { return window.HanziStore; }
  function currentLesson() { return store() ? store().getLesson() : null; }
  function isComplete(w) { return window.HanziEnricher ? window.HanziEnricher.isComplete(w) : false; }

  function notifyBusy() {
    try {
      window.dispatchEvent(new CustomEvent("hanzi:enrich", { detail: { busy: busy } }));
    } catch (e) { /* ignore */ }
  }

  function incompleteWords(lesson) {
    return ((lesson && lesson.words) || []).filter(function (w) { return !isComplete(w); });
  }

  function selectedTargets() {
    const lesson = currentLesson();
    const list = ((lesson && lesson.words) || []).filter(function (w) {
      return overwrite || !isComplete(w);
    });
    return limit ? list.slice(0, limit) : list;
  }

  function ensure() {
    if (root) return;
    root = document.getElementById("dict-enrich");
    if (!root) return;
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
  }

  function onClick(e) {
    if (e.target.closest("[data-dict-run]")) {
      start();
      return;
    }
    if (e.target.closest("[data-dict-cancel]")) {
      if (abortCtl) abortCtl.abort();
      return;
    }
    if (e.target.closest("[data-dict-key]")) {
      openKey();
    }
  }

  function onChange(e) {
    if (e.target.id === "dict-batch") {
      batchSize = Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 3));
      render();
      return;
    }
    if (e.target.id === "dict-limit") {
      limit = parseInt(e.target.value, 10) || 0;
      render();
      return;
    }
    if (e.target.id === "dict-overwrite") {
      overwrite = !!e.target.checked;
      render();
    }
  }

  function openKey() {
    if (window.switchPanel) window.switchPanel("text");
    const box = document.getElementById("api-box");
    if (box) {
      box.open = true;
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const key = document.getElementById("api-key");
    if (key) key.focus();
  }

  function controlsHtml(lesson) {
    const words = (lesson && lesson.words) || [];
    const incomplete = incompleteWords(lesson);
    const complete = words.length - incomplete.length;
    const list = selectedTargets();
    const hasKey = window.HanziApi && window.HanziApi.hasKey();
    const requests = list.length ? Math.ceil(list.length / batchSize) : 0;
    const allDone = words.length > 0 && incomplete.length === 0;

    let html = `<details class="dict-enrich" open>
      <summary>✨ Разбор списка <span class="dict-enrich-count">готово ${complete} из ${words.length}</span></summary>
      <div class="dict-enrich-body">`;

    if (!words.length) {
      html += `<p class="hint">В этом списке пока нет слов. Импортируйте список во вкладке «💾 Данные».</p>`;
    } else {
      html += `<p class="hint">Можно разобрать весь список за один запуск — запросы пойдут партиями по ${batchSize}. Готовые партии сохраняются сразу.</p>`;
      html += `<div class="dict-enrich-grid">
        <div class="field">
          <label for="dict-batch">Слов за запрос</label>
          <select id="dict-batch">
            <option value="1"${batchSize === 1 ? " selected" : ""}>1 — качественнее</option>
            <option value="3"${batchSize === 3 ? " selected" : ""}>3 — баланс</option>
            <option value="5"${batchSize === 5 ? " selected" : ""}>5 — дешевле</option>
          </select>
        </div>
        <div class="field">
          <label for="dict-limit">За этот запуск</label>
          <select id="dict-limit">
            <option value="0"${limit === 0 ? " selected" : ""}>Все неполные (${incomplete.length})</option>
            <option value="10"${limit === 10 ? " selected" : ""}>10 слов</option>
            <option value="20"${limit === 20 ? " selected" : ""}>20 слов</option>
          </select>
        </div>
        <div class="field check-field">
          <label><input type="checkbox" id="dict-overwrite"${overwrite ? " checked" : ""}> Перегенерировать готовые</label>
          <div class="hint">Без галочки — только неполные.</div>
        </div>
      </div>`;

      html += `<div class="dict-enrich-meta">Неполных: <b>${incomplete.length}</b> · к разбору: <b>${list.length}</b> · запросов: ~${requests} · модель: ${esc(window.HanziApi ? window.HanziApi.getModel() : "—")}</div>`;

      if (!hasKey && list.length) {
        html += `<div class="api-warning">Ключ DeepSeek не задан. <button class="btn ghost" data-dict-key type="button">🔑 Ввести ключ</button></div>`;
      }

      html += `<div class="dict-enrich-actions">
        <button class="btn" data-dict-run type="button"${(!hasKey || !list.length) ? " disabled" : ""}>✨ Разобрать ${list.length} ${list.length === 1 ? "слово" : "слов"}</button>
        ${allDone && !overwrite ? `<span class="hint">Все словарные блоки готовы. Включите «Перегенерировать готовые», чтобы обновить.</span>` : ""}
      </div>`;
    }

    if (lastStatus) html += `<div class="import-status ok">${esc(lastStatus)}</div>`;
    if (lastError) {
      html += `<div class="err-card" style="margin-top:10px"><div class="err-title">Ошибка разбора</div><div class="err-msg">${esc(lastError)}</div>${lastRaw ? `<details><summary>Сырой ответ</summary><pre>${esc(lastRaw.slice(0, 3000))}</pre></details>` : ""}</div>`;
    }

    html += `</div></details>`;
    return html;
  }

  function progressHtml(p) {
    const pct = p && p.total ? Math.round(p.done / p.total * 100) : 0;
    return `<div class="dict-enrich dict-enrich-busy">
      <div class="dict-enrich-head">✨ Разбор списка · партия ${p ? p.batchNo : 1} / ${p ? p.batchesTotal : 1}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="hint">${p ? p.done : 0} / ${p ? p.total : 0} слов${p && p.words ? " · " + esc(p.words) : ""}</div>
      <div class="dict-enrich-actions">
        <button class="btn ghost" data-dict-cancel type="button">Отменить</button>
        <span class="hint">Готовые партии уже сохраняются.</span>
      </div>
    </div>`;
  }

  function render() {
    ensure();
    if (!root) return;
    if (busy) {
      root.innerHTML = progressHtml(progress);
      return;
    }
    const lesson = currentLesson();
    if (!lesson) {
      root.innerHTML = "";
      return;
    }
    if (!busy && lastLessonTitle && lastLessonTitle !== lesson.title) {
      lastError = "";
      lastRaw = "";
      lastStatus = "";
    }
    if (!busy) lastLessonTitle = lesson.title;
    root.innerHTML = controlsHtml(lesson);
  }

  function refresh() {
    ensure();
    if (!root) return;
    render();
  }

  async function start() {
    ensure();
    if (busy) return;
    if (window.CardGenerator && window.CardGenerator.isBusy && window.CardGenerator.isBusy()) {
      lastError = "Сначала дождитесь окончания разбора во вкладке «Карточки».";
      lastStatus = "";
      render();
      return;
    }
    const lesson = currentLesson();
    if (!lesson || !lesson.words || !lesson.words.length) {
      lastError = "В списке нет слов.";
      lastStatus = "";
      render();
      return;
    }
    if (!window.HanziApi || !window.HanziApi.hasKey()) {
      lastError = "Нет API-ключа DeepSeek. Нажмите «🔑 Ввести ключ».";
      lastStatus = "";
      render();
      return;
    }
    const list = selectedTargets();
    if (!list.length) {
      lastStatus = "Нет неполных слов. Включите «Перегенерировать готовые», если нужно заново.";
      lastError = "";
      render();
      return;
    }

    busy = true;
    abortCtl = new AbortController();
    lastError = "";
    lastRaw = "";
    lastStatus = "";
    progress = {
      batchNo: 1,
      batchesTotal: Math.ceil(list.length / batchSize),
      done: 0,
      total: list.length,
      words: ""
    };
    notifyBusy();
    render();

    const result = await window.HanziEnricher.generate({
      lesson: lesson,
      lessonIndex: store().getActiveIndex(),
      lessonTitle: lesson.title,
      words: list,
      batchSize: batchSize,
      group: "",
      signal: abortCtl.signal,
      onProgress: function (p) {
        progress = p;
        render();
      }
    }).catch(function (e) {
      return {
        generated: 0,
        done: 0,
        total: list.length,
        aborted: false,
        error: (e && e.message) ? e.message : String(e),
        raw: (e && e.raw) ? e.raw : ""
      };
    });

    busy = false;
    abortCtl = null;
    progress = null;
    lastError = result.error || "";
    lastRaw = result.raw || "";
    if (lastError) {
      lastStatus = `Сохранено частично: ${result.generated} карточек.`;
    } else if (result.aborted) {
      lastStatus = "Остановлено. Уже сгенерированные блоки сохранены.";
    } else {
      lastStatus = `Готово: ${result.generated} карточек, ${result.done}/${result.total} слов.`;
    }
    notifyBusy();
    render();
  }

  window.HanziDictEnrich = {
    init: refresh,
    refresh: refresh,
    start: start,
    isBusy: function () { return busy; },
    stop: function () { if (abortCtl) abortCtl.abort(); }
  };
})();
