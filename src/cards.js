/* ============================================================
   Генератор полных карточек по шаблону (DeepSeek).

   Берёт слова текущего урока из HanziStore, генерирует батчами
   примеры / этимологию / мнемонику / употребление / HSK /
   похожие иероглифы / задание на предложения.
   ============================================================ */
"use strict";

(function () {
  const CARD_SYSTEM = `Ты — преподаватель китайского языка и методист, автор карточек для русскоязычного взрослого ученика. Пишешь на упрощённом китайском (简体字).

Для КАЖДОГО слова составь полную учебную карточку по шаблону.

ТРЕБОВАНИЯ
1. h — иероглифы слова ровно как в запросе; p — пиньинь с тонами; ru — все оттенки значения через "; ".
2. ex — минимум 3 примера употребления: { zh, ru }. Только иероглифы + русский перевод, БЕЗ пиньиня. Разные контексты и конструкции, не три клона одной фразы.
3. note — оттенок смысла или ловушка, коротко.
4. structure — разбор КАЖДОГО иероглифа слова: радикал/компоненты, роль компонента (смысл/фонетик), значение, тип иероглифа (象形 / 指事 / 会意 / 形声), как из частей складывается смысл. Живым текстом, без сухого списка.
5. mnemonic — один яркий запоминающийся образ, собранный из компонентов (не перечисление).
6. usage — коллокации, конструкции, ловушки.
7. hsk — HSK1–HSK6 или пустая строка.
8. confusables — 2+ похожих иероглифа 形近字: { h, p, diff }, где diff — правило отличия.
9. production — задание на составление предложений: { syn, sem, comm } — синтаксис, смысловой оттенок, коммуникативная ситуация.
10. ankiExs — 3+ примера { zh, ru } без пиньиня (можно те же, что ex, но лучше отдельные).
11. Если слово — конструкция/фраза (например, 从…到…), разбирай её как конструкцию, но h оставь ровно как в запросе.
12. Не выдумывай спорную этимологию; допустим «школьный» разбор для запоминания. Не используй HTML-теги.
13. Верни ТОЛЬКО JSON-объект без markdown-обёртки и комментариев.

СХЕМА
{
  "words": [
    {
      "h": "...",
      "p": "...",
      "ru": "...",
      "grp": "тема",
      "ex": [ { "zh": "...", "ru": "..." } ],
      "note": "...",
      "structure": "...",
      "mnemonic": "...",
      "usage": "...",
      "hsk": "HSK2",
      "confusables": [ { "h": "...", "p": "...", "diff": "..." } ],
      "production": { "syn": "...", "sem": "...", "comm": "..." },
      "ankiExs": [ { "zh": "...", "ru": "..." } ]
    }
  ]
}`;

  let els = {};
  let lesson = null;
  let busy = false;
  let abortCtl = null;
  let working = null;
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
  function plain(v) {
    return str(v)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function pinyinOf(h) {
    try {
      if (window.pinyinPro && h) {
        return window.pinyinPro.pinyin(h, { toneType: "symbol" })
          .replace(/\s+er\b/g, "r")
          .replace(/\s+([，。！？、；：,.!?;:])/g, "$1");
      }
    } catch (e) { /* ignore */ }
    return "";
  }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function chunk(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }

  function shellHtml() {
    return `
<div class="gen-intro">
  <div class="lesson-line" id="cards-lesson-line"></div>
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
    els.line.innerHTML = `Урок: <b>${esc(lesson ? lesson.title : "")}</b> · слов: ${words.length} · готово: ${complete} · известных: ${known}`;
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

  function targets() {
    if (!lesson) return [];
    const overwrite = els.overwrite.checked;
    return lesson.words.filter(function (w) { return overwrite || !isComplete(w); });
  }

  function isComplete(w) {
    const ex = (w.ankiExs && w.ankiExs.length) ? w.ankiExs : (w.ex || []);
    const prod = w.production && (w.production.syn || w.production.sem || w.production.comm);
    return !!(w.structure && w.mnemonic && w.usage && ex.length >= 3 && prod && (w.confusables || []).length >= 2);
  }

  function render() {
    if (!els.result) return;
    if (!lesson || !lesson.words.length) {
      els.result.innerHTML = `<div class="gen-empty"><div class="big">✨</div><div>В уроке пока нет слов</div><p class="hint">Импортируйте список во вкладке «💾 Данные» — и можно генерировать карточки.</p></div>`;
      return;
    }
    const list = targets();
    const hasKey = window.HanziApi && window.HanziApi.hasKey();
    const batch = currentBatch();
    const requests = Math.ceil(list.length / batch);
    const total = lesson.words.length;
    const complete = total - list.length;

    let html = `<div class="card-summary">
      <div><span class="big-num">${total}</span> слов в уроке · <span class="big-num">${complete}</span> готово · к генерации: <b>${list.length}</b></div>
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
      <button class="btn ghost" data-card-download type="button">⬇️ Скачать урок .json</button>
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

  function promptFor(batchWords) {
    const lines = batchWords.map(function (w) {
      return `${w.h}${w.p ? " (" + w.p + ")" : ""}${w.ru ? " — " + w.ru : ""}${w.grp ? " [" + w.grp + "]" : ""}`;
    }).join("\n");
    return `Составь полные карточки для слов урока «${lesson.title}».

Слова:
${lines}

Группа/тема: ${str(els.group.value) || "выбери сам(а) по смыслу"}.

Верни JSON строго по схеме из системного сообщения.`;
  }

  function normalizeExamples(value) {
    return arr(value).map(function (e) {
      if (typeof e === "string") return { zh: plain(e), ru: "" };
      return { zh: plain(e && e.zh), ru: plain(e && e.ru) };
    }).filter(function (e) { return e.zh; });
  }

  function normalizeConf(value) {
    return arr(value).map(function (c) {
      return { h: plain(c && c.h), p: plain(c && c.p), diff: plain(c && c.diff) };
    }).filter(function (c) { return c.h; });
  }

  function normalizeProduction(value) {
    if (!value || typeof value !== "object") return null;
    const p = {
      syn: plain(value.syn),
      sem: plain(value.sem),
      comm: plain(value.comm)
    };
    return (p.syn || p.sem || p.comm) ? p : null;
  }

  function normalizeCard(raw, original, group) {
    const ex = normalizeExamples(raw && raw.ex);
    const anki = normalizeExamples(raw && raw.ankiExs);
    const fallbackEx = ex.length ? ex : (anki.length ? anki : (original.ex || []));
    const fallbackAnki = anki.length ? anki : fallbackEx;
    const conf = normalizeConf(raw && raw.confusables);
    return Object.assign({}, original, {
      h: original.h,
      p: plain(raw && raw.p) || original.p || pinyinOf(original.h),
      ru: plain(raw && raw.ru) || original.ru || "",
      grp: group || plain(raw && raw.grp) || original.grp || "Без темы",
      ex: fallbackEx,
      ankiExs: fallbackAnki,
      note: plain(raw && raw.note) || original.note || "",
      structure: plain(raw && raw.structure) || original.structure || "",
      mnemonic: plain(raw && raw.mnemonic) || original.mnemonic || "",
      usage: plain(raw && raw.usage) || original.usage || "",
      hsk: plain(raw && raw.hsk) || original.hsk || "",
      confusables: conf.length ? conf : (original.confusables || []),
      production: normalizeProduction(raw && raw.production) || original.production || null
    });
  }

  async function start() {
    ensure();
    if (busy || !lesson) return;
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
    const batches = chunk(list, batchSize);
    const group = str(els.group.value);
    busy = true;
    lastError = "";
    lastRaw = "";
    lastStatus = "";
    abortCtl = new AbortController();
    working = clone(lesson.words);

    els.generate.disabled = true;
    els.cancel.hidden = false;
    els.status.className = "gen-status";
    els.status.textContent = "Генерирую…";

    let done = 0;
    let generated = 0;
    let aborted = false;

    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      renderProgress(bi + 1, batches.length, done, list.length, batch.map(function (w) { return w.h; }).join(" "));
      try {
        const res = await window.HanziApi.requestJSON({
          system: CARD_SYSTEM,
          user: promptFor(batch),
          temperature: 1.0,
          maxTokens: 4096,
          signal: abortCtl.signal
        });
        const rawWords = Array.isArray(res.data) ? res.data : arr(res.data && (res.data.words || res.data.cards));
        if (!rawWords.length) throw new Error("Модель не вернула карточки для этой партии. Попробуйте ещё раз.");
        rawWords.forEach(function (raw) {
          const h = plain(raw && raw.h);
          const orig = batch.find(function (w) { return w.h === h; });
          if (!orig) return;
          const card = normalizeCard(raw, orig, group);
          const idx = working.findIndex(function (w) { return w.h === card.h; });
          if (idx >= 0) working[idx] = card; else working.push(card);
          generated++;
        });
        window.HanziStore.setLessonWords(working);
        done += batch.length;
      } catch (e) {
        if (e && e.name === "AbortError") {
          aborted = true;
          lastStatus = "Остановлено. Уже сгенерированные карточки сохранены.";
        } else {
          lastError = (e && e.message) ? e.message : String(e);
          if (e && e.raw) lastRaw = e.raw;
        }
        break;
      }
    }

    busy = false;
    abortCtl = null;
    els.generate.disabled = false;
    els.cancel.hidden = true;
    lesson = window.HanziStore.getLesson();

    if (!lastError && !aborted) {
      lastStatus = `Готово: ${generated} карточек, ${done}/${list.length} слов. Всё сохранено в урок.`;
    } else if (lastError) {
      lastStatus = `Сохранено частично: ${generated} карточек.`;
    }
    els.status.className = "gen-status " + (lastError ? "err" : "ok");
    els.status.textContent = lastError ? "Ошибка — смотри ниже." : lastStatus;
    lessonLine();
    render();
  }

  function renderProgress(batchNo, batchesTotal, done, total, words) {
    const pct = total ? Math.round(done / total * 100) : 0;
    els.result.innerHTML = `<div class="loading-card">
      <div class="spinner"></div>
      <div class="gen-phase">Партия ${batchNo} / ${batchesTotal}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="hint">${done} / ${total} слов · ${esc(words)}</div>
      <div class="card-log">Обычно 1–3 минуты на 10 слов. Можно отменить — готовые партии уже сохраняются.</div>
      <button class="btn ghost" data-card-cancel type="button">Отменить</button>
    </div>`;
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

  window.CardGenerator = { init: refresh, refresh: refresh };
})();
