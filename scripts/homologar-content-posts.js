const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const pool = require("../api/config/database");

const { createContentPostsService, ContentPostError } = require("../api/services/content-posts.service");

const postsRepository = require("../api/repositories/content-posts.repository");

const ideasRepository = require("../api/repositories/content-ideas.repository");

const { validatePostCreation } = require("../api/validators/content-posts.validator");

const EXPECTED_DATABASE = "marketing_automation";
const EXPECTED_SCHEMA = "public";
const EXPECTED_CHECKS = 30;

const TEST_PREFIX = `[HOMOLOGACAO POSTS ${randomUUID()}]`;

const TABLES = [
  "content_ideas",
  "content_posts",
  "content_slides",
  "content_assets",
  "content_fingerprints",
  "buffer_publications",
  "content_reviews",
  "brand_kits",
];

let passed = 0;
let createdIdeas = 0;
let createdPosts = 0;

function check(description, condition) {
  assert.ok(condition, description);

  passed += 1;

  console.log(`✔ [${passed}/${EXPECTED_CHECKS}] ${description}`);
}

async function getCounts(database) {
  const counts = {};

  for (const table of TABLES) {
    const result = await database.query(`
      SELECT COUNT(*)::integer AS total
      FROM public.${table}
    `);

    counts[table] = Number(result.rows[0].total);
  }

  return counts;
}

function countsAreEqual(first, second) {
  return TABLES.every((table) => first[table] === second[table]);
}

async function validateEnvironment() {
  const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_schema() AS schema
  `);

  const environment = result.rows[0];

  assert.equal(environment.database, EXPECTED_DATABASE, "Banco de dados diferente do esperado.");

  assert.equal(environment.schema, EXPECTED_SCHEMA, "Schema diferente do esperado.");

  console.log("\n=== AMBIENTE ===");
  console.table([environment]);

  const index = await pool.query(`
    SELECT
      i.indisunique AS unique,
      i.indisvalid AS valid,
      i.indisready AS ready
    FROM pg_index i
    INNER JOIN pg_class c
      ON c.oid = i.indexrelid
    INNER JOIN pg_namespace n
      ON n.oid = c.relnamespace
    WHERE c.relname = 'uq_content_posts_idea_id'
      AND n.nspname = 'public'
  `);

  assert.equal(index.rowCount, 1, "Índice de unicidade não encontrado.");

  assert.equal(index.rows[0].unique, true);
  assert.equal(index.rows[0].valid, true);
  assert.equal(index.rows[0].ready, true);

  console.log("Índice de unicidade validado.");
}

async function findBrand(client, slug) {
  const result = await client.query(
    `
    SELECT
      b.id,
      b.slug,
      b.active,
      bk.id AS brand_kit_id,
      bk.version AS brand_kit_version
    FROM public.brands b
    INNER JOIN public.brand_kits bk
      ON bk.brand_id = b.id
      AND bk.active = TRUE
    WHERE b.slug = $1
      AND b.active = TRUE
  `,
    [slug],
  );

  assert.equal(result.rowCount, 1, `Marca ativa ou Brand Kit não encontrado: ${slug}`);

  return result.rows[0];
}

/*
 * O Service utiliza BEGIN, COMMIT e ROLLBACK normalmente.
 *
 * Durante esta homologação, essas operações são convertidas
 * em SAVEPOINTS dentro de uma transação externa.
 *
 * Dessa forma, conseguimos testar o comportamento
 * transacional sem persistir os registros de teste.
 */
function createTransactionalAdapter(client) {
  let sequence = 0;

  return {
    async connect() {
      const savepoint = `homologacao_posts_${++sequence}`;

      let active = false;

      return {
        async query(sql, parameters) {
          const command = typeof sql === "string" ? sql.trim().toUpperCase() : "";

          if (command === "BEGIN") {
            assert.equal(active, false, "Transação interna já iniciada.");

            const result = await client.query(`SAVEPOINT ${savepoint}`);

            active = true;

            return result;
          }

          if (command === "COMMIT") {
            assert.equal(active, true, "Não existe transação interna ativa.");

            const result = await client.query(`RELEASE SAVEPOINT ${savepoint}`);

            active = false;

            return result;
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true, "Não existe transação interna para rollback.");

            await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);

            const result = await client.query(`RELEASE SAVEPOINT ${savepoint}`);

            active = false;

            return result;
          }

          return client.query(sql, parameters);
        },

        release(error) {
          if (error) {
            throw error;
          }

          assert.equal(active, false, "Conexão interna liberada com transação ativa.");
        },
      };
    },
  };
}

async function createIdea(client, brand, options = {}) {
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
      $4,
      $5,
      $6,
      $7,
      $8,
      $9,
      $10
    )
    RETURNING *
  `,
    [
      brand.id,
      options.brand_kit_id ?? brand.brand_kit_id,
      `${TEST_PREFIX} ${options.title ?? "Pauta editorial"}`,
      "Homologação de publicações",
      "Atendimento",
      "educacao",
      "educacao",
      "contextual",
      "integration_test",
      options.status ?? "APPROVED",
    ],
  );

  assert.equal(result.rowCount, 1);

  createdIdeas += 1;

  return result.rows[0];
}

