const test = require("node:test");
const assert = require("node:assert/strict");

const repository = require("../api/repositories/content-posts.repository");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const IDEA_ID = "10000000-0000-4000-8000-000000000002";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000003";

const POST_ID = "10000000-0000-4000-8000-000000000004";

/**
 * Cria um cliente PostgreSQL simulado.
 *
 * Nenhuma operação é encaminhada ao banco real.
 */
function createMockDatabase(rows = []) {
  const calls = [];

  const result = {
    rows,
    rowCount: rows.length,
  };

  const db = {
    async query(sql, values) {
      calls.push({
        sql,
        values,
      });

      return result;
    },
  };

  return {
    db,
    calls,
    result,
  };
}

function normalizeSql(sql) {
  return sql.replace(/\s+/g, " ").trim();
}

/**
 * ============================================================
 * CRIACAO DE PUBLICACOES
 * ============================================================
 */

test("cria publicação utilizando parâmetros SQL", async () => {
  const { db, calls } = createMockDatabase([{ id: POST_ID }]);

  await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.equal(calls.length, 1);

  assert.match(calls[0].sql, /INSERT INTO content_posts/);

  assert.equal(calls[0].values[0], BRAND_ID);

  assert.equal(calls[0].values.length, 19);

  assert.match(calls[0].sql, /RETURNING \*/);
});

test("preserva o retorno PostgreSQL da criação", async () => {
  const { db, result } = createMockDatabase([{ id: POST_ID }]);

  const response = await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.strictEqual(response, result);
});

test("persiste idea_id como identificador oficial", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      idea_id: IDEA_ID,
    },
    db,
  );

  assert.equal(calls[0].values[1], IDEA_ID);
});

test("preserva compatibilidade com ideia_id legado", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      ideia_id: IDEA_ID,
    },
    db,
  );

  assert.equal(calls[0].values[1], IDEA_ID);
});

test("preserva publicações sem pauta vinculada", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.equal(calls[0].values[1], null);
});

test("persiste o identificador do Brand Kit", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      brand_kit_id: BRAND_KIT_ID,
    },
    db,
  );

  assert.equal(calls[0].values[2], BRAND_KIT_ID);

  assert.match(calls[0].sql, /brand_kit_id/);
});

test("preserva Brand Kit ausente no fluxo legado", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.equal(calls[0].values[2], null);
});

test("persiste estilo visual da publicação", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      visual_style: "editorial_moderno",
    },
    db,
  );

  assert.equal(calls[0].values[14], "editorial_moderno");

  assert.match(calls[0].sql, /visual_style/);
});

test("aplica formato e status padrão", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.equal(calls[0].values[3], "CAROUSEL");

  assert.equal(calls[0].values[15], "DRAFT");
});

test("preserva formato e status informados", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      format: "STATIC",
      status: "GENERATED",
    },
    db,
  );

  assert.equal(calls[0].values[3], "STATIC");

  assert.equal(calls[0].values[15], "GENERATED");
});

test("persiste todos os metadados na ordem correta", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      idea_id: IDEA_ID,
      brand_kit_id: BRAND_KIT_ID,
      format: "CAROUSEL",
      objective: "educacao",
      title: "Título editorial",
      hook: "Gancho editorial",
      caption: "Legenda original",
      cta: "Conheça o AssertChat",
      content_angle: "Impacto no atendimento",
      hook_type: "pergunta",
      content_structure: "problema_solucao",
      target_audience: "Gestores",
      key_message: "Organização do atendimento",
      visual_style: "editorial_moderno",
      status: "DRAFT",
      generation_model: "groq",
      prompt_version: "v2",
      workflow_version: "v2",
    },
    db,
  );

  assert.deepEqual(calls[0].values, [
    BRAND_ID,
    IDEA_ID,
    BRAND_KIT_ID,
    "CAROUSEL",
    "educacao",
    "Título editorial",
    "Gancho editorial",
    "Legenda original",
    "Conheça o AssertChat",
    "Impacto no atendimento",
    "pergunta",
    "problema_solucao",
    "Gestores",
    "Organização do atendimento",
    "editorial_moderno",
    "DRAFT",
    "groq",
    "v2",
    "v2",
  ]);
});

