const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../api/config/database");

const repository = require("../api/repositories/content-ideas.repository");

const IDEA_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_ID = "10000000-0000-4000-8000-000000000002";

const POST_ID = "10000000-0000-4000-8000-000000000003";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000004";

/**
 * Cria os parâmetros padrão do consumo.
 */
function payload(overrides = {}) {
  return {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    post_id: POST_ID,
    ...overrides,
  };
}

/**
 * Cria um cliente PostgreSQL simulado.
 *
 * Nenhuma consulta é encaminhada ao banco real.
 */
function createMockDatabase(rows = []) {
  const calls = [];

  const db = {
    async query(sql, values) {
      calls.push({
        sql,
        values,
      });

      return {
        rows,
        rowCount: rows.length,
      };
    },
  };

  return {
    db,
    calls,
  };
}

function normalizeSql(sql) {
  return sql.replace(/\s+/g, " ").trim();
}

/**
 * ============================================================
 * CONSUMO DA PAUTA
 * ============================================================
 */

test("consome pauta aprovada vinculada a uma publicação", async () => {
  const idea = {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
    status: "USED",
    editorial_score: "87.75",
  };

  const { db, calls } = createMockDatabase([idea]);

  const result = await repository.markIdeaAsUsed(payload(), db);

  assert.equal(result.id, IDEA_ID);

  assert.equal(result.status, "USED");

  assert.equal(result.editorial_score, 87.75);

  assert.equal(calls.length, 1);
});

test("utiliza exclusivamente parâmetros SQL", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.deepEqual(calls[0].values, [IDEA_ID, BRAND_ID, POST_ID]);

  for (const value of calls[0].values) {
    assert.equal(calls[0].sql.includes(value), false);
  }
});

test("define USED como estado fixo do consumo", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(
    payload({
      status: "REJECTED",
    }),
    db,
  );

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /SET status = 'USED'/);

  assert.equal(calls[0].values.includes("REJECTED"), false);
});

test("restringe consumo a pautas APPROVED", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /AND status = 'APPROVED'/);
});

test("atualiza updated_at durante o consumo", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /updated_at = NOW\(\)/);
});

/**
 * ============================================================
 * INTEGRIDADE DA VINCULACAO
 * ============================================================
 */

test("restringe atualização à pauta e à marca", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /WHERE id = \$1 AND brand_id = \$2/);
});

test("exige existência da publicação informada", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  const sql = normalizeSql(calls[0].sql);

  assert.match(sql, /EXISTS \( SELECT 1 FROM content_posts AS cp WHERE cp.id = \$3/);
});

test("exige vínculo da publicação com a pauta correta", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /cp.idea_id = content_ideas.id/);
});

test("exige que publicação e pauta pertençam à mesma marca", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /cp.brand_id = content_ideas.brand_id/);
});

test("exige correspondência do Brand Kit", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /cp.brand_kit_id = content_ideas.brand_kit_id/);
});

test("não permite consumo de pauta sem Brand Kit", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /AND brand_kit_id IS NOT NULL/);
});

test("exige publicação com status DRAFT", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.match(calls[0].sql, /cp.status = 'DRAFT'/);
});

test("retorna null quando nenhuma pauta é elegível", async () => {
  const { db } = createMockDatabase();

  const result = await repository.markIdeaAsUsed(payload(), db);

  assert.equal(result, null);
});

/**
 * ============================================================
 * CLIENTE TRANSACIONAL
 * ============================================================
 */

test("rejeita consumo sem cliente PostgreSQL explícito", async () => {
  await assert.rejects(() => repository.markIdeaAsUsed(payload()), /cliente PostgreSQL transacional/);
});

test("rejeita utilização direta do pool padrão", async () => {
  await assert.rejects(() => repository.markIdeaAsUsed(payload(), pool), /cliente PostgreSQL transacional/);
});

test("rejeita cliente PostgreSQL inválido", async () => {
  for (const db of [null, {}, "cliente"]) {
    await assert.rejects(() => repository.markIdeaAsUsed(payload(), db), /cliente PostgreSQL transacional/);
  }
});

test("não controla a transação dentro do repository", async () => {
  const { db, calls } = createMockDatabase();

  await repository.markIdeaAsUsed(payload(), db);

  assert.equal(calls.length, 1);

  assert.doesNotMatch(calls[0].sql, /\b(BEGIN|COMMIT|ROLLBACK)\b/i);
});

/**
 * ============================================================
 * NORMALIZACAO DO RETORNO
 * ============================================================
 */

test("normaliza pontuação editorial no retorno", async () => {
  const { db } = createMockDatabase([
    {
      id: IDEA_ID,
      status: "USED",
      editorial_score: "90.50",
    },
  ]);

  const result = await repository.markIdeaAsUsed(payload(), db);

  assert.equal(result.editorial_score, 90.5);

  assert.equal(typeof result.editorial_score, "number");
});

test("preserva pontuação editorial nula", async () => {
  const { db } = createMockDatabase([
    {
      id: IDEA_ID,
      status: "USED",
      editorial_score: null,
    },
  ]);

  const result = await repository.markIdeaAsUsed(payload(), db);

  assert.equal(result.editorial_score, null);
});

test("rejeita pontuação inválida retornada pelo banco", async () => {
  const { db } = createMockDatabase([
    {
      id: IDEA_ID,
      status: "USED",
      editorial_score: "101",
    },
  ]);

  await assert.rejects(() => repository.markIdeaAsUsed(payload(), db), /Pontuação editorial inválida/);
});

/**
 * ============================================================
 * PROPAGACAO DE ERROS
 * ============================================================
 */

test("propaga falhas PostgreSQL para rollback no service", async () => {
  const error = Object.assign(new Error("Falha durante atualização"), {
    code: "40001",
  });

  const db = {
    async query() {
      throw error;
    },
  };

  await assert.rejects(
    () => repository.markIdeaAsUsed(payload(), db),
    (received) => {
      assert.strictEqual(received, error);

      return true;
    },
  );
});
