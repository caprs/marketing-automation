const fs = require("fs");
const path = require("path");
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

const VALID_BRANDS = ["assertech", "assertchat"];

function parseArguments() {
  const args = process.argv.slice(2);

  const brandArg = args.find((arg) => arg.startsWith("--brand="));

  const restoreArg = args.find((arg) => arg.startsWith("--restore="));

  const slug = brandArg?.split("=")[1];
  const execute = args.includes("--execute");

  const restoreVersion = restoreArg ? Number(restoreArg.split("=")[1]) : null;

  if (!VALID_BRANDS.includes(slug)) {
    throw new Error("Informe --brand=assertchat ou --brand=assertech.");
  }

  if (restoreArg && (!Number.isInteger(restoreVersion) || restoreVersion < 1)) {
    throw new Error("Versão de restauração inválida.");
  }

  return {
    slug,
    execute,
    restoreVersion,
  };
}

function loadBrandKit(slug) {
  const file = path.join(__dirname, "..", "brand-kits", `${slug}.json`);

  if (!fs.existsSync(file)) {
    throw new Error(`Arquivo não encontrado: ${file}`);
  }

  const data = JSON.parse(fs.readFileSync(file, "utf8"));

  const requiredFields = [
    "brand",
    "positioning",
    "audience",
    "editorial_pillars",
    "allowed_claims",
    "forbidden_claims",
  ];

  for (const field of requiredFields) {
    if (!data[field]) {
      throw new Error(`Campo obrigatório ausente: ${field}`);
    }
  }

  if (data.brand.slug !== slug) {
    throw new Error("O slug do JSON diverge da marca selecionada.");
  }

  if (!Array.isArray(data.allowed_claims)) {
    throw new Error("allowed_claims inválido.");
  }

  if (!Array.isArray(data.forbidden_claims)) {
    throw new Error("forbidden_claims inválido.");
  }

  const strategy = data.editorial_strategy;

  if (strategy) {
    const categoryTotal = strategy.categories.reduce((total, category) => total + category.weight, 0);

    const exposureTotal = Object.values(strategy.brand_exposure_targets).reduce((total, weight) => total + weight, 0);

    const selectionTotal = Object.values(strategy.selection_weights).reduce((total, weight) => total + weight, 0);

    if (categoryTotal !== 100 || exposureTotal !== 100 || selectionTotal !== 100) {
      throw new Error("Os pesos da estratégia editorial devem totalizar 100%.");
    }
  }

  return data;
}

async function getBrand(client, slug) {
  const result = await client.query(
    `
      SELECT id, slug
      FROM public.brands
      WHERE slug = $1
      FOR UPDATE
    `,
    [slug],
  );

  if (result.rowCount !== 1) {
    throw new Error(`Marca não encontrada ou duplicada: ${slug}`);
  }

  return result.rows[0];
}

async function getActiveBrandKit(client, brandId) {
  const result = await client.query(
    `
      SELECT
        id,
        version,
        active
      FROM public.brand_kits
      WHERE brand_id = $1
        AND active = TRUE
      FOR UPDATE
    `,
    [brandId],
  );

  if (result.rowCount > 1) {
    throw new Error("Existem múltiplas versões ativas.");
  }

  return result.rows[0] ?? null;
}

async function getNextVersion(client, brandId) {
  const result = await client.query(
    `
      SELECT
        COALESCE(MAX(version), 0) + 1
          AS next_version
      FROM public.brand_kits
      WHERE brand_id = $1
    `,
    [brandId],
  );

  return Number(result.rows[0].next_version);
}

async function isSameContent(client, kitId, data) {
  const result = await client.query(
    `
      SELECT data = $1::jsonb AS identical
      FROM public.brand_kits
      WHERE id = $2
    `,
    [JSON.stringify(data), kitId],
  );

  return result.rows[0]?.identical === true;
}

async function deactivateBrandKits(client, brandId) {
  await client.query(
    `
      UPDATE public.brand_kits
      SET
        active = FALSE,
        updated_at = NOW()
      WHERE brand_id = $1
        AND active = TRUE
    `,
    [brandId],
  );
}

