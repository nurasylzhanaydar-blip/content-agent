import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { askJson, askJsonAboutFile } from "./ai";
import { db, logRun, one } from "./db";
import { FOLDERS, moveTo } from "./folders";

/**
 * Бухгалтерия: every receipt, invoice or act dropped into office/docs-in is read by the
 * accountant agent and added to the ledger. Іс жүргізуші writes documents on request.
 */

export const DOC_EXTS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const ExtractSchema = z.object({
  doc_type: z.string().describe("Document type in Kazakh: чек, шот-фактура, акт, келісімшарт, накладной, басқа"),
  doc_date: z.string().describe("Document date as YYYY-MM-DD, or empty if unknown"),
  counterparty: z.string().describe("Seller or buyer company/person name"),
  amount: z.number().nullable().describe("Total amount including VAT, null if not found"),
  currency: z.string().describe("ISO currency code, e.g. KZT, USD, RUB"),
  direction: z.enum(["expense", "income"]).describe("expense if our company pays, income if we receive money"),
  category: z.string().describe("Short expense/income category in Kazakh, e.g. жалдау, жарнама, тауар, коммуналдық, жалақы, қызмет"),
  description: z.string().describe("One line in Kazakh: what was bought or sold"),
});

export function queueNewDocs(files: string[]) {
  for (const name of files) db.prepare("INSERT OR IGNORE INTO ledger (file) VALUES (?)").run(name);
}

export async function extractDoc(ledgerId: number): Promise<string> {
  const row = one<{ id: number; file: string }>("SELECT id, file FROM ledger WHERE id = ?", ledgerId);
  if (!row) throw new Error("Құжат табылмады.");
  const src = path.join(FOLDERS.docsIn, row.file);
  if (!fs.existsSync(src)) throw new Error(`Файл жоқ: ${row.file}`);
  const size = fs.statSync(src).size;
  if (size > 15 * 1024 * 1024) throw new Error("Файл тым үлкен (15 МБ-тан көп).");
  db.prepare("UPDATE ledger SET status = 'working', error = NULL WHERE id = ?").run(ledgerId);
  try {
    const d = await askJsonAboutFile(
      ExtractSchema,
      `Read this business document (receipt, invoice, act, contract or waybill) for a small company in Kazakhstan and extract the accounting fields. Use only what is written in the document.`,
      { data: fs.readFileSync(src), mime: MIME[path.extname(src).toLowerCase()] ?? "application/pdf" },
      4000,
    );
    db.prepare(
      `UPDATE ledger SET status = 'done', doc_type = ?, doc_date = ?, counterparty = ?, amount = ?, currency = ?,
         direction = ?, category = ?, description = ? WHERE id = ?`,
    ).run(d.doc_type, d.doc_date, d.counterparty, d.amount, d.currency.toUpperCase().slice(0, 3) || "KZT", d.direction, d.category, d.description, ledgerId);
    moveTo(src, FOLDERS.docsDone);
    logRun("docs", null, true, `${d.doc_type}: ${d.counterparty} ${d.amount ?? "?"} ${d.currency}`);
    return `${d.doc_type}, ${d.counterparty}, ${d.amount ?? "?"} ${d.currency}`;
  } catch (e) {
    db.prepare("UPDATE ledger SET status = 'failed', error = ? WHERE id = ?").run(String(e instanceof Error ? e.message : e), ledgerId);
    throw e;
  }
}

const DocSchema = z.object({
  title: z.string(),
  body: z.string().describe("The full document text in Markdown"),
});

export async function writeDocument(brief: string, companyContext: string): Promise<string> {
  const d = await askJson(
    DocSchema,
    `Write a business document for a small company in Kazakhstan.
${companyContext ? `Company: ${companyContext}\n` : ""}Request: ${brief}
Write it in the language of the request (Kazakh unless asked otherwise), complete and ready to use. Leave clear placeholders like [БСН], [күні], [қолы] for facts you do not know; never invent requisites.`,
    16000,
  );
  const r = db.prepare("INSERT INTO documents (title, body) VALUES (?, ?)").run(d.title, d.body);
  const safe = d.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || `құжат-${r.lastInsertRowid}`;
  fs.writeFileSync(path.join(FOLDERS.documents, `${safe}.md`), `# ${d.title}\n\n${d.body}\n`, "utf8");
  return d.title;
}
