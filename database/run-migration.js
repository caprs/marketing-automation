const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

require("dotenv").config({
  path: path.join(__dirname, "..", ".env"),
  quiet: true,
});

const pool = new Pool({
  host: process.env.POSTGRES_HOST || "localhost",
  port: Number(process.env.POSTGRES_PORT || 5435),
  database: process.env.POSTGRES_DB,
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
});

async function main() {
  const args = process.argv.slice(2);

  const filename = args.find((arg) => !arg.startsWith("--"));

  const execute = args.includes("--execute");

  if (!filename || !/^[a-zA-Z0-9_-]+\.sql$/.test(filename)) {
    throw new Error("Informe um nome de migration SQL valido.");
  }

  const filepath = path.join(__dirname, "migrations", filename);

  const originalSql = fs.readFileSync(filepath, "utf8");

  const checksum = crypto.createHash("sha256").update(originalSql).digest("hex");

  // A transacao sera controlada pelo executor.
  // Remove apenas os delimitadores externos
  // do arquivo de migration.

  const sql = originalSql
    .trim()
    .replace(/^BEGIN\s*;/i, "")
    .replace(/COMMIT\s*;\s*$/i, "");

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query("SET LOCAL lock_timeout = '5s'");

    const database = await client.query(`
      SELECT current_database() AS name
    `);

    if (database.rows[0].name !== "marketing_automation") {
      throw new Error("Banco de dados inesperado.");
    }

    // Impede dois executores de migrations
    // de trabalharem simultaneamente.

    await client.query(`
      SELECT pg_advisory_xact_lock(
        hashtext('marketing_automation_migrations')
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const previous = await client.query(
      `
        SELECT filename, checksum, applied_at
        FROM public.schema_migrations
        WHERE filename = $1
      `,
      [filename],
    );

    console.log("\n=== MIGRATION ===");
    console.log("Arquivo:", filename);
    console.log("Checksum:", checksum);

    console.log("Modo:", execute ? "EXECUTE" : "DRY-RUN");

    if (previous.rowCount > 0) {
      const applied = previous.rows[0];

      if (applied.checksum !== checksum) {
        throw new Error("Migration aplicada anteriormente com outro checksum.");
      }

      console.log("[UNCHANGED] Migration ja aplicada.");

      await client.query("ROLLBACK");
      return;
    }

    const before = await client.query(`
      SELECT
        (SELECT COUNT(*) FROM public.content_ideas)
          AS ideas,
        (SELECT COUNT(*) FROM public.content_posts)
          AS posts,
        (SELECT COUNT(*) FROM public.buffer_publications)
          AS buffer_publications,
        (SELECT COUNT(*) FROM public.brand_kits)
          AS brand_kits
    `);

    console.log("\n=== REGISTROS ANTES ===");
    console.table(before.rows);

    await client.query(sql);

    const after = await client.query(`
      SELECT
        (SELECT COUNT(*) FROM public.content_ideas)
          AS ideas,
        (SELECT COUNT(*) FROM public.content_posts)
          AS posts,
        (SELECT COUNT(*) FROM public.buffer_publications)
          AS buffer_publications,
        (SELECT COUNT(*) FROM public.brand_kits)
          AS brand_kits
    `);

    console.log("\n=== REGISTROS DEPOIS ===");
    console.table(after.rows);

    const preserved = Object.keys(before.rows[0]).every((key) => before.rows[0][key] === after.rows[0][key]);

    if (!preserved) {
      throw new Error("Quantidade de registros divergiu durante a migration.");
    }

    const columns = await client.query(`
      SELECT
        table_name,
        column_name,
        data_type,
        is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (
          (
            table_name = 'content_ideas'
            AND column_name IN (
              'editorial_category',
              'brand_exposure',
              'brand_kit_id',
              'editorial_score',
              'selection_context'
            )
          )
          OR
          (
            table_name = 'content_posts'
            AND column_name IN (
              'brand_kit_id',
              'visual_style'
            )
          )
        )
      ORDER BY table_name, column_name
    `);

    console.log("\n=== METADADOS EDITORIAIS ===");
    console.table(columns.rows);

    if (execute) {
      await client.query(
        `
          INSERT INTO public.schema_migrations (
            filename,
            checksum
          )
          VALUES ($1, $2)
        `,
        [filename, checksum],
      );

      await client.query("COMMIT");

      console.log("\n[APPLIED] Migration aplicada com sucesso.");
    } else {
      await client.query("ROLLBACK");

      console.log("\n[DRY-RUN] Migration testada com sucesso.");

      console.log("Todas as alteracoes foram revertidas.");
    }

    console.log("Quantidade de registros preservada: OK");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    console.error("\nERRO:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
