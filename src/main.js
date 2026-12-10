"use strict";

/* ============ УТИЛИТЫ ============ */
function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function escAttr(v) { return esc(v); }

function plural(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function formatLearnedAt(value) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "";
  try {
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  } catch (e) {
    return "";
  }
}

function lessonStatus(l) {
  return l && l.status === "learned" ? "learned" : "learning";
}

/* ============ ТЕКУЩИЙ УРОК ============ */
let currentLesson = window.HanziStore ? window.HanziStore.getLesson() : null;

function lessonGroups(lesson) {
  const gs = [];
  (lesson.words || []).forEach(w => {
    const g = w.grp || "Без темы";
    if (!gs.includes(g)) gs.push(g);
  });
  return gs;
}

function speak(text) {
  try {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.rate = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch (e) { /* тихо */ }
}

/* ============ СЛОВАРЬ ============ */
function renderDict() {
  const el = document.getElementById("dict-list") || document.getElementById("dict");
  if (!el) return;
  if (!currentLesson || !currentLesson.words || !currentLesson.words.length) {
    el.innerHTML = `<div class="empty"><div class="big">🗂️</div><p>В этом списке пока нет слов. Импортируйте список во вкладке «💾 Данные» или сгенерируйте карточки.</p></div>`;
    return;
  }
  let html = "";
  lessonGroups(currentLesson).forEach(g => {
    const ws = currentLesson.words.filter(w => (w.grp || "Без темы") === g);
    html += `<div class="grp-title">${esc(g)}</div>`;
    ws.forEach(w => {
      const arch = window.HanziLinks ? window.HanziLinks.archLink(w.h, "Arch ↗") : "";
      html += `<div class="card" data-word="${escAttr(w.h)}">
        <div class="head">
          <span class="hanzi">${esc(w.h)}</span>${arch}
          <button class="speak" data-speak="${escAttr(w.h)}" title="Прослушать (zh-CN)">🔊</button>
          <span class="pinyin">${esc(w.p)}</span>
          <span class="ru">${esc(w.ru)}</span>
        </div>`;
      if (w.ex && w.ex.length) {
        html += `<div class="exs">`;
        w.ex.forEach(e => {
          html += `<div class="ex"><div class="zh">${esc(e.zh)} <button class="speak-sm" data-speak="${escAttr(e.zh)}" title="Прослушать">🔊</button></div><div class="ru">${esc(e.ru)}</div></div>`;
        });
        html += `</div>`;
      }
      if (w.note) html += `<div class="note">💡 ${esc(w.note)}</div>`;
      const hasExtra = w.structure || w.mnemonic || w.usage || (w.confusables && w.confusables.length) || w.production;
      if (hasExtra) {
        html += `<details class="breakdown"><summary>🔍 Разбор и варианты</summary>`;
        if (w.structure) html += `<div class="bd"><b>Этимология:</b> ${esc(w.structure)}</div>`;
        if (w.mnemonic) html += `<div class="bd"><b>Мнемоника:</b> ${esc(w.mnemonic)}</div>`;
        if (w.usage) html += `<div class="bd"><b>Употребление:</b> ${esc(w.usage)}</div>`;
        html += `<div class="bd fonts-row"><b>Шрифты:</b>
          <span class="fz" style="font-family:'Songti SC','STSong','SimSun',serif">${esc(w.h)}</span>
          <span class="fz" style="font-family:'PingFang SC','Heiti SC','Microsoft YaHei',sans-serif">${esc(w.h)}</span>
          <span class="fz" style="font-family:'Kaiti SC','STKaiti','KaiTi',cursive">${esc(w.h)}</span>
        </div>`;
        if (w.confusables && w.confusables.length) {
          html += `<div class="bd"><b>Похожие (形近字):</b><ul class="conf">`;
          w.confusables.forEach(c => {
            const linked = window.HanziLinks ? window.HanziLinks.archLink(c.h, c.h) : "";
            html += `<li><span class="zh">${linked || esc(c.h)}</span> <span class="pinyin">${esc(c.p)}</span> — ${esc(c.diff)}</li>`;
          });
          html += `</ul></div>`;
        }
        if (w.production) {
          html += `<div class="bd"><b>✍️ Задание — составь предложения:</b><ol class="prod">`;
          if (w.production.syn) html += `<li><b>Синтаксис:</b> ${esc(w.production.syn)}</li>`;
          if (w.production.sem) html += `<li><b>Смысл:</b> ${esc(w.production.sem)}</li>`;
          if (w.production.comm) html += `<li><b>Коммуникатив:</b> ${esc(w.production.comm)}</li>`;
          html += `</ol></div>`;
        }
        html += `</details>`;
      }
      html += `</div>`;
    });
  });
  el.innerHTML = html;
}

/* ============ ТЕСТ ============ */
const QUIZ_SIZE = 10;
let quiz = [];
let qIndex = 0;
let qScore = 0;
let qAnswered = false;

function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pickDistractors(correct, n) { return shuffle(currentLesson.words.filter(w => w.h !== correct.h)).slice(0, n); }

function buildQuiz() {
  const pool = shuffle(currentLesson.words).slice(0, QUIZ_SIZE);
  quiz = pool.map(w => {
    const r = Math.random();
    const hasEx = w.ex && w.ex.length;
    if (hasEx && r < 0.34) {
      const ex = w.ex[0];
      const sentence = ex.zh.replace(w.h, "____");
      const opts = shuffle([w].concat(pickDistractors(w, 3)));
      return { type: "cloze", word: w, prompt: sentence, ex: ex, opts, answer: w.h };
    } else if (r < 0.67) {
      const opts = shuffle([w].concat(pickDistractors(w, 3)));
      return { type: "ru2zh", word: w, prompt: w.ru, opts, answer: w.h };
    } else {
      const opts = shuffle([w].concat(pickDistractors(w, 3)));
      return { type: "zh2ru", word: w, prompt: w.h, opts, answer: w.ru };
    }
  });
  qIndex = 0; qScore = 0; qAnswered = false;
}

function renderQuizStart() {
  const el = document.getElementById("quiz");
  const n = Math.min(QUIZ_SIZE, currentLesson.words.length);
  el.innerHTML = `<div class="start">
    <p>${n} вопросов: пропуски в предложениях и перевод в обе стороны.</p>
    <button class="btn" onclick="startQuiz()">Начать тест</button>
  </div>`;
}

function startQuiz() { buildQuiz(); renderQuestion(); }

function renderQuestion() {
  const el = document.getElementById("quiz");
  const q = quiz[qIndex];
  qAnswered = false;

  let promptHtml = "";
  if (q.type === "cloze") {
    promptHtml = `<div class="q-prompt"><div class="zh big">${esc(q.prompt)}</div>
      <div class="ru">${esc(q.ex.ru)}</div>
      <div class="hint-line">Вставь пропущенное слово</div></div>`;
  } else if (q.type === "ru2zh") {
    promptHtml = `<div class="q-prompt"><div class="ru">${esc(q.prompt)}</div>
      <div class="hint-line">Выбери правильный китайский вариант</div></div>`;
  } else {
    promptHtml = `<div class="q-prompt"><div class="zh big">${esc(q.prompt)}</div>
      <div class="pinyin">${esc(q.word.p)}</div>
      <div class="hint-line">Выбери правильный перевод</div></div>`;
  }

  let optsHtml = "";
  q.opts.forEach(o => {
    const label = (q.type === "zh2ru") ? esc(o.ru) : `<span class="zh">${esc(o.h)}</span> <span class="pinyin">${esc(o.p)}</span>`;
    optsHtml += `<button class="opt" data-h="${escAttr(o.h)}" onclick="answerQuiz(this)">${label}</button>`;
  });

  el.innerHTML = `
    <div class="quiz-bar">
      <div class="quiz-progress"><div style="width:${(qIndex / quiz.length) * 100}%"></div></div>
      <div class="quiz-count">${qIndex + 1} / ${quiz.length} · ${qScore} ✓</div>
    </div>
    <div class="q">
      <div class="q-type">${q.type === "cloze" ? "Пропуск в предложении" : q.type === "ru2zh" ? "Перевод: русский → китайский" : "Перевод: китайский → русский"}</div>
      ${promptHtml}
      <div class="opts">${optsHtml}</div>
      <div class="feedback" id="fb"></div>
      <button class="btn next-btn" id="next" onclick="nextQuiz()">Дальше →</button>
    </div>`;
}

function answerQuiz(btn) {
  if (qAnswered) return;
  qAnswered = true;
  const q = quiz[qIndex];
  const picked = btn.getAttribute("data-h");
  const isCorrect = (q.type === "zh2ru") ? (btn.textContent.trim() === q.answer) : (picked === q.answer);

  const fb = document.getElementById("fb");
  document.querySelectorAll(".opt").forEach(o => {
    o.disabled = true;
    const h = o.getAttribute("data-h");
    if (q.type === "zh2ru") {
      if (o.textContent.trim() === q.answer) o.classList.add("correct");
    } else if (h === q.answer) o.classList.add("correct");
  });
  if (!isCorrect) btn.classList.add("wrong");

  if (isCorrect) {
    qScore++;
    fb.className = "feedback ok";
    fb.textContent = "✅ Верно!";
  } else {
    fb.className = "feedback bad";
    fb.textContent = `❌ Неверно. Правильно: ${q.answer}${q.type === "zh2ru" ? "" : " — " + q.word.ru}`;
  }
  document.getElementById("next").classList.add("show");
}

function nextQuiz() {
  qIndex++;
  if (qIndex >= quiz.length) { renderResult(); } else { renderQuestion(); }
}

function renderResult() {
  const el = document.getElementById("quiz");
  const pct = Math.round(qScore / quiz.length * 100);
  const msg = pct === 100 ? "Идеально! 🎉" : pct >= 80 ? "Отлично!" : pct >= 60 ? "Хорошо, есть куда расти." : "Ничего, повтори словарь и попробуй ещё.";
  el.innerHTML = `<div class="result">
    <div class="score">${qScore} / ${quiz.length}</div>
    <p>${msg}</p>
    <button class="btn" onclick="startQuiz()">Пройти ещё раз</button>
    <button class="btn secondary" onclick="switchPanel('dict')">К словарю</button>
  </div>`;
}

/* ============ ЭКСПОРТ В ANKI (AnkiConnect) ============ */
const ANKI_URL = "http://127.0.0.1:8766";
const ANKI_MODEL = "Простая";               // существующий тип заметки
const ANKI_DECK = "Китайский";              // существующая колода
const ANKI_TAGS = ["Демо", "Демо::Знакомство"]; // поменяй под свой урок

async function ankiCall(action, params) {
  const res = await fetch(ANKI_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, version: 6, params })
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

function ankiExample(w) {
  const list = (w.ankiExs && w.ankiExs.length) ? w.ankiExs : (w.ex || []);
  return list.map(e => `${e.zh} — ${e.ru}`).join("<br>");
}

function ankiNotes(w) {
  const parts = [];
  if (w.mnemonic) parts.push(`Мнемоника: ${w.mnemonic}`);
  if (w.usage) parts.push(w.usage);
  if (w.confusables && w.confusables.length) {
    parts.push("形近字: " + w.confusables.map(c => `${c.h} (${c.p}) — ${c.diff}`).join("<br>"));
  }
  if (w.production) {
    const p = [];
    if (w.production.syn) p.push(`Синтаксис: ${w.production.syn}`);
    if (w.production.sem) p.push(`Смысл: ${w.production.sem}`);
    if (w.production.comm) p.push(`Коммуникатив: ${w.production.comm}`);
    if (p.length) parts.push("Задание (составь предложения):<br>" + p.join("<br>"));
  }
  return parts.join("<br>");
}

function noteFields(w) {
  return {
    "Иероглиф": w.h,
    "Пиньинь": w.p,
    "Значение": w.ru,
    "Примеры": ankiExample(w),
    "Этимология": w.structure || "",
    "Заметки": ankiNotes(w),
    "Тэги": ""
  };
}

async function exportToAnki() {
  const status = document.getElementById("export-status");
  status.className = "export-status";
  status.textContent = "Проверяю AnkiConnect…";
  try {
    await ankiCall("deckNames", {});
    const decks = await ankiCall("deckNames", {});
    if (!decks.includes(ANKI_DECK)) await ankiCall("createDeck", { deck: ANKI_DECK });

    const existingIds = await ankiCall("findNotes", { query: "deck:" + JSON.stringify(ANKI_DECK) });
    const existing = new Set();
    if (existingIds.length) {
      const infos = await ankiCall("notesInfo", { notes: existingIds });
      infos.forEach(n => { const f = n.fields && n.fields["Иероглиф"] && n.fields["Иероглиф"].value; if (f) existing.add(f); });
    }

    const notes = [];
    let skipped = 0;
    currentLesson.words.forEach(w => {
      if (existing.has(w.h)) { skipped++; return; }
      notes.push({ deckName: ANKI_DECK, modelName: ANKI_MODEL, fields: noteFields(w), tags: ANKI_TAGS });
    });

    if (!notes.length) {
      status.className = "export-status ok";
      status.textContent = `Все карточки уже в Anki (${skipped} шт.), нового нет.`;
      return;
    }
    const res = await ankiCall("addNotes", { notes });
    const added = Array.isArray(res) ? res.filter(r => r !== null).length : notes.length;
    status.className = "export-status ok";
    status.textContent = `Добавлено ${added} карточек, пропущено (уже было) ${skipped}.`;
  } catch (e) {
    status.className = "export-status err";
    status.textContent = "Ошибка: " + (e && e.message ? e.message : e) + ". Anki запущен? AnkiConnect на порту 8766?";
  }
}

/* ============ НАВИГАЦИЯ ============ */
function switchPanel(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.panel === name));
  document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
  document.getElementById(name).classList.add("active");
  if (name === "quiz") renderQuizStart();
}

