/* ============================================================
   Общее ядро разбора словарных блоков через DeepSeek.

   Используется и вкладкой «Словарь» (основной путь), и вкладкой
   «Карточки» (пакетный режим + Anki). Здесь нет DOM: только
   промпт, нормализация ответа и цикл партий.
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

  function str(v) { return v == null ? "" : String(v).trim(); }
  function arr(v) { return Array.isArray(v) ? v : []; }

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

  function clone(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  function chunk(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }

  function isComplete(w) {
    const ex = (w && w.ankiExs && w.ankiExs.length) ? w.ankiExs : ((w && w.ex) || []);
    const prod = w && w.production && (w.production.syn || w.production.sem || w.production.comm);
    return !!(w && w.structure && w.mnemonic && w.usage && ex.length >= 3 && prod && (w.confusables || []).length >= 2);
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

  function promptFor(batchWords, lessonTitle, group) {
    const lines = batchWords.map(function (w) {
      return `${w.h}${w.p ? " (" + w.p + ")" : ""}${w.ru ? " — " + w.ru : ""}${w.grp ? " [" + w.grp + "]" : ""}`;
    }).join("\n");
    return `Составь полные карточки для слов списка «${str(lessonTitle)}».

Слова:
${lines}

Группа/тема: ${str(group) || "выбери сам(а) по смыслу"}.

Верни JSON строго по схеме из системного сообщения.`;
  }

  /*
   * opts:
   *   lesson, lessonIndex, lessonTitle, words, batchSize, limit, group,
   *   signal, onProgress, onBatch
   * Возвращает { generated, done, total, aborted, error, raw }.
   */
  async function generate(opts) {
    const o = opts || {};
    const store = window.HanziStore;
    const api = window.HanziApi;
    const lesson = o.lesson || (store ? store.getLesson() : null);
    const lessonIndex = o.lessonIndex == null
      ? (store ? store.getActiveIndex() : -1)
      : o.lessonIndex;
    const lessonTitle = str(o.lessonTitle || (lesson && lesson.title));
    const all = arr(o.words).filter(function (w) { return w && w.h; });
    const batchSize = Math.max(1, Math.min(5, parseInt(o.batchSize, 10) || 3));
    const limit = o.limit ? Math.max(1, parseInt(o.limit, 10) || 0) : 0;
    const targets = limit ? all.slice(0, limit) : all;
    const group = str(o.group);
    const onProgress = typeof o.onProgress === "function" ? o.onProgress : function () {};
    const onBatch = typeof o.onBatch === "function" ? o.onBatch : function () {};

    const result = {
      generated: 0,
      done: 0,
      total: targets.length,
      aborted: false,
      error: "",
      raw: ""
    };

    if (!targets.length) return result;
    if (!api || !api.hasKey()) {
      result.error = "Нет API-ключа DeepSeek. Введите его в настройках.";
      return result;
    }
    if (!store || typeof store.setLessonWordsAt !== "function") {
      result.error = "Не загрузился слой данных.";
      return result;
    }

    let working = clone((lesson && lesson.words) || all);
    const batches = chunk(targets, batchSize);

    for (let bi = 0; bi < batches.length; bi++) {
      const batch = batches[bi];
      onProgress({
        phase: "request",
        batchNo: bi + 1,
        batchesTotal: batches.length,
        done: result.done,
        total: targets.length,
        words: batch.map(function (w) { return w.h; }).join(" ")
      });

      try {
        const res = await api.requestJSON({
          system: CARD_SYSTEM,
          user: promptFor(batch, lessonTitle, group),
          temperature: 1.0,
          signal: o.signal
        });
        const rawWords = Array.isArray(res.data)
          ? res.data
          : arr(res.data && (res.data.words || res.data.cards));
        if (!rawWords.length) throw new Error("Модель не вернула карточки для этой партии. Попробуйте ещё раз.");

        rawWords.forEach(function (raw) {
          const h = plain(raw && raw.h);
          const orig = batch.find(function (w) { return w.h === h; });
          if (!orig) return;
          const card = normalizeCard(raw, orig, group);
          const idx = working.findIndex(function (w) { return w.h === card.h; });
          if (idx >= 0) working[idx] = card; else working.push(card);
          result.generated++;
        });

        const saved = store.setLessonWordsAt(lessonIndex, lessonTitle, working);
        if (!saved) throw new Error("Список изменился во время разбора. Откройте его заново и повторите.");

        result.done += batch.length;
        onBatch(result);
        onProgress({
          phase: "progress",
          batchNo: bi + 1,
          batchesTotal: batches.length,
          done: result.done,
          total: targets.length,
          words: batch.map(function (w) { return w.h; }).join(" ")
        });
      } catch (e) {
        if (e && e.name === "AbortError") {
          result.aborted = true;
        } else {
          result.error = (e && e.message) ? e.message : String(e);
          result.raw = (e && e.raw) ? e.raw : "";
        }
        break;
      }
    }

    return result;
  }

  window.HanziEnricher = {
    CARD_SYSTEM: CARD_SYSTEM,
    generate: generate,
    isComplete: isComplete,
    normalizeCard: normalizeCard,
    promptFor: promptFor,
    chunk: chunk,
    plain: plain,
    pinyinOf: pinyinOf
  };
})();
