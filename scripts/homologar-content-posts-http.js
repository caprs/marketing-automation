const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");

const pool = require("../api/config/database");
const app = require("../api/app");

const EXPECTED_DATABASE = "marketing_automation";
const EXPECTED_TESTS = 30;

const RUN_ID = randomUUID();
const TEST_SOURCE = "http_posts_homologation";
const TEST_PREFIX = `[HOMOLOGACAO POSTS HTTP ${RUN_ID}]`;

const API_KEY = process.env.MARKETING_API_KEY;

const TABLES = [
  "automation_runs",
  "brand_kits",
  "brands",
  "buffer_publications",
  "content_assets",
  "content_fingerprints",
  "content_ideas",
  "content_metrics",
  "content_posts",
  "content_reviews",
  "content_slides",
  "editorial_insights",
  "metricool_publications",
];

const POST_DEPENDENCIES = [
  ["automation_runs", "post_id"],
  ["buffer_publications", "post_id"],
  ["content_assets", "post_id"],
  ["content_fingerprints", "post_id"],
  ["content_metrics", "post_id"],
  ["content_reviews", "post_id"],
  ["content_slides", "post_id"],
  ["editorial_insights", "source_post_id"],
  ["metricool_publications", "post_id"],
];

let server;
let baseUrl;
let baseline;

let assertchat;
let assertech;

let passed = 0;
let failed = 0;

let mainIdea;
let draftIdea;
let rejectedIdea;
let concurrentIdea;
let aliasIdea;

let mainPost;
let legacyPost;
let concurrentPost;
let aliasPost;

let executionStarted = false;

const createdIdeaIds = new Set();
const createdPostIds = new Set();

function section(title) {
  console.log("\n" + "=".repeat(65));
  console.log(title);
  console.log("=".repeat(65));
}

async function runTest(name, callback) {
  try {
    await callback();

    passed++;

    console.log(`[OK ${passed}/${EXPECTED_TESTS}] ${name}`);
  } catch (error) {
    failed++;

    console.error(`[FALHA] ${name}`);
    console.error(error.message);

    throw error;
  }
}

async function getCounts(db = pool) {
  const counts = {};

  for (const table of TABLES) {
    const result = await db.query(`
      SELECT COUNT(*)::integer AS total
      FROM public.${table}
    `);

    counts[table] = result.rows[0].total;
  }

  return counts;
}

/*
 * Calcula uma assinatura dos registros existentes.
 *
 * Além das contagens, permite identificar alterações
 * no conteúdo dos registros após a homologação.
 *
 * Nenhum conteúdo dos registros é exibido no terminal.
 */
async function getFingerprints(db = pool) {
  const fingerprints = {};

  for (const table of TABLES) {
    const result = await db.query(`
      SELECT md5(
        COALESCE(
          string_agg(
            row_hash,
            ''
            ORDER BY row_hash
          ),
          ''
        )
      ) AS fingerprint
      FROM (
        SELECT md5(to_jsonb(t)::text) AS row_hash
        FROM public.${table} t
      ) records
    `);

    fingerprints[table] = result.rows[0].fingerprint;
  }

  return fingerprints;
}

async function getIdea(id) {
  const result = await pool.query(
    `
    SELECT *
    FROM public.content_ideas
    WHERE id = $1
  `,
    [id],
  );

  return result.rows[0] ?? null;
}

async function getPost(id) {
  const result = await pool.query(
    `
    SELECT *
    FROM public.content_posts
    WHERE id = $1
  `,
    [id],
  );

  return result.rows[0] ?? null;
}

async function getPostsByIdea(id) {
  const result = await pool.query(
    `
    SELECT *
    FROM public.content_posts
    WHERE idea_id = $1
  `,
    [id],
  );

  return result.rows;
}

async function startServer() {
  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));

    instance.once("error", reject);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;

  console.log("Servidor temporário:", baseUrl);
}

async function stopServer() {
  if (!server) return;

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

    redirect: "error",

    signal: AbortSignal.timeout(15000),
  });

  const raw = await response.text();

  let data;

  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`Resposta não JSON: ${method} ${path} — HTTP ${response.status}`);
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
    `HTTP esperado: ${status}. Recebido: ${response.status}. Código: ${response.data?.code ?? "N/A"}`,
  );

  if (code !== undefined) {
    assert.equal(response.data.code, code);
  }

  if (status >= 400) {
    assert.equal(response.data.success, false);
  }
}