test("preserva campos opcionais nulos", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  const expected = [
    BRAND_ID,
    null,
    null,
    "CAROUSEL",
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    "DRAFT",
    null,
    null,
    null,
  ];

  assert.deepEqual(calls[0].values, expected);
});

test("preserva espaços e quebras de linha dos textos", async () => {
  const { db, calls } = createMockDatabase();

  const caption = "Primeiro parágrafo.\n\nSegundo parágrafo.";

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      title: "  Título  ",
      caption,
      cta: "",
    },
    db,
  );

  assert.equal(calls[0].values[5], "  Título  ");

  assert.equal(calls[0].values[7], caption);

  assert.equal(calls[0].values[8], "");
});

test("não concatena conteúdo editorial diretamente no SQL", async () => {
  const { db, calls } = createMockDatabase();

  const caption = "'; SELECT 1; --";

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      caption,
    },
    db,
  );

  assert.equal(calls[0].sql.includes(caption), false);

  assert.equal(calls[0].values[7], caption);
});

test("não persiste campos desconhecidos", async () => {
  const { db, calls } = createMockDatabase();

  await repository.createPost(
    {
      brand_id: BRAND_ID,
      campo_desconhecido: "teste",
      editorial_score: 100,
      published_at: "2026-12-11",
    },
    db,
  );

  assert.equal(calls[0].sql.includes("campo_desconhecido"), false);

  assert.equal(calls[0].sql.includes("editorial_score"), false);

  assert.equal(calls[0].sql.includes("published_at"), false);
});

/**
 * ============================================================
 * CONSULTA INDIVIDUAL
 * ============================================================
 */

test("consulta publicação pelo identificador", async () => {
  const { db, calls, result } = createMockDatabase([{ id: POST_ID }]);

  const response = await repository.findPost(POST_ID, db);

  assert.match(calls[0].sql, /WHERE id = \$1::uuid/);

  assert.deepEqual(calls[0].values, [POST_ID]);

  assert.strictEqual(response, result);
});

/**
 * ============================================================
 * CONSULTA DE PUBLICACAO POR PAUTA
 * ============================================================
 */

test("consulta publicação vinculada a uma pauta", async () => {
  const post = {
    id: POST_ID,
    idea_id: IDEA_ID,
    brand_id: BRAND_ID,
  };

  const { db, calls } = createMockDatabase([post]);

  const result = await repository.findPostByIdeaId(IDEA_ID, BRAND_ID, db);

  assert.deepEqual(result, post);

  assert.deepEqual(calls[0].values, [IDEA_ID, BRAND_ID]);
});

test("restringe consulta de pauta à marca informada", async () => {
  const { db, calls } = createMockDatabase();

  await repository.findPostByIdeaId(IDEA_ID, BRAND_ID, db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /WHERE idea_id = \$1::uuid AND brand_id = \$2::uuid/);
});

test("retorna null quando não existe publicação vinculada", async () => {
  const { db } = createMockDatabase();

  const result = await repository.findPostByIdeaId(IDEA_ID, BRAND_ID, db);

  assert.equal(result, null);
});

test("limita consulta por pauta a uma publicação", async () => {
  const { db, calls } = createMockDatabase();

  await repository.findPostByIdeaId(IDEA_ID, BRAND_ID, db);

  assert.match(calls[0].sql, /LIMIT 1/);
});

/**
 * ============================================================
 * ATUALIZACAO DE CONTEUDO
 * ============================================================
 */

test("atualiza exclusivamente os campos editáveis", async () => {
  const { db, calls } = createMockDatabase();

  await repository.updateContent(
    POST_ID,
    {
      title: "Novo título",
      hook: "Novo gancho",
      caption: "Nova legenda",
      cta: "Novo CTA",

      brand_id: BRAND_ID,
      idea_id: IDEA_ID,
      brand_kit_id: BRAND_KIT_ID,
      status: "PUBLISHED",
    },
    db,
  );

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /title = \$1::text/);

  assert.match(sql, /hook = \$2::text/);

  assert.match(sql, /caption = \$3::text/);

  assert.match(sql, /cta = \$4::text/);

  for (const field of ["brand_id", "idea_id", "brand_kit_id", "status"]) {
    assert.equal(sql.includes(`${field} =`), false);
  }
});

