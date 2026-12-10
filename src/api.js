/* ============================================================
   DeepSeek API: настройки + JSON-запросы.

   Ключ хранится в localStorage "hanzi.api.v1" и никуда, кроме
   api.deepseek.com (или указанного прокси), не отправляется.

   ВАЖНО ПРО ЛИМИТ ОТВЕТА.
   В текущем DeepSeek API режим рассуждений (thinking) включён по
   умолчанию: модель сначала пишет chain-of-thought, и он тратит тот
   же max_tokens, что и финальный ответ. Со старым max_tokens=4096
   JSON обрывался на середине — приложение получало «Модель вернула
   не JSON». Поэтому здесь:
     - рассуждения выключены по умолчанию (thinking: disabled);
     - max_tokens 8192 без рассуждений и 16384 с ними;
     - finish_reason проверяется, обрыв описывается честно;
     - обрезанный JSON пытаемся достроить (repairJson), а не теряем.
   ============================================================ */
"use strict";

(function () {
  const KEY = "hanzi.api.v1";
  const OLD_KEY = "hanzi.text.key.v1";
  const OLD_CFG = "hanzi.text.cfg.v1";

  const DEFAULT_MODEL = "deepseek-flash";
  const DEFAULT_BASE = "https://api.deepseek.com";
  const MAX_TOKENS_FAST = 8192;
  const MAX_TOKENS_THINK = 16384;

  function str(v) { return v == null ? "" : String(v).trim(); }
  function normalize(c) {
    return {
      key: str(c && c.key).replace(/^Bearer\s+/i, ""),
      model: str(c && c.model) || DEFAULT_MODEL,
      base: str(c && c.base) || DEFAULT_BASE,
      thinking: !!(c && c.thinking)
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
    return normalize({ key: oldKey, model: old.model, base: old.base, thinking: old.thinking });
  }
  let cfg = load();

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); return true; } catch (e) { return false; }
  }
  function setKey(key) {
    cfg.key = str(key).replace(/^Bearer\s+/i, "");
    return persist();
  }
  function setModel(model) { cfg.model = str(model) || DEFAULT_MODEL; persist(); }
  function setBase(base) { cfg.base = str(base) || DEFAULT_BASE; persist(); }
  function setThinking(on) { cfg.thinking = !!on; persist(); }

  function apiUrl(base) {
    let b = str(base || cfg.base).replace(/\/+$/, "");
    if (!b) b = DEFAULT_BASE;
    if (/\/chat\/completions$/.test(b)) return b;
    return b + "/chat/completions";
  }

  function stripFence(t) {
    return str(t).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }

  function parseJson(content) {
    const t = stripFence(content);
    try { return JSON.parse(t); } catch (e) { /* дальше */ }
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) { /* ignore */ }
    }
    throw new Error("bad json");
  }

  /* Достраивает оборванный JSON: закрывает строку, выкидывает
     незаконченную пару «ключ: значение» и закрывает скобки. */
  function closeJson(s) {
    const src = str(s);
    let out = "";
    let inStr = false;
    let esc = false;
    const stack = [];
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        out += ch;
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; out += ch; continue; }
      if (ch === "{" || ch === "[") { stack.push(ch === "{" ? "}" : "]"); out += ch; continue; }
      if (ch === "}" || ch === "]") { if (stack.length) stack.pop(); out += ch; continue; }
      out += ch;
    }
    if (inStr) {
      if (esc) out = out.slice(0, -1);
      out += '"';
    }
    let body = out.replace(/[\s,]+$/, "");
    // «"ключ": » без значения — выкидываем пару целиком.
    body = body.replace(/,?\s*"[^"]*"\s*:\s*$/, "");
    body = body.replace(/[\s,]+$/, "");
    let res = body;
    for (let i = stack.length - 1; i >= 0; i--) res += stack[i];
    return res;
  }

  /* Пытается спасти обрезанный JSON. Возвращает объект или null.
     Перебирает точки разреза от конца к началу — так теряется
     максимум один незаконченный элемент. */
  function repairJson(text) {
    const t0 = stripFence(text);
    const start = t0.indexOf("{");
    if (start < 0) return null;
    const t = t0.slice(start);
    const cuts = [t.length];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "," || ch === "}" || ch === "]") cuts.push(i + 1);
    }
    cuts.sort(function (a, b) { return b - a; });
    const limit = Math.min(cuts.length, 300);
    for (let i = 0; i < limit; i++) {
      try {
        const v = JSON.parse(closeJson(t.slice(0, cuts[i])));
        if (v && typeof v === "object") return v;
      } catch (e) { /* следующая точка разреза */ }
    }
    return null;
  }

  class ApiError extends Error {
    constructor(message, extra) {
      super(message);
      this.name = "ApiError";
      Object.assign(this, extra || {});
    }
  }

  function errorMessage(payload, raw) {
    return payload && payload.error && payload.error.message
      ? payload.error.message
      : String(raw || "").slice(0, 300);
  }

  function finishHint(fr) {
    if (fr === "length") return "ответ обрезан лимитом max_tokens";
    if (fr === "insufficient_system_resource") return "запрос прерван на стороне API (не хватило ресурсов)";
    if (fr === "content_filter") return "ответ заблокирован фильтром содержимого";
    if (fr === "aborted") return "генерация прервана";
    return "";
  }

  async function send(body, signal) {
    let res;
    try {
      res = await fetch(apiUrl(cfg.base), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + cfg.key
        },
        body: JSON.stringify(body),
        signal: signal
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
    return { res: res, raw: raw, payload: payload };
  }

  async function request(opts) {
    const options = opts || {};
    if (!cfg.key) {
      throw new ApiError("Не задан API-ключ DeepSeek. Открой вкладку «Текст» → «⚙️ Ключ DeepSeek и модель» или вкладку «Данные».", { code: "NO_KEY" });
    }
    const wantJson = options.json !== false;
    const maxTokens = options.maxTokens || (cfg.thinking ? MAX_TOKENS_THINK : MAX_TOKENS_FAST);
    const body = {
      model: cfg.model,
      messages: [
        { role: "system", content: str(options.system) },
        { role: "user", content: str(options.user) }
      ],
      // В режиме рассуждений temperature игнорируется — это нормально.
      temperature: options.temperature == null ? 1.0 : options.temperature,
      max_tokens: maxTokens,
      stream: false
    };
    if (wantJson) body.response_format = { type: "json_object" };
    // Старое имя deepseek-reasoner само по себе включает рассуждения,
    // для него параметр не передаём.
    if (!/reasoner$/i.test(cfg.model)) {
      body.thinking = { type: cfg.thinking ? "enabled" : "disabled" };
    }

    let out = await send(body, options.signal);
    // Прокси или сторонний OpenAI-совместимый шлюз может не знать про
    // thinking — тогда повторяем запрос без этого поля.
    if (!out.res.ok && out.res.status === 400 && body.thinking) {
      const msg = errorMessage(out.payload, out.raw);
      if (/thinking|reasoning/i.test(msg)) {
        delete body.thinking;
        out = await send(body, options.signal);
      }
    }

    const res = out.res;
    const raw = out.raw;
    const payload = out.payload;

    if (!res.ok) {
      const msg = errorMessage(payload, raw);
      const hint = res.status === 400 ? " Проверьте модель и адрес API."
        : res.status === 401 ? " Проверьте ключ."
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

    const choice = payload.choices[0];
    const message = choice.message || {};
    const content = message.content;
    const finishReason = str(choice.finish_reason);
    const meta = {
      finishReason: finishReason,
      finishHint: finishHint(finishReason),
      maxTokens: maxTokens,
      usage: payload.usage || null,
      reasoning: !!message.reasoning_content
    };

    if (!str(content)) {
      const why = meta.finishHint ? " Причина: " + meta.finishHint + "." : "";
      const thinkHint = meta.reasoning || finishReason === "length"
        ? " Модель потратила бюджет на рассуждения — отключите режим рассуждений в настройках API."
        : " Иногда модель возвращает пустоту в JSON-режиме — попробуйте ещё раз.";
      throw new ApiError("API вернул пустой ответ." + why + thinkHint, Object.assign({
        raw: str(message.reasoning_content) || raw,
        content: content,
        code: "EMPTY"
      }, meta));
    }

    if (!wantJson) {
      return { content: content, raw: raw, payload: payload, finishReason: finishReason, partial: finishReason === "length" };
    }

    try {
      const data = parseJson(content);
      return { data: data, content: content, raw: raw, payload: payload, finishReason: finishReason, partial: finishReason === "length" };
    } catch (e) {
      const repaired = repairJson(content);
      if (repaired) {
        return { data: repaired, content: content, raw: raw, payload: payload, finishReason: finishReason, partial: true };
      }
      if (finishReason === "length" || meta.reasoning) {
        throw new ApiError(
          "Модель не дописала JSON: " + (meta.finishHint || "ответ оборвался") +
          " (max_tokens=" + maxTokens + "). Отключите режим рассуждений в настройках API или уменьшите объём заданий.",
          Object.assign({ raw: content, content: content, code: "TRUNCATED" }, meta)
        );
      }
      throw new ApiError("Модель вернула не JSON. Попробуйте ещё раз или смените модель.", Object.assign({
        raw: content,
        content: content,
        code: "BAD_JSON"
      }, meta));
    }
  }

  function requestJSON(opts) {
    return request(Object.assign({}, opts, { json: true }));
  }

  window.HanziApi = {
    getKey: function () { return cfg.key; },
    hasKey: function () { return !!cfg.key; },
    setKey: setKey,
    getModel: function () { return cfg.model; },
    setModel: setModel,
    getBase: function () { return cfg.base; },
    setBase: setBase,
    getThinking: function () { return cfg.thinking; },
    setThinking: setThinking,
    apiUrl: apiUrl,
    parseJson: parseJson,
    closeJson: closeJson,
    repairJson: repairJson,
    request: request,
    requestJSON: requestJSON,
    ApiError: ApiError,
    DEFAULT_MODEL: DEFAULT_MODEL,
    MAX_TOKENS_FAST: MAX_TOKENS_FAST,
    MAX_TOKENS_THINK: MAX_TOKENS_THINK
  };
})();