function postPayload(brandId, options = {}) {
  return {
    brand_id: brandId,

    format: "CAROUSEL",

    status: "DRAFT",

    title: `${TEST_PREFIX} Publicação editorial`,

    hook: "Gancho de homologação",

    caption: "Legenda de homologação.\nSegunda linha.",

    cta: "Conheça a solução.",

    generation_model: "integration-test",

    prompt_version: "v2",

    workflow_version: "integration-test",

    ...options,
  };
}

async function createPost(service, payload) {
  const validation = validatePostCreation(payload);

  assert.equal(validation.error, null, validation.error || "Payload inválido.");

  assert.ok(validation.data);

  const post = await service.createPost(validation.data);

  assert.ok(post?.id);

  createdPosts += 1;

  return post;
}

async function expectBusinessError(callback, statusCode, errorCode) {
  await assert.rejects(callback, (error) => {
    assert.ok(error instanceof ContentPostError, "Era esperado um erro de negócio.");

    assert.equal(error.statusCode, statusCode);
    assert.equal(error.code, errorCode);

    return true;
  });

  return true;
}

async function getIdea(client, ideaId, brandId) {
  return ideasRepository.findIdeaById(ideaId, brandId, client);
}

async function assertIdeaUnchanged(client, idea, expectedStatus) {
  const persisted = await getIdea(client, idea.id, idea.brand_id);

  assert.ok(persisted);

  assert.equal(persisted.status, expectedStatus);

  const post = await postsRepository.findPostByIdeaId(idea.id, idea.brand_id, client);

  assert.equal(post, null, "Uma publicação indevida foi criada.");

  return true;
}

async function countPostsByIdea(client, ideaId) {
  const result = await client.query(
    `
    SELECT COUNT(*)::integer AS total
    FROM public.content_posts
    WHERE idea_id = $1
  `,
    [ideaId],
  );

  return Number(result.rows[0].total);
}

async function validateConcurrentLock(brandId) {
  const concurrentClient = await pool.connect();

  let transactionStarted = false;
  let releaseError;

  try {
    await concurrentClient.query("BEGIN");

    transactionStarted = true;

    await concurrentClient.query(`
      SET LOCAL lock_timeout = '1000ms'
    `);

    await concurrentClient.query(`
      SET LOCAL statement_timeout = '5s'
    `);

    /*
     * A transação principal já possui o bloqueio da marca.
     * Uma segunda conexão não pode adquirir o mesmo
     * bloqueio exclusivo antes de sua liberação.
     */
    await assert.rejects(
      () => ideasRepository.lockBrandById(brandId, concurrentClient),
      (error) => error.code === "55P03",
    );

    return true;
  } finally {
    if (transactionStarted) {
      try {
        await concurrentClient.query("ROLLBACK");
      } catch (error) {
        releaseError = error;
        throw error;
      } finally {
        concurrentClient.release(releaseError);
      }
    } else {
      concurrentClient.release();
    }
  }
}

