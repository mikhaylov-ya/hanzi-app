#!/usr/bin/env python3
"""Выгружает словарь из Anki (AnkiConnect) в data/known-words.js.

Источник — колода «Китайский». Скрипт:
  * берёт все заметки колоды;
  * достаёт Иероглиф/Пиньинь/Значение (для «Простая»);
  * для заметок «с вводом ответа» берёт Front/Back;
  * склеивает дубли, вычищает HTML и лишние пробелы;
  * пишет data/known-words.js для генератора текстов.

Требования: запущен Anki с AnkiConnect на 127.0.0.1:8766.

Пример:
    python3 export-known-words.py
    python3 export-known-words.py --deck "Китайский" --out data/known-words.js
"""

import argparse
import html
import os
import json
import re
import sys
import urllib.request
from datetime import date

ANKI_URL = "http://127.0.0.1:8766"
DEFAULT_DECK = "Китайский"
DEFAULT_OUT = "data/known-words.js"

# «没（有）» — грамматический дубль уже существующего 没有.
SKIP = {"没（有）"}

TAG_PINYIN = re.compile(r"^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹ\s]+$")


def anki(action, **params):
    payload = json.dumps(
        {"action": action, "version": 6, "params": params},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        ANKI_URL, data=payload, headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.load(resp)
    except Exception as exc:  # noqa: BLE001 — нужен понятный текст для пользователя
        sys.exit(
            "Не удалось подключиться к AnkiConnect (%s).\n"
            "Запущен ли Anki? Аддон AnkiConnect стоит на порту 8766?" % exc
        )
    if data.get("error"):
        sys.exit("AnkiConnect вернул ошибку: %s" % data["error"])
    return data["result"]


def clean(value):
    value = value or ""
    value = re.sub(r"<br\s*/?>", " ", value, flags=re.I)
    value = re.sub(r"<[^>]+>", "", value)
    value = html.unescape(value)
    value = re.sub(r"[ \t\u00a0]+", " ", value)
    value = re.sub(r"\s+", " ", value)
    return value.strip()


def extract(note):
    fields = note.get("fields") or {}
    rich = "Иероглиф" in fields
    if rich:
        h = clean(fields["Иероглиф"].get("value"))
        p = clean(fields["Пиньинь"].get("value"))
        ru = clean(fields["Значение"].get("value"))
    else:
        h = clean(fields.get("Front", {}).get("value"))
        p = clean(fields.get("Back", {}).get("value"))
        ru = ""

    # У части заметок пиньинь лежит в теге, а Back пустой.
    # Это запасной вариант: если есть «полная» заметка с тем же словом,
    # её пиньинь всё равно важнее (см. merge).
    if h and not p:
        for tag in note.get("tags") or []:
            if TAG_PINYIN.match(tag):
                p = tag.strip()
                break
    return h, p, ru, rich


def merge(rows):
    out = []
    index = {}
    for h, p, ru, rich in rows:
        if not h or h in SKIP:
            continue
        if h not in index:
            index[h] = len(out)
            out.append({"h": h, "p": p, "ru": ru, "_rich": rich})
            continue
        cur = out[index[h]]
        # Полная заметка важнее «ввода ответа»: у неё есть перевод и нормальный пиньинь.
        if rich and not cur["_rich"]:
            if p:
                cur["p"] = p
            if ru:
                cur["ru"] = ru
            cur["_rich"] = True
            continue
        if not cur["p"] and p:
            cur["p"] = p
        if len(ru) > len(cur["ru"]):
            cur["ru"] = ru
        if not cur["ru"] and ru:
            cur["ru"] = ru
    return out


def plural_ru(n, one, few, many):
    n10 = n % 10
    n100 = n % 100
    if n10 == 1 and n100 != 11:
        return one
    if 2 <= n10 <= 4 and not 12 <= n100 <= 14:
        return few
    return many


def write_js(words, deck, notes_total, path):
    lines = [
        "/* ============================================================",
        "   ИЗВЕСТНЫЕ СЛОВА — выгружено из Anki.",
        "",
        "   Источник: колода «%s» (AnkiConnect), %s." % (deck, date.today().isoformat()),
        "   %d %s → %d уникальных слова/конструкции."
        % (notes_total, plural_ru(notes_total, "заметка", "заметки", "заметок"), len(words)),
        "   Поля: h — иероглифы, p — пиньинь, ru — значение.",
        "   Целевые слова урока передаются отдельно; дубли не страшны.",
        "   ============================================================ */",
        "",
        "const KNOWN_WORDS = [",
    ]
    for w in words:
        h = json.dumps(w["h"], ensure_ascii=False)
        p = json.dumps(w["p"], ensure_ascii=False)
        ru = json.dumps(w["ru"], ensure_ascii=False)
        lines.append('  { h: %s, p: %s, ru: %s },' % (h, p, ru))
    lines.append("];")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser(description="Anki → data/known-words.js")
    parser.add_argument("--deck", default=DEFAULT_DECK, help="колода (по умолчанию: Китайский)")
    parser.add_argument("--out", default=DEFAULT_OUT, help="куда писать (по умолчанию: data/known-words.js)")
    args = parser.parse_args()

    ids = anki("findNotes", query='deck:"%s"' % args.deck)
    if not ids:
        sys.exit("В колоде «%s» нет заметок." % args.deck)

    notes = [n for n in anki("notesInfo", notes=ids) if n]
    rows = [extract(n) for n in notes]
    words = merge(rows)

    out = args.out
    if not os.path.isabs(out):
        out = os.path.join(os.path.dirname(os.path.abspath(__file__)), out)
    write_js(words, args.deck, len(notes), out)

    print("Заметок: %d, уникальных слов: %d" % (len(notes), len(words)))
    print("Записано: %s" % out)


if __name__ == "__main__":
    main()
