import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const STORE_CODE = readFileSync(new URL("../src/store.js", import.meta.url), "utf8");

const LESSONS = [
  {
    title: "Список A",
    words: [
      { h: "你好", p: "nǐ hǎo", ru: "привет", grp: "Приветствия" },
      { h: "谢谢", p: "xiè xie", ru: "спасибо", grp: "Приветствия" }
    ]
  }
];

const KNOWN = [{ h: "今天", p: "jīn tiān", ru: "сегодня" }];

function loadStore(saved) {
  const storage = new Map();
  if (saved) storage.set("hanzi.data.v1", JSON.stringify(saved));
  const context = {
    window: {},
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => { storage.set(key, String(value)); },
      removeItem: (key) => { storage.delete(key); }
    },
    CustomEvent: class {
      constructor(type, init) { this.type = type; this.detail = init && init.detail; }
    },
    LESSONS,
    KNOWN_WORDS: KNOWN
  };
  context.window.dispatchEvent = () => {};
  vm.runInNewContext(STORE_CODE, context);
  return { store: context.window.HanziStore, storage };
}

test("seed is v2 and starts as learning", () => {
  const { store } = loadStore();
  assert.equal(store.getState().version, 2);
  assert.equal(store.getLessons().length, 1);
  assert.equal(store.getLesson().status, "learning");
  assert.equal(store.getLesson().learnedAt, "");
  assert.equal(store.getKnown().length, 1);
  assert.equal(store.stats().learning, 1);
  assert.equal(store.stats().learned, 0);
});

test("markLessonLearned merges words once and sets a date", () => {
  const { store } = loadStore();
  const first = store.markLessonLearned(0);
  assert.equal(first.added, 2);
  assert.equal(first.total, 3);
  assert.equal(store.getLesson().status, "learned");
  assert.ok(store.getLesson().learnedAt);
  const date = store.getLesson().learnedAt;

  const second = store.markLessonLearned(0);
  assert.equal(second.added, 0);
  assert.equal(second.total, 3);
  assert.equal(store.getKnown().length, 3);
  assert.equal(store.getLesson().learnedAt, date);
});

test("addLesson keeps the previous list and activates the new one", () => {
  const { store } = loadStore();
  store.addLesson("Список B", [{ h: "老师", p: "lǎo shī", ru: "учитель" }]);
  assert.equal(store.getLessons().length, 2);
  assert.equal(store.getActiveIndex(), 1);
  assert.equal(store.getLesson().title, "Список B");
  assert.equal(store.getLesson().status, "learning");
  assert.equal(store.getLessons()[0].title, "Список A");
});

test("replaceActiveLesson resets status and date", () => {
  const { store } = loadStore();
  store.markLessonLearned(0);
  store.replaceActiveLesson("Новый", [{ h: "水", p: "shuǐ", ru: "вода" }]);
  assert.equal(store.getLessons().length, 1);
  assert.equal(store.getLesson().status, "learning");
  assert.equal(store.getLesson().learnedAt, "");
  assert.equal(store.getLesson().words.length, 1);
});

test("setLessonWordsAt writes only into the matching list", () => {
  const { store } = loadStore();
  store.addLesson("Список B", [{ h: "老师", p: "lǎo shī", ru: "учитель" }]);
  const before = store.getLessons()[0].words.length;
  assert.equal(store.setLessonWordsAt(0, "Не тот", [{ h: "水", p: "shuǐ", ru: "вода" }]), null);
  assert.equal(store.getLessons()[0].words.length, before);
  const saved = store.setLessonWordsAt(0, "Список A", [{ h: "水", p: "shuǐ", ru: "вода" }]);
  assert.ok(saved);
  assert.equal(store.getLessons()[0].words[0].h, "水");
});

test("JSON v2 backup keeps status, date and generated fields", () => {
  const { store } = loadStore();
  store.getLesson().words[0].structure = "разбор";
  store.markLessonLearned(0);
  const backup = JSON.parse(JSON.stringify(store.exportBackup()));
  assert.equal(backup.version, 2);
  assert.equal(backup.lessons[0].status, "learned");
  assert.ok(backup.lessons[0].learnedAt);
  assert.equal(backup.lessons[0].words[0].structure, "разбор");
  assert.equal(backup.known.length, 3);
  assert.equal(backup.apiKey, undefined);
});

test("v1 backup without status migrates to learning", () => {
  const { store } = loadStore();
  store.importBackup({
    version: 1,
    lessons: [{ title: "Старый", words: [{ h: "水", p: "shuǐ", ru: "вода" }] }],
    known: [{ h: "今天", p: "jīn tiān", ru: "сегодня" }],
    activeLesson: 0
  });
  assert.equal(store.getState().version, 2);
  assert.equal(store.getLesson().status, "learning");
  assert.equal(store.getLesson().learnedAt, "");
  assert.equal(store.getKnown().length, 1);
});

test("state is persisted and reloaded", () => {
  const first = loadStore();
  first.store.addLesson("Список B", [{ h: "老师", p: "lǎo shī", ru: "учитель" }]);
  first.store.markLessonLearned(0);
  const raw = first.storage.get("hanzi.data.v1");
  assert.ok(raw);
  const second = loadStore(JSON.parse(raw));
  assert.equal(second.store.getLessons().length, 2);
  assert.equal(second.store.getLessons()[0].status, "learned");
  assert.ok(second.store.getLessons()[0].learnedAt);
});