let lessonActionMessage = "";

function populateLessonSelect() {
  const sel = document.getElementById("lesson-select");
  if (!sel || !window.HanziStore) return;
  const lessons = window.HanziStore.getLessons();
  const active = window.HanziStore.getActiveIndex();
  sel.innerHTML = lessons.map((l, i) => {
    const icon = lessonStatus(l) === "learned" ? "✅" : "📖";
    const count = (l.words || []).length;
    return `<option value="${i}">${icon} ${i + 1}. ${esc(l.title)} · ${count}</option>`;
  }).join("");
  sel.value = String(active);

  const prev = document.getElementById("lesson-prev");
  const next = document.getElementById("lesson-next");
  const busy = !!(window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy());
  if (sel) sel.disabled = busy;
  if (prev) prev.disabled = busy || active <= 0;
  if (next) next.disabled = busy || active >= lessons.length - 1;

  const l = currentLesson || window.HanziStore.getLesson();
  const words = (l && l.words) || [];
  const groups = lessonGroups(l).length;
  const known = window.HanziStore.getKnown().length;
  const countEl = document.getElementById("lesson-count");
  if (countEl) {
    countEl.textContent = `Список ${active + 1} из ${lessons.length} · ${words.length} ${plural(words.length, "слово", "слова", "слов")} · ${groups} ${plural(groups, "тема", "темы", "тем")} · известно ${known}`;
  }
  renderLessonActions();
}

