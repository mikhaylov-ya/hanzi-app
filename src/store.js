/* ============================================================
   Слой данных (localStorage + seed).

   Единственное место, где живут уроки и известные слова.
   UI-модули читают данные отсюда и подписываются на изменения.

   Seed: data/lessons.js (LESSONS), data/known-words.js (KNOWN_WORDS).
   Пользовательские данные: localStorage "hanzi.data.v1".
   ============================================================ */
"use strict";

(function () {
  const KEY = "hanzi.data.v1";

  function clone(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; }
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return v == null ? "" : String(v).trim(); }

  function word(w) {
    const out = Object.assign({}, w);
    out.h = str(w && w.h);
    out.p = str(w && w.p);
    out.ru = str(w && w.ru);
    out.grp = str(w && w.grp) || "Без темы";
    if (!Array.isArray(out.ex)) out.ex = [];
    if (!Array.isArray(out.ankiExs)) out.ankiExs = [];
    if (!Array.isArray(out.confusables)) out.confusables = [];
    if (out.production && typeof out.production !== "object") out.production = null;
    ["note", "structure", "mnemonic", "usage", "hsk"].forEach(function (k) {
      if (out[k] == null) out[k] = "";
      else out[k] = String(out[k]);
    });
    out.ex = out.ex.filter(function (e) { return e && str(e.zh); }).map(function (e) {
      return { zh: str(e.zh), ru: str(e.ru) };
    });
    out.ankiExs = out.ankiExs.filter(function (e) { return e && str(e.zh); }).map(function (e) {
      return { zh: str(e.zh), ru: str(e.ru) };
    });
    out.confusables = out.confusables.filter(function (c) { return c && str(c.h); }).map(function (c) {
      return { h: str(c.h), p: str(c.p), diff: str(c.diff) };
    });
    return out;
  }

  function lesson(l) {
    const status = l && l.status === "learned" ? "learned" : "learning";
    return {
      title: str(l && l.title) || "Мой урок",
      status: status,
      learnedAt: status === "learned" ? str(l && l.learnedAt) : "",
      words: dedupe(arr(l && l.words).map(word).filter(function (w) { return w.h; }))
    };
  }

  function dedupe(words) {
    const seen = new Set();
    const out = [];
    words.forEach(function (w) {
      if (!w.h || seen.has(w.h)) return;
      seen.add(w.h);
      out.push(w);
    });
    return out;
  }

  function seed() {
    const lessons = (typeof LESSONS !== "undefined" && Array.isArray(LESSONS)) ? LESSONS : [];
    const known = (typeof KNOWN_WORDS !== "undefined" && Array.isArray(KNOWN_WORDS)) ? KNOWN_WORDS : [];
    return {
      version: 2,
      lessons: lessons.map(lesson),
      known: dedupe(known.map(function (w) {
        return { h: str(w && w.h), p: str(w && w.p), ru: str(w && w.ru) };
      }).filter(function (w) { return w.h; })),
      activeLesson: 0
    };
  }

  function sanitize(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {
      version: 2,
      lessons: arr(raw.lessons).map(lesson).filter(function (l) { return l.words.length; }),
      known: dedupe(arr(raw.known).map(function (w) {
        return { h: str(w && w.h), p: str(w && w.p), ru: str(w && w.ru) };
      }).filter(function (w) { return w.h; })),
      activeLesson: Math.max(0, parseInt(raw.activeLesson, 10) || 0)
    };
    if (!out.lessons.length) out.lessons = [lesson({ title: "Мой урок", words: [] })];
    out.activeLesson = Math.min(out.activeLesson, out.lessons.length - 1);
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      return sanitize(JSON.parse(raw));
    } catch (e) { return null; }
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  let state = load() || seed();
  const listeners = new Set();

  function emit(type) {
    const detail = { type: type || "change", state: state };
    listeners.forEach(function (fn) {
      try { fn(detail); } catch (e) { /* не роняем UI из-за одного подписчика */ }
    });
    try { window.dispatchEvent(new CustomEvent("hanzi:change", { detail: detail })); } catch (e) { /* ignore */ }
  }

  function commit(type) {
    persist();
    emit(type);
  }

  function mergeKnownInto(words) {
    const map = new Map(state.known.map(function (w) { return [w.h, w]; }));
    arr(words).forEach(function (w) {
      const h = str(w && w.h);
      if (!h) return;
      const cur = map.get(h) || { h: h, p: "", ru: "" };
      if (!cur.p && w.p) cur.p = str(w.p);
      if (!cur.ru && w.ru) cur.ru = str(w.ru);
      map.set(h, cur);
    });
    state.known = Array.from(map.values());
    return state.known.length;
  }

  function clampIndex(index) {
    return Math.max(0, Math.min(parseInt(index, 10) || 0, state.lessons.length - 1));
  }

  const api = {
    getState: function () { return state; },
    getLessons: function () { return state.lessons; },
    getLesson: function () { return state.lessons[state.activeLesson] || state.lessons[0]; },
    getActiveIndex: function () { return state.activeLesson; },
    getKnown: function () { return state.known; },

    setActiveLesson: function (index) {
      const i = Math.max(0, Math.min(parseInt(index, 10) || 0, state.lessons.length - 1));
      state.activeLesson = i;
      commit("lesson");
    },

    replaceActiveLesson: function (title, words) {
      state.lessons[state.activeLesson] = lesson({ title: title, words: words });
      commit("lesson");
      return state.lessons[state.activeLesson];
    },

    addLesson: function (title, words) {
      state.lessons.push(lesson({ title: title, words: words }));
      state.activeLesson = state.lessons.length - 1;
      commit("lesson");
      return state.lessons[state.activeLesson];
    },

    setLessonWords: function (words) {
      const l = api.getLesson();
      l.words = dedupe(arr(words).map(word).filter(function (w) { return w.h; }));
      commit("lesson");
      return l;
    },

    /* Сохранение по захваченному списку: генератор не должен писать
       в другой список, если пользователь переключился во время разбора. */
    setLessonWordsAt: function (index, title, words) {
      const i = clampIndex(index);
      const l = state.lessons[i];
      if (!l) return null;
      if (title && l.title !== title) return null;
      l.words = dedupe(arr(words).map(word).filter(function (w) { return w.h; }));
      commit("lesson");
      return l;
    },

    setLessons: function (lessons) {
      state.lessons = arr(lessons).map(lesson).filter(function (l) { return l.words.length; });
      if (!state.lessons.length) state.lessons = [lesson({ title: "Мой урок", words: [] })];
      state.activeLesson = Math.min(state.activeLesson, state.lessons.length - 1);
      commit("lesson");
    },

    setKnown: function (words) {
      state.known = dedupe(arr(words).map(function (w) {
        return { h: str(w && w.h), p: str(w && w.p), ru: str(w && w.ru) };
      }).filter(function (w) { return w.h; }));
      commit("known");
      return state.known;
    },

    mergeKnown: function (words) {
      mergeKnownInto(words);
      commit("known");
      return state.known;
    },

    markLessonLearned: function (index) {
      const i = clampIndex(index);
      const l = state.lessons[i];
      if (!l) return { added: 0, total: state.known.length, lesson: null };
      const before = state.known.length;
      mergeKnownInto(l.words);
      l.status = "learned";
      if (!l.learnedAt) l.learnedAt = new Date().toISOString();
      commit("lesson");
      return { added: state.known.length - before, total: state.known.length, lesson: l };
    },

    exportBackup: function () { return clone(state); },

    importBackup: function (raw) {
      const data = raw && raw.data ? raw.data : raw;
      const next = sanitize(data);
      if (!next) throw new Error("Не удалось прочитать резервную копию.");
      state = next;
      commit("restore");
      return state;
    },

    resetToSeed: function () {
      state = seed();
      commit("reset");
      return state;
    },

    subscribe: function (fn) {
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    },

    stats: function () {
      const l = api.getLesson();
      const complete = arr(l && l.words).filter(function (w) {
        const ex = (w.ankiExs && w.ankiExs.length) ? w.ankiExs : (w.ex || []);
        const prod = w.production && (w.production.syn || w.production.sem || w.production.comm);
        return !!(w.structure && w.mnemonic && w.usage && ex.length >= 3 && prod && (w.confusables || []).length >= 2);
      }).length;
      return {
        lessons: state.lessons.length,
        learned: state.lessons.filter(function (l) { return l.status === "learned"; }).length,
        learning: state.lessons.filter(function (l) { return l.status !== "learned"; }).length,
        words: arr(l && l.words).length,
        complete: complete,
        known: state.known.length,
        storage: (function () { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } })()
      };
    }
  };

  window.HanziStore = api;
})();
