import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { MikoActivity } from "../server/miko/activity";
import { needsDeepReasoning } from "../server/miko/mikoChat";
import {
  detectKind,
  extractDocxText,
  extractPdfText,
  extractTextFromBuffer,
  extractXlsxText,
} from "../server/miko/fileReading";

/** Build a small ZIP archive with stored or deflated entries. */
function makeZip(entries: { name: string; content: string; deflate?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.content, "utf8");
    const data = entry.deflate ? deflateRawSync(raw) : raw;
    const method = entry.deflate ? 8 : 0;
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(0, 14); // CRC is not read by the extractor
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((sum, entry) => sum + entry.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

describe("file type detection", () => {
  it("uses the type and the extension", () => {
    expect(detectKind("report.pdf", "application/pdf")).toBe("pdf");
    expect(detectKind("cv.docx", "application/octet-stream")).toBe("docx");
    expect(detectKind("sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("xlsx");
    expect(detectKind("notes.md", "text/markdown")).toBe("text");
    expect(detectKind("photo.png", "image/png")).toBe("image");
    expect(detectKind("data.bin", "application/octet-stream")).toBe("unknown");
  });
});

describe("plain text files", () => {
  it("reads UTF-8 text and cuts it to the per-file limit", () => {
    const result = extractTextFromBuffer(Buffer.from("Hello Miko\nSecond line"), "notes.txt", "text/plain");
    expect(result.error).toBeUndefined();
    expect(result.text).toContain("Hello Miko");
    expect(result.truncated).toBe(false);

    const big = extractTextFromBuffer(Buffer.from("a".repeat(20_000)), "big.txt", "text/plain");
    expect(big.truncated).toBe(true);
    expect(big.text.length).toBe(12_000);
  });

  it("rejects an empty file", () => {
    const result = extractTextFromBuffer(Buffer.alloc(0), "empty.txt", "text/plain");
    expect(result.error).toMatch(/empty/i);
  });
});

describe("PDF files", () => {
  it("reads text drawn with Tj and TJ operators", () => {
    const pdf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT /F1 12 Tf (Total sales: 42) Tj ET\nendstream\nendobj\n" +
        "2 0 obj\n<<>>\nstream\nBT [(Hello) -20 (world)] TJ ET\nendstream\nendobj\n%%EOF",
      "latin1",
    );
    const text = extractPdfText(pdf);
    expect(text).toContain("Total sales: 42");
    expect(text).toContain("Hello");
    expect(text).toContain("world");
  });

  it("refuses a file that is not a PDF", () => {
    const result = extractTextFromBuffer(Buffer.from("not a pdf"), "fake.pdf", "application/pdf");
    expect(result.error).toMatch(/valid PDF/i);
  });
});

describe("Word documents", () => {
  it("keeps paragraphs and tables from document.xml", () => {
    const xml =
      '<?xml version="1.0"?><w:document><w:body>' +
      "<w:p><w:r><w:t>Project plan</w:t></w:r></w:p>" +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Task</w:t></w:r></w:p></w:tc>" +
      "<w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "</w:body></w:document>";
    const docx = makeZip([{ name: "word/document.xml", content: xml, deflate: true }]);
    const text = extractDocxText(docx);
    expect(text).toContain("Project plan");
    expect(text).toContain("Task");
    expect(text).toContain("Owner");
  });

  it("reads a full docx buffer through the dispatcher", () => {
    const xml = "<w:document><w:body><w:p><w:r><w:t>Budget 2027</w:t></w:r></w:p></w:body></w:document>";
    const docx = makeZip([{ name: "word/document.xml", content: xml }]);
    const result = extractTextFromBuffer(docx, "budget.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(result.error).toBeUndefined();
    expect(result.text).toContain("Budget 2027");
  });
});

describe("spreadsheets", () => {
  it("keeps sheet names, shared strings and rows", () => {
    const shared = "<sst><si><t>Name</t></si><si><t>Score</t></si><si><t>Ada</t></si></sst>";
    const workbook = '<workbook><sheets><sheet name="Results" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>91</v></c></row></sheetData></worksheet>';
    const xlsx = makeZip([
      { name: "xl/sharedStrings.xml", content: shared, deflate: true },
      { name: "xl/workbook.xml", content: workbook },
      { name: "xl/worksheets/sheet1.xml", content: sheet, deflate: true },
    ]);
    const text = extractXlsxText(xlsx);
    expect(text).toContain("Sheet: Results");
    expect(text).toContain("Name | Score");
    expect(text).toContain("Ada | 91");
  });
});

describe("request routing", () => {
  it("sends a short question to the fast path", () => {
    expect(needsDeepReasoning("What is 2+2?")).toBe(false);
    expect(needsDeepReasoning("Hi")).toBe(false);
  });

  it("keeps reasoning for analysis, code and files", () => {
    expect(needsDeepReasoning("Explain why this loop is slow")).toBe(true);
    expect(needsDeepReasoning("Compare these two documents", true)).toBe(true);
    expect(needsDeepReasoning("a".repeat(400))).toBe(true);
  });
});

describe("activity events", () => {
  it("reports real status changes with a duration", () => {
    const seen: string[] = [];
    const activity = new MikoActivity((event) => seen.push(`${event.id}:${event.status}`));
    const step = activity.add("Reading report.pdf", "file");
    activity.start(step);
    activity.finish(step);
    const events = activity.list();
    expect(events).toHaveLength(1);
    expect(events[0].description).toBe("Reading report.pdf");
    expect(events[0].status).toBe("completed");
    expect(typeof events[0].durationMs).toBe("number");
    expect(seen).toEqual([`${step}:pending`, `${step}:running`, `${step}:completed`]);
    expect(activity.snapshot()).toEqual(["Reading report.pdf"]);
  });
});
