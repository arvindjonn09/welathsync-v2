import { readFile } from "node:fs/promises";

export async function ensurePrismaSqliteSchema(prisma) {
  const existingTables = await prisma.$queryRaw`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'User'
  `;
  if (existingTables.length > 0) return;

  const sql = await readFile(new URL("../../prisma/sqlite-bootstrap.sql", import.meta.url), "utf8");

  for (const statement of splitSqlStatements(sql)) {
    await prisma.$executeRawUnsafe(statement);
  }
}

function splitSqlStatements(sql) {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0 && !statement.startsWith("--"));
}
