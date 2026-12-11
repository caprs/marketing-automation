const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const pool = require("../api/config/database");
const app = require("../api/app");

/**
 * ============================================================
 * CONFIGURACAO
 * ============================================================
 */

const EXPECTED_DATABASE = "marketing_automation";

const RUN_ID = randomUUID();

const TEST_SOURCE = "http_homologation";

const TEST_PREFIX = `[HOMOLOGACAO HTTP ${RUN_ID}]`;

const API_KEY = process.env.MARKETING_API_KEY;

let server;
let baseUrl;

let passed = 0;
let failed = 0;

let baseline;
let assertchat;
let assertech;

let primaryIdea;
let productIdea;
let newsIdea;

const createdIds = new Set();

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

async function getCounts(db = pool) {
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

async function getPersistedIdea(id) {
  const result = await pool.query(
    `
      SELECT *
      FROM content_ideas
      WHERE id = $1
        AND brand_id = $2
    `,
    [id, assertchat.brand_id],
  );

  return result.rows[0] ?? null;
}

/**
 * ============================================================
 * SERVIDOR HTTP
 * ============================================================
 */

async function startServer() {
  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));

    instance.once("error", reject);
  });

  const address = server.address();

  baseUrl = `http://127.0.0.1:${address.port}`;

  console.log("Servidor temporário:", baseUrl);
}

async function stopServer() {
  if (!server) {
    return;
  }

  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });

    server.closeIdleConnections();
  });

  server = null;

  console.log("[OK] Servidor temporário encerrado.");
}

/**
 * ============================================================
 * REQUISICOES HTTP
 * ============================================================
 */

async function request(method, path, { body, apiKey = API_KEY } = {}) {
  const headers = {
    Accept: "application/json",
  };

  if (apiKey !== null) {
    headers["x-internal-api-key"] = apiKey;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,

    body: body === undefined ? undefined : JSON.stringify(body),

    signal: AbortSignal.timeout(15000),
  });

  const raw = await response.text();

  let data;

  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`Resposta não JSON: ${method} ${path} - HTTP ${response.status}`);
  }

  return {
    status: response.status,
    data,
  };
}

function expectStatus(response, status, code) {
  assert.equal(
    response.status,
    status,
    `HTTP esperado: ${status}. Recebido: ${response.status}. Código: ${response.data?.code ?? "não informado"}`,
  );

  if (code !== undefined) {
    assert.equal(response.data.code, code);
  }
}

