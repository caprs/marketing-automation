const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const pool = require("../api/config/database");

const repository = require("../api/repositories/content-ideas.repository");

const { createContentIdeasService, ContentIdeaError } = require("../api/services/content-ideas.service");

const {
  validateIdeaCreation,
  validateIdeaList,
  validateIdeaStatusUpdate,
} = require("../api/validators/content-ideas.validator");

/**
 * ============================================================
 * CONFIGURACAO
 * ============================================================
 */

const EXPECTED_DATABASE = "marketing_automation";

const ASSERTCHAT_BRAND_ID = "18ff0fc1-1011-4c0d-b113-21d0276843b7";

const ASSERTCHAT_ACTIVE_KIT_ID = "39f79e42-a5be-4406-8751-a5d74ad0e28d";

const ASSERTCHAT_HISTORICAL_KIT_ID = "91e315a1-62d1-4986-b845-7e98bda0760e";

const ASSERTECH_BRAND_ID = "0b866499-e48d-413c-aaf3-4cfeccc5f464";

const ASSERTECH_KIT_ID = "e9d1a663-2b0c-47ab-a057-d2a7060c3ebf";

const RUN_ID = randomUUID();

const TEST_SOURCE = "integration_test";

const TEST_TITLE_PREFIX = `[HOMOLOGACAO ${RUN_ID}]`;

let passed = 0;
let failed = 0;

const createdIds = [];

/**
 * ============================================================
 * HELPERS
 * ============================================================
 */

function section(title) {
  console.log("\n" + "=".repeat(65));
  console.log(title);
  console.log("=".repeat(65));
}

async function runTest(name, callback) {
  try {
    await callback();

    passed++;

    console.log(`[OK] ${name}`);
  } catch (error) {
    failed++;

    console.error(`[FALHA] ${name}`);
    console.error(error.message);

    throw error;
  }
}

function validated(result) {
  assert.equal(result.error, null, result.error ?? undefined);

  return result.data;
}

async function expectBusinessError(callback, statusCode, code) {
  await assert.rejects(callback, (error) => {
    assert.ok(error instanceof ContentIdeaError);

    assert.equal(error.statusCode, statusCode);

    assert.equal(error.code, code);

    return true;
  });
}

