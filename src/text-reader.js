/* ============================================================
   Генератор учебных текстов для чтения (вкладка «Текст»).

   Работает в браузере, без сервера:
   - берёт целевые слова из текущего урока (HanziStore);
   - добавляет известные слова из HanziStore (data/known-words.js);
   - отправляет запрос в DeepSeek API (ключ — в localStorage);
   - рендерит текст, пиньинь (pinyin-pro), перевод, глоссарий и задания.

   Публичный интерфейс: window.TextReader.setLesson(lesson).
   ============================================================ */
"use strict";

(function () {
  const LS_KEY = "hanzi.text.key.v1";
  const LS_CFG = "hanzi.text.cfg.v1";
  const LS_UI = "hanzi.text.ui.v1";
  const LS_LAST = "hanzi.text.last.v1.";

  const LENGTHS = {
    short: { label: "Короткий", chars: "120–180" },
    medium: { label: "Средний", chars: "220–300" },
    long: { label: "Длинный", chars: "350–450" }
  };

  const GENRES = {
    story: "рассказ",
    dialog: "диалог",
    wechat: "переписка в WeChat",
    diary: "дневник",
    notice: "объявление / записка",
    scene: "бытовая сценка"
  };

  const LEVELS = ["HSK2", "HSK3", "HSK4"];

  // Актуальные имена моделей DeepSeek. deepseek-chat и deepseek-reasoner
  // официально отключены (после 24.07.2026), но оставлены для старых настроек.
  const MODELS = [
    { v: "deepseek-flash", label: "deepseek-flash — быстрая (по умолчанию)" },
    { v: "deepseek-v4-pro", label: "deepseek-v4-pro — умнее, медленнее" },
    { v: "deepseek-chat", label: "deepseek-chat — старое имя (для прокси)" },
    { v: "deepseek-reasoner", label: "deepseek-reasoner — старое имя, рассуждения (для прокси)" }
  ];
  const DEFAULT_MODEL = "deepseek-flash";

  const PHASES = [
    "Придумываю ситуацию…",
    "Подбираю слова…",
    "Пишу текст…",
    "Составляю задания…",
    "Проверяю, что все слова на месте…"
  ];

  const SYSTEM_PROMPT = `Ты — преподаватель китайского языка и методист, автор учебных текстов для чтения для русскоязычного взрослого ученика. Пишешь на упрощённом китайском (简体字).

ЗАДАЧА
Составить связный учебный текст, который естественно использует заданные целевые слова, понятен ученику и даёт материал для заданий.

ПРАВИЛА
1. Лексика. Используй только: (а) целевые слова; (б) известные слова ученика; (в) самые частотные служебные и базовые слова: 的, 了, 是, 在, 有, 和, 也, 都, 不, 没, 吗, 呢, 吧, 啊, 个, 这, 那, 哪, 谁, 什么, 怎么, 我, 你, 他, 她, 它, 我们, 你们, 他们, 很, 太, 就, 才, 还, 又, 再, 会, 能, 可以, 要, 想, 去, 来, 回, 说, 看, 听, 做, 吃, 喝, 买, 给, 找, 用, 好, 大, 小, 多, 少, 新, 旧, 高, 低, 快, 慢, 一, 二, 三, 四, 五, 六, 七, 八, 九, 十, 百, 千, 万, 块, 钱, 位, 件, 张, 本, 只, 天, 年, 月, 日, 号, 点, 分, 现在, 今天, 明天, 昨天, 早上, 中午, 晚上, 时候, 地方, 东西, 人, 朋友, 家, 学校, 公司, 中国.
2. Новые содержательные слова (существительные, глаголы, прилагательные, которых нет в списках) — не больше 3 на весь текст. Каждое внеси в glossary: h, ru, why (коротко, где и зачем оно нужно). Лучше 0 новых слов.
3. Все целевые слова используй в тексте хотя бы один раз и естественно. Форма слова может быть с частицами и дополнениями. Не вставляй слово искусственно, если оно не подходит, но постарайся задействовать все.
4. Текст — связный: ситуация, сюжет или диалог, а не набор примеров. Не повторяй одну и ту же конструкцию.
5. Грамматика — в рамках указанного уровня. Предложения короткие: 8–18 иероглифов.
6. Русский перевод — естественный, литературный, не подстрочник.
7. Задания — только по содержанию текста, однозначные, с проверяемыми ответами.
8. Не добавляй пиньинь в китайские строки. Поле пиньиня в JSON не нужно: его добавит программа.
9. Верни ТОЛЬКО JSON-объект без markdown-обёртки и комментариев, строго по схеме ниже.
10. Если какой-то тип заданий отключён, верни для него пустой массив [].
11. В glossary не включай целевые и известные слова.

СХЕМА ОТВЕТА (все поля обязательны)
{
  "title_zh": "заголовок по-китайски",
  "title_ru": "перевод заголовка",
  "paragraphs": [ { "zh": "абзац текста", "ru": "перевод абзаца" } ],
  "glossary": [ { "h": "новое слово", "ru": "перевод", "why": "где и зачем оно в тексте" } ],
  "comprehension": [ { "q_zh": "вопрос по тексту", "q_ru": "перевод вопроса", "a_zh": "ответ", "a_ru": "перевод ответа" } ],
  "true_false": [ { "s_zh": "утверждение", "s_ru": "перевод утверждения", "answer": true, "why_ru": "объяснение, почему верно или неверно" } ],
  "cloze": [ { "zh": "предложение из текста с ____ вместо целевого слова", "ru": "перевод предложения", "answer": "пропущенное слово" } ],
  "production": [ { "prompt_ru": "задание на пересказ или письмо", "sample_zh": "образец ответа по-китайски" } ],
  "notes": [ { "point_zh": "слово или конструкция из текста", "explain_ru": "объяснение по-русски: как это работает" } ]
}

КОЛИЧЕСТВО
comprehension — 3, true_false — 3, cloze — 3, production — 2, notes — 2–3.
В true_false поле answer — строго boolean. В cloze answer — ровно одно слово, вместо которого стоит ____.`;

  let els = {};
  let lesson = null;
  let current = null;
  let genError = "";
  let lastRaw = "";
  let lastMeta = null;
  let busy = false;
  let abortCtl = null;
  let timer = null;
  let startedAt = 0;
  let ui = { showPy: false, showRu: false };
  let knownCache = null;
  let savedGroup = "";

  /* ---------- утилиты ---------- */
  function lsGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); return true; } catch (e) { return false; }
  }
  function lsDel(k) {
    try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function escAttr(s) { return esc(s); }
  function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function str(v) { return (v == null) ? "" : String(v).trim(); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function shuffle(a) {
    const x = a.slice();
    for (let i = x.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = x[i]; x[i] = x[j]; x[j] = t;
    }
    return x;
  }
  function speak(text) {
    if (typeof window.speak === "function") window.speak(text);
  }
  function charCount(paragraphs) {
    const s = arr(paragraphs).map(function (p) { return p && p.zh ? p.zh : ""; }).join("");
    return (s.match(/[\u3400-\u9fff]/g) || []).length;
  }
  function pinyinOf(text) {
    try {
      if (window.pinyinPro && text) {
        return window.pinyinPro.pinyin(text, { toneType: "symbol" })
          .replace(/\s+er\b/g, "r")
          .replace(/\s+([，。！？、；：,.!?;:])/g, "$1");
      }
    } catch (e) { /* ignore */ }
    return "";
  }
  function fmtElapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    return m + ":" + String(s % 60).padStart(2, "0");
  }
  /* ---------- известные слова ---------- */
  function knownWords() {
    if (knownCache) return knownCache;
    if (window.HanziStore) {
      knownCache = window.HanziStore.getKnown().map(function (w) {
        return { h: str(w.h), p: str(w.p), ru: str(w.ru) };
      }).filter(function (w) { return w.h; });
      return knownCache;
    }
    // Резервный путь, если store почему-то не загрузился.
    const map = new Map();
    const lessons = (typeof LESSONS !== "undefined" && Array.isArray(LESSONS)) ? LESSONS : [];
    lessons.forEach(function (l) {
      arr(l.words).forEach(function (w) {
        if (w && w.h && !map.has(w.h)) map.set(w.h, { h: w.h, p: str(w.p), ru: str(w.ru) });
      });
    });
    let extra = [];
    try {
      if (typeof KNOWN_WORDS !== "undefined") extra = KNOWN_WORDS || [];
      else if (Array.isArray(window.KNOWN_WORDS)) extra = window.KNOWN_WORDS;
    } catch (e) { extra = []; }
    arr(extra).forEach(function (x) {
      let o = null;
      if (typeof x === "string") {
        const m = x.match(/[\u3400-\u9fff]+/);
        o = { h: m ? m[0] : str(x), p: "", ru: "" };
      } else if (x && typeof x === "object") {
        o = { h: str(x.h), p: str(x.p), ru: str(x.ru) };
      }
      if (o && o.h && !map.has(o.h)) map.set(o.h, o);
    });
    knownCache = Array.from(map.values());
    return knownCache;
  }

  /* ---------- разметка ---------- */
  function shellHtml() {
    const lengthOpts = Object.keys(LENGTHS).map(function (k) {
      return `<option value="${k}">${LENGTHS[k].label} · ${LENGTHS[k].chars}</option>`;
    }).join("");
    const genreOpts = Object.keys(GENRES).map(function (k) {
      return `<option value="${k}">${GENRES[k]}</option>`;
    }).join("");
    const levelOpts = LEVELS.map(function (k) {
      return `<option value="${k}">${k}</option>`;
    }).join("");

    return `
<div class="gen-intro">
  <div class="lesson-line" id="gen-lesson-line"></div>
</div>

<details class="api-box" id="api-box">
  <summary>⚙️ Ключ DeepSeek и модель</summary>
  <div class="api-grid">
    <div class="field span-2">
      <label for="api-key">API-ключ DeepSeek</label>
      <div class="key-row">
        <input id="api-key" type="password" placeholder="sk-..." autocomplete="off" spellcheck="false">
        <button class="btn ghost" id="api-key-save" type="button">Сохранить</button>
      </div>
      <div class="hint" id="api-key-status">Ключ хранится только в localStorage этого браузера и не попадает в исходники.</div>
    </div>
    <div class="field">
      <label for="api-model">Модель</label>
      <select id="api-model"></select>
    </div>
    <div class="field">
      <label for="api-thinking">Рассуждения модели</label>
      <select id="api-thinking">
        <option value="off">Выключены — быстро (по умолчанию)</option>
        <option value="on">Включены — дольше, дороже</option>
      </select>
      <div class="hint">Рассуждения тратят тот же лимит токенов, что и ответ: с ними текст чаще обрывается.</div>
    </div>
    <div class="field">
      <label for="api-base">Адрес API</label>
      <input id="api-base" type="text" value="https://api.deepseek.com" spellcheck="false">
      <div class="hint">Можно заменить на прокси; путь /chat/completions добавится сам.</div>
    </div>
  </div>
</details>

<div class="gen-grid">
  <div class="field span-2">
    <label for="gen-topic">Тема или ситуация (необязательно)</label>
    <input id="gen-topic" type="text" maxlength="160" placeholder="Например: поездка в Чэнду, банк, переписка с другом">
  </div>
  <div class="field">
    <label for="gen-group">Откуда взять слова</label>
    <select id="gen-group"></select>
    <div class="hint">Группа — связнее, «Все слова» — разнообразнее.</div>
  </div>
  <div class="field">
    <label for="gen-count">Сколько целевых слов</label>
    <input id="gen-count" type="number" min="3" max="30" value="10">
  </div>
  <div class="field">
    <label for="gen-length">Длина текста</label>
    <select id="gen-length">${lengthOpts}</select>
  </div>
  <div class="field">
    <label for="gen-genre">Жанр</label>
    <select id="gen-genre">${genreOpts}</select>
  </div>
  <div class="field">
    <label for="gen-level">Уровень грамматики</label>
    <select id="gen-level">${levelOpts}</select>
  </div>
</div>

<div class="tasks-row">
  <label><input type="checkbox" id="task-comp" checked> Вопросы</label>
  <label><input type="checkbox" id="task-tf" checked> Верно/неверно</label>
  <label><input type="checkbox" id="task-cloze" checked> Пропуски</label>
  <label><input type="checkbox" id="task-prod" checked> Пересказ</label>
</div>

<div class="gen-actions">
  <button class="btn" id="gen-btn" type="button">✨ Сгенерировать текст</button>
  <button class="btn ghost" id="gen-cancel" type="button" hidden>Отменить</button>
  <span class="gen-status" id="gen-status"></span>
</div>

<div id="text-result"></div>`;
  }

  /* ---------- инициализация ---------- */
  function ensureInit() {
    if (els.root) return;
    const root = document.getElementById("text");
    if (!root) return;
    root.innerHTML = shellHtml();

    els = {
      root: root,
      lessonLine: root.querySelector("#gen-lesson-line"),
      apiBox: root.querySelector("#api-box"),
      key: root.querySelector("#api-key"),
      keySave: root.querySelector("#api-key-save"),
      keyStatus: root.querySelector("#api-key-status"),
      model: root.querySelector("#api-model"),
      thinking: root.querySelector("#api-thinking"),
      base: root.querySelector("#api-base"),
      topic: root.querySelector("#gen-topic"),
      group: root.querySelector("#gen-group"),
      count: root.querySelector("#gen-count"),
      length: root.querySelector("#gen-length"),
      genre: root.querySelector("#gen-genre"),
      level: root.querySelector("#gen-level"),
      tasks: {
        comp: root.querySelector("#task-comp"),
        tf: root.querySelector("#task-tf"),
        cloze: root.querySelector("#task-cloze"),
        prod: root.querySelector("#task-prod")
      },
      genBtn: root.querySelector("#gen-btn"),
      cancelBtn: root.querySelector("#gen-cancel"),
      status: root.querySelector("#gen-status"),
      result: root.querySelector("#text-result")
    };

    loadCfg();
    loadUi();
    bind();
    if (!str(els.key.value)) els.apiBox.open = true;
  }

  /* Модель из старых настроек может быть не из списка — тогда
     добавляем её отдельным пунктом, чтобы селект не «врал». */
  function fillModels(selected) {
    if (!els.model) return;
    const cur = str(selected) || DEFAULT_MODEL;
    const known = MODELS.some(function (m) { return m.v === cur; });
    els.model.innerHTML =
      (known ? "" : `<option value="${escAttr(cur)}">${esc(cur)} — из настроек</option>`) +
      MODELS.map(function (m) { return `<option value="${m.v}">${esc(m.label)}</option>`; }).join("");
    els.model.value = cur;
  }

  function loadCfg() {
    let cfg = {};
    try { cfg = JSON.parse(lsGet(LS_CFG) || "{}") || {}; } catch (e) { cfg = {}; }
    els.key.value = window.HanziApi ? window.HanziApi.getKey() : "";
    els.topic.value = str(cfg.topic);
    fillModels(window.HanziApi ? window.HanziApi.getModel() : str(cfg.model));
    els.thinking.value = (window.HanziApi && window.HanziApi.getThinking && window.HanziApi.getThinking())
      ? "on" : "off";
    els.base.value = window.HanziApi ? window.HanziApi.getBase() : (str(cfg.base) || "https://api.deepseek.com");
    els.length.value = LENGTHS[cfg.length] ? cfg.length : "medium";
    els.genre.value = GENRES[cfg.genre] ? cfg.genre : "story";
    els.level.value = LEVELS.indexOf(cfg.level) >= 0 ? cfg.level : "HSK3";
    els.count.value = Math.max(3, parseInt(cfg.count, 10) || 10);
    const t = cfg.tasks || {};
    els.tasks.comp.checked = t.comp !== false;
    els.tasks.tf.checked = t.tf !== false;
    els.tasks.cloze.checked = t.cloze !== false;
    els.tasks.prod.checked = t.prod !== false;
    savedGroup = str(cfg.group);
  }

  function loadUi() {
    try {
      const u = JSON.parse(lsGet(LS_UI) || "{}") || {};
      ui.showPy = !!u.showPy;
      ui.showRu = !!u.showRu;
    } catch (e) { /* ignore */ }
  }

  function saveUi() {
    lsSet(LS_UI, JSON.stringify(ui));
  }

  function readCfg() {
    return {
      topic: str(els.topic.value),
      group: str(els.group.value),
      count: Math.max(3, Math.min(30, parseInt(els.count.value, 10) || 10)),
      length: els.length.value,
      genre: els.genre.value,
      level: els.level.value,
      model: els.model.value,
      thinking: !!(els.thinking && els.thinking.value === "on"),
      base: str(els.base.value),
      tasks: {
        comp: els.tasks.comp.checked,
        tf: els.tasks.tf.checked,
        cloze: els.tasks.cloze.checked,
        prod: els.tasks.prod.checked
      }
    };
  }

  function saveCfg() {
    if (!els.root) return;
    const c = readCfg();
    if (window.HanziApi) {
      window.HanziApi.setModel(c.model);
      window.HanziApi.setBase(c.base);
      window.HanziApi.setThinking(!!c.thinking);
    }
    lsSet(LS_CFG, JSON.stringify(c));
  }

  function saveKey() {
    const v = str(els.key.value);
    const ok = window.HanziApi ? window.HanziApi.setKey(v) : false;
    els.keyStatus.style.color = ok ? "var(--ok)" : "#b91c1c";
    els.keyStatus.textContent = !v
      ? "Ключ удалён."
      : ok
        ? "Ключ сохранён в этом браузере."
        : "Браузер не дал сохранить ключ — он будет использоваться только до перезагрузки.";
    setTimeout(function () {
      els.keyStatus.style.color = "";
      els.keyStatus.textContent = "Ключ хранится только в localStorage этого браузера и не попадает в исходники.";
    }, 3500);
    if (window.HanziDictEnrich && window.HanziDictEnrich.refresh) window.HanziDictEnrich.refresh();
    if (window.CardGenerator && window.CardGenerator.refresh) window.CardGenerator.refresh();
  }

  function bind() {
    els.keySave.addEventListener("click", saveKey);
    els.key.addEventListener("change", saveKey);
    els.key.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); saveKey(); }
    });

    const cfgFields = [
      els.topic, els.group, els.count, els.length, els.genre, els.level,
      els.model, els.thinking, els.base,
      els.tasks.comp, els.tasks.tf, els.tasks.cloze, els.tasks.prod
    ];
    cfgFields.forEach(function (el) {
      el.addEventListener("change", saveCfg);
      el.addEventListener("input", saveCfg);
    });

    els.genBtn.addEventListener("click", function () { generate(false); });
    els.cancelBtn.addEventListener("click", function () {
      if (abortCtl) abortCtl.abort();
    });
    els.result.addEventListener("click", onResultClick);
  }

  /* ---------- урок и форма ---------- */
  function fillGroups() {
    if (!lesson) return;
    const groups = [];
    arr(lesson.words).forEach(function (w) {
      if (w.grp && groups.indexOf(w.grp) < 0) groups.push(w.grp);
    });
    const n = arr(lesson.words).length;
    els.group.innerHTML = `<option value="">Все слова (${n})</option>` +
      groups.map(function (g) {
        const cnt = lesson.words.filter(function (w) { return w.grp === g; }).length;
        return `<option value="${escAttr(g)}">${esc(g)} (${cnt})</option>`;
      }).join("");
    els.group.value = groups.indexOf(savedGroup) >= 0 ? savedGroup : "";
    savedGroup = els.group.value;

    els.count.max = String(Math.max(3, Math.min(30, n)));
    els.count.min = String(Math.min(3, n));
    els.count.value = String(Math.max(1, Math.min(parseInt(els.count.value, 10) || 10, n)));
  }

  function updateLessonLine() {
    if (!lesson || !els.lessonLine) return;
    els.lessonLine.innerHTML = `Урок: <b>${esc(lesson.title)}</b> · слов в уроке: ${arr(lesson.words).length} · знакомых слов: ${knownWords().length}`;
  }

  function setLesson(l) {
    if (!l) return;
    closeWordDetail();
    lesson = l;
    ensureInit();
    if (!els.root) return;
    fillGroups();
    updateLessonLine();
    knownCache = null;
    current = loadLast();
    genError = "";
    lastRaw = "";
    lastMeta = null;
    els.status.className = "gen-status";
    els.status.textContent = "";
    els.genBtn.textContent = current ? "✨ Сгенерировать заново" : "✨ Сгенерировать текст";
    renderResult();
  }

  /* ---------- выбор целевых слов ---------- */
  function pickTargets(cfg) {
    if (!lesson) return [];
    const pool = cfg.group
      ? arr(lesson.words).filter(function (w) { return w.grp === cfg.group; })
      : arr(lesson.words).slice();
    const n = Math.min(cfg.count, pool.length);
    return shuffle(pool).slice(0, n);
  }

  /* ---------- промпт ---------- */
  function buildUserPrompt(targets, cfg) {
    const known = knownWords().filter(function (k) {
      return !targets.some(function (t) { return t.h === k.h; });
    });
    const targetLines = targets.map(function (w) {
      return `${w.h}${w.p ? " (" + w.p + ")" : ""} — ${w.ru}`;
    }).join("\n");
    const knownLines = known.slice(0, 1000).map(function (k) {
      return `${k.h}${k.p ? " (" + k.p + ")" : ""}${k.ru ? " — " + k.ru : ""}`;
    }).join("\n");
    const L = LENGTHS[cfg.length] || LENGTHS.medium;

    const tasks = [];
    if (cfg.tasks.comp) tasks.push("comprehension: 3 вопроса по содержанию с ответами");
    if (cfg.tasks.tf) tasks.push("true_false: 3 утверждения (верно/неверно) с пояснением");
    if (cfg.tasks.cloze) tasks.push("cloze: 3 предложения из текста с ____ вместо целевого слова; answer — это слово");
    if (cfg.tasks.prod) tasks.push("production: 2 задания на пересказ/письмо на русском + образец на китайском");
    const taskLine = tasks.length ? tasks.join("; ") : "задания не нужны — все массивы заданий оставь пустыми";

    return `Составь учебный текст для чтения.

Урок: «${lesson.title}»
Уровень грамматики: ${cfg.level}
Жанр: ${GENRES[cfg.genre] || cfg.genre}
Тема/ситуация: ${cfg.topic || "придумай сам(а) ситуацию, в которой эти слова встречаются естественно"}
Длина: ${L.chars} иероглифов (только китайский текст, без переводов и заданий)

ЦЕЛЕВЫЕ СЛОВА (использовать все, естественно; это активная лексика урока):
${targetLines || "(нет)"}

ИЗВЕСТНЫЕ СЛОВА УЧЕНИКА (можно использовать свободно):
${knownLines || "(только слова урока)"}

ЗАДАНИЯ: ${taskLine}.

Верни JSON строго по схеме из системного сообщения.`;
  }

  /* ---------- API ---------- */
  function parseJson(content) {
    let t = str(content);
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    try { return JSON.parse(t); } catch (e) { /* дальше */ }
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) { /* ignore */ }
    }
    throw new Error("bad json");
  }

  function normalize(data) {
    if (!data || typeof data !== "object") throw new Error("Модель вернула не объект.");
    const paragraphs = arr(data.paragraphs).map(function (p) {
      if (typeof p === "string") return { zh: str(p), ru: "" };
      return { zh: str(p && p.zh), ru: str(p && p.ru) };
    }).filter(function (p) { return p.zh; });

    if (!paragraphs.length) throw new Error("В ответе нет текста (paragraphs).");

    const glossary = arr(data.glossary).map(function (g) {
      return { h: str(g && g.h), ru: str(g && g.ru), why: str(g && g.why) };
    }).filter(function (g) { return g.h; });

    const comprehension = arr(data.comprehension).map(function (q) {
      return {
        q_zh: str(q && q.q_zh), q_ru: str(q && q.q_ru),
        a_zh: str(q && q.a_zh), a_ru: str(q && q.a_ru)
      };
    }).filter(function (q) { return q.q_zh; });

    const trueFalse = arr(data.true_false).map(function (x) {
      const a = x && x.answer;
      const s = String(a == null ? "" : a).toLowerCase();
      return {
        s_zh: str(x && x.s_zh), s_ru: str(x && x.s_ru),
        answer: a === true || s === "true" || s === "верно" || s === "正确",
        why_ru: str(x && x.why_ru)
      };
    }).filter(function (x) { return x.s_zh; });

    const cloze = arr(data.cloze).map(function (x) {
      return { zh: str(x && x.zh), ru: str(x && x.ru), answer: str(x && x.answer) };
    }).filter(function (x) { return x.zh; });

    const production = arr(data.production).map(function (x) {
      return { prompt_ru: str(x && x.prompt_ru), sample_zh: str(x && x.sample_zh) };
    }).filter(function (x) { return x.prompt_ru; });

    const notes = arr(data.notes).map(function (n) {
      return { point_zh: str(n && n.point_zh), explain_ru: str(n && n.explain_ru) };
    }).filter(function (n) { return n.explain_ru; });

    return {
      title_zh: str(data.title_zh) || "无标题",
      title_ru: str(data.title_ru),
      paragraphs: paragraphs,
      glossary: glossary,
      comprehension: comprehension,
      true_false: trueFalse,
      cloze: cloze,
      production: production,
      notes: notes
    };
  }

  async function callDeepSeek(cfg, targets) {
    abortCtl = new AbortController();
    // max_tokens берём из api.js: там же учитывается режим рассуждений.
    const result = await window.HanziApi.requestJSON({
      system: SYSTEM_PROMPT,
      user: buildUserPrompt(targets, cfg),
      temperature: 1.0,
      signal: abortCtl.signal
    });
    return {
      data: normalize(result.data),
      partial: !!result.partial,
      finishReason: str(result.finishReason)
    };
  }

  /* ---------- генерация ---------- */
  async function generate(reuseTargets) {
    if (busy || !lesson) return;
    const cfg = readCfg();
    saveCfg();

    const typedKey = str(els.key.value);
    if (typedKey && window.HanziApi) window.HanziApi.setKey(typedKey);
    if (!window.HanziApi || !window.HanziApi.hasKey()) {
      openApi("Введите ключ DeepSeek — без него генерация не работает.");
      genError = "Нет API-ключа DeepSeek. Введите ключ в блоке «⚙️ Ключ DeepSeek и модель».";
      renderResult();
      return;
    }

    const targets = (reuseTargets && current && arr(current.targets).length)
      ? current.targets.slice()
      : pickTargets(cfg);
    if (!targets.length) {
      genError = "В уроке не нашлось слов для генерации.";
      renderResult();
      return;
    }

    busy = true;
    genError = "";
    lastRaw = "";
    lastMeta = null;
    els.genBtn.disabled = true;
    els.cancelBtn.hidden = false;
    els.status.className = "gen-status";
    els.status.textContent = "Генерирую…";
    renderResult();
    startTimer();

    try {
      const out = await callDeepSeek(cfg, targets);
      const data = out.data;
      current = {
        ts: Date.now(),
        cfg: cfg,
        targets: targets,
        data: data,
        partial: out.partial,
        finishReason: out.finishReason
      };
      saveLast();
      if (out.partial) {
        els.status.className = "gen-status err";
        els.status.textContent = `Готово, но с обрывом: ${targets.length} целевых слов, ${charCount(data.paragraphs)} иероглифов.`;
      } else {
        els.status.className = "gen-status ok";
        els.status.textContent = `Готово: ${targets.length} целевых слов, ${charCount(data.paragraphs)} иероглифов.`;
      }
    } catch (e) {
      if (e && e.name === "AbortError") {
        genError = "Генерация отменена.";
      } else {
        genError = (e && e.message) ? e.message : String(e);
      }
      if (e && e.raw) lastRaw = e.raw;
      lastMeta = {
        finishReason: (e && e.finishReason) || "",
        finishHint: (e && e.finishHint) || "",
        maxTokens: (e && e.maxTokens) || 0,
        usage: (e && e.usage) || null,
        reasoning: !!(e && e.reasoning),
        code: (e && e.code) || ""
      };
      els.status.className = "gen-status err";
      els.status.textContent = "Не получилось.";
    } finally {
      busy = false;
      abortCtl = null;
      stopTimer();
      els.genBtn.disabled = false;
      els.cancelBtn.hidden = true;
      renderResult();
      if (current) els.genBtn.textContent = "✨ Сгенерировать заново";
    }
  }

  function startTimer() {
    stopTimer();
    startedAt = Date.now();
    timer = setInterval(function () {
      const e = document.getElementById("gen-elapsed");
      if (e) e.textContent = fmtElapsed(Date.now() - startedAt);
      const p = document.getElementById("gen-phase");
      if (p) {
        const idx = Math.floor((Date.now() - startedAt) / 5000) % PHASES.length;
        p.textContent = PHASES[idx];
      }
    }, 500);
  }

  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  /* ---------- хранение последнего текста ---------- */
  function lastKey() {
    return LS_LAST + encodeURIComponent(lesson ? lesson.title : "lesson");
  }

  function saveLast() {
    if (!current) return;
    try { lsSet(lastKey(), JSON.stringify(current)); } catch (e) { /* ignore */ }
  }

  function loadLast() {
    try {
      const raw = lsGet(lastKey());
      if (!raw) return null;
      const c = JSON.parse(raw);
      if (!c || !c.data || !Array.isArray(c.data.paragraphs) || !c.data.paragraphs.length) return null;
      c.targets = arr(c.targets).filter(function (t) { return t && t.h; });
      return c;
    } catch (e) { return null; }
  }

  /* ---------- отрисовка ---------- */
  function renderResult() {
    if (!els.result) return;
    if (busy) {
      els.result.innerHTML = loadingHtml();
      return;
    }
    if (genError) {
      els.result.innerHTML = errorHtml(genError) +
        (current ? `<div class="hint" style="margin:10px 0 0">Предыдущий текст не потерян. <button class="btn ghost" data-dismiss-error type="button">Показать его</button></div>` : "");
      return;
    }
    if (!current) {
      els.result.innerHTML = emptyHtml();
      return;
    }
    try {
      els.result.innerHTML = textHtml(current);
    } catch (e) {
      els.result.innerHTML = errorHtml("Не удалось отобразить текст: " + ((e && e.message) || e));
    }
  }

  function emptyHtml() {
    const hasKey = window.HanziApi ? window.HanziApi.hasKey() : !!str(els.key.value);
    const knownN = knownWords().length;
    return `<div class="gen-empty">
      <div class="big">📖</div>
      <div>${hasKey ? "Текст ещё не сгенерирован" : "Введите ключ DeepSeek, чтобы генерировать тексты"}</div>
      <p class="hint">${hasKey
        ? `Выберите слова и нажмите «Сгенерировать текст». В основе — ${knownN} знакомых слов.`
        : "Ключ хранится только в этом браузере и не попадает в исходники."}</p>
      ${hasKey ? "" : `<button class="btn ghost" data-open-api type="button">⚙️ Ввести ключ</button>`}
    </div>`;
  }

  function loadingHtml() {
    return `<div class="loading-card">
      <div class="spinner"></div>
      <div class="gen-phase" id="gen-phase">${PHASES[0]}</div>
      <div class="hint">Модель пишет текст и задания. Обычно 15–45 секунд.</div>
      <div class="gen-elapsed" id="gen-elapsed">0:00</div>
      <button class="btn ghost" data-cancel type="button">Отменить</button>
    </div>`;
  }

  /* Обрезанный ответ виден как есть: начало + конец. Раньше показывались
     только первые 4000 символов, и обрыв выглядел «нормальным началом». */
  function rawPreview(raw) {
    const t = str(raw);
    if (!t) return "";
    if (t.length <= 4000) return t;
    const head = t.slice(0, 2500);
    const tail = t.slice(-1000);
    return head + `\n\n… [вырезано ${t.length - 3500} символов] …\n\n` + tail;
  }

  function errorMetaHtml() {
    if (!lastMeta) return "";
    const bits = [];
    if (lastMeta.finishReason) {
      bits.push(`finish_reason: <b>${esc(lastMeta.finishReason)}</b>` +
        (lastMeta.finishHint ? ` (${esc(lastMeta.finishHint)})` : ""));
    }
    if (lastMeta.maxTokens) bits.push(`max_tokens: ${lastMeta.maxTokens}`);
    if (lastMeta.usage && lastMeta.usage.completion_tokens) {
      bits.push(`сгенерировано токенов: ${lastMeta.usage.completion_tokens}`);
    }
    if (lastMeta.reasoning) bits.push("в ответе был reasoning_content");
    if (lastRaw) bits.push(`символов в ответе: ${str(lastRaw).length}`);
    if (!bits.length) return "";
    return `<div class="hint" style="margin:8px 0 0">${bits.join(" · ")}</div>`;
  }

  function errorHtml(msg) {
    return `<div class="err-card">
      <div class="err-title">Не удалось сгенерировать текст</div>
      <div class="err-msg">${esc(msg)}</div>
      ${errorMetaHtml()}
      ${lastRaw ? `<details><summary>Сырой ответ API</summary><pre>${esc(rawPreview(lastRaw))}</pre></details>` : ""}
      <div class="gen-actions" style="margin:12px 0 0">
        <button class="btn" data-regen type="button">Повторить</button>
        <button class="btn ghost" data-open-api type="button">Настройки API</button>
      </div>
    </div>`;
  }

  const PARTIAL_WARNING = `<div class="hint" style="margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412">⚠️ Модель остановилась на лимите ответа (finish_reason: length) — текст мог обрезаться, часть заданий может отсутствовать. Нажмите «Перегенерировать» или выключите рассуждения в настройках API.</div>`;

  function textHtml(cur) {
    const d = cur.data;
    const cfg = cur.cfg || {};
    const targets = arr(cur.targets);
    const paragraphs = arr(d.paragraphs);
    const chars = charCount(paragraphs);

    const counts = targets.map(function (t) {
      const s = paragraphs.map(function (p) { return p.zh; }).join("");
      const n = (s.match(new RegExp(reEsc(t.h), "g")) || []).length;
      return { h: t.h, p: t.p, ru: t.ru, n: n };
    });
    const used = counts.filter(function (t) { return t.n > 0; }).length;
    const missing = counts.filter(function (t) { return t.n === 0; });
    const pyAvailable = !!window.pinyinPro;
    const cls = ["text-card", ui.showPy ? "show-py" : "", ui.showRu ? "show-ru" : ""].filter(Boolean).join(" ");

    const parasHtml = paragraphs.map(function (p) {
      return `<div class="para">
        <div class="zh">${highlight(p.zh, targets)}<button class="speak-sm" data-speak="${escAttr(p.zh)}" title="Прослушать">🔊</button></div>
        <div class="py">${esc(pinyinOf(p.zh))}</div>
        <div class="ru">${esc(p.ru)}</div>
      </div>`;
    }).join("");

    const glossaryHtml = d.glossary.length
      ? `<div class="glossary">${d.glossary.map(function (g) {
        return `<button class="chip" data-speak="${escAttr(g.h)}" title="${escAttr(g.why)}">
          <b>${esc(g.h)}</b><span class="chip-py">${esc(pinyinOf(g.h))}</span><span class="chip-ru">${esc(g.ru)}</span>
        </button>`;
      }).join("")}</div>`
      : `<div class="hint">Новых слов нет — текст собран из знакомой лексики.</div>`;

    const notesHtml = d.notes.length
      ? `<div class="sec-title">Грамматика и употребление</div>
        <ul class="notes-list">${d.notes.map(function (n) {
        return `<li><span class="zh">${esc(n.point_zh)}</span> — ${esc(n.explain_ru)}</li>`;
      }).join("")}</ul>`
      : "";

    return `${cur.partial ? PARTIAL_WARNING : ""}<div class="${cls}">
      <div class="text-head">
        <div>
          <div class="text-title-zh">${esc(d.title_zh)}</div>
          <div class="text-title-ru">${esc(d.title_ru)}</div>
        </div>
        <div class="badges">
          <span class="badge">${esc(GENRES[cfg.genre] || cfg.genre || "текст")}</span>
          <span class="badge">${esc(cfg.level || "")}</span>
          <span class="badge">${chars} иероглифов</span>
          <span class="badge ${used === targets.length ? "ok" : "warn"}">Слова: ${used}/${targets.length}</span>
        </div>
      </div>

      <div class="text-toolbar">
        <button class="btn ghost ${ui.showPy ? "active" : ""}" data-toggle="py" type="button" ${pyAvailable ? "" : "disabled title=\"Локальный пиньинь не загрузился\""}>Пиньинь</button>
        <button class="btn ghost ${ui.showRu ? "active" : ""}" data-toggle="ru" type="button">Перевод</button>
        <button class="btn ghost" data-speak-all type="button">🔊 Весь текст</button>
        <button class="btn ghost" data-copy type="button">📋 Копировать</button>
        <button class="btn secondary" data-regen type="button">🔄 Перегенерировать</button>
        <button class="btn ghost" data-new type="button">🎲 Другие слова</button>
      </div>

      ${missing.length ? `<div class="miss-line">Не встретились целевые слова: ${missing.map(function (t) { return `<span class="zh">${esc(t.h)}</span>`; }).join(", ")}. Можно перегенерировать.</div>` : ""}

      <div class="paras">${parasHtml}</div>

      <div class="sec-title">Слова в тексте</div>
      ${glossaryHtml}

      ${notesHtml}

      ${tasksHtml(d)}

      <div class="text-foot">Сгенерировано ${esc(new Date(cur.ts).toLocaleString("ru-RU"))} · ${esc(window.HanziApi ? window.HanziApi.getModel() : (cfg.model || "deepseek-chat"))} · целевых слов: ${targets.length}</div>
    </div>`;
  }

  function tasksHtml(d) {
    let html = "";
    if (d.comprehension.length) {
      html += `<div class="task-card">
        <div class="task-title">📌 Вопросы по тексту</div>
        <ol class="q-list">${d.comprehension.map(function (q) {
        return `<li>
          <div class="zh">${esc(q.q_zh)}</div>
          <div class="ru">${esc(q.q_ru)}</div>
          <details class="ans"><summary>Показать ответ</summary>
            <div class="zh">${esc(q.a_zh)}</div>
            <div class="ru">${esc(q.a_ru)}</div>
          </details>
        </li>`;
      }).join("")}</ol>
      </div>`;
    }

    if (d.true_false.length) {
      html += `<div class="task-card">
        <div class="task-title">✅ Верно или неверно</div>
        <ol class="q-list">${d.true_false.map(function (x) {
        return `<li data-tf data-answer="${x.answer ? "true" : "false"}" data-why="${escAttr(x.why_ru)}">
          <div class="zh">${esc(x.s_zh)}</div>
          <div class="ru">${esc(x.s_ru)}</div>
          <div class="tf-btns">
            <button class="tf-btn" data-tf-pick="true" type="button">Верно</button>
            <button class="tf-btn" data-tf-pick="false" type="button">Неверно</button>
          </div>
          <div class="tf-feedback"></div>
        </li>`;
      }).join("")}</ol>
      </div>`;
    }

    if (d.cloze.length) {
      html += `<div class="task-card">
        <div class="task-title">✏️ Вставьте пропущенное слово</div>
        <ol class="q-list">${d.cloze.map(function (x) {
        return `<li>
          <div class="zh">${clozeHtml(x.zh)}</div>
          <div class="ru">${esc(x.ru)}</div>
          <details class="ans"><summary>Показать ответ</summary>
            <b class="zh">${esc(x.answer)}</b> <span class="pinyin">${esc(pinyinOf(x.answer))}</span>
          </details>
        </li>`;
      }).join("")}</ol>
      </div>`;
    }

    if (d.production.length) {
      html += `<div class="task-card">
        <div class="task-title">🖊️ Письмо и пересказ</div>
        <ol class="q-list">${d.production.map(function (x) {
        return `<li>
          <div>${esc(x.prompt_ru)}</div>
          <details class="ans"><summary>Образец ответа</summary><div class="zh">${esc(x.sample_zh)}</div></details>
        </li>`;
      }).join("")}</ol>
      </div>`;
    }
    return html ? `<div class="tasks">${html}</div>` : "";
  }

  function highlight(zh, targets) {
    let out = esc(zh);
    const words = Array.from(new Set(arr(targets).map(function (t) { return t.h; }).filter(Boolean)))
      .sort(function (a, b) { return b.length - a.length; });
    if (!words.length) return out;
    const re = new RegExp("(" + words.map(reEsc).join("|") + ")", "g");
    return out.replace(re, function (m) {
      return `<mark class="tw" data-h="${escAttr(m)}" title="Клик — озвучить и открыть карточку">${m}</mark>`;
    });
  }

  function clozeHtml(zh) {
    return esc(zh).replace(/_{2,}|＿{2,}|（\s*）/g, '<span class="blank">＿＿</span>');
  }

  /* ---------- обработчики результата ---------- */
  function onResultClick(e) {
    const t = e.target.closest("mark.tw, [data-toggle], [data-speak], [data-speak-all], [data-copy], [data-regen], [data-new], [data-cancel], [data-open-api], [data-dismiss-error], [data-tf-pick]");
    if (!t) return;

    if (t.matches("mark.tw")) {
      const h = t.getAttribute("data-h") || t.textContent;
      speak(h);
      openWordDetail(h);
      return;
    }
    if (t.hasAttribute("data-tf-pick")) { handleTf(t); return; }
    if (t.hasAttribute("data-toggle")) {
      if (t.getAttribute("data-toggle") === "py") {
        ui.showPy = !ui.showPy;
        const card = els.result.querySelector(".text-card");
        if (card) card.classList.toggle("show-py", ui.showPy);
        t.classList.toggle("active", ui.showPy);
      } else {
        ui.showRu = !ui.showRu;
        const card = els.result.querySelector(".text-card");
        if (card) card.classList.toggle("show-ru", ui.showRu);
        t.classList.toggle("active", ui.showRu);
      }
      saveUi();
      return;
    }
    if (t.hasAttribute("data-speak")) { speak(t.getAttribute("data-speak")); return; }
    if (t.hasAttribute("data-speak-all")) {
      if (current) speak(current.data.paragraphs.map(function (p) { return p.zh; }).join(""));
      return;
    }
    if (t.hasAttribute("data-copy")) { copyText(); return; }
    if (t.hasAttribute("data-regen")) { generate(!!current); return; }
    if (t.hasAttribute("data-new")) { generate(false); return; }
    if (t.hasAttribute("data-cancel")) { if (abortCtl) abortCtl.abort(); return; }
    if (t.hasAttribute("data-open-api")) { openApi(""); return; }
    if (t.hasAttribute("data-dismiss-error")) { genError = ""; renderResult(); return; }
  }

  function handleTf(btn) {
    const li = btn.closest("[data-tf]");
    if (!li || li.dataset.done === "1") return;
    li.dataset.done = "1";
    const answer = li.dataset.answer === "true";
    const picked = btn.getAttribute("data-tf-pick") === "true";

    li.querySelectorAll("[data-tf-pick]").forEach(function (b) {
      b.disabled = true;
      if ((b.getAttribute("data-tf-pick") === "true") === answer) b.classList.add("correct");
    });
    if (picked !== answer) btn.classList.add("wrong");

    const fb = li.querySelector(".tf-feedback");
    if (fb) {
      fb.className = "tf-feedback " + (picked === answer ? "ok" : "bad");
      fb.textContent = (picked === answer ? "✅ Верно. " : "❌ Неверно. ") + (li.dataset.why || "");
    }
  }

  function openApi(msg) {
    if (!els.apiBox) return;
    els.apiBox.open = true;
    if (els.key) els.key.focus();
    if (msg) {
      els.status.className = "gen-status err";
      els.status.textContent = msg;
    }
  }

  async function copyText() {
    if (!current) return;
    const d = current.data;
    const text = `${d.title_zh}\n${d.title_ru}\n\n` +
      d.paragraphs.map(function (p) { return p.zh; }).join("\n\n");
    const ok = await copyToClipboard(text);
    els.status.className = "gen-status " + (ok ? "ok" : "err");
    els.status.textContent = ok ? "Текст скопирован." : "Не удалось скопировать.";
    setTimeout(function () {
      if (els.status.textContent === "Текст скопирован.") {
        els.status.textContent = "";
        els.status.className = "gen-status";
      }
    }, 2500);
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fallback */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ---------- карточка слова по клику ---------- */
  let modalEl = null;
  let modalKey = null;

  function closeWordDetail() {
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }
    if (modalKey) {
      document.removeEventListener("keydown", modalKey);
      modalKey = null;
    }
    document.body.style.overflow = "";
  }

  function findWord(h) {
    if (lesson && lesson.words) {
      const found = lesson.words.find(function (w) { return w.h === h; });
      if (found) return found;
    }
    if (window.HanziStore) {
      const known = window.HanziStore.getKnown().find(function (w) { return w.h === h; });
      if (known) return known;
    }
    return { h: h, p: "", ru: "", ex: [], confusables: [] };
  }

  function openInDict(h) {
    if (window.switchPanel) window.switchPanel("dict");
    setTimeout(function () {
      const cards = document.querySelectorAll("#dict .card");
      const card = Array.from(cards).find(function (c) { return c.getAttribute("data-word") === h; });
      if (!card) return;
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("flash");
      setTimeout(function () { card.classList.remove("flash"); }, 1900);
    }, 80);
  }

  function archLink(h, label) {
    return window.HanziLinks ? window.HanziLinks.archLink(h, label) : "";
  }

  function wordModalHtml(w) {
    const ex = arr(w.ex);
    const conf = arr(w.confusables);
    const prod = w.production || {};
    let html = `<div class="wm-head">
      <span class="wm-hanzi">${esc(w.h)}</span>${archLink(w.h, "Arch ↗")}
      <button class="wm-speak" data-wm-speak type="button" title="Прослушать">🔊</button>
      <span class="wm-pinyin">${esc(w.p)}</span>
      <span class="wm-ru">${esc(w.ru)}</span>
    </div>`;

    if (w.hsk) html += `<div class="wm-sec"><span class="badge">${esc(w.hsk)}</span></div>`;
    if (w.note) html += `<div class="note">💡 ${esc(w.note)}</div>`;

    if (ex.length) {
      html += `<div class="wm-sec"><div class="wm-sec-title">Примеры</div><ul class="wm-examples">`;
      ex.forEach(function (e) {
        html += `<li><span class="zh">${esc(e.zh)}</span> <button class="speak-sm" type="button" data-wm-example="${escAttr(e.zh)}" title="Прослушать">🔊</button><div class="ru">${esc(e.ru)}</div></li>`;
      });
      html += `</ul></div>`;
    }
    if (w.structure) html += `<div class="wm-sec"><div class="wm-sec-title">Этимология</div><div class="wm-text">${esc(w.structure)}</div></div>`;
    if (w.mnemonic) html += `<div class="wm-sec"><div class="wm-sec-title">Мнемоника</div><div class="wm-text">${esc(w.mnemonic)}</div></div>`;
    if (w.usage) html += `<div class="wm-sec"><div class="wm-sec-title">Употребление</div><div class="wm-text">${esc(w.usage)}</div></div>`;
    if (conf.length) {
      html += `<div class="wm-sec"><div class="wm-sec-title">Похожие (形近字)</div><ul class="wm-conf">`;
      conf.forEach(function (c) {
        const linked = archLink(c.h, c.h);
        html += `<li><span class="zh">${linked || esc(c.h)}</span> <span class="pinyin">${esc(c.p)}</span> — ${esc(c.diff)}</li>`;
      });
      html += `</ul></div>`;
    }
    if (prod.syn || prod.sem || prod.comm) {
      html += `<div class="wm-sec"><div class="wm-sec-title">Задание</div><ol class="prod">`;
      if (prod.syn) html += `<li><b>Синтаксис:</b> ${esc(prod.syn)}</li>`;
      if (prod.sem) html += `<li><b>Смысл:</b> ${esc(prod.sem)}</li>`;
      if (prod.comm) html += `<li><b>Коммуникатив:</b> ${esc(prod.comm)}</li>`;
      html += `</ol></div>`;
    }
    if (!ex.length && !w.structure && !w.mnemonic && !w.usage && !conf.length) {
      html += `<div class="wm-sec hint">Карточка ещё не заполнена — можно сгенерировать её во вкладке «Карточки».</div>`;
    }
    html += `<div class="wm-actions">
      <button class="btn" type="button" data-wm-dict>📖 Открыть в словаре</button>
      <button class="btn ghost" type="button" data-wm-close>Закрыть</button>
    </div>`;
    return html;
  }

  function openWordDetail(h) {
    const word = findWord(h);
    if (!word) return;
    closeWordDetail();
    const backdrop = document.createElement("div");
    backdrop.className = "word-modal-backdrop";
    backdrop.innerHTML = `<div class="word-modal" role="dialog" aria-modal="true" aria-label="${escAttr(word.h)}">${wordModalHtml(word)}<button class="wm-close" type="button" data-wm-close aria-label="Закрыть">×</button></div>`;
    document.body.appendChild(backdrop);
    document.body.style.overflow = "hidden";
    modalEl = backdrop;

    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) closeWordDetail();
    });
    backdrop.querySelectorAll("[data-wm-close]").forEach(function (b) {
      b.addEventListener("click", closeWordDetail);
    });
    backdrop.querySelectorAll("[data-wm-speak]").forEach(function (b) {
      b.addEventListener("click", function () { speak(word.h); });
    });
    backdrop.querySelectorAll("[data-wm-example]").forEach(function (b) {
      b.addEventListener("click", function () { speak(b.getAttribute("data-wm-example")); });
    });
    const dictBtn = backdrop.querySelector("[data-wm-dict]");
    if (dictBtn) {
      dictBtn.addEventListener("click", function () {
        closeWordDetail();
        openInDict(word.h);
      });
    }
    modalKey = function (e) {
      if (e.key === "Escape") closeWordDetail();
    };
    document.addEventListener("keydown", modalKey);
    const close = backdrop.querySelector(".wm-close");
    if (close) close.focus();
  }

  window.TextReader = { setLesson: setLesson };
})();