test("atualização parcial mantém parâmetros corretos", async () => {
  const { db, calls } = createMockDatabase();

  await repository.updateContent(
    POST_ID,
    {
      caption: "Legenda atualizada",
    },
    db,
  );

  assert.deepEqual(calls[0].values, ["Legenda atualizada", POST_ID]);

  assert.match(calls[0].sql, /caption = \$1::text/);

  assert.match(calls[0].sql, /WHERE id = \$2::uuid/);
});

test("retorna null quando não há campos editáveis", async () => {
  const { db, calls } = createMockDatabase();

  const result = await repository.updateContent(
    POST_ID,
    {
      status: "PUBLISHED",
      idea_id: IDEA_ID,
    },
    db,
  );

  assert.equal(result, null);

  assert.equal(calls.length, 0);
});

test("atualização preserva suporte a valores nulos", async () => {
  const { db, calls } = createMockDatabase();

  await repository.updateContent(
    POST_ID,
    {
      caption: null,
    },
    db,
  );

  assert.deepEqual(calls[0].values, [null, POST_ID]);
});

test("atualiza updated_at junto ao conteúdo", async () => {
  const { db, calls } = createMockDatabase();

  await repository.updateContent(
    POST_ID,
    {
      title: "Novo título",
    },
    db,
  );

  assert.match(calls[0].sql, /updated_at = NOW\(\)/);
});

/**
 * ============================================================
 * HISTORICO EDITORIAL
 * ============================================================
 */

test("preserva parâmetros da consulta de histórico", async () => {
  const { db, calls, result } = createMockDatabase();

  const response = await repository.findEditorialHistory(BRAND_ID, 60, 20, db);

  assert.deepEqual(calls[0].values, [BRAND_ID, 60, 20]);

  assert.strictEqual(response, result);
});

test("preserva deduplicação textual do histórico anterior", async () => {
  const { db, calls } = createMockDatabase();

  await repository.findEditorialHistory(BRAND_ID, 60, 20, db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /ROW_NUMBER\(\) OVER/);

  assert.match(sql, /LOWER\(TRIM\(COALESCE\(cp.title, ''\)\)\)/);

  assert.match(sql, /LOWER\(TRIM\(COALESCE\(cp.hook, ''\)\)\)/);

  assert.match(sql, /WHERE duplicate_rank = 1/);
});

test("preserva campos retornados pelo histórico", async () => {
  const { db, calls } = createMockDatabase();

  await repository.findEditorialHistory(BRAND_ID, 60, 20, db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /SELECT title AS topic, hook, format, status/);

  assert.match(sql, /AS published_days_ago/);

  assert.match(sql, /LIMIT \$3::integer/);
});

/**
 * ============================================================
 * TRATAMENTO DE ERROS
 * ============================================================
 */

test("propaga violação de unicidade para tratamento no service", async () => {
  const error = Object.assign(new Error("Pauta duplicada"), {
    code: "23505",
    constraint: "uq_content_posts_idea_id",
  });

  const db = {
    async query() {
      throw error;
    },
  };

  await assert.rejects(
    () =>
      repository.createPost(
        {
          brand_id: BRAND_ID,
          idea_id: IDEA_ID,
        },
        db,
      ),
    (received) => {
      assert.strictEqual(received, error);

      return true;
    },
  );
});

test("propaga falhas de consulta ao consumidor", async () => {
  const error = new Error("Banco indisponível");

  const db = {
    async query() {
      throw error;
    },
  };

  await assert.rejects(
    () => repository.findPostByIdeaId(IDEA_ID, BRAND_ID, db),
    (received) => {
      assert.strictEqual(received, error);

      return true;
    },
  );
});
