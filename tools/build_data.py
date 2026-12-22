#!/usr/bin/env python3
"""Собирает js/data.js из content/subjects.json и файлов content/**/*.md.

Формат файла с материалами:

    @@@ T-1 | Короткий заголовок
    QUESTION:
    Текст вопроса (Markdown)
    ANSWER:
    Текст ответа (Markdown)
    @@@

T-* попадают в раздел «Теория», P-* — в раздел «Практика».
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
OUT = ROOT / "js" / "data.js"

HEADER_RE = re.compile(r"^@@@\s+([TP])-(\d+)\s*\|\s*(.+?)\s*$")
QUESTION_RE = re.compile(r"^QUESTION:\s*$")
ANSWER_RE = re.compile(r"^ANSWER:\s*$")


def parse_items(path: Path, expected_kind: str) -> list[dict]:
    text = path.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    items: list[dict] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        header = HEADER_RE.match(line)
        if not header:
            raise ValueError(f"{path.name}:{i + 1}: ожидается заголовок вида '@@@ T-1 | Название'")
        kind, number, title = header.group(1), int(header.group(2)), header.group(3).strip()
        if kind != expected_kind:
            raise ValueError(f"{path.name}:{i + 1}: элемент {kind}-{number} не подходит для этого раздела")
        i += 1
        body: list[str] = []
        while i < len(lines) and lines[i].strip() != "@@@":
            body.append(lines[i])
            i += 1
        if i >= len(lines):
            raise ValueError(f"{path.name}: не закрыт элемент {kind}-{number} (нет строки '@@@')")
        i += 1

        try:
            q_idx = next(j for j, value in enumerate(body) if QUESTION_RE.match(value))
            a_idx = next(j for j, value in enumerate(body) if ANSWER_RE.match(value))
        except StopIteration as exc:
            raise ValueError(f"{path.name}: у {kind}-{number} нет блока QUESTION: или ANSWER:") from exc
        if a_idx <= q_idx:
            raise ValueError(f"{path.name}: у {kind}-{number} ANSWER: должен идти после QUESTION:")

        question = "\n".join(body[q_idx + 1 : a_idx]).strip()
        answer = "\n".join(body[a_idx + 1 :]).strip()
        if not question or not answer:
            raise ValueError(f"{path.name}: у {kind}-{number} пустой вопрос или ответ")

        items.append({"n": number, "code": f"{'Т' if kind == 'T' else 'П'}-{number}", "title": title, "question": question, "answer": answer})

    seen: set[int] = set()
    for item in items:
        if item["n"] in seen:
            raise ValueError(f"{path.name}: номер {item['n']} встречается дважды")
        seen.add(item["n"])
    items.sort(key=lambda item: item["n"])
    expected = list(range(1, len(items) + 1))
    actual = [item["n"] for item in items]
    if actual != expected:
        print(f"  ! {path.name}: номера идут не подряд: {actual}", file=sys.stderr)
    return items


def main() -> None:
    config = json.loads((CONTENT / "subjects.json").read_text(encoding="utf-8"))
    subjects = []
    for meta in config["subjects"]:
        subject = dict(meta)
        theory = parse_items(CONTENT / meta["theory"], "T") if meta.get("theory") else []
        practice = parse_items(CONTENT / meta["practice"], "P") if meta.get("practice") else []
        subject["theory"] = theory
        subject["practice"] = practice
        subjects.append(subject)
        print(f"{subject['id']}: теория — {len(theory)}, практика — {len(practice)}")

    data = {"version": 1, "subjects": subjects}
    payload = json.dumps(data, ensure_ascii=False, indent=2)
    banner = (
        "/* Файл собран автоматически из content/ скриптом tools/build_data.py.\n"
        "   Не редактируйте его вручную: измените материалы в content/ и запустите сборку. */\n"
    )
    OUT.write_text(banner + "window.SHPORA_DATA = " + payload + ";\n", encoding="utf-8", newline="\n")
    print(f"Готово: {OUT.relative_to(ROOT)} ({OUT.stat().st_size:,} байт)".replace(",", " "))


if __name__ == "__main__":
    main()