function ideaPayload(title, overrides = {}) {
  return {
    brand_id: assertchat.brand_id,

    brand_kit_id: assertchat.brand_kit_id,

    title: `${TEST_PREFIX} ${title}`,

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

function postPayload(title, overrides = {}) {
  return {
    brand_id: assertchat.brand_id,

    title: `${TEST_PREFIX} ${title}`,

    format: "CAROUSEL",

    status: "DRAFT",

    hook: "Gancho de homologação",

    caption: "Legenda de homologação.\nSegunda linha.",

    cta: "Conheça o AssertChat.",

    content_angle: "Eficiência operacional",

    hook_type: "question",

    content_structure: "problem_solution",

    target_audience: "Gestores de atendimento",

    key_message: "Organização do atendimento",

    visual_style: "editorial",

    generation_model: "integration-test",

    prompt_version: "v2",

    workflow_version: "http-homologation",

    ...overrides,
  };
}

async function createIdea(title, overrides = {}) {
  const response = await request("POST", "/api/content-ideas", {
    body: ideaPayload(title, overrides),
  });

  if (response.status === 201 && response.data?.idea?.id) {
    createdIdeaIds.add(response.data.idea.id);
  }

  expectStatus(response, 201);

  assert.equal(response.data.success, true);

  assert.equal(response.data.idea.status, "DRAFT");

  return response.data.idea;
}

async function changeIdeaStatus(ideaId, status, brandId = assertchat.brand_id) {
  return request("PATCH", `/api/content-ideas/${ideaId}/status`, {
    body: {
      brand_id: brandId,
      status,
    },
  });
}

async function approveIdea(idea) {
  const response = await changeIdeaStatus(idea.id, "APPROVED");

  expectStatus(response, 200);

  assert.equal(response.data.idea.status, "APPROVED");

  const persisted = await getIdea(idea.id);

  assert.equal(persisted.status, "APPROVED");

  return response.data.idea;
}

async function createPost(title, overrides = {}, apiKey = API_KEY) {
  const response = await request("POST", "/api/content-posts", {
    apiKey,

    body: postPayload(title, overrides),
  });

  if (response.status === 201 && response.data?.post?.id) {
    createdPostIds.add(response.data.post.id);
  }

  return response;
}

async function validateEnvironment() {
  assert.ok(API_KEY, "MARKETING_API_KEY não configurada.");

  const environment = await pool.query(`
    SELECT
      current_database() AS database,
      current_schema() AS schema
  `);

  assert.equal(environment.rows[0].database, EXPECTED_DATABASE);

  assert.equal(environment.rows[0].schema, "public");

  console.table(environment.rows);

  const index = await pool.query(`
    SELECT
      i.indisunique,
      i.indisvalid,
      i.indisready
    FROM pg_index i
    INNER JOIN pg_class c
      ON c.oid = i.indexrelid
    INNER JOIN pg_namespace n
      ON n.oid = c.relnamespace
    WHERE c.relname = 'uq_content_posts_idea_id'
      AND n.nspname = 'public'
      AND i.indrelid =
        'public.content_posts'::regclass
  `);

  assert.equal(index.rowCount, 1);

  assert.equal(index.rows[0].indisunique, true);
  assert.equal(index.rows[0].indisvalid, true);
  assert.equal(index.rows[0].indisready, true);

  const counts = await getCounts();

  console.log("Contagens iniciais:");

  console.table(counts);

  assert.equal(counts.content_ideas, 0, "Já existem pautas. Homologação interrompida por segurança.");

  assert.equal(counts.content_posts, 82, "Quantidade de publicações diferente da homologação anterior.");

  const fingerprints = await getFingerprints();

  baseline = {
    counts,
    fingerprints,
  };

  console.log("Identificador da execução:", RUN_ID);
}

async function validateForeignKeys(client) {
  const result = await client.query(`
    SELECT
      n.nspname AS schema,
      c.relname AS tabela,

      ARRAY(
        SELECT a.attname::text
        FROM unnest(con.conkey)
          WITH ORDINALITY AS k(attnum, position)
        JOIN pg_attribute a
          ON a.attrelid = con.conrelid
          AND a.attnum = k.attnum
        ORDER BY k.position
      ) AS colunas

    FROM pg_constraint con

    JOIN pg_class c
      ON c.oid = con.conrelid

    JOIN pg_namespace n
      ON n.oid = c.relnamespace

    WHERE con.contype = 'f'
      AND con.confrelid =
        'public.content_posts'::regclass
  `);

  const expected = POST_DEPENDENCIES.map(([table, column]) => `public.${table}.${column}`).sort();

  const actual = result.rows
    .map((row) => {
      assert.equal(row.colunas.length, 1, "Dependência composta não prevista.");

      return `${row.schema}.${row.tabela}.${row.colunas[0]}`;
    })
    .sort();

  assert.deepEqual(actual, expected, "Dependências de content_posts foram alteradas.");

  const ideaReferences = await client.query(`
    SELECT
      n.nspname AS schema,
      c.relname AS tabela
    FROM pg_constraint con
    JOIN pg_class c
      ON c.oid = con.conrelid
    JOIN pg_namespace n
      ON n.oid = c.relnamespace
    WHERE con.contype = 'f'
      AND con.confrelid =
        'public.content_ideas'::regclass
  `);

  assert.equal(ideaReferences.rowCount, 2);

  for (const row of ideaReferences.rows) {
    assert.equal(row.schema, "public");
    assert.equal(row.tabela, "content_posts");
  }
}

async function cleanup() {
  if (!executionStarted || !assertchat?.brand_id) {
    return;
  }

  section("LIMPEZA CONTROLADA");

  const client = await pool.connect();

  let active = false;
  let releaseError;

  try {
    await client.query("BEGIN");

    active = true;

    await client.query(`
      SET LOCAL lock_timeout = '3s'
    `);

    await client.query(`
      SET LOCAL statement_timeout = '30s'
    `);

    /*
     * Bloqueia gravações concorrentes durante a
     * conferência das dependências e a limpeza.
     */
    for (const table of [...TABLES].sort()) {
      await client.query(`
        LOCK TABLE public.${table}
        IN SHARE ROW EXCLUSIVE MODE
      `);
    }

    await validateForeignKeys(client);

    /*
     * Localiza registros pelo marcador exclusivo,
     * inclusive em caso de falha na resposta HTTP.
     */
    const ideasResult = await client.query(
      `
      SELECT
        id,
        brand_id,
        title,
        source
      FROM public.content_ideas
      WHERE title LIKE $1
      FOR UPDATE
    `,
      [`${TEST_PREFIX}%`],
    );

    for (const idea of ideasResult.rows) {
      assert.equal(idea.brand_id, assertchat.brand_id);

      assert.equal(idea.source, TEST_SOURCE);
    }

    const ideaIds = ideasResult.rows.map((idea) => idea.id);

    const postsResult = await client.query(
      `
      SELECT
        id,
        brand_id,
        idea_id,
        title
      FROM public.content_posts
      WHERE title LIKE $1
      FOR UPDATE
    `,
      [`${TEST_PREFIX}%`],
    );

    for (const post of postsResult.rows) {
      assert.ok(
        [assertchat.brand_id, assertech.brand_id].includes(post.brand_id),
        "Publicação de marca não autorizada na limpeza.",
      );

      assert.ok(
        post.idea_id === null || ideaIds.includes(post.idea_id),
        "Publicação de teste vinculada a pauta externa.",
      );
    }

    const postIds = postsResult.rows.map((post) => post.id);

    for (const id of createdIdeaIds) {
      assert.ok(ideaIds.includes(id), "Pauta registrada durante o teste não localizada.");
    }

    for (const id of createdPostIds) {
      assert.ok(postIds.includes(id), "Publicação registrada durante o teste não localizada.");
    }

    /*
     * Impede excluir pautas vinculadas a publicações
     * que não pertençam à execução atual.
     */
    const externalPosts = await client.query(
      `
      SELECT id, idea_id
      FROM public.content_posts
      WHERE idea_id = ANY($1::uuid[])
        AND NOT (id = ANY($2::uuid[]))
    `,
      [ideaIds, postIds],
    );

    assert.equal(externalPosts.rowCount, 0, "Pauta temporária vinculada a publicação externa.");

    /*
     * Impede exclusões em cascata e alterações
     * provocadas por ON DELETE SET NULL.
     */
    for (const [table, column] of POST_DEPENDENCIES) {
      const dependencies = await client.query(
        `
        SELECT COUNT(*)::integer AS total
        FROM public.${table}
        WHERE ${column} = ANY($1::uuid[])
      `,
        [postIds],
      );

      assert.equal(dependencies.rows[0].total, 0, `Dependência encontrada em ${table}.${column}.`);
    }

    console.log("Publicações temporárias:", postIds.length);
    console.log("Pautas temporárias:", ideaIds.length);

    const deletedPosts = await client.query(
      `
      DELETE FROM public.content_posts
      WHERE id = ANY($1::uuid[])
        AND title LIKE $2
      RETURNING id
    `,
      [postIds, `${TEST_PREFIX}%`],
    );

    assert.equal(deletedPosts.rowCount, postIds.length);

    const deletedIdeas = await client.query(
      `
      DELETE FROM public.content_ideas
      WHERE id = ANY($1::uuid[])
        AND brand_id = $2
        AND source = $3
        AND title LIKE $4
      RETURNING id
    `,
      [ideaIds, assertchat.brand_id, TEST_SOURCE, `${TEST_PREFIX}%`],
    );

    assert.equal(deletedIdeas.rowCount, ideaIds.length);

    /*
     * Confere os dados antes de confirmar a limpeza.
     */
    const finalCounts = await getCounts(client);

    assert.deepEqual(finalCounts, baseline.counts, "Contagens diferentes do estado inicial.");

    const finalFingerprints = await getFingerprints(client);

    assert.deepEqual(finalFingerprints, baseline.fingerprints, "Conteúdo dos registros diferente do estado inicial.");

    await client.query("COMMIT");

    active = false;

    console.log("[OK] Limpeza confirmada.");

    console.log("Publicações removidas:", deletedPosts.rowCount);

    console.log("Pautas removidas:", deletedIdeas.rowCount);
  } catch (error) {
    if (active) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError;
      }
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function executeTests() {
  section("01 - SAUDE E BRAND KITS");

  await runTest("API responde ao endpoint de saúde", async () => {
    const response = await request("GET", "/health", { apiKey: null });

    expectStatus(response, 200);
  });

  await runTest("Consulta Brand Kit ativo do AssertChat", async () => {
    const response = await request("GET", "/api/brands/assertchat/brand-kit", { apiKey: null });

    expectStatus(response, 200);

    assert.ok(response.data.brand_id);
    assert.ok(response.data.brand_kit_id);

    assert.equal(response.data.version, 2);

    assertchat = response.data;
  });

  await runTest("Consulta Brand Kit independente da Assertech", async () => {
    const response = await request("GET", "/api/brands/assertech/brand-kit", { apiKey: null });

    expectStatus(response, 200);

    assert.ok(response.data.brand_id);
    assert.ok(response.data.brand_kit_id);

    assert.notEqual(response.data.brand_id, assertchat.brand_id);

    assertech = response.data;
  });

  section("02 - CRIACAO E APROVACAO DE PAUTAS");

  await runTest("Cria pauta principal pela API", async () => {
    mainIdea = await createIdea("Pauta principal");

    const persisted = await getIdea(mainIdea.id);

    assert.equal(persisted.status, "DRAFT");
  });

  await runTest("Aprova pauta principal com commit real", async () => {
    mainIdea = await approveIdea(mainIdea);
  });

  await runTest("Cria pauta que permanece DRAFT", async () => {
    draftIdea = await createIdea("Pauta DRAFT");
  });

  await runTest("Cria e rejeita pauta", async () => {
    rejectedIdea = await createIdea("Pauta rejeitada");

    const response = await changeIdeaStatus(rejectedIdea.id, "REJECTED");

    expectStatus(response, 200);

    const persisted = await getIdea(rejectedIdea.id);

    assert.equal(persisted.status, "REJECTED");
  });

  section("03 - AUTENTICACAO E VALIDACOES");

  await runTest("Rejeita publicação vinculada sem autenticação", async () => {
    const response = await createPost(
      "Sem autenticacao",
      {
        idea_id: mainIdea.id,
      },
      null,
    );

    expectStatus(response, 401);
  });

  await runTest("Rejeita chave de autenticação incorreta", async () => {
    const response = await createPost(
      "Chave incorreta",
      {
        idea_id: mainIdea.id,
      },
      randomUUID(),
    );

    expectStatus(response, 401);
  });

  await runTest("Alias legado também exige autenticação", async () => {
    const response = await createPost(
      "Alias sem autenticacao",
      {
        ideia_id: mainIdea.id,
      },
      null,
    );

    expectStatus(response, 401);
  });

  await runTest("Identificador nulo não neutraliza autenticação", async () => {
    const response = await createPost(
      "Tentativa com alias",
      {
        idea_id: null,
        ideia_id: mainIdea.id,
      },
      null,
    );

    expectStatus(response, 401);
  });

  await runTest("Rejeita identificadores divergentes", async () => {
    const response = await createPost("Identificadores divergentes", {
      idea_id: mainIdea.id,
      ideia_id: draftIdea.id,
    });

    expectStatus(response, 400, "VALIDATION_ERROR");
  });

  await runTest("Rejeita publicação vinculada com status PUBLISHED", async () => {
    const response = await createPost("Status inicial invalido", {
      idea_id: mainIdea.id,
      status: "PUBLISHED",
    });

    expectStatus(response, 400, "VALIDATION_ERROR");
  });

  await runTest("Rejeita vínculo com pauta inexistente", async () => {
    const response = await createPost("Pauta inexistente", {
      idea_id: randomUUID(),
    });

    expectStatus(response, 404, "IDEA_NOT_FOUND");
  });

  await runTest("Rejeita vínculo com pauta DRAFT", async () => {
    const response = await createPost("Pauta nao aprovada", {
      idea_id: draftIdea.id,
    });

    expectStatus(response, 409, "IDEA_NOT_APPROVED");

    assert.equal((await getIdea(draftIdea.id)).status, "DRAFT");
  });

  await runTest("Rejeita vínculo com pauta REJECTED", async () => {
    const response = await createPost("Pauta rejeitada", {
      idea_id: rejectedIdea.id,
    });

    expectStatus(response, 409, "IDEA_NOT_APPROVED");
  });

  await runTest("Impede utilização de pauta de outra marca", async () => {
    const response = await createPost("Marca divergente", {
      brand_id: assertech.brand_id,
      idea_id: mainIdea.id,
    });

    expectStatus(response, 404, "IDEA_NOT_FOUND");
  });

  await runTest("Rejeita Brand Kit divergente", async () => {
    const response = await createPost("Brand Kit divergente", {
      idea_id: mainIdea.id,
      brand_kit_id: assertech.brand_kit_id,
    });

    expectStatus(response, 409, "IDEA_BRAND_KIT_MISMATCH");
  });

  await runTest("Rejeita objetivo editorial divergente", async () => {
    const response = await createPost("Objetivo divergente", {
      idea_id: mainIdea.id,
      objective: "conversao",
    });

    expectStatus(response, 409, "IDEA_OBJECTIVE_MISMATCH");
  });

  await runTest("Requisições rejeitadas não criam publicações", async () => {
    const counts = await getCounts();

    assert.deepEqual(counts, {
      ...baseline.counts,

      content_ideas: baseline.counts.content_ideas + 3,
    });

    assert.equal((await getIdea(mainIdea.id)).status, "APPROVED");
  });

  section("04 - CRIACAO VINCULADA E COMMIT REAL");

  await runTest("Cria publicação vinculada com HTTP 201", async () => {
    const response = await createPost("Publicacao principal", {
      idea_id: mainIdea.id,
    });

    expectStatus(response, 201);

    assert.equal(response.data.success, true);

    mainPost = response.data.post;

    assert.equal(mainPost.idea_id, mainIdea.id);
    assert.equal(mainPost.status, "DRAFT");
  });

  await runTest("Confirma commit e herança editorial no PostgreSQL", async () => {
    const persisted = await getPost(mainPost.id);

    assert.ok(persisted);

    assert.equal(persisted.idea_id, mainIdea.id);

    assert.equal(persisted.brand_id, assertchat.brand_id);

    assert.equal(persisted.brand_kit_id, mainIdea.brand_kit_id);

    assert.equal(persisted.objective, mainIdea.objective);

    const fields = [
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

    const expected = postPayload("Publicacao principal");

    for (const field of fields) {
      assert.equal(persisted[field], expected[field], `Metadado divergente: ${field}`);
    }
  });

  await runTest("Confirma consumo da pauta pela API e pelo banco", async () => {
    const query = new URLSearchParams({
      brand_id: assertchat.brand_id,
      status: "USED",
    });

    const response = await request("GET", `/api/content-ideas?${query}`);

    expectStatus(response, 200);

    const idea = response.data.ideas.find((item) => item.id === mainIdea.id);

    assert.ok(idea);
    assert.equal(idea.status, "USED");

    const persisted = await getIdea(mainIdea.id);

    assert.equal(persisted.status, "USED");
  });

  await runTest("Consulta publicação pelo endpoint de pacote", async () => {
    const response = await request("GET", `/api/content-posts/${mainPost.id}/package`);

    expectStatus(response, 200);

    assert.equal(response.data.post.id, mainPost.id);

    assert.equal(response.data.post.idea_id, mainIdea.id);

    assert.equal(response.data.post.status, "DRAFT");

    assert.deepEqual(response.data.slides, []);
    assert.deepEqual(response.data.original_assets, []);
    assert.deepEqual(response.data.final_assets, []);
  });

  await runTest("Impede reutilização de pauta consumida", async () => {
    const response = await createPost("Reutilizacao indevida", {
      idea_id: mainIdea.id,
    });

    expectStatus(response, 409, "IDEA_ALREADY_USED");

    const posts = await getPostsByIdea(mainIdea.id);

    assert.equal(posts.length, 1);
  });

  section("05 - COMPATIBILIDADE LEGADA");

  await runTest("Cria publicação legada sem autenticação", async () => {
    const response = await createPost(
      "Publicacao legada",
      {
        brand_id: assertech.brand_id,
      },
      null,
    );

    expectStatus(response, 201);

    legacyPost = response.data.post;

    assert.equal(legacyPost.idea_id, null);
    assert.equal(legacyPost.brand_kit_id, null);

    const persisted = await getPost(legacyPost.id);

    assert.equal(persisted.brand_id, assertech.brand_id);
  });

  await runTest("Aceita alias legado autenticado e persiste idea_id", async () => {
    aliasIdea = await createIdea("Pauta para alias");

    aliasIdea = await approveIdea(aliasIdea);

    const response = await createPost("Publicacao utilizando alias", {
      ideia_id: aliasIdea.id,
    });

    expectStatus(response, 201);

    aliasPost = response.data.post;

    assert.equal(aliasPost.idea_id, aliasIdea.id);

    assert.equal((await getIdea(aliasIdea.id)).status, "USED");
  });

  section("06 - CONCORRENCIA HTTP");

  await runTest("Prepara pauta aprovada para concorrência", async () => {
    concurrentIdea = await createIdea("Pauta para concorrencia");

    concurrentIdea = await approveIdea(concurrentIdea);
  });

  await runTest("Duas requisições simultâneas criam somente uma publicação", async () => {
    const results = await Promise.allSettled([
      createPost("Concorrencia A", {
        idea_id: concurrentIdea.id,
      }),

      createPost("Concorrencia B", {
        idea_id: concurrentIdea.id,
      }),
    ]);

    for (const result of results) {
      assert.equal(result.status, "fulfilled", "Falha de transporte durante concorrência.");
    }

    const responses = results.map((result) => result.value);

    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);

    assert.deepEqual(statuses, [201, 409]);

    const success = responses.find((response) => response.status === 201);

    const conflict = responses.find((response) => response.status === 409);

    assert.equal(success.data.success, true);

    assert.equal(conflict.data.success, false);

    assert.ok(["IDEA_ALREADY_USED", "IDEA_ALREADY_LINKED"].includes(conflict.data.code));

    concurrentPost = success.data.post;

    const posts = await getPostsByIdea(concurrentIdea.id);

    assert.equal(posts.length, 1);

    assert.equal(posts[0].id, concurrentPost.id);

    const idea = await getIdea(concurrentIdea.id);

    assert.equal(idea.status, "USED");

    console.table(
      responses.map((response) => ({
        HTTP: response.status,

        codigo: response.data.code ?? "CREATED",
      })),
    );
  });

  section("07 - CONFERENCIA ANTES DA LIMPEZA");

  await runTest("Somente cinco pautas e quatro publicações foram persistidas", async () => {
    assert.equal(createdIdeaIds.size, 5);
    assert.equal(createdPostIds.size, 4);

    const expected = {
      ...baseline.counts,

      content_ideas: baseline.counts.content_ideas + 5,

      content_posts: baseline.counts.content_posts + 4,
    };

    const actual = await getCounts();

    console.table({
      inicial: baseline.counts,
      esperado: expected,
      encontrado: actual,
    });

    assert.deepEqual(actual, expected);

    const duplicates = await pool.query(`
      SELECT idea_id
      FROM public.content_posts
      WHERE idea_id IS NOT NULL
      GROUP BY idea_id
      HAVING COUNT(*) > 1
    `);

    assert.equal(duplicates.rowCount, 0);

    assert.equal((await getIdea(draftIdea.id)).status, "DRAFT");

    assert.equal((await getIdea(rejectedIdea.id)).status, "REJECTED");
  });
}

async function verifyFinalState() {
  section("VERIFICACAO FINAL");

  const finalCounts = await getCounts();

  const finalFingerprints = await getFingerprints();

  console.table({
    inicial: baseline.counts,
    final: finalCounts,
  });

  assert.deepEqual(finalCounts, baseline.counts);

  assert.deepEqual(finalFingerprints, baseline.fingerprints);

  const residue = await pool.query(
    `
    SELECT
      (
        SELECT COUNT(*)::integer
        FROM public.content_ideas
        WHERE title LIKE $1
      ) AS ideas,

      (
        SELECT COUNT(*)::integer
        FROM public.content_posts
        WHERE title LIKE $1
      ) AS posts
  `,
    [`${TEST_PREFIX}%`],
  );

  console.table(residue.rows);

  assert.equal(residue.rows[0].ideas, 0);
  assert.equal(residue.rows[0].posts, 0);

  console.log("[OK] Contagens originais preservadas.");

  console.log("[OK] Conteúdo dos registros originais preservado.");

  console.log("[OK] Nenhum registro residual.");

  const fingerprint = createHash("sha256").update(JSON.stringify(finalFingerprints)).digest("hex");

  console.log("Assinatura consolidada:", fingerprint);
}

async function main() {
  if (!process.argv.includes("--execute")) {
    console.log("Execução não autorizada.");

    console.log("Utilize --execute para iniciar a homologação HTTP.");

    console.log("Nenhuma operação de homologação foi realizada.");

    return;
  }

  let executionError;
  let serverStopped = false;

  section("AMBIENTE");

  try {
    await validateEnvironment();

    executionStarted = true;

    await startServer();

    await executeTests();
  } catch (error) {
    executionError = error;

    console.error("\nHomologação interrompida:", error.message);
  } finally {
    try {
      await stopServer();

      serverStopped = true;
    } catch (error) {
      executionError ??= error;
    }

    try {
      if (executionStarted && serverStopped) {
        await cleanup();
      } else if (executionStarted) {
        throw new Error("Limpeza interrompida: servidor não encerrado.");
      }
    } catch (error) {
      executionError ??= error;

      console.error("[FALHA] Limpeza não concluída:", error.message);
    }
  }

  if (baseline) {
    try {
      await verifyFinalState();
    } catch (error) {
      executionError ??= error;
    }
  }

  section("RESULTADO FINAL");

  console.table([
    {
      testes_aprovados: passed,

      testes_reprovados: failed,

      pautas_criadas: createdIdeaIds.size,

      publicacoes_criadas: createdPostIds.size,
    },
  ]);

  if (executionError) {
    throw executionError;
  }

  assert.equal(failed, 0);

  assert.equal(passed, EXPECTED_TESTS);

  console.log("HOMOLOGACAO HTTP CONCLUIDA COM SUCESSO.");
}

main()
  .catch((error) => {
    console.error("\nERRO FINAL:", error.message);

    console.error("Identificador da execução:", RUN_ID);

    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