function renderLessonActions() {
  const el = document.getElementById("lesson-actions");
  if (!el) return;
  const l = currentLesson || (window.HanziStore ? window.HanziStore.getLesson() : null);
  if (!l) { el.innerHTML = ""; return; }
  const status = lessonStatus(l);
  const words = (l.words || []).length;
  const date = formatLearnedAt(l.learnedAt);
  const busy = !!(window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy());
  let html = "";

  if (!words) {
    html += `<span class="pill">Пустой список</span>`;
  } else if (status === "learned") {
    html += `<span class="pill learned">✅ Выучен${date ? " · " + esc(date) : ""}</span>`;
    html += `<span class="lesson-note">слова уже в «Известных»</span>`;
  } else {
    html += `<span class="pill learning">📖 Изучается</span>`;
    html += `<button class="btn ghost btn-sm" type="button" onclick="markCurrentLessonLearned()"${busy ? " disabled" : ""}>✅ Список выучен</button>`;
  }
  if (lessonActionMessage) html += `<span class="lesson-action-msg">${esc(lessonActionMessage)}</span>`;
  el.innerHTML = html;
}

function markCurrentLessonLearned() {
  if (!window.HanziStore) return;
  if (window.HanziDictEnrich && window.HanziDictEnrich.isBusy && window.HanziDictEnrich.isBusy()) return;
  const l = window.HanziStore.getLesson();
  const words = (l && l.words) || [];
  if (!words.length || lessonStatus(l) === "learned") return;
  const title = l.title || "список";
  if (!window.confirm(`Добавить ${words.length} ${plural(words.length, "слово", "слова", "слов")} списка «${title}» в известные? Слова останутся в списке для повторения.`)) return;
  const r = window.HanziStore.markLessonLearned(window.HanziStore.getActiveIndex());
  lessonActionMessage = `+${r.added} в известные (всего ${r.total})`;
  renderLessonActions();
  setTimeout(function () {
    lessonActionMessage = "";
    renderLessonActions();
  }, 7000);
}

