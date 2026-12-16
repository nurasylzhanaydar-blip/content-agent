import { isAuthed } from "@/lib/auth";
import { all } from "@/lib/db";

/** Ledger as CSV for Excel (UTF-8 with BOM, semicolon separated). */
export async function GET() {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const rows = all<Record<string, string | number | null>>(
    "SELECT doc_date, doc_type, counterparty, direction, amount, currency, category, description, file FROM ledger WHERE status = 'done' ORDER BY doc_date, id",
  );
  const head = ["Күні", "Түрі", "Контрагент", "Кіріс/Шығыс", "Сома", "Валюта", "Санат", "Сипаттама", "Файл"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    head.map(esc).join(";"),
    ...rows.map((r) =>
      [r.doc_date, r.doc_type, r.counterparty, r.direction === "income" ? "Кіріс" : "Шығыс", r.amount, r.currency, r.category, r.description, r.file]
        .map(esc)
        .join(";"),
    ),
  ];
  return new Response("﻿" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="buhgalteriya.csv"' },
  });
}
