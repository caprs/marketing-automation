const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const pool = require("../api/config/database");

const EXPECTED_DATABASE = "marketing_automation";

const MIGRATION_FILENAME = "002_unique_content_post_idea.sql";

const MIGRATION_CHECKSUM = "63a4b42d09e553ecc6d9a4750b41378b311fdc7450e9e2d737200cfadc0db6cc";

const INDEX_NAME = "uq_content_posts_idea_id";

const RUN_ID = randomUUID();

const TEST_PREFIX = `[HOMOLOGACAO UNICIDADE ${RUN_ID}]`;

let passed = 0;

async function check(name, callback) {
  await callback();

  passed++;

  console.log(`[OK] ${name}`);
}

async function getCounts(db = pool) {
  const result = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM content_ideas)
        AS content_ideas,

      (SELECT COUNT(*) FROM content_posts)
        AS content_posts,

      (SELECT COUNT(*) FROM content_slides)
        AS content_slides,

      (SELECT COUNT(*) FROM content_assets)
        AS content_assets,

      (SELECT COUNT(*) FROM content_fingerprints)
        AS content_fingerprints,

      (SELECT COUNT(*) FROM buffer_publications)
        AS buffer_publications,

      (SELECT COUNT(*) FROM content_reviews)
        AS content_reviews,

      (SELECT COUNT(*) FROM brand_kits)
        AS brand_kits
  `);

  return result.rows[0];
}

async function expectUniqueViolation(client, callback) {
  await client.query("SAVEPOINT uniqueness_test");

  let capturedError;

  try {
    await callback();
  } catch (error) {
    capturedError = error;
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT uniqueness_test");

    await client.query("RELEASE SAVEPOINT uniqueness_test");
  }

  assert.ok(capturedError, "A duplicidade deveria ter sido bloqueada.");

  assert.equal(capturedError.code, "23505");

  assert.equal(capturedError.constraint, INDEX_NAME);
}

async function createIdea(client, brand, suffix) {
  const result = await client.query(
    `
      INSERT INTO public.content_ideas (
        brand_id,
        brand_kit_id,
        title,
        topic,
        editorial_pillar,
        objective,
        editorial_category,
        brand_exposure,
        source,
        status
      )
      VALUES (
        $1,
        $2,
        $3,
        'Homologação de unicidade',
        'Atendimento',
        'educacao',
        'educacao',
        'contextual',
        'integration_test',
        'APPROVED'
      )
      RETURNING *
    `,
    [brand.brand_id, brand.brand_kit_id, `${TEST_PREFIX} ${suffix}`],
  );

  return result.rows[0];
}

async function createPost(client, brand, ideaId, suffix) {
  const result = await client.query(
    `
      INSERT INTO public.content_posts (
        brand_id,
        brand_kit_id,
        idea_id,
        title,
        format,
        objective,
        status,
        workflow_version
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        'CAROUSEL',
        'educacao',
        'DRAFT',
        'integration-test'
      )
      RETURNING *
    `,
    [brand.brand_id, brand.brand_kit_id, ideaId, `${TEST_PREFIX} ${suffix}`],
  );

  return result.rows[0];
}

async function main() {
  if (!process.argv.includes("--execute")) {
    console.log("Execução não autorizada.");

    console.log("Utilize --execute para realizar a homologação.");

    return;
  }

  console.log("\n=== VALIDACAO DO AMBIENTE ===");

  const environment = await pool.query(`
    SELECT
      current_database() AS database,
      current_schema() AS schema,
      current_user AS usuario
  `);

  console.table(environment.rows);

  assert.equal(environment.rows[0].database, EXPECTED_DATABASE);

  assert.equal(environment.rows[0].schema, "public");

  const baseline = await getCounts();

  console.log("\nRegistros antes:");

  console.table([baseline]);

  await check("migration 002 registrada com checksum correto", async () => {
    const result = await pool.query(
      `
          SELECT filename, checksum
          FROM public.schema_migrations
          WHERE filename = $1
        `,
      [MIGRATION_FILENAME],
    );

    assert.equal(result.rowCount, 1);

    assert.equal(result.rows[0].checksum, MIGRATION_CHECKSUM);
  });

  await check("índice único parcial existente e válido", async () => {
    const result = await pool.query(
      `
          SELECT
            i.indisunique AS unique_index,
            i.indisvalid AS valid_index,
            i.indisready AS ready_index,
            pg_get_indexdef(i.indexrelid)
              AS definition,
            pg_get_expr(i.indpred, i.indrelid)
              AS predicate
          FROM pg_index i
          INNER JOIN pg_class c
            ON c.oid = i.indexrelid
          WHERE i.indrelid =
            'public.content_posts'::regclass
            AND c.relname = $1
        `,
      [INDEX_NAME],
    );

    assert.equal(result.rowCount, 1);

    const index = result.rows[0];

    assert.equal(index.unique_index, true);

    assert.equal(index.valid_index, true);

    assert.equal(index.ready_index, true);

    assert.match(index.definition, /\(idea_id\)/i);

    assert.match(index.predicate, /idea_id IS NOT NULL/i);

    console.table(result.rows);
  });

  const client = await pool.connect();

  let transactionStarted = false;

  let releaseError;

  let executionError;

  try {
    await client.query("BEGIN");

    transactionStarted = true;

    await client.query(`
      SET LOCAL lock_timeout = '3s'
    `);

    await client.query(`
      SET LOCAL statement_timeout = '15s'
    `);

    await client.query(`
      SET LOCAL idle_in_transaction_session_timeout = '60s'
    `);

    console.log("\n=== TESTES TRANSACIONAIS ===");

    const brandResult = await client.query(`
      SELECT
        b.id AS brand_id,
        bk.id AS brand_kit_id
      FROM public.brands b
      INNER JOIN public.brand_kits bk
        ON bk.brand_id = b.id
      WHERE b.slug = 'assertchat'
        AND b.active = TRUE
        AND bk.active = TRUE
        AND bk.version = 2
    `);

    assert.equal(brandResult.rowCount, 1);

    const brand = brandResult.rows[0];

    let ideaA;
    let ideaB;
    let postA;
    let postB;

    await check("permite criar duas pautas independentes", async () => {
      ideaA = await createIdea(client, brand, "Pauta A");

      ideaB = await createIdea(client, brand, "Pauta B");

      assert.notEqual(ideaA.id, ideaB.id);
    });

    await check("permite primeira publicação vinculada à pauta A", async () => {
      postA = await createPost(client, brand, ideaA.id, "Post A");

      assert.equal(postA.idea_id, ideaA.id);
    });

    await check("bloqueia segunda publicação vinculada à pauta A", async () => {
      await expectUniqueViolation(client, () => createPost(client, brand, ideaA.id, "Post duplicado"));
    });

    await check("permite publicação vinculada à pauta B", async () => {
      postB = await createPost(client, brand, ideaB.id, "Post B");

      assert.equal(postB.idea_id, ideaB.id);
    });

    await check("bloqueia alteração para uma pauta já vinculada", async () => {
      await expectUniqueViolation(client, () =>
        client.query(
          `
                UPDATE public.content_posts
                SET idea_id = $1
                WHERE id = $2
              `,
          [ideaA.id, postB.id],
        ),
      );
    });

    await check("preserva vínculo original após tentativa duplicada", async () => {
      const result = await client.query(
        `
            SELECT idea_id
            FROM public.content_posts
            WHERE id = $1
          `,
        [postB.id],
      );

      assert.equal(result.rows[0].idea_id, ideaB.id);
    });

    await check("permite múltiplas publicações sem pauta", async () => {
      const legacyA = await createPost(client, brand, null, "Post legado A");

      const legacyB = await createPost(client, brand, null, "Post legado B");

      assert.equal(legacyA.idea_id, null);

      assert.equal(legacyB.idea_id, null);

      assert.notEqual(legacyA.id, legacyB.id);
    });

    await check("mantém somente quatro publicações de teste", async () => {
      const counts = await getCounts(client);

      assert.equal(Number(counts.content_posts), Number(baseline.content_posts) + 4);

      assert.equal(Number(counts.content_ideas), Number(baseline.content_ideas) + 2);

      assert.deepEqual(
        {
          ...counts,

          content_posts: baseline.content_posts,

          content_ideas: baseline.content_ideas,
        },
        baseline,
      );

      console.table([counts]);
    });

    await check("não existem pautas vinculadas a múltiplos posts", async () => {
      const result = await client.query(`
          SELECT
            idea_id,
            COUNT(*) AS quantidade
          FROM public.content_posts
          WHERE idea_id IS NOT NULL
          GROUP BY idea_id
          HAVING COUNT(*) > 1
        `);

      assert.equal(result.rowCount, 0);
    });
  } catch (error) {
    executionError = error;
  } finally {
    try {
      if (transactionStarted) {
        await client.query("ROLLBACK");

        console.log("\n[OK] Rollback obrigatório concluído.");
      }
    } catch (error) {
      releaseError = error;

      executionError ??= error;
    } finally {
      client.release(releaseError);
    }
  }

  console.log("\n=== VERIFICACAO FINAL ===");

  await check("quantidades originais preservadas após rollback", async () => {
    const finalCounts = await getCounts();

    console.log("Antes:");

    console.table([baseline]);

    console.log("Depois:");

    console.table([finalCounts]);

    assert.deepEqual(finalCounts, baseline);
  });

  await check("nenhum registro residual de homologação", async () => {
    const result = await pool.query(
      `
          SELECT
            (
              SELECT COUNT(*)
              FROM public.content_ideas
              WHERE title LIKE $1
            ) AS residual_ideas,

            (
              SELECT COUNT(*)
              FROM public.content_posts
              WHERE title LIKE $1
            ) AS residual_posts
        `,
      [`${TEST_PREFIX}%`],
    );

    console.table(result.rows);

    assert.equal(Number(result.rows[0].residual_ideas), 0);

    assert.equal(Number(result.rows[0].residual_posts), 0);
  });

  if (executionError) {
    throw executionError;
  }

  assert.equal(passed, 13);

  console.log("\nTestes aprovados:", passed);

  console.log("HOMOLOGACAO DA UNICIDADE CONCLUIDA COM SUCESSO.");
}

main()
  .catch((error) => {
    console.error("\nERRO:", error.message);

    console.error("Testes aprovados:", passed);

    process.exitCode = 1;
  })
  .finally(() => pool.end());
