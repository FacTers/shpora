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


def parse_tickets(path: Path, theory: list[dict], practice: list[dict]) -> list[dict]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"{path.name}: ожидается JSON-массив билетов")

    theory_by_n = {item["n"]: item for item in theory}
    practice_by_n = {item["n"]: item for item in practice}
    tickets: list[dict] = []
    seen: set[int] = set()

    for index, row in enumerate(raw, 1):
        if not isinstance(row, dict) or "theory" not in row or "practice" not in row:
            raise ValueError(f"{path.name}: билет №{index}: нужны поля theory и practice")
        n = row.get("n", index)
        if not isinstance(n, int) or n < 1:
            raise ValueError(f"{path.name}: билет №{index}: номер должен быть положительным целым")
        if n in seen:
            raise ValueError(f"{path.name}: билет №{n} встречается дважды")
        seen.add(n)

        theory_n = row["theory"]
        practice_ns = row["practice"]
        if not isinstance(theory_n, int) or theory_n not in theory_by_n:
            raise ValueError(f"{path.name}: билет №{n}: нет вопроса теории Т-{theory_n}")
        if not isinstance(practice_ns, list) or len(practice_ns) != 2:
            raise ValueError(f"{path.name}: билет №{n}: в поле practice должно быть две задачи")
        for practice_n in practice_ns:
            if not isinstance(practice_n, int) or practice_n not in practice_by_n:
                raise ValueError(f"{path.name}: билет №{n}: нет задачи практики П-{practice_n}")

        tickets.append({
            "n": n,
            "code": f"Б-{n}",
            "title": f"Экзаменационный билет №{n}",
            "theory": theory_n,
            "practice": list(practice_ns),
        })

    tickets.sort(key=lambda ticket: ticket["n"])
    if [ticket["n"] for ticket in tickets] != list(range(1, len(tickets) + 1)):
        print(f"  ! {path.name}: номера билетов идут не подряд", file=sys.stderr)
    return tickets


def main() -> None:
    config = json.loads((CONTENT / "subjects.json").read_text(encoding="utf-8"))
    subjects = []
    for meta in config["subjects"]:
        subject = dict(meta)
        theory = parse_items(CONTENT / meta["theory"], "T") if meta.get("theory") else []
        practice = parse_items(CONTENT / meta["practice"], "P") if meta.get("practice") else []
        subject["theory"] = theory
        subject["practice"] = practice
        tickets = parse_tickets(CONTENT / meta["tickets"], theory, practice) if meta.get("tickets") else []
        if tickets:
            subject["tickets"] = tickets
        subjects.append(subject)
        ticket_note = f", билеты — {len(tickets)}" if tickets else ""
        print(f"{subject['id']}: теория — {len(theory)}, практика — {len(practice)}{ticket_note}")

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
