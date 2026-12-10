import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const ENRICHER_CODE = readFileSync(new URL("../src/enricher.js", import.meta.url), "utf8");

function loadEnricher(api, store) {
  const window = {
    pinyinPro: {
      pinyin: () => "shuǐ"
    }
  };
  if (api) window.HanziApi = api;
  if (store) window.HanziStore = store;
  const context = { window, console };
  vm.runInNewContext(ENRICHER_CODE, context);
  return window.HanziEnricher;
}

function completeWord(h) {
  return {
    h,
    p: "shuǐ",
    ru: "вода",
    structure: "разбор",
    mnemonic: "образ",
    usage: "употребление",
    ex: [{ zh: "喝水", ru: "пить воду" }, { zh: "一杯水", ru: "стакан воды" }, { zh: "水很好", ru: "вода хорошая" }],
    confusables: [{ h: "永", p: "yǒng", diff: "отличие" }, { h: "冰", p: "bīng", diff: "отличие" }],
    production: { syn: "s", sem: "m", comm: "c" }
  };
}

test("isComplete requires examples, breakdown and production", () => {
  const enricher = loadEnricher();
  assert.equal(enricher.isComplete({ h: "水" }), false);
  assert.equal(enricher.isComplete(completeWord("水")), true);
  const noConf = completeWord("水");
  noConf.confusables = [];
  assert.equal(enricher.isComplete(noConf), false);
});

test("normalizeCard keeps h and strips HTML", () => {
  const enricher = loadEnricher();
  const card = enricher.normalizeCard({
    h: "水",
    p: "<b>shuǐ</b>",
    ru: "вода<br>жидкость",
    structure: "<i>разбор</i>",
    ex: [{ zh: "<b>喝水</b>", ru: "пить" }],
    confusables: [{ h: "永", p: "yǒng", diff: "различие" }],
    production: { syn: "s", sem: "m", comm: "c" }
  }, { h: "水", p: "", ru: "" }, "");
  assert.equal(card.h, "水");
  assert.equal(card.p, "shuǐ");
  assert.equal(card.ru, "вода жидкость");
  assert.equal(card.structure, "разбор");
  assert.equal(card.ex[0].zh, "喝水");
});

test("generate batches, respects limit and saves to the captured list", async () => {
  const calls = [];
  const saves = [];
  const api = {
    hasKey: () => true,
    requestJSON: async (opts) => {
      calls.push(opts);
      return {
        data: {
          words: [{ h: "水", p: "shuǐ", ru: "вода", structure: "s", mnemonic: "m", usage: "u", ex: [{ zh: "a", ru: "b" }, { zh: "c", ru: "d" }, { zh: "e", ru: "f" }], confusables: [{ h: "永", p: "y", diff: "d" }, { h: "冰", p: "b", diff: "d" }], production: { syn: "s", sem: "m", comm: "c" } }]
        }
      };
    }
  };
  const store = {
    getLesson: () => ({ title: "A", words: [{ h: "水", p: "", ru: "" }] }),
    getActiveIndex: () => 0,
    setLessonWordsAt: (index, title, words) => {
      saves.push({ index, title, words });
      return { title, words };
    }
  };
  const enricher = loadEnricher(api, store);
  const progress = [];
  const result = await enricher.generate({
    lesson: { title: "A", words: [{ h: "水", p: "", ru: "" }] },
    lessonIndex: 0,
    lessonTitle: "A",
    words: [{ h: "水" }, { h: "火" }],
    batchSize: 1,
    limit: 1,
    onProgress: (p) => progress.push(p)
  });
  assert.equal(result.error, "");
  assert.equal(result.generated, 1);
  assert.equal(result.done, 1);
  assert.equal(result.total, 1);
  assert.equal(calls.length, 1);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].title, "A");
  assert.equal(saves[0].words[0].ru, "вода");
  assert.ok(progress.some((p) => p.phase === "progress"));
});

test("generate returns an error and keeps partial work", async () => {
  const api = {
    hasKey: () => true,
    requestJSON: async () => {
      const err = new Error("boom");
      err.raw = "raw";
      throw err;
    }
  };
  const store = {
    getLesson: () => ({ title: "A", words: [] }),
    getActiveIndex: () => 0,
    setLessonWordsAt: () => ({})
  };
  const enricher = loadEnricher(api, store);
  const result = await enricher.generate({
    lesson: { title: "A", words: [] },
    lessonIndex: 0,
    lessonTitle: "A",
    words: [{ h: "水" }],
    batchSize: 1
  });
  assert.equal(result.generated, 0);
  assert.equal(result.error, "boom");
  assert.equal(result.raw, "raw");
});

test("generate without a key does not call the API", async () => {
  let called = false;
  const enricher = loadEnricher({
    hasKey: () => false,
    requestJSON: async () => { called = true; }
  }, {
    getLesson: () => ({ title: "A", words: [] }),
    getActiveIndex: () => 0,
    setLessonWordsAt: () => ({})
  });
  const result = await enricher.generate({
    lesson: { title: "A", words: [] },
    words: [{ h: "水" }],
    batchSize: 1
  });
  assert.equal(called, false);
  assert.match(result.error, /ключ/i);
});
