import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { eq } from "drizzle-orm";
import { legalDocuments } from "../drizzle/schema";
import { getDb } from "../server/db";

type LegalDoc = { slug: string; version: string; title: string; file: string };

const docs: LegalDoc[] = [
  { slug: "terms", version: "2027-01-01-v1", title: "Terms and Conditions — ManguCodes", file: "docs/LEGAL_TERMS.md" },
  { slug: "privacy", version: "2027-01-01-v1", title: "Privacy Policy — ManguCodes", file: "docs/LEGAL_PRIVACY.md" },
  { slug: "cookies", version: "2027-01-01-v1", title: "Cookie Policy — ManguCodes", file: "docs/LEGAL_COOKIES.md" },
];

async function seedOne(db: any, doc: LegalDoc) {
  const body = readFileSync(resolve(process.cwd(), doc.file), "utf8");
  const existing = await db.select().from(legalDocuments).where(eq(legalDocuments.slug, doc.slug));
  const sameVersion = existing.find((row: any) => row.version === doc.version);
  if (sameVersion) {
    await db.update(legalDocuments).set({ title: doc.title, body, status: "published", effectiveAt: new Date() }).where(eq(legalDocuments.id, sameVersion.id));
    console.log(`[Legal] Updated ${doc.slug} v${doc.version} (id=${sameVersion.id}).`);
  } else {
    const [inserted] = await db.insert(legalDocuments).values({ slug: doc.slug, version: doc.version, title: doc.title, body, status: "published", effectiveAt: new Date() }).returning();
    console.log(`[Legal] Inserted ${doc.slug} v${doc.version} (id=${inserted.id}).`);
  }
  // Retire older published versions of the same slug.
  const refreshed = await db.select().from(legalDocuments).where(eq(legalDocuments.slug, doc.slug));
  for (const row of refreshed) {
    if (row.version !== doc.version && row.status === "published") {
      await db.update(legalDocuments).set({ status: "retired" }).where(eq(legalDocuments.id, row.id));
      console.log(`[Legal] Retired older ${doc.slug} v${row.version} (id=${row.id}).`);
    }
  }
}

async function main() {
  const db = await getDb();
  if (!db) throw new Error("DATABASE_URL is not configured.");
  for (const doc of docs) await seedOne(db, doc);
  process.exit(0);
}

main().catch((error) => {
  console.error("[Legal] Failed:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