async function syncBrandKit(client, brand, execute) {
  const data = loadBrandKit(brand.slug);

  const current = await getActiveBrandKit(client, brand.id);

  if (current) {
    const identical = await isSameContent(client, current.id, data);

    if (identical) {
      console.log(`[UNCHANGED] ${brand.slug} v${current.version}`);

      console.log("O conteúdo do JSON já está sincronizado.");

      return;
    }
  }

  const nextVersion = await getNextVersion(client, brand.id);

  console.log("Versão atual:", current?.version ?? "Nenhuma");

  console.log("Nova versão:", nextVersion);

  if (!execute) {
    console.log("[DRY-RUN] Nova versão seria criada.");

    return;
  }

  await deactivateBrandKits(client, brand.id);

  const result = await client.query(
    `
      INSERT INTO public.brand_kits (
        brand_id,
        version,
        data,
        active
      )
      VALUES (
        $1,
        $2,
        $3::jsonb,
        TRUE
      )
      RETURNING id, version, active
    `,
    [brand.id, nextVersion, JSON.stringify(data)],
  );

  console.log(`[CREATED] ${brand.slug} v${nextVersion}`);

  console.table(result.rows);
}

async function restoreBrandKit(client, brand, version, execute) {
  const current = await getActiveBrandKit(client, brand.id);

  const result = await client.query(
    `
      SELECT
        id,
        version,
        active
      FROM public.brand_kits
      WHERE brand_id = $1
        AND version = $2
      FOR UPDATE
    `,
    [brand.id, version],
  );

  if (result.rowCount !== 1) {
    throw new Error(`Versão ${version} não encontrada para ${brand.slug}.`);
  }

  const target = result.rows[0];

  if (current?.id === target.id) {
    console.log(`[UNCHANGED] A versão ${version} já está ativa.`);

    return;
  }

  console.log("Versão atual:", current?.version ?? "Nenhuma");

  console.log("Versão a restaurar:", target.version);

  if (!execute) {
    console.log("[DRY-RUN] Versão anterior seria reativada.");

    return;
  }

  await deactivateBrandKits(client, brand.id);

  await client.query(
    `
      UPDATE public.brand_kits
      SET
        active = TRUE,
        updated_at = NOW()
      WHERE id = $1
        AND brand_id = $2
    `,
    [target.id, brand.id],
  );

  console.log(`[RESTORED] ${brand.slug} v${target.version}`);
}

async function validateActiveVersion(client, brandId) {
  const result = await client.query(
    `
      SELECT
        COUNT(*) FILTER (
          WHERE active = TRUE
        )::int AS active_count
      FROM public.brand_kits
      WHERE brand_id = $1
    `,
    [brandId],
  );

  if (result.rows[0].active_count !== 1) {
    throw new Error("A marca deve possuir exatamente uma versão ativa.");
  }
}

async function showVersions(client, brandId) {
  const result = await client.query(
    `
      SELECT
        id,
        version,
        active,
        data #>> '{editorial_strategy,policy_version}'
          AS policy_version,
        created_at,
        updated_at
      FROM public.brand_kits
      WHERE brand_id = $1
      ORDER BY version
    `,
    [brandId],
  );

  console.table(result.rows);
}

async function main() {
  const options = parseArguments();

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query("SET LOCAL lock_timeout = '5s'");

    const database = await client.query("SELECT current_database() AS name");

    if (database.rows[0].name !== "marketing_automation") {
      throw new Error("Banco de dados inesperado.");
    }

    console.log("\n=== SINCRONIZAÇÃO BRAND KIT ===");

    console.log("Marca:", options.slug);

    console.log("Modo:", options.execute ? "EXECUTE" : "DRY-RUN");

    console.log("Operação:", options.restoreVersion !== null ? "RESTORE" : "SYNC");

    const brand = await getBrand(client, options.slug);

    if (options.restoreVersion !== null) {
      await restoreBrandKit(client, brand, options.restoreVersion, options.execute);
    } else {
      await syncBrandKit(client, brand, options.execute);
    }

    if (options.execute) {
      await validateActiveVersion(client, brand.id);

      await client.query("COMMIT");

      console.log("\nOperação confirmada no PostgreSQL.");
    } else {
      await client.query("ROLLBACK");

      console.log("\nSimulação concluída. Nenhum registro alterado.");
    }

    console.log("\n=== VERSÕES NO BANCO ===");

    await showVersions(client, brand.id);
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