async function countResidualRecords(database) {
  const result = await database.query(
    `
    SELECT
      (
        SELECT COUNT(*)
        FROM public.content_ideas
        WHERE title LIKE $1
      )::integer AS ideas,
      (
        SELECT COUNT(*)
        FROM public.content_posts
        WHERE title LIKE $1
      )::integer AS posts
  `,
    [`${TEST_PREFIX}%`],
  );

  return result.rows[0];
}

async function runChecks(client, baseline) {
  const assertchat = await findBrand(client, "assertchat");

  const assertech = await findBrand(client, "assertech");

  console.log("\n=== MARCAS UTILIZADAS ===");

  console.table([assertchat, assertech]);

  const database = createTransactionalAdapter(client);

  const service = createContentPostsService({
    database,
    posts: postsRepository,
    ideas: ideasRepository,
  });

  console.log("\n=== VERIFICACOES TRANSACIONAIS ===");

  /*
   * 01 — Publicação legada.
   */
  const legacyPost = await createPost(service, postPayload(assertchat.id));

  check(
    "Cria publicação legada sem pauta e sem Brand Kit",
    legacyPost.idea_id === null && legacyPost.brand_kit_id === null,
  );

  /*
   * 02 — Compatibilidade com múltiplos posts legados.
   */
  const secondLegacyPost = await createPost(service, postPayload(assertchat.id));

  check(
    "Permite múltiplas publicações sem pauta vinculada",
    secondLegacyPost.id !== legacyPost.id && secondLegacyPost.idea_id === null,
  );

  /*
   * 03 a 09 — Criação vinculada e consumo da pauta.
   */
  const approvedIdea = await createIdea(client, assertchat, {
    title: "Pauta aprovada",
  });

  const linkedPost = await createPost(
    service,
    postPayload(assertchat.id, {
      idea_id: approvedIdea.id,

      content_angle: "Eficiência operacional",

      hook_type: "question",

      content_structure: "problem_solution",

      target_audience: "Gestores de atendimento",

      key_message: "Organizar o atendimento",

      visual_style: "editorial",
    }),
  );

  check(
    "Cria publicação vinculada a uma pauta aprovada",
    linkedPost.idea_id === approvedIdea.id && linkedPost.status === "DRAFT",
  );

  check("Herda o Brand Kit da pauta", linkedPost.brand_kit_id === approvedIdea.brand_kit_id);

  check("Herda o objetivo editorial da pauta", linkedPost.objective === approvedIdea.objective);

  const consumedIdea = await getIdea(client, approvedIdea.id, assertchat.id);

  check("Consome a pauta automaticamente com status USED", consumedIdea.status === "USED");

  const persistedResult = await postsRepository.findPost(linkedPost.id, client);

  const persistedPost = persistedResult.rows[0];

  const metadataFields = [
    "content_angle",
    "hook_type",
    "content_structure",
    "target_audience",
    "key_message",
    "visual_style",
    "generation_model",
    "prompt_version",
    "workflow_version",
    "caption",
  ];

  check(
    "Persiste corretamente os metadados editoriais",
    persistedPost &&
      metadataFields.every((field) => persistedPost[field] === linkedPost[field]) &&
      persistedPost.visual_style === "editorial" &&
      persistedPost.caption === "Legenda de homologação.\nSegunda linha.",
  );

  const foundByIdea = await postsRepository.findPostByIdeaId(approvedIdea.id, assertchat.id, client);

  check("Localiza publicação pelo identificador da pauta", foundByIdea?.id === linkedPost.id);

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: approvedIdea.id,
        }),
      ),
    409,
    "IDEA_ALREADY_USED",
  );

  check(
    "Impede reutilização da pauta e mantém uma publicação",
    (await countPostsByIdea(client, approvedIdea.id)) === 1,
  );

  /*
   * 10 — Pauta DRAFT.
   */
  const draftIdea = await createIdea(client, assertchat, {
    title: "Pauta não aprovada",
    status: "DRAFT",
  });

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: draftIdea.id,
        }),
      ),
    409,
    "IDEA_NOT_APPROVED",
  );

  check("Bloqueia publicações vinculadas a pautas DRAFT", await assertIdeaUnchanged(client, draftIdea, "DRAFT"));

  /*
   * 11 — Pauta REJECTED.
   */
  const rejectedIdea = await createIdea(client, assertchat, {
    title: "Pauta rejeitada",
    status: "REJECTED",
  });

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: rejectedIdea.id,
        }),
      ),
    409,
    "IDEA_NOT_APPROVED",
  );

  check(
    "Bloqueia publicações vinculadas a pautas rejeitadas",
    await assertIdeaUnchanged(client, rejectedIdea, "REJECTED"),
  );

  /*
   * 12 — Pauta inexistente.
   */
  check(
    "Rejeita pauta inexistente",
    await expectBusinessError(
      () =>
        createPost(
          service,
          postPayload(assertchat.id, {
            idea_id: randomUUID(),
          }),
        ),
      404,
      "IDEA_NOT_FOUND",
    ),
  );

  /*
   * 13 a 15 — Isolamento entre marcas.
   */
  const otherBrandIdea = await createIdea(client, assertech, {
    title: "Pauta independente Assertech",
  });

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: otherBrandIdea.id,
        }),
      ),
    404,
    "IDEA_NOT_FOUND",
  );

  check(
    "Impede vínculo com pauta pertencente a outra marca",
    await assertIdeaUnchanged(client, otherBrandIdea, "APPROVED"),
  );

  const wrongBrandPost = await postsRepository.findPostByIdeaId(approvedIdea.id, assertech.id, client);

  check("Restringe a consulta de publicação à marca correta", wrongBrandPost === null);

  const independentPost = await createPost(
    service,
    postPayload(assertech.id, {
      idea_id: otherBrandIdea.id,
    }),
  );

  const independentIdea = await getIdea(client, otherBrandIdea.id, assertech.id);

  check(
    "Permite operação editorial independente da Assertech",
    independentPost.brand_id === assertech.id &&
      independentPost.brand_kit_id === assertech.brand_kit_id &&
      independentIdea.status === "USED",
  );

  /*
   * 16 e 17 — Divergência de metadados.
   */
  const metadataIdea = await createIdea(client, assertchat, {
    title: "Pauta para conflitos de metadados",
  });

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: metadataIdea.id,

          brand_kit_id: assertech.brand_kit_id,
        }),
      ),
    409,
    "IDEA_BRAND_KIT_MISMATCH",
  );

  check(
    "Rejeita Brand Kit divergente do Brand Kit da pauta",
    await assertIdeaUnchanged(client, metadataIdea, "APPROVED"),
  );

  await expectBusinessError(
    () =>
      createPost(
        service,
        postPayload(assertchat.id, {
          idea_id: metadataIdea.id,

          objective: "conversao",
        }),
      ),
    409,
    "IDEA_OBJECTIVE_MISMATCH",
  );

  check("Rejeita objetivo editorial divergente da pauta", await assertIdeaUnchanged(client, metadataIdea, "APPROVED"));

  /*
   * 18 — Brand Kit incorreto no fluxo legado.
   */
  check(
    "Rejeita Brand Kit de outra marca no fluxo legado",
    await expectBusinessError(
      () =>
        createPost(
          service,
          postPayload(assertchat.id, {
            brand_kit_id: assertech.brand_kit_id,
          }),
        ),
      409,
      "BRAND_KIT_MISMATCH",
    ),
  );

  /*
   * 19 — Brand Kit histórico.
   */
  const historicalResult = await client.query(
    `
    SELECT id, version, active
    FROM public.brand_kits
    WHERE brand_id = $1
      AND active = FALSE
    ORDER BY version DESC
    LIMIT 1
  `,
    [assertchat.id],
  );

  assert.equal(historicalResult.rowCount, 1, "Brand Kit histórico da AssertChat não encontrado.");

  const historicalKit = historicalResult.rows[0];

  const historicalIdea = await createIdea(client, assertchat, {
    title: "Pauta com Brand Kit histórico",

    brand_kit_id: historicalKit.id,
  });

  const historicalPost = await createPost(
    service,
    postPayload(assertchat.id, {
      idea_id: historicalIdea.id,
    }),
  );

  const historicalConsumed = await getIdea(client, historicalIdea.id, assertchat.id);

  check(
    "Preserva o Brand Kit histórico de uma pauta aprovada",
    historicalKit.active === false &&
      historicalPost.brand_kit_id === historicalKit.id &&
      historicalConsumed.status === "USED",
  );

  /*
   * 20 a 23 — Falha controlada e rollback.
   *
   * A falha é injetada após a execução real
   * do consumo da pauta no PostgreSQL.
   */
  const rollbackIdea = await createIdea(client, assertchat, {
    title: "Pauta para teste de rollback",
  });

  let consumptionExecuted = false;

  const failingIdeasRepository = {
    ...ideasRepository,

    async markIdeaAsUsed(data, transactionClient) {
      const result = await ideasRepository.markIdeaAsUsed(data, transactionClient);

      assert.equal(result?.status, "USED");

      consumptionExecuted = true;

      throw new Error("FALHA_CONTROLADA_APOS_CONSUMO");
    },
  };

  const failingService = createContentPostsService({
    database,
    posts: postsRepository,
    ideas: failingIdeasRepository,
  });

  await assert.rejects(
    () =>
      createPost(
        failingService,
        postPayload(assertchat.id, {
          idea_id: rollbackIdea.id,
        }),
      ),
    (error) => error.message === "FALHA_CONTROLADA_APOS_CONSUMO",
  );

  check("Simula falha após o consumo real da pauta", consumptionExecuted);

  const rolledBackPost = await postsRepository.findPostByIdeaId(rollbackIdea.id, assertchat.id, client);

  check("Rollback remove a publicação criada na operação", rolledBackPost === null);

  const restoredIdea = await getIdea(client, rollbackIdea.id, assertchat.id);

  check("Rollback restaura a pauta para APPROVED", restoredIdea.status === "APPROVED");

  const retriedPost = await createPost(
    service,
    postPayload(assertchat.id, {
      idea_id: rollbackIdea.id,
    }),
  );

  const retriedIdea = await getIdea(client, rollbackIdea.id, assertchat.id);

  check(
    "Permite nova tentativa após rollback completo",
    retriedPost.idea_id === rollbackIdea.id &&
      retriedIdea.status === "USED" &&
      (await countPostsByIdea(client, rollbackIdea.id)) === 1,
  );

  /*
   * 24 — Bloqueio concorrente real.
   */
  check("Bloqueio transacional impede acesso concorrente à marca", await validateConcurrentLock(assertchat.id));

  /*
   * 25 — Verificação global de unicidade.
   */
  const duplicates = await client.query(`
    SELECT
      idea_id,
      COUNT(*) AS total
    FROM public.content_posts
    WHERE idea_id IS NOT NULL
    GROUP BY idea_id
    HAVING COUNT(*) > 1
  `);

  check("Não existem publicações duplicadas por pauta", duplicates.rowCount === 0);

  /*
   * 26 — Consistência editorial.
   */
  const consistency = await client.query(
    `
    SELECT COUNT(*)::integer AS total
    FROM public.content_posts cp
    LEFT JOIN public.content_ideas ci
      ON ci.id = cp.idea_id
    WHERE cp.title LIKE $1
      AND cp.idea_id IS NOT NULL
      AND (
        ci.id IS NULL

        OR ci.status IS DISTINCT FROM 'USED'

        OR ci.brand_id IS DISTINCT FROM cp.brand_id

        OR ci.brand_kit_id IS DISTINCT FROM cp.brand_kit_id

        OR ci.objective IS DISTINCT FROM cp.objective

        OR cp.status IS DISTINCT FROM 'DRAFT'
      )
  `,
    [`${TEST_PREFIX}%`],
  );

  check("Mantém consistência entre publicação, pauta, marca e Brand Kit", Number(consistency.rows[0].total) === 0);

  /*
   * 27 — Contagens internas.
   */
  const internalCounts = await getCounts(client);

  const expectedCounts = {
    ...baseline,

    content_ideas: baseline.content_ideas + createdIdeas,

    content_posts: baseline.content_posts + createdPosts,
  };

  console.log("\n=== CONTAGENS DURANTE A TRANSACAO ===");

  console.table({
    inicial: baseline,
    esperado: expectedCounts,
    encontrado: internalCounts,
  });

  check(
    "Altera somente as tabelas de pautas e publicações",
    countsAreEqual(internalCounts, expectedCounts) && createdIdeas === 7 && createdPosts === 6,
  );

  /*
   * 28 — Isolamento da transação externa.
   *
   * Uma conexão independente não deve visualizar
   * os registros ainda não confirmados.
   */
  const externalCounts = await getCounts(pool);

  check("Registros temporários não são visíveis fora da transação", countsAreEqual(externalCounts, baseline));
}

