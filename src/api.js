/* ============================================================
   DeepSeek API: настройки + JSON-запросы.

   Ключ хранится в localStorage "hanzi.api.v1" и никуда, кроме
   api.deepseek.com (или указанного прокси), не отправляется.
   ============================================================ */
"use strict";

(function () {
  const KEY = "hanzi.api.v1";
  const OLD_KEY = "hanzi.text.key.v1";
  const OLD_CFG = "hanzi.text.cfg.v1";

  function str(v) { return v == null ? "" : String(v).trim(); }
  function normalize(c) {
    return {
      key: str(c && c.key).replace(/^Bearer\s+/i, ""),
      model: str(c && c.model) || "deepseek-chat",
      base: str(c && c.base) || "https://api.deepseek.com"
    };
  }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
      if (raw && (raw.key || raw.model || raw.base)) return normalize(raw);
    } catch (e) { /* ignore */ }
    // Миграция со старых ключей вкладки «Текст».
    let old = {};
    try { old = JSON.parse(localStorage.getItem(OLD_CFG) || "{}"); } catch (e) { old = {}; }
    let oldKey = "";
    try { oldKey = localStorage.getItem(OLD_KEY) || ""; } catch (e) { oldKey = ""; }
    return normalize({ key: oldKey, model: old.model, base: old.base });
  }
  let cfg = load();

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); return true; } catch (e) { return false; }
  }
  function setKey(key) {
    cfg.key = str(key).replace(/^Bearer\s+/i, "");
    return persist();
  }
  function setModel(model) { cfg.model = str(model) || "deepseek-chat"; persist(); }
  function setBase(base) { cfg.base = str(base) || "https://api.deepseek.com"; persist(); }

  function apiUrl(base) {
    let b = str(base || cfg.base).replace(/\/+$/, "");
    if (!b) b = "https://api.deepseek.com";
    if (/\/chat\/completions$/.test(b)) return b;
    return b + "/chat/completions";
  }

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

  class ApiError extends Error {
    constructor(message, extra) {
      super(message);
      this.name = "ApiError";
      Object.assign(this, extra || {});
    }
  }

  async function request(opts) {
    const options = opts || {};
    if (!cfg.key) {
      throw new ApiError("Не задан API-ключ DeepSeek. Открой вкладку «Текст» → «⚙️ Ключ DeepSeek и модель» или вкладку «Данные».", { code: "NO_KEY" });
    }
    const body = {
      model: cfg.model,
      messages: [
        { role: "system", content: str(options.system) },
        { role: "user", content: str(options.user) }
      ],
      temperature: options.temperature == null ? 1.0 : options.temperature,
      max_tokens: options.maxTokens || 4096,
      stream: false
    };
    const wantJson = options.json !== false;
    if (wantJson && !/reasoner/i.test(cfg.model)) body.response_format = { type: "json_object" };

    let res;
    try {
      res = await fetch(apiUrl(cfg.base), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + cfg.key
        },
        body: JSON.stringify(body),
        signal: options.signal
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw new ApiError(
        "Не удалось связаться с API. Проверьте интернет. Если страница открыта как file://, браузер мог заблокировать запрос — попробуйте Chrome.",
        { cause: e, code: "NETWORK" }
      );
    }

    const raw = await res.text();
    let payload = null;
    try { payload = JSON.parse(raw); } catch (e) { /* ignore */ }
    if (!res.ok) {
      const msg = payload && payload.error && payload.error.message
        ? payload.error.message
        : raw.slice(0, 300);
      const hint = res.status === 401 ? " Проверьте ключ."
        : res.status === 402 ? " Проверьте баланс DeepSeek."
          : res.status === 429 ? " Слишком много запросов — подождите."
            : "";
      throw new ApiError(("API " + res.status + ". " + msg + hint).trim(), {
        status: res.status,
        raw: raw,
        code: "HTTP"
      });
    }
    if (!payload || !payload.choices || !payload.choices[0] || !payload.choices[0].message) {
      throw new ApiError("API вернул неожиданный ответ.", { raw: raw, code: "BAD_RESPONSE" });
    }
    const content = payload.choices[0].message.content;
    if (!content) throw new ApiError("API вернул пустой ответ.", { raw: raw, code: "EMPTY" });

    if (!wantJson) return { content: content, raw: raw, payload: payload };
    try {
      return { data: parseJson(content), content: content, raw: raw };
    } catch (e) {
      throw new ApiError("Модель вернула не JSON. Попробуйте ещё раз или смените модель.", {
        raw: content,
        content: content,
        code: "BAD_JSON"
      });
    }
  }

  function requestJSON(opts) {
    return request(Object.assign({}, opts, { json: true }));
  }

  window.HanziApi = {
    getKey: function () { return cfg.key; },
    setKey: setKey,
    getModel: function () { return cfg.model; },
    setModel: setModel,
    getBase: function () { return cfg.base; },
    setBase: setBase,
    hasKey: function () { return !!cfg.key; },
    apiUrl: apiUrl,
    parseJson: parseJson,
    request: request,
    requestJSON: requestJSON,
    ApiError: ApiError
  };
})();