function stepLesson(delta) {
  if (!window.HanziStore) return;
  const i = window.HanziStore.getActiveIndex() + delta;
  const lessons = window.HanziStore.getLessons();
  if (i < 0 || i >= lessons.length) return;
  lessonActionMessage = "";
  window.HanziStore.setActiveLesson(i);
}

function initLessonPicker() {
  const sel = document.getElementById("lesson-select");
  if (!sel) return;
  sel.addEventListener("change", function () {
    lessonActionMessage = "";
    window.HanziStore.setActiveLesson(+sel.value);
  });
  const prev = document.getElementById("lesson-prev");
  const next = document.getElementById("lesson-next");
  if (prev) prev.addEventListener("click", function () { stepLesson(-1); });
  if (next) next.addEventListener("click", function () { stepLesson(1); });
}

function onStoreChange() {
  currentLesson = window.HanziStore.getLesson();
  populateLessonSelect();
  renderDict();
  renderQuizStart();
  if (window.TextReader) window.TextReader.setLesson(currentLesson);
  if (window.CardGenerator && window.CardGenerator.refresh) window.CardGenerator.refresh();
  if (window.HanziDictEnrich && window.HanziDictEnrich.refresh) window.HanziDictEnrich.refresh();
  if (window.DataPanel && window.DataPanel.refresh) window.DataPanel.refresh();
}