function validPayload(overrides = {}) {
  return {
    brand_id: assertchat.brand_id,

    brand_kit_id: assertchat.brand_kit_id,

    title: `${TEST_PREFIX} Atendimento organizado`,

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

async function createIdea(overrides = {}) {
  const response = await request("POST", "/api/content-ideas", {
    body: validPayload(overrides),
  });

  if (response.status === 201 && response.data?.idea?.id) {
    createdIds.add(response.data.idea.id);
  }

  expectStatus(response, 201);

  assert.equal(response.data.success, true);

  assert.equal(response.data.idea.status, "DRAFT");

  return response.data.idea;
}

async function listIdeas(filters = {}) {
  const query = new URLSearchParams({
    brand_id: assertchat.brand_id,

    ...filters,
  });

  return request("GET", `/api/content-ideas?${query.toString()}`);
}

async function changeStatus(ideaId, status, brandId = assertchat.brand_id) {
  return request("PATCH", `/api/content-ideas/${ideaId}/status`, {
    body: {
      brand_id: brandId,
      status,
    },
  });
}

/**
 * ============================================================
 * VALIDACAO DO AMBIENTE
 * ============================================================
 */

async function validateEnvironment() {
  assert.ok(API_KEY, "MARKETING_API_KEY não configurada.");

  const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_schema() AS schema,
      current_user AS usuario
  `);

  console.table(result.rows);

  assert.equal(result.rows[0].database, EXPECTED_DATABASE);

  assert.equal(result.rows[0].schema, "public");

  /**
   * A homologação atual pressupõe uma tabela
   * content_ideas vazia.
   *
   * Quando o módulo entrar em operação,
   * este teste deverá utilizar um ambiente
   * dedicado de homologação.
   */
  baseline = await getCounts();

  console.log("\nQuantidades iniciais:");

  console.table([baseline]);

  assert.equal(
    Number(baseline.content_ideas),
    0,
    "Já existem pautas no banco. Homologação interrompida por segurança.",
  );

  console.log("Identificador da execução:", RUN_ID);
}

/**
 * ============================================================
 * LIMPEZA CONTROLADA
 * ============================================================
 */

async function cleanup() {
  if (!assertchat?.brand_id) {
    return;
  }

  section("LIMPEZA CONTROLADA");

  const client = await pool.connect();

  let transactionStarted = false;
  let releaseError;

  try {
    await client.query("BEGIN");

    transactionStarted = true;

    await client.query(`
      SET LOCAL lock_timeout = '3s'
    `);

    await client.query(`
      SET LOCAL statement_timeout = '15s'
    `);

    /**
     * Impede gravações concorrentes em publicações
     * durante a conferência e limpeza.
     *
     * O bloqueio é liberado no COMMIT ou ROLLBACK.
     */
    await client.query(`
      LOCK TABLE content_posts
      IN SHARE MODE
    `);

    /**
     * Localiza exclusivamente os registros com
     * o identificador desta execução.
     *
     * Isso também permite localizar uma pauta
     * criada antes de uma eventual falha HTTP.
     */
    const result = await client.query(
      `
        SELECT
          id,
          title,
          status
        FROM content_ideas
        WHERE brand_id = $1
          AND source = $2
          AND title LIKE $3
        FOR UPDATE
      `,
      [assertchat.brand_id, TEST_SOURCE, `${TEST_PREFIX}%`],
    );

    const ids = result.rows.map((idea) => idea.id);

    console.log("Pautas de teste encontradas:", ids.length);

    if (ids.length === 0) {
      await client.query("COMMIT");

      transactionStarted = false;

      console.log("[OK] Nenhuma pauta de teste para remover.");

      return;
    }

    /**
     * Nunca remover uma pauta que tenha sido
     * vinculada a uma publicação.
     */
    const linkedPosts = await client.query(
      `
        SELECT
          id,
          idea_id
        FROM content_posts
        WHERE idea_id = ANY($1::uuid[])
      `,
      [ids],
    );

    assert.equal(
      linkedPosts.rows.length,
      0,
      "Existem publicações vinculadas às pautas de teste. Exclusão interrompida.",
    );

    const deleted = await client.query(
      `
        DELETE FROM content_ideas
        WHERE id = ANY($1::uuid[])
          AND brand_id = $2
          AND source = $3
          AND title LIKE $4
        RETURNING id
      `,
      [ids, assertchat.brand_id, TEST_SOURCE, `${TEST_PREFIX}%`],
    );

    assert.equal(deleted.rowCount, ids.length);

    await client.query("COMMIT");

    transactionStarted = false;

    console.log("[OK] Pautas de teste removidas:", deleted.rowCount);
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError;
      }
    } else {
      releaseError = error;
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}

/**
 * ============================================================
 * HOMOLOGACAO HTTP
 * ============================================================
 */

async function main() {
  if (!process.argv.includes("--execute")) {
    console.log("Execução não autorizada.");

    console.log("Utilize --execute para iniciar a homologação HTTP.");

    return;
  }

  let executionError;

  try {
    section("01 - AMBIENTE");

    await validateEnvironment();

    await startServer();

    /**
     * ========================================================
     * SAUDE E BRAND KITS
     * ========================================================
     */

    section("02 - SAUDE E BRAND KITS");

    await runTest("API responde ao endpoint de saúde", async () => {
      const result = await request("GET", "/health", {
        apiKey: null,
      });

      expectStatus(result, 200);
    });

    await runTest("consulta Brand Kit ativo do AssertChat", async () => {
      const result = await request("GET", "/api/brands/assertchat/brand-kit", {
        apiKey: null,
      });

      expectStatus(result, 200);

      assert.ok(result.data.brand_id);

      assert.ok(result.data.brand_kit_id);

      assert.equal(result.data.version, 2);

      assert.equal(result.data.data.editorial_strategy.policy_version, 2);

      assertchat = result.data;
    });

    await runTest("preserva consulta do Brand Kit da Assertech", async () => {
      const result = await request("GET", "/api/brands/assertech/brand-kit", {
        apiKey: null,
      });

      expectStatus(result, 200);

      assert.ok(result.data.brand_id);

      assert.ok(result.data.brand_kit_id);

      assert.notEqual(result.data.brand_id, assertchat.brand_id);

      assertech = result.data;
    });

    /**
     * ========================================================
     * AUTENTICACAO
     * ========================================================
     */

    section("03 - AUTENTICACAO");

    await runTest("rejeita consulta sem autenticação", async () => {
      const result = await request("GET", `/api/content-ideas?brand_id=${assertchat.brand_id}`, {
        apiKey: null,
      });

      expectStatus(result, 401);
    });

    await runTest("rejeita chave inválida", async () => {
      const result = await request("POST", "/api/content-ideas", {
        apiKey: randomUUID(),
        body: {},
      });

      expectStatus(result, 401);
    });

    /**
     * ========================================================
     * VALIDACOES
     * ========================================================
     */

    section("04 - VALIDACOES HTTP");

    await runTest("rejeita pauta sem campos obrigatórios", async () => {
      const result = await request("POST", "/api/content-ideas", {
        body: {},
      });

      expectStatus(result, 400, "VALIDATION_ERROR");
    });

    await runTest("rejeita categoria editorial inexistente", async () => {
      const result = await request("POST", "/api/content-ideas", {
        body: validPayload({
          editorial_category: "categoria_inexistente",
        }),
      });

      expectStatus(result, 400, "INVALID_EDITORIAL_CATEGORY");
    });

    await runTest("rejeita Brand Kit de outra marca", async () => {
      const result = await request("POST", "/api/content-ideas", {
        body: validPayload({
          brand_kit_id: assertech.brand_kit_id,
        }),
      });

      expectStatus(result, 409, "BRAND_KIT_MISMATCH");
    });

    await runTest("rejeita notícia sem fontes", async () => {
      const result = await request("POST", "/api/content-ideas", {
        body: validPayload({
          editorial_category: "noticias_tendencias",

          objective: "autoridade",

          brand_exposure: "institutional",
        }),
      });

      expectStatus(result, 400, "RESEARCH_REQUIRED");
    });

    await runTest("requisições rejeitadas não criam registros", async () => {
      const counts = await getCounts();

      assert.deepEqual(counts, baseline);
    });

    /**
     * ========================================================
     * CRIACAO E COMMIT REAL
     * ========================================================
     */

    section("05 - CRIACAO E PERSISTENCIA");

    await runTest("cria pauta pontuada com HTTP 201", async () => {
      primaryIdea = await createIdea({
        editorial_score: 100,

        selection_context: {
          scores: buildScores(),
          test_run_id: RUN_ID,
        },
      });

      assert.equal(primaryIdea.editorial_score, 87.75);

      assert.equal(typeof primaryIdea.editorial_score, "number");

      assert.equal(primaryIdea.selection_context.scoring.provided_score, 100);
    });

    await runTest("confirma commit em consulta independente", async () => {
      const persisted = await getPersistedIdea(primaryIdea.id);

      assert.ok(persisted);

      assert.equal(persisted.status, "DRAFT");

      assert.equal(persisted.brand_kit_id, assertchat.brand_kit_id);

      assert.equal(Number(persisted.editorial_score), 87.75);

      assert.equal(persisted.selection_context.test_run_id, RUN_ID);
    });

    await runTest("cria pauta de produto sem pontuação", async () => {
      productIdea = await createIdea({
        title: `${TEST_PREFIX} Produto`,

        editorial_category: "produto",

        objective: "conversao",

        brand_exposure: "direct",
      });

      assert.equal(productIdea.editorial_score, null);
    });

    await runTest("cria notícia com contexto de pesquisa", async () => {
      const now = Date.now();

      newsIdea = await createIdea({
        title: `${TEST_PREFIX} Notícia fictícia`,

        editorial_category: "noticias_tendencias",

        editorial_pillar: "Notícias e tendências",

        objective: "autoridade",

        brand_exposure: "institutional",

        research_context: {
          sources: [
            {
              title: "Fonte fictícia de homologação",

              url: "https://example.com/homologacao-http",

              publisher: "Publicador fictício",

              published_at: new Date(now - 2 * 86400000).toISOString(),

              retrieved_at: new Date(now - 86400000).toISOString(),

              supported_claims: ["Afirmação fictícia para teste."],
            },
          ],
        },
      });

      assert.equal(newsIdea.research_context.verification_status, "metadata_validated");
    });

    /**
     * ========================================================
     * CONSULTAS HTTP
     * ========================================================
     */

    section("06 - CONSULTAS E PAGINACAO");

    await runTest("lista as três pautas persistidas", async () => {
      const result = await listIdeas();

      expectStatus(result, 200);

      assert.equal(result.data.total, 3);

      assert.equal(result.data.ideas.length, 3);

      for (const id of createdIds) {
        assert.ok(result.data.ideas.some((idea) => idea.id === id));
      }
    });

    await runTest("mantém tipo numérico na listagem", async () => {
      const result = await listIdeas();

      expectStatus(result, 200);

      const idea = result.data.ideas.find((item) => item.id === primaryIdea.id);

      assert.ok(idea);

      assert.equal(typeof idea.editorial_score, "number");

      assert.equal(idea.editorial_score, 87.75);
    });

    await runTest("filtra categoria produto", async () => {
      const result = await listIdeas({
        editorial_category: "produto",
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 1);

      assert.equal(result.data.ideas[0].id, productIdea.id);
    });

    await runTest("filtra exposição institucional", async () => {
      const result = await listIdeas({
        brand_exposure: "institutional",
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 1);

      assert.equal(result.data.ideas[0].id, newsIdea.id);
    });

    await runTest("filtra Brand Kit ativo", async () => {
      const result = await listIdeas({
        brand_kit_id: assertchat.brand_kit_id,
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 3);
    });

    await runTest("aplica paginação corretamente", async () => {
      const first = await listIdeas({
        limit: "1",
        offset: "0",
      });

      const second = await listIdeas({
        limit: "1",
        offset: "1",
      });

      expectStatus(first, 200);
      expectStatus(second, 200);

      assert.equal(first.data.total, 3);

      assert.equal(second.data.total, 3);

      assert.equal(first.data.ideas.length, 1);

      assert.equal(second.data.ideas.length, 1);

      assert.notEqual(first.data.ideas[0].id, second.data.ideas[0].id);
    });

    await runTest("preserva total em página vazia", async () => {
      const result = await listIdeas({
        limit: "1",
        offset: "100",
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 3);

      assert.deepEqual(result.data.ideas, []);
    });

    /**
     * ========================================================
     * ATUALIZACOES DE STATUS
     * ========================================================
     */

    section("07 - CICLO DE VIDA");

    await runTest("aprova pauta e confirma persistência", async () => {
      const result = await changeStatus(primaryIdea.id, "APPROVED");

      expectStatus(result, 200);

      assert.equal(result.data.changed, true);

      assert.equal(result.data.idea.status, "APPROVED");

      assert.equal(result.data.idea.editorial_score, 87.75);

      const persisted = await getPersistedIdea(primaryIdea.id);

      assert.equal(persisted.status, "APPROVED");
    });

    await runTest("consulta exclusivamente pautas aprovadas", async () => {
      const result = await listIdeas({
        status: "APPROVED",
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 1);

      assert.equal(result.data.ideas[0].id, primaryIdea.id);
    });

    await runTest("repetição da aprovação preserva updated_at", async () => {
      const before = await getPersistedIdea(primaryIdea.id);

      const result = await changeStatus(primaryIdea.id, "APPROVED");

      expectStatus(result, 200);

      assert.equal(result.data.changed, false);

      const after = await getPersistedIdea(primaryIdea.id);

      assert.deepEqual(after.updated_at, before.updated_at);
    });

    await runTest("rejeita pauta anteriormente aprovada", async () => {
      const result = await changeStatus(primaryIdea.id, "REJECTED");

      expectStatus(result, 200);

      assert.equal(result.data.changed, true);

      const persisted = await getPersistedIdea(primaryIdea.id);

      assert.equal(persisted.status, "REJECTED");
    });

    await runTest("impede reativação de pauta rejeitada", async () => {
      const result = await changeStatus(primaryIdea.id, "APPROVED");

      expectStatus(result, 409, "INVALID_STATUS_TRANSITION");

      const persisted = await getPersistedIdea(primaryIdea.id);

      assert.equal(persisted.status, "REJECTED");
    });

    await runTest("impede definir USED diretamente", async () => {
      const result = await changeStatus(productIdea.id, "USED");

      expectStatus(result, 400, "VALIDATION_ERROR");
    });

    /**
     * ========================================================
     * ISOLAMENTO ENTRE MARCAS
     * ========================================================
     */

    section("08 - ISOLAMENTO ENTRE MARCAS");

    await runTest("Assertech não lista pautas do AssertChat", async () => {
      const result = await listIdeas({
        brand_id: assertech.brand_id,
      });

      expectStatus(result, 200);

      assert.equal(result.data.total, 0);

      assert.deepEqual(result.data.ideas, []);
    });

    await runTest("impede alterar pauta utilizando outra marca", async () => {
      const result = await changeStatus(productIdea.id, "APPROVED", assertech.brand_id);

      expectStatus(result, 404, "IDEA_NOT_FOUND");

      const persisted = await getPersistedIdea(productIdea.id);

      assert.equal(persisted.status, "DRAFT");
    });

    /**
     * ========================================================
     * CONCORRENCIA HTTP
     * ========================================================
     */

    section("09 - CONCORRENCIA");

    await runTest("aprovações simultâneas executam apenas uma alteração", async () => {
      const results = await Promise.all([
        changeStatus(productIdea.id, "APPROVED"),

        changeStatus(productIdea.id, "APPROVED"),
      ]);

      for (const result of results) {
        expectStatus(result, 200);

        assert.equal(result.data.idea.status, "APPROVED");
      }

      const changes = results.filter((result) => result.data.changed === true);

      const repetitions = results.filter((result) => result.data.changed === false);

      assert.equal(changes.length, 1);

      assert.equal(repetitions.length, 1);

      const persisted = await getPersistedIdea(productIdea.id);

      assert.equal(persisted.status, "APPROVED");
    });

    /**
     * ========================================================
     * CONFERENCIA
     * ========================================================
     */

    section("10 - CONFERENCIA ANTES DA LIMPEZA");

    await runTest("somente três pautas foram persistidas", async () => {
      const counts = await getCounts();

      assert.equal(Number(counts.content_ideas), 3);

      assert.equal(createdIds.size, 3);

      assert.deepEqual(
        {
          ...counts,
          content_ideas: baseline.content_ideas,
        },
        baseline,
      );

      console.table([counts]);
    });
  } catch (error) {
    executionError = error;

    console.error("\nHomologação interrompida:", error.message);
  } finally {
    /**
     * Encerra o servidor antes da limpeza,
     * aguardando as requisições em andamento.
     */
    let serverStopped = false;

    try {
      await stopServer();

      serverStopped = true;
    } catch (error) {
      executionError ??= error;
    }

    try {
      if (serverStopped) {
        await cleanup();
      } else {
        throw new Error("Limpeza interrompida porque o encerramento do servidor não foi confirmado.");
      }
    } catch (error) {
      executionError ??= error;

      console.error("[FALHA] Limpeza não concluída:", error.message);
    }
  }

  /**
   * ==========================================================
   * VERIFICACAO FINAL
   * ==========================================================
   */

  section("11 - VERIFICACAO FINAL");

  if (baseline) {
    const finalCounts = await getCounts();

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
      [TEST_SOURCE, `${TEST_PREFIX}%`],
    );

    console.log("Registros residuais:", residue.rows[0].total);

    assert.equal(residue.rows[0].total, 0);

    assert.deepEqual(finalCounts, baseline);

    console.log("[OK] Quantidades originais preservadas.");
  }

  section("RESULTADO FINAL");

  console.table([
    {
      testes_aprovados: passed,
      testes_reprovados: failed,
      pautas_criadas: createdIds.size,
    },
  ]);

  if (executionError) {
    throw executionError;
  }

  assert.equal(failed, 0);

  assert.equal(passed, 31);

  console.log("HOMOLOGACAO HTTP CONCLUIDA COM SUCESSO.");
}

main()
  .catch((error) => {
    console.error("ERRO FINAL:", error.message);

    console.error("Identificador da execução:", RUN_ID);

    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