async function getCounts(db) {
  const result = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM content_ideas)
        AS content_ideas,
      (SELECT COUNT(*) FROM content_posts)
        AS content_posts,
      (SELECT COUNT(*) FROM content_fingerprints)
        AS content_fingerprints,
      (SELECT COUNT(*) FROM buffer_publications)
        AS buffer_publications,
      (SELECT COUNT(*) FROM content_reviews)
        AS content_reviews
  `);

  return result.rows[0];
}

function validPayload(overrides = {}) {
  return {
    brand_id: ASSERTCHAT_BRAND_ID,

    brand_kit_id: ASSERTCHAT_ACTIVE_KIT_ID,

    title: `${TEST_TITLE_PREFIX} Atendimento organizado`,

    topic: "Organização de conversas",

    editorial_pillar: "Atendimento",

    objective: "educacao",

    editorial_category: "educacao",

    brand_exposure: "contextual",

    source: TEST_SOURCE,

    priority: 0,

    ...overrides,
  };
}

function buildScores() {
  return {
    engagement_potential: 90,
    originality: 85,
    audience_relevance: 95,
    timeliness: 70,
    brand_alignment: 100,
  };
}

/**
 * ============================================================
 * ISOLAMENTO TRANSACIONAL
 * ============================================================
 *
 * O service normalmente abre e encerra suas próprias
 * transações utilizando o Pool PostgreSQL.
 *
 * Durante a homologação, redirecionamos essas operações
 * para savepoints dentro de uma transação principal.
 *
 * Nenhum COMMIT definitivo é encaminhado ao PostgreSQL.
 */

function createIsolatedDatabase(client) {
  let sequence = 0;
  let busy = false;

  return {
    async connect() {
      if (busy) {
        throw new Error("Transações simultâneas não são permitidas neste adaptador.");
      }

      busy = true;

      const savepoint = `integration_${++sequence}`;

      let active = false;

      return {
        async query(sql, params) {
          const command = sql.trim().toUpperCase();

          if (command === "BEGIN") {
            assert.equal(active, false);

            await client.query(`SAVEPOINT ${savepoint}`);

            active = true;

            return { rows: [] };
          }

          if (command === "COMMIT") {
            assert.equal(active, true);

            await client.query(`RELEASE SAVEPOINT ${savepoint}`);

            active = false;

            return { rows: [] };
          }

          if (command === "ROLLBACK") {
            assert.equal(active, true);

            await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);

            await client.query(`RELEASE SAVEPOINT ${savepoint}`);

            active = false;

            return { rows: [] };
          }

          if (!active) {
            throw new Error("Consulta fora da transação isolada.");
          }

          return client.query(sql, params);
        },

        release(error) {
          busy = false;

          if (error || active) {
            throw new Error("Falha no isolamento transacional.", { cause: error });
          }
        },
      };
    },
  };
}

/**
 * Utiliza a conexão da transação principal também
 * nas consultas que normalmente utilizariam o Pool.
 */
function createIsolatedRepository(client) {
  return {
    ...repository,

    findBrandById(id, db = client) {
      return repository.findBrandById(id, db);
    },

    findBrandKitById(id, db = client) {
      return repository.findBrandKitById(id, db);
    },

    listIdeas(filters, db = client) {
      return repository.listIdeas(filters, db);
    },
  };
}

/**
 * Executa uma operação SQL que deve falhar,
 * preservando a transação principal.
 */
async function expectDatabaseError(client, callback, expectedCode, expectedConstraint) {
  await client.query("SAVEPOINT expected_database_error");

  try {
    await assert.rejects(callback, (error) => {
      assert.equal(error.code, expectedCode);

      if (expectedConstraint) {
        assert.equal(error.constraint, expectedConstraint);
      }

      return true;
    });
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT expected_database_error");

    await client.query("RELEASE SAVEPOINT expected_database_error");
  }
}

/**
 * ============================================================
 * HOMOLOGACAO
 * ============================================================
 */

async function main() {
  if (!process.argv.includes("--execute")) {
    console.log("Execução não autorizada.");

    console.log("Utilize --execute para iniciar a homologação transacional.");

    return;
  }

  let client;
  let transactionStarted = false;
  let rollbackCompleted = false;
  let baseline;
  let executionError;
  let connectionError;

  try {
    section("AMBIENTE DE HOMOLOGACAO");

    const environment = await pool.query(`
        SELECT
          current_database() AS database,
          current_schema() AS schema,
          current_user AS usuario
      `);

    console.table(environment.rows);

    assert.equal(environment.rows[0].database, EXPECTED_DATABASE);

    assert.equal(environment.rows[0].schema, "public");

    baseline = await getCounts(pool);

    console.log("\nQuantidades antes da execução:");

    console.table([baseline]);

    console.log("Identificador:", RUN_ID);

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

    const database = createIsolatedDatabase(client);

    const ideasRepository = createIsolatedRepository(client);

    const service = createContentIdeasService({
      database,
      ideasRepository,
    });

    async function createIdea(overrides = {}) {
      const idea = await service.createIdea(validated(validateIdeaCreation(validPayload(overrides))));

      createdIds.push(idea.id);

      return idea;
    }

    async function listIdeas(overrides = {}) {
      return service.listIdeas(
        validated(
          validateIdeaList({
            brand_id: ASSERTCHAT_BRAND_ID,
            ...overrides,
          }),
        ),
      );
    }

    async function changeStatus(id, status, brandId = ASSERTCHAT_BRAND_ID) {
      return service.updateIdeaStatus(
        validated(
          validateIdeaStatusUpdate(id, {
            brand_id: brandId,
            status,
          }),
        ),
      );
    }

    let primaryIdea;
    let productIdea;
    let newsIdea;

    /**
     * ========================================================
     * VALIDACAO DO BRAND KIT
     * ========================================================
     */

    section("01 - POLITICA EDITORIAL");

    await runTest("Brand Kit V2 ativo e pertencente ao AssertChat", async () => {
      const kit = await repository.findBrandKitById(ASSERTCHAT_ACTIVE_KIT_ID, client);

      assert.ok(kit);

      assert.equal(kit.brand_id, ASSERTCHAT_BRAND_ID);

      assert.equal(kit.active, true);
      assert.equal(kit.version, 2);

      assert.equal(kit.data.editorial_strategy.policy_version, 2);
    });

    await runTest("bloqueia criação com Brand Kit histórico", async () => {
      await expectBusinessError(
        () =>
          createIdea({
            brand_kit_id: ASSERTCHAT_HISTORICAL_KIT_ID,
          }),

        409,

        "BRAND_KIT_INACTIVE",
      );
    });

    await runTest("bloqueia Brand Kit de outra marca", async () => {
      await expectBusinessError(
        () =>
          createIdea({
            brand_kit_id: ASSERTECH_KIT_ID,
          }),

        409,

        "BRAND_KIT_MISMATCH",
      );
    });

    await runTest("bloqueia política editorial incompatível da Assertech V1", async () => {
      await expectBusinessError(
        () =>
          createIdea({
            brand_id: ASSERTECH_BRAND_ID,

            brand_kit_id: ASSERTECH_KIT_ID,
          }),

        409,

        "EDITORIAL_POLICY_UNAVAILABLE",
      );
    });

    /**
     * ========================================================
     * CRIACAO E PONTUACAO
     * ========================================================
     */

    section("02 - CRIACAO DE PAUTAS");

    await runTest("cria pauta editorial com status DRAFT", async () => {
      primaryIdea = await createIdea({
        editorial_score: 100,

        selection_context: {
          scores: buildScores(),
          test_run_id: RUN_ID,
        },
      });

      assert.ok(primaryIdea.id);

      assert.equal(primaryIdea.status, "DRAFT");

      assert.equal(primaryIdea.brand_id, ASSERTCHAT_BRAND_ID);

      assert.equal(primaryIdea.brand_kit_id, ASSERTCHAT_ACTIVE_KIT_ID);
    });

    await runTest("persiste pontuação calculada corretamente", async () => {
      const persisted = await repository.findIdeaById(primaryIdea.id, ASSERTCHAT_BRAND_ID, client);

      assert.ok(persisted);

      assert.equal(Number(persisted.editorial_score), 87.75);

      assert.equal(persisted.selection_context.scoring.provided_score, 100);

      assert.equal(persisted.selection_context.scoring.calculated_score, 87.75);
    });

    await runTest("preserva contextos JSONB", async () => {
      const persisted = await repository.findIdeaById(primaryIdea.id, ASSERTCHAT_BRAND_ID, client);

      assert.deepEqual(persisted.selection_context.scores, buildScores());

      assert.equal(persisted.selection_context.test_run_id, RUN_ID);
    });

    await runTest("cria pauta de produto com exposição direta", async () => {
      productIdea = await createIdea({
        title: `${TEST_TITLE_PREFIX} Produto`,

        editorial_category: "produto",

        objective: "conversao",

        brand_exposure: "direct",
      });

      assert.equal(productIdea.editorial_category, "produto");

      assert.equal(productIdea.brand_exposure, "direct");

      assert.equal(productIdea.editorial_score, null);
    });

    await runTest("rejeita notícia sem fontes", async () => {
      await expectBusinessError(
        () =>
          createIdea({
            editorial_category: "noticias_tendencias",

            objective: "autoridade",

            brand_exposure: "institutional",
          }),

        400,

        "RESEARCH_REQUIRED",
      );
    });

    await runTest("persiste notícia com metadados de pesquisa", async () => {
      const now = Date.now();

      const publishedAt = new Date(now - 2 * 86400000).toISOString();

      const retrievedAt = new Date(now - 86400000).toISOString();

      newsIdea = await createIdea({
        title: `${TEST_TITLE_PREFIX} Notícia fictícia`,

        editorial_category: "noticias_tendencias",

        editorial_pillar: "Notícias e tendências",

        objective: "autoridade",

        brand_exposure: "institutional",

        research_context: {
          sources: [
            {
              title: "Fonte fictícia de homologação",

              url: "https://example.com/homologacao",

              publisher: "Publicador fictício",

              published_at: publishedAt,

              retrieved_at: retrievedAt,

              supported_claims: ["Afirmação exclusivamente fictícia para teste."],
            },
          ],
        },
      });

      assert.equal(newsIdea.research_context.sources.length, 1);

      assert.equal(newsIdea.research_context.verification_status, "metadata_validated");
    });

    /**
     * ========================================================
     * CONSULTAS
     * ========================================================
     */

    section("03 - CONSULTAS E PAGINACAO");

    await runTest("consulta as pautas criadas na transação", async () => {
      const result = await listIdeas({
        limit: "100",
      });

      for (const id of createdIds) {
        assert.ok(result.ideas.some((idea) => idea.id === id));
      }
    });

    await runTest("filtra pautas por categoria", async () => {
      const result = await listIdeas({
        editorial_category: "produto",
        limit: "100",
      });

      assert.ok(result.ideas.some((idea) => idea.id === productIdea.id));

      assert.ok(result.ideas.every((idea) => idea.editorial_category === "produto"));
    });

    await runTest("filtra pautas por exposição comercial", async () => {
      const result = await listIdeas({
        brand_exposure: "institutional",
        limit: "100",
      });

      assert.ok(result.ideas.some((idea) => idea.id === newsIdea.id));

      assert.ok(result.ideas.every((idea) => idea.brand_exposure === "institutional"));
    });

    await runTest("filtra pautas por Brand Kit", async () => {
      const result = await listIdeas({
        brand_kit_id: ASSERTCHAT_ACTIVE_KIT_ID,

        limit: "100",
      });

      assert.ok(result.ideas.some((idea) => idea.id === primaryIdea.id));

      assert.ok(result.ideas.every((idea) => idea.brand_kit_id === ASSERTCHAT_ACTIVE_KIT_ID));
    });

    await runTest("aplica limite e offset", async () => {
      const first = await listIdeas({
        limit: "1",
        offset: "0",
      });

      const second = await listIdeas({
        limit: "1",
        offset: "1",
      });

      assert.equal(first.ideas.length, 1);

      assert.equal(second.ideas.length, 1);

      assert.notEqual(first.ideas[0].id, second.ideas[0].id);

      assert.equal(first.total, second.total);
    });

    await runTest("preserva o total em página vazia", async () => {
      const result = await listIdeas({
        limit: "1",
      });

      const empty = await listIdeas({
        offset: String(result.total),
        limit: "1",
      });

      assert.equal(empty.total, result.total);

      assert.deepEqual(empty.ideas, []);
    });

    await runTest("aplica filtro de período", async () => {
      const result = await listIdeas({
        days: "1",
        limit: "100",
      });

      assert.ok(result.ideas.some((idea) => idea.id === primaryIdea.id));
    });

    await runTest("identifica tipos da pontuação retornados pelo PostgreSQL", async () => {
      const result = await listIdeas({
        limit: "100",
      });

      const listed = result.ideas.find((idea) => idea.id === primaryIdea.id);

      assert.ok(listed);

      assert.equal(Number(listed.editorial_score), Number(primaryIdea.editorial_score));

      console.table([
        {
          operacao: "criação",
          valor: primaryIdea.editorial_score,
          tipo: typeof primaryIdea.editorial_score,
        },
        {
          operacao: "listagem",
          valor: listed.editorial_score,
          tipo: typeof listed.editorial_score,
        },
      ]);

      assert.equal(typeof primaryIdea.editorial_score, "number");

      assert.equal(typeof listed.editorial_score, "number");

      assert.equal(listed.editorial_score, primaryIdea.editorial_score);
    });

    /**
     * ========================================================
     * TRANSICOES DE STATUS
     * ========================================================
     */

    section("04 - CICLO DE VIDA DAS PAUTAS");

    await runTest("aprova pauta DRAFT", async () => {
      const result = await changeStatus(primaryIdea.id, "APPROVED");

      assert.equal(result.changed, true);

      assert.equal(result.idea.status, "APPROVED");
    });

    await runTest("filtra pautas aprovadas", async () => {
      const result = await listIdeas({
        status: "APPROVED",
        limit: "100",
      });

      assert.ok(result.ideas.some((idea) => idea.id === primaryIdea.id));

      assert.ok(result.ideas.every((idea) => idea.status === "APPROVED"));
    });

    await runTest("repetição de aprovação não executa atualização", async () => {
      const before = await client.query(
        `
            SELECT
              updated_at,
              ctid::text AS row_version
            FROM content_ideas
            WHERE id = $1
          `,
        [primaryIdea.id],
      );

      const result = await changeStatus(primaryIdea.id, "APPROVED");

      const after = await client.query(
        `
            SELECT
              updated_at,
              ctid::text AS row_version
            FROM content_ideas
            WHERE id = $1
          `,
        [primaryIdea.id],
      );

      assert.equal(result.changed, false);

      assert.deepEqual(after.rows[0], before.rows[0]);
    });

    await runTest("rejeita pauta anteriormente aprovada", async () => {
      const result = await changeStatus(primaryIdea.id, "REJECTED");

      assert.equal(result.changed, true);

      assert.equal(result.idea.status, "REJECTED");
    });

    await runTest("impede reativação de pauta rejeitada", async () => {
      await expectBusinessError(
        () => changeStatus(primaryIdea.id, "APPROVED"),

        409,

        "INVALID_STATUS_TRANSITION",
      );
    });

    await runTest("impede definir USED diretamente", async () => {
      await expectBusinessError(
        () =>
          service.updateIdeaStatus({
            id: productIdea.id,

            brand_id: ASSERTCHAT_BRAND_ID,

            status: "USED",
          }),

        400,

        "DIRECT_USED_NOT_ALLOWED",
      );
    });

    /**
     * ========================================================
     * ISOLAMENTO ENTRE MARCAS
     * ========================================================
     */

    section("05 - ISOLAMENTO ENTRE MARCAS");

    await runTest("impede consulta de pauta por marca incorreta", async () => {
      const result = await repository.findIdeaById(primaryIdea.id, ASSERTECH_BRAND_ID, client);

      assert.equal(result, null);
    });

    await runTest("impede alteração de pauta por outra marca", async () => {
      await expectBusinessError(
        () => changeStatus(productIdea.id, "APPROVED", ASSERTECH_BRAND_ID),

        404,

        "IDEA_NOT_FOUND",
      );
    });

    await runTest("não apresenta pautas AssertChat no histórico da Assertech", async () => {
      const result = await listIdeas({
        brand_id: ASSERTECH_BRAND_ID,

        limit: "100",
      });

      assert.ok(result.ideas.every((idea) => idea.brand_id === ASSERTECH_BRAND_ID));

      assert.ok(!result.ideas.some((idea) => createdIds.includes(idea.id)));
    });

    /**
     * ========================================================
     * CONSTRAINTS DO POSTGRESQL
     * ========================================================
     */

    section("06 - PROTECOES DO BANCO");

    await runTest("chave estrangeira bloqueia Brand Kit de outra marca", async () => {
      await expectDatabaseError(
        client,

        () =>
          client.query(
            `
              UPDATE content_ideas
              SET brand_kit_id = $1
              WHERE id = $2
            `,
            [ASSERTECH_KIT_ID, productIdea.id],
          ),

        "23503",

        "fk_content_ideas_brand_kit",
      );
    });

    await runTest("constraint bloqueia pontuação superior a 100", async () => {
      await expectDatabaseError(
        client,

        () =>
          client.query(
            `
              UPDATE content_ideas
              SET editorial_score = 101
              WHERE id = $1
            `,
            [productIdea.id],
          ),

        "23514",

        "chk_content_ideas_editorial_score",
      );
    });

    await runTest("constraint bloqueia exposição comercial inválida", async () => {
      await expectDatabaseError(
        client,

        () =>
          client.query(
            `
              UPDATE content_ideas
              SET brand_exposure = 'invalid'
              WHERE id = $1
            `,
            [productIdea.id],
          ),

        "23514",

        "chk_content_ideas_brand_exposure",
      );
    });

    await runTest("constraint bloqueia contexto de seleção que não seja objeto", async () => {
      await expectDatabaseError(
        client,

        () =>
          client.query(
            `
              UPDATE content_ideas
              SET selection_context = '[]'::jsonb
              WHERE id = $1
            `,
            [productIdea.id],
          ),

        "23514",

        "chk_content_ideas_selection_context",
      );
    });

    await runTest("constraint bloqueia status inexistente", async () => {
      await expectDatabaseError(
        client,

        () =>
          client.query(
            `
              UPDATE content_ideas
              SET status = 'INVALID'
              WHERE id = $1
            `,
            [productIdea.id],
          ),

        "23514",

        "content_ideas_status_check",
      );
    });

    /**
     * ========================================================
     * CONCORRENCIA
     * ========================================================
     */

    section("07 - BLOQUEIOS TRANSACIONAIS");

    await runTest("bloqueio da marca impede acesso concorrente incompatível", async () => {
      await repository.lockBrandById(ASSERTCHAT_BRAND_ID, client);

      const concurrent = await pool.connect();

      let concurrentError;

      try {
        await concurrent.query("BEGIN");

        await concurrent.query(`
            SET LOCAL lock_timeout = '1s'
          `);

        await concurrent.query(`
            SET LOCAL statement_timeout = '5s'
          `);

        await assert.rejects(
          () => repository.lockBrandById(ASSERTCHAT_BRAND_ID, concurrent),

          (error) => {
            assert.equal(error.code, "55P03");

            return true;
          },
        );
      } finally {
        try {
          await concurrent.query("ROLLBACK");
        } catch (error) {
          concurrentError = error;

          throw error;
        } finally {
          concurrent.release(concurrentError);
        }
      }
    });

    /**
     * ========================================================
     * VALIDACAO ANTES DO ROLLBACK
     * ========================================================
     */

    section("08 - CONFERENCIA TRANSACIONAL");

    await runTest("somente as três pautas de homologação foram criadas", async () => {
      const result = await client.query(
        `
            SELECT COUNT(*)::integer AS total
            FROM content_ideas
            WHERE source = $1
              AND title LIKE $2
          `,
        [TEST_SOURCE, `${TEST_TITLE_PREFIX}%`],
      );

      assert.equal(result.rows[0].total, 3);

      assert.equal(createdIds.length, 3);
    });

    const transactionCounts = await getCounts(client);

    console.log("\nQuantidades dentro da transação:");

    console.table([transactionCounts]);
  } catch (error) {
    executionError = error;

    console.error("\nHomologação interrompida:", error.message);
  } finally {
    section("09 - ROLLBACK OBRIGATORIO");

    if (client) {
      try {
        if (transactionStarted) {
          await client.query("ROLLBACK");

          rollbackCompleted = true;

          console.log("[OK] ROLLBACK executado.");
        }
      } catch (error) {
        connectionError = error;

        executionError ??= error;

        console.error("[FALHA] Não foi possível confirmar o rollback.");
      } finally {
        client.release(connectionError);
      }
    }
  }

  /**
   * ==========================================================
   * VERIFICACAO FORA DA TRANSACAO
   * ==========================================================
   */

  section("10 - VERIFICACAO FINAL");

  if (baseline) {
    const finalCounts = await getCounts(pool);

    console.log("Antes:");

    console.table([baseline]);

    console.log("Depois:");

    console.table([finalCounts]);

    const residue = await pool.query(
      `
        SELECT COUNT(*)::integer AS total
        FROM content_ideas
        WHERE source = $1
          AND title LIKE $2
      `,
      [TEST_SOURCE, `${TEST_TITLE_PREFIX}%`],
    );

    console.log("Registros residuais da homologação:", residue.rows[0].total);

    assert.equal(residue.rows[0].total, 0, "Foram encontrados registros residuais.");

    assert.deepEqual(finalCounts, baseline, "As quantidades das tabelas foram alteradas durante a homologação.");

    console.log("[OK] Quantidades preservadas.");

    console.log("[OK] Nenhuma pauta fictícia persistida.");
  }

  section("RESULTADO FINAL");

  console.table([
    {
      testes_aprovados: passed,
      testes_reprovados: failed,
      rollback_confirmado: rollbackCompleted,
    },
  ]);

  if (executionError) {
    throw executionError;
  }

  assert.equal(failed, 0);

  assert.equal(rollbackCompleted, true);

  console.log("HOMOLOGACAO POSTGRESQL CONCLUIDA COM SUCESSO.");
}

main()
  .catch((error) => {
    console.error("ERRO FINAL:", error.message);

    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