function onEnrichBusy() {
  if (!window.HanziStore) return;
  currentLesson = window.HanziStore.getLesson();
  populateLessonSelect();
  renderLessonActions();
  if (window.DataPanel && window.DataPanel.refresh) window.DataPanel.refresh();
}

function init() {
  if (!window.HanziStore) {
    const el = document.getElementById("dict-list") || document.getElementById("dict");
    if (el) el.innerHTML = `<div class="empty"><p>Не загрузился слой данных (src/store.js).</p></div>`;
    return;
  }
  currentLesson = window.HanziStore.getLesson();
  window.HanziStore.subscribe(onStoreChange);
  window.addEventListener("hanzi:enrich", onEnrichBusy);
  initLessonPicker();
  populateLessonSelect();
  renderDict();
  renderQuizStart();

  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () { switchPanel(t.dataset.panel); });
  });

  const dict = document.getElementById("dict");
  if (dict) {
    dict.addEventListener("click", function (e) {
      const b = e.target.closest("[data-speak]");
      if (b) speak(b.getAttribute("data-speak"));
    });
  }

  if (window.TextReader) window.TextReader.setLesson(currentLesson);
  if (window.CardGenerator) window.CardGenerator.init();
  if (window.HanziDictEnrich) window.HanziDictEnrich.init();
  if (window.DataPanel) window.DataPanel.init();
}

window.switchPanel = switchPanel;
window.markCurrentLessonLearned = markCurrentLessonLearned;

init();
