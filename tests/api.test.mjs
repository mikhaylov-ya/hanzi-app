import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const API_CODE = readFileSync(new URL("../src/api.js", import.meta.url), "utf8");

function loadApi(opts) {
  const o = opts || {};
  const storage = new Map();
  if (o.saved) storage.set("hanzi.api.v1", JSON.stringify(o.saved));
  const calls = [];
  const context = {
    window: {},
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => { storage.set(key, String(value)); },
      removeItem: (key) => { storage.delete(key); }
    },
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      const r = typeof o.reply === "function" ? o.reply(calls.length) : o.reply;
      const body = typeof r.raw === "string"
        ? r.raw
        : JSON.stringify(r.raw === undefined ? r : r.raw);
      return {
        ok: r.status ? r.status < 400 : true,
        status: r.status || 200,
        text: async () => body
      };
    },
    console
  };
  vm.runInNewContext(API_CODE, context);
  return { api: context.window.HanziApi, calls, storage };
}

function reply(content, finishReason) {
  return {
    choices: [{ finish_reason: finishReason || "stop", message: { content } }],
    usage: { completion_tokens: 10, prompt_tokens: 100 }
  };
}

test("repairJson closes a string cut mid-sentence", () => {
  const { api } = loadApi();
  const cut = '{"title_zh": "去成都以前", "title_ru": "Перед поездкой", "paragraphs": [{"zh": "小王：明天去成都", "ru": "Сяо Ван: завтра в Чэнду';
  const data = api.repairJson(cut);
  assert.ok(data);
  assert.equal(data.title_zh, "去成都以前");
  assert.equal(data.paragraphs.length, 1);
  assert.equal(data.paragraphs[0].zh, "小王：明天去成都");
});

test("repairJson drops a dangling key and closes nested structures", () => {
  const { api } = loadApi();
  const cut = '{"a": 1, "paragraphs": [{"zh": "一"}, {"zh": "二"}], "notes": [{"point_zh": "了", "explain_ru": "частица", "x';
  const data = api.repairJson(cut);
  assert.ok(data);
  assert.equal(data.a, 1);
  assert.equal(data.paragraphs.length, 2);
  assert.equal(data.notes.length, 1);
  assert.equal(data.notes[0].point_zh, "了");
});

test("repairJson returns null for text without JSON", () => {
  const { api } = loadApi();
  assert.equal(api.repairJson("извините, не могу"), null);
});

test("request disables thinking and raises max_tokens by default", async () => {
  const { api, calls } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash" },
    reply: reply('{"ok": true}')
  });
  const res = await api.requestJSON({ system: "s", user: "u" });
  assert.equal(res.data.ok, true);
  assert.equal(res.partial, false);
  assert.deepEqual(calls[0].body.thinking, { type: "disabled" });
  assert.equal(calls[0].body.max_tokens, api.MAX_TOKENS_FAST);
  assert.equal(calls[0].body.response_format.type, "json_object");
});

test("request keeps a large budget when thinking is on", async () => {
  const { api, calls } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash", thinking: true },
    reply: reply('{"ok": true}')
  });
  await api.requestJSON({ system: "s", user: "u" });
  assert.deepEqual(calls[0].body.thinking, { type: "enabled" });
  assert.equal(calls[0].body.max_tokens, api.MAX_TOKENS_THINK);
});

test("truncated JSON is salvaged instead of failing", async () => {
  const cut = '{"title_zh": "去成都以前", "title_ru": "Перед поездкой", "paragraphs": [{"zh": "小王：明天去成都", "ru": "Сяо Ван: завтра';
  const { api } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash" },
    reply: reply(cut, "length")
  });
  const res = await api.requestJSON({ system: "s", user: "u" });
  assert.equal(res.partial, true);
  assert.equal(res.finishReason, "length");
  assert.equal(res.data.title_zh, "去成都以前");
  assert.equal(res.data.paragraphs.length, 1);
});

test("unrepairable truncation explains finish_reason and max_tokens", async () => {
  const { api } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash" },
    reply: reply("совсем не json", "length")
  });
  await assert.rejects(
    () => api.requestJSON({ system: "s", user: "u" }),
    (err) => {
      assert.equal(err.code, "TRUNCATED");
      assert.equal(err.finishReason, "length");
      assert.equal(err.maxTokens, api.MAX_TOKENS_FAST);
      assert.match(err.message, /max_tokens/);
      return true;
    }
  );
});

test("empty content points at thinking mode", async () => {
  const { api } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash" },
    reply: {
      choices: [{ finish_reason: "length", message: { content: "   ", reasoning_content: "думал-думал" } }],
      usage: { completion_tokens: 4096 }
    }
  });
  await assert.rejects(
    () => api.requestJSON({ system: "s", user: "u" }),
    (err) => {
      assert.equal(err.code, "EMPTY");
      assert.equal(err.reasoning, true);
      assert.match(err.message, /рассуждени/);
      return true;
    }
  );
});

test("unknown thinking parameter is dropped and the request retried", async () => {
  const { api, calls } = loadApi({
    saved: { key: "sk-test", model: "deepseek-flash" },
    reply: (n) => (n === 1
      ? { status: 400, raw: { error: { message: "Unsupported parameter: thinking" } } }
      : reply('{"ok": true}'))
  });
  const res = await api.requestJSON({ system: "s", user: "u" });
  assert.equal(res.data.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.thinking, undefined);
});

test("legacy reasoner name does not get a thinking override", async () => {
  const { api, calls } = loadApi({
    saved: { key: "sk-test", model: "deepseek-reasoner" },
    reply: reply('{"ok": true}')
  });
  await api.requestJSON({ system: "s", user: "u" });
  assert.equal(calls[0].body.thinking, undefined);
});
