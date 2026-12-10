/* ============================================================
   Вкладка «Карточки»: пакетный разбор и экспорт в Anki.

   Сам разбор и промпт живут в src/enricher.js, чтобы «Словарь»
   и «Карточки» использовали один и тот же код.
   ============================================================ */
"use strict";

(function () {
  let els = {};
  let lesson = null;
  let busy = false;
  let abortCtl = null;
  let lastError = "";
  let lastRaw = "";
  let lastStatus = "";

  function str(v) { return v == null ? "" : String(v).trim(); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function shellHtml() {
    return `
<div class="gen-intro">
  <div class="lesson-line" id="cards-lesson-line"></div>
  <p class="hint" style="margin-top:6px">Основной разбор списка — во вкладке «📖 Словарь». Здесь — пакетный режим, скачивание и экспорт в Anki.</p>
</div>

<div class="gen-grid">
  <div class="field">
    <label for="card-batch">Слов за один запрос</label>
    <select id="card-batch">
      <option value="1">1 — качественнее</option>
      <option value="3" selected>3 — баланс</option>
      <option value="5">5 — дешевле</option>
    </select>
  </div>
  <div class="field">
    <label for="card-group">Группа для новых карточек</label>
    <input id="card-group" type="text" maxlength="80" placeholder="Например: Банк, еда, поездка">
  </div>
  <div class="field check-field">
    <label><input type="checkbox" id="card-overwrite"> Перезаписывать готовые</label>
    <div class="hint">Без галочки генерируются только неполные карточки.</div>
  </div>
</div>

<div class="gen-actions">
  <button class="btn" id="card-generate" type="button">✨ Сгенерировать карточки</button>
  <button class="btn ghost" id="card-cancel" type="button" hidden>Отменить</button>
  <span class="gen-status" id="card-status"></span>
</div>

<div id="card-result"></div>`;
  }

  function ensure() {
    if (els.root) return;
    const root = document.getElementById("cards");
    if (!root) return;
    root.innerHTML = shellHtml();
    els = {
      root: root,
      line: root.querySelector("#cards-lesson-line"),
      batch: root.querySelector("#card-batch"),
      group: root.querySelector("#card-group"),
      overwrite: root.querySelector("#card-overwrite"),
      generate: root.querySelector("#card-generate"),
      cancel: root.querySelector("#card-cancel"),
      status: root.querySelector("#card-status"),
      result: root.querySelector("#card-result")
    };
    els.generate.addEventListener("click", start);
    els.cancel.addEventListener("click", stop);
    els.batch.addEventListener("change", refresh);
    els.overwrite.addEventListener("change", refresh);
    els.result.addEventListener("click", onResultClick);
  }

  function stop() {
    if (abortCtl) abortCtl.abort();
  }

  function lessonLine() {
    const known = window.HanziStore ? window.HanziStore.getKnown().length : 0;
    const words = lesson ? lesson.words : [];
    const complete = words.filter(isComplete).length;
    els.line.innerHTML = `Список: <b>${esc(lesson ? lesson.title : "")}</b> · слов: ${words.length} · готово: ${complete} · известных: ${known}`;
  }

  function refresh() {
    ensure();
    if (!els.root || !window.HanziStore) return;
    lesson = window.HanziStore.getLesson();
    lessonLine();
    if (busy) return;
    render();
  }

  function currentBatch() {
    const n = parseInt(els.batch.value, 10) || 3;
    return Math.max(1, Math.min(5, n));
  }

  function isComplete(w) {
    return window.HanziEnricher ? window.HanziEnricher.isComplete(w) : false;
  }

  function targets() {
    if (!lesson) return [];
    const overwrite = els.overwrite.checked;
    return lesson.words.filter(function (w) { return overwrite || !isComplete(w); });
  }

  function render() {
    if (!els.result) return;
    if (!lesson || !lesson.words.length) {
      els.result.innerHTML = `<div class="gen-empty"><div class="big">✨</div><div>В списке пока нет слов</div><p class="hint">Импортируйте список во вкладке «💾 Данные» — и можно генерировать карточки.</p></div>`;
      return;
    }
    const list = targets();
    const hasKey = window.HanziApi && window.HanziApi.hasKey();
    const batch = currentBatch();
    const requests = Math.ceil(list.length / batch);
    const total = lesson.words.length;
    const incomplete = lesson.words.filter(function (w) { return !isComplete(w); }).length;

    let html = `<div class="card-summary">
      <div><span class="big-num">${total}</span> слов в списке · <span class="big-num">${total - incomplete}</span> готово · к генерации: <b>${list.length}</b></div>
      <div class="row">
        <span>Запросов: ~${requests}</span>
        <span>Модель: ${esc(window.HanziApi ? window.HanziApi.getModel() : "—")}</span>
        <span>Ключ: ${hasKey ? "есть" : "нет"}</span>
      </div>
      ${!hasKey ? `<div class="api-warning">Ключ DeepSeek не задан. <button class="btn ghost" data-open-api type="button">Ввести ключ</button></div>` : ""}
      ${lastStatus ? `<div class="import-status ok">${esc(lastStatus)}</div>` : ""}
      ${lastError ? `<div class="err-card" style="margin-top:10px"><div class="err-title">Ошибка генерации</div><div class="err-msg">${esc(lastError)}</div>${lastRaw ? `<details><summary>Сырой ответ</summary><pre>${esc(lastRaw.slice(0, 3000))}</pre></details>` : ""}</div>` : ""}
    </div>`;

    if (!list.length) {
      html += `<div class="import-status ok" style="margin-top:10px">Все карточки выглядят полными. Можно включить «Перезаписывать готовые» и сгенерировать заново.</div>`;
    }

    html += `<div class="card-status-list">`;
    lesson.words.forEach(function (w) {
      html += wordHtml(w);
    });
    html += `</div>`;

    html += `<div class="gen-actions" style="margin-top:14px">
      <button class="btn ghost" data-card-download type="button">⬇️ Скачать список .json</button>
      <button class="btn ghost" data-card-anki type="button">📤 Экспорт в Anki</button>
    </div>`;

    els.result.innerHTML = html;
  }

  function wordHtml(w) {
    const ex = (w.ankiExs && w.ankiExs.length) ? w.ankiExs : (w.ex || []);
    const conf = w.confusables || [];
    const prod = w.production || {};
    const badges = [
      `<span class="badge ${ex.length >= 3 ? "ok" : "warn"}">примеры ${ex.length}</span>`,
      `<span class="badge ${w.structure ? "ok" : ""}">этимология</span>`,
      `<span class="badge ${w.mnemonic ? "ok" : ""}">мнемоника</span>`,
      `<span class="badge ${conf.length >= 2 ? "ok" : ""}">похожие ${conf.length}</span>`,
      `<span class="badge ${(prod.syn || prod.sem || prod.comm) ? "ok" : ""}">задание</span>`
    ];
    let body = "";
    if (w.note) body += `<div class="bd"><b>Оттенок:</b> ${esc(w.note)}</div>`;
    if (w.structure) body += `<div class="bd"><b>Этимология:</b> ${esc(w.structure)}</div>`;
    if (w.mnemonic) body += `<div class="bd"><b>Мнемоника:</b> ${esc(w.mnemonic)}</div>`;
    if (w.usage) body += `<div class="bd"><b>Употребление:</b> ${esc(w.usage)}</div>`;
    if (w.ex && w.ex.length) {
      body += `<div class="bd"><b>Примеры:</b><ul>` + w.ex.map(function (e) {
        return `<li><span class="zh">${esc(e.zh)}</span> — ${esc(e.ru)}</li>`;
      }).join("") + `</ul></div>`;
    }
    if (conf.length) {
      body += `<div class="bd"><b>Похожие (形近字):</b><ul>` + conf.map(function (c) {
        return `<li><span class="zh">${esc(c.h)}</span> <span class="pinyin">${esc(c.p)}</span> — ${esc(c.diff)}</li>`;
      }).join("") + `</ul></div>`;
    }
    if (prod.syn || prod.sem || prod.comm) {
      body += `<div class="bd"><b>Задание:</b><ol>`;
      if (prod.syn) body += `<li>Синтаксис: ${esc(prod.syn)}</li>`;
      if (prod.sem) body += `<li>Смысл: ${esc(prod.sem)}</li>`;
      if (prod.comm) body += `<li>Коммуникатив: ${esc(prod.comm)}</li>`;
      body += `</ol></div>`;
    }
    if (w.ankiExs && w.ankiExs.length) {
      body += `<div class="bd"><b>Для Anki:</b><ul>` + w.ankiExs.map(function (e) {
        return `<li><span class="zh">${esc(e.zh)}</span> — ${esc(e.ru)}</li>`;
      }).join("") + `</ul></div>`;
    }
    if (!body) body = `<div class="bd hint">Карточка ещё не заполнена.</div>`;

    return `<details class="card-item">
      <summary>
        <span class="hanzi">${esc(w.h)}</span>
        <span class="pinyin">${esc(w.p)}</span>
        <span class="ru">${esc(w.ru)}</span>
        <span class="badges">${badges.join("")}</span>
      </summary>
      <div class="card-fields">${body}</div>
    </details>`;
  }

  function renderProgress(p) {
    if (!els.result || !p) return;
    const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
    els.result.innerHTML = `<div class="loading-card">
      <div class="spinner"></div>
      <div class="gen-phase">Партия ${p.batchNo} / ${p.batchesTotal}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="hint">${p.done} / ${p.total} слов · ${esc(p.words)}</div>
      <div class="card-log">Обычно 1–3 минуты на 10 слов. Можно отменить — готовые партии уже сохраняются.</div>
      <button class="btn ghost" data-card-cancel type="button">Отменить</button>
    </div>`;
  }

  async function start() {
    ensure();
    if (busy || !lesson) return;
    if (window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy()) {
      lastError = "Сначала дождитесь окончания разбора в «Словаре».";
      lastStatus = "";
      render();
      return;
    }
    if (!window.HanziApi || !window.HanziApi.hasKey()) {
      lastError = "Нет API-ключа DeepSeek. Введите его в настройках.";
      lastStatus = "";
      render();
      return;
    }
    const list = targets();
    if (!list.length) {
      lastStatus = "Все карточки уже полные. Включите «Перезаписывать готовые», если нужно заново.";
      lastError = "";
      render();
      return;
    }

    const batchSize = currentBatch();
    const index = window.HanziStore.getActiveIndex();
    const title = lesson.title;
    busy = true;
    lastError = "";
    lastRaw = "";
    lastStatus = "";
    abortCtl = new AbortController();
    if (window.DataPanel && window.DataPanel.refresh) window.DataPanel.refresh();

    els.generate.disabled = true;
    els.cancel.hidden = false;
    els.status.className = "gen-status";
    els.status.textContent = "Генерирую…";

    const result = await window.HanziEnricher.generate({
      lesson: lesson,
      lessonIndex: index,
      lessonTitle: title,
      words: list,
      batchSize: batchSize,
      group: str(els.group.value),
      signal: abortCtl.signal,
      onProgress: renderProgress
    });

    busy = false;
    abortCtl = null;
    els.generate.disabled = false;
    els.cancel.hidden = true;
    lesson = window.HanziStore.getLesson();
    if (window.DataPanel && window.DataPanel.refresh) window.DataPanel.refresh();

    lastError = result.error || "";
    lastRaw = result.raw || "";
    if (lastError) {
      lastStatus = `Сохранено частично: ${result.generated} карточек.`;
    } else if (result.aborted) {
      lastStatus = "Остановлено. Уже сгенерированные карточки сохранены.";
    } else {
      lastStatus = `Готово: ${result.generated} карточек, ${result.done}/${result.total} слов. Всё сохранено в список.`;
    }

    els.status.className = "gen-status " + (lastError ? "err" : "ok");
    els.status.textContent = lastError ? "Ошибка — смотри ниже." : lastStatus;
    lessonLine();
    render();
  }

  function onResultClick(e) {
    const open = e.target.closest("[data-open-api]");
    if (open) {
      if (window.switchPanel) window.switchPanel("text");
      const box = document.querySelector("#api-box");
      if (box) { box.open = true; box.scrollIntoView({ behavior: "smooth", block: "start" }); }
      const key = document.querySelector("#api-key");
      if (key) key.focus();
      return;
    }
    if (e.target.closest("[data-card-cancel]")) {
      stop();
      return;
    }
    if (e.target.closest("[data-card-anki]")) {
      if (window.exportToAnki) {
        if (window.switchPanel) window.switchPanel("dict");
        window.exportToAnki();
      }
      return;
    }
    if (e.target.closest("[data-card-download]")) {
      downloadLesson();
    }
  }

  function downloadLesson() {
    if (!lesson) return;
    const data = { title: lesson.title, words: lesson.words };
    const text = JSON.stringify(data, null, 2);
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (lesson.title || "lesson").replace(/[\\/:*?"<>|]+/g, "_") + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  window.CardGenerator = {
    init: refresh,
    refresh: refresh,
    start: start,
    isComplete: isComplete,
    isBusy: function () { return busy; }
  };
})();