async function main() {
  if (!process.argv.includes("--execute")) {
    console.log("=== HOMOLOGACAO CONTENT POSTS ===");

    console.log("Execução não autorizada. Utilize --execute.");

    console.log("Nenhuma operação de homologação foi realizada.");

    await pool.end();

    return;
  }

  console.log("=== HOMOLOGACAO CONTENT POSTS ===");

  console.log("Modo: TRANSACAO COM ROLLBACK FINAL");

  console.log("Identificador:", TEST_PREFIX);

  let client;
  let baseline;

  let transactionStarted = false;
  let executionError;
  let releaseError;

  try {
    assert.ok(pool.options.max >= 2, "A homologação exige pelo menos duas conexões no pool.");

    await validateEnvironment();

    baseline = await getCounts(pool);

    console.log("\n=== CONTAGENS INICIAIS ===");

    console.table(baseline);

    client = await pool.connect();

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

    await runChecks(client, baseline);
  } catch (error) {
    executionError = error;
  } finally {
    if (client) {
      if (transactionStarted) {
        try {
          console.log("\n=== ROLLBACK FINAL ===");

          await client.query("ROLLBACK");

          transactionStarted = false;

          console.log("Rollback concluído.");
        } catch (error) {
          releaseError = error;

          executionError = executionError || error;

          console.error("Falha durante o rollback final:", error.message);
        }
      }

      client.release(releaseError);
    }
  }

  try {
    if (baseline) {
      const finalCounts = await getCounts(pool);

      console.log("\n=== CONTAGENS APOS ROLLBACK ===");

      console.table({
        inicial: baseline,
        final: finalCounts,
      });

      const preserved = countsAreEqual(finalCounts, baseline);

      const residual = await countResidualRecords(pool);

      console.log("\n=== REGISTROS RESIDUAIS ===");

      console.table([residual]);

      /*
       * 29 — Preservação das contagens.
       */
      check("Rollback final preserva as contagens originais", preserved);

      /*
       * 30 — Ausência de dados residuais.
       */
      check("Nenhum registro temporário permanece no banco", residual.ideas === 0 && residual.posts === 0);
    }

    if (executionError) {
      throw executionError;
    }

    assert.equal(passed, EXPECTED_CHECKS, "Quantidade de verificações diferente da esperada.");

    console.log("\n=== RESULTADO FINAL ===");

    console.log(`Verificações aprovadas: ${passed}/${EXPECTED_CHECKS}`);

    console.log(`Pautas temporárias criadas: ${createdIdeas}`);

    console.log(`Publicações temporárias criadas: ${createdPosts}`);

    console.log("Registros residuais: 0");

    console.log("Dados existentes preservados.");

    console.log("HOMOLOGACAO CONCLUIDA COM SUCESSO.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("\n=== HOMOLOGACAO REPROVADA ===");

  console.error("Nome:", error.name);
  console.error("Código:", error.code || "N/A");
  console.error("Mensagem:", error.message);
  console.error("Stack:", error.stack);

  process.exitCode = 1;
});
