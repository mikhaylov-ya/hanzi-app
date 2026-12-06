/* ============================================================
   Импорт списков слов из текста.

   Поддерживает:
   * строки "汉字 — пиньинь — перевод" (тире, таб, |, ;, :, →);
   * "汉字 пиньинь перевод" без разделителей;
   * "汉字" — пиньинь посчитается локально;
   * CSV с запятыми (если средняя колонка похожа на пиньинь);
   * JSON: массив объектов { h, p, ru } или { words: [...] }.

   Возвращает { words, errors, duplicates }.
   ============================================================ */
"use strict";

(function () {
  const CJK_RE = /[\u3400-\u9fff]+/g;
  const PINYIN_CHARS = /^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹ'’\-\s….()]+$/;
  const HAS_VOWEL = /[aeiouyāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;

  function str(v) { return v == null ? "" : String(v).trim(); }
  function arr(v) { return Array.isArray(v) ? v : []; }

  function cjkRuns(text) {
    const m = String(text).match(CJK_RE);
    return m || [];
  }
  function firstCjk(text) {
    const runs = cjkRuns(text);
    return runs.length ? runs[0] : "";
  }
  function hPatternOf(text) {
    const s = String(text);
    // Целое слово/конструкция: 汉字, 没（有）, 从…到…, ……的时候.
    const m = s.match(/(?:[…]+[\u3400-\u9fff]+|[\u3400-\u9fff]+(?:[（(][\u3400-\u9fff]+[）)]|[….]+[\u3400-\u9fff]+)*)[…]*/);
    return m ? m[0] : firstCjk(s);
  }
  function looksLikePinyin(value) {
    const s = str(value);
    if (!s || s.length > 60) return false;
    if (/[\u3400-\u9fff]/.test(s)) return false;
    if (/[А-Яа-яЁё]/.test(s)) return false;
    if (!PINYIN_CHARS.test(s)) return false;
    return HAS_VOWEL.test(s);
  }

  function stripMarkdown(line) {
    return String(line)
      .replace(/\*\*/g, "")
      .replace(/__/g, "")
      .replace(/`/g, "")
      .replace(/^\s*(?:[-*•+]|\d+[.)])\s+/, "")
      .trim();
  }

  function cleanRu(value) {
    return str(value)
      .replace(/\*\*/g, "")
      .replace(/^[\s—–\-:：=→>]+/, "")
      .replace(/[→>]+$/, "")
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

  function splitParts(line) {
    if (line.indexOf("\t") >= 0) return line.split(/\t+/);
    if (line.indexOf("|") >= 0) return line.split(/\s*\|\s*/);
    if (/[—–]/.test(line)) return line.split(/\s*[—–]\s*/);
    if (/\s+-\s+/.test(line)) return line.split(/\s+-\s+/);
    if (/→|=>/.test(line)) return line.split(/\s*(?:→|=>)\s*/);
    if (/[：:]/.test(line)) return line.split(/\s*[：:]\s*/);
    const commas = line.split(/\s*,\s*/);
    if (commas.length >= 3 && looksLikePinyin(commas[1])) return commas;
    return [line];
  }

  function parseLine(rawLine) {
    let line = stripMarkdown(rawLine);
    if (!line) return null;

    // Пиньинь в скобках: 汉字（hànzì）— перевод
    let p = "";
    const paren = line.match(/[（(]\s*([^）)]+?)\s*[）)]/);
    if (paren && looksLikePinyin(paren[1]) && /[\u3400-\u9fff]/.test(line)) {
      p = str(paren[1]);
      line = line.replace(paren[0], " ");
    }

    const parts = splitParts(line);
    let hi = -1;
    for (let i = 0; i < parts.length; i++) {
      if (cjkRuns(parts[i]).length) { hi = i; break; }
    }
    if (hi < 0) return { error: "нет иероглифов" };

    const h = hPatternOf(parts[hi]);
    if (!h) return { error: "нет иероглифов" };

    // Всё, что осталось в части с иероглифом, + остальные части.
    const candidates = [];
    const hRest = cleanRu(parts[hi].replace(h, " "));
    if (hRest) candidates.push(hRest);
    parts.forEach(function (part, i) {
      if (i === hi) return;
      const c = cleanRu(part);
      if (c) candidates.push(c);
    });

    const ruParts = [];
    candidates.forEach(function (c) {
      if (!p && looksLikePinyin(c)) { p = c; return; }
      if (p && c === p) return;
      ruParts.push(c);
    });

    // Пиньинь и перевод в одной строке без разделителей: "汉字 jīntiān сегодня".
    if (!p && ruParts.length === 1) {
      const only = ruParts[0];
      const lead = only.match(/^([a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹ'’\-\s]+)\s+(.+)$/);
      if (lead && looksLikePinyin(lead[1])) {
        p = lead[1].trim();
        ruParts[0] = cleanRu(lead[2]);
      }
    }

    let ru = cleanRu(ruParts.join("; "));
    if (!p) p = pinyinOf(h);
    if (ru && (ru === h || ru === p)) ru = "";

    return { h: h, p: p, ru: ru };
  }

  function normalizeObject(o) {
    if (!o || typeof o !== "object") return null;
    const f = o.fields && typeof o.fields === "object" ? o.fields : null;
    const get = function (name) {
      if (f && f[name] && typeof f[name] === "object") return f[name].value;
      if (f && typeof f[name] === "string") return f[name];
      return undefined;
    };
    const h = str(o.h || o.汉字 || o.word || o.front || get("Иероглиф") || get("Front"));
    if (!h) return null;
    const p = str(o.p || o.pinyin || o.back || get("Пиньинь") || get("Back"));
    const ru = str(o.ru || o.meaning || o.translation || o.Значение || get("Значение") || "");
    return { h: h, p: p, ru: ru };
  }

  function mergeWords(items) {
    const map = new Map();
    let duplicates = 0;
    items.forEach(function (w) {
      if (!w || !w.h) return;
      if (!map.has(w.h)) {
        map.set(w.h, { h: w.h, p: w.p || "", ru: w.ru || "" });
        return;
      }
      duplicates++;
      const cur = map.get(w.h);
      if (!cur.p && w.p) cur.p = w.p;
      if (!cur.ru && w.ru) cur.ru = w.ru;
    });
    return { words: Array.from(map.values()), duplicates: duplicates };
  }

  function parseWords(text) {
    const errors = [];
    const raw = String(text || "").trim();
    if (!raw) return { words: [], errors: ["пустой файл"], duplicates: 0 };

    // JSON
    if (raw[0] === "[" || raw[0] === "{") {
      try {
        const data = JSON.parse(raw);
        let items = [];
        if (Array.isArray(data)) {
          items = data.map(function (x) {
            if (typeof x === "string") return parseLine(x);
            return normalizeObject(x);
          }).filter(Boolean);
        } else if (data && Array.isArray(data.words)) {
          items = data.words.map(normalizeObject).filter(Boolean);
        } else if (data && Array.isArray(data.known)) {
          items = data.known.map(normalizeObject).filter(Boolean);
        } else if (data && Array.isArray(data.lessons)) {
          data.lessons.forEach(function (l) {
            arr(l && l.words).forEach(function (w) { const x = normalizeObject(w); if (x) items.push(x); });
          });
        } else {
          const one = normalizeObject(data);
          if (one) items = [one];
        }
        items = items.filter(function (x) { return x && !x.error && x.h; });
        const merged = mergeWords(items);
        return { words: merged.words, errors: errors, duplicates: merged.duplicates };
      } catch (e) {
        errors.push("JSON не разобрался: " + e.message);
      }
    }

    const lines = raw.split(/\r?\n/);
    const items = [];
    lines.forEach(function (line, i) {
      const t = line.trim();
      if (!t || t.startsWith("#") || t.startsWith("//") || t.startsWith("<!--")) return;
      const parsed = parseLine(t);
      if (!parsed) return;
      if (parsed.error) {
        if (errors.length < 20) errors.push("строка " + (i + 1) + ": " + parsed.error + " — " + t.slice(0, 80));
        return;
      }
      items.push(parsed);
    });
    const merged = mergeWords(items);
    return { words: merged.words, errors: errors, duplicates: merged.duplicates };
  }

  function parseBackup(text) {
    const data = JSON.parse(String(text));
    if (!data || typeof data !== "object") throw new Error("Это не JSON-объект.");
    if (data.data) return data.data;
    return data;
  }

  function toText(words) {
    return arr(words).map(function (w) {
      return [w.h, w.p, w.ru].filter(function (x) { return x; }).join(" — ");
    }).join("\n");
  }

  function toJson(words) {
    return JSON.stringify(arr(words).map(function (w) {
      return { h: w.h, p: w.p, ru: w.ru };
    }), null, 2);
  }

  window.HanziParsers = {
    parseWords: parseWords,
    parseBackup: parseBackup,
    toText: toText,
    toJson: toJson,
    looksLikePinyin: looksLikePinyin,
    pinyinOf: pinyinOf
  };
})();
