const test = require("node:test");
const assert = require("node:assert/strict");

const repository = require("../api/repositories/content-ideas.repository");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000002";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

/**
 * Simula um client PostgreSQL e registra
 * todas as consultas executadas.
 */
function createMockDatabase(responses = []) {
  const calls = [];

  return {
    calls,

    async query(sql, params = []) {
      calls.push({
        sql: sql.replace(/\s+/g, " ").trim(),
        params,
      });

      if (responses.length === 0) {
        throw new Error("Consulta inesperada no banco simulado.");
      }

      const response = responses.shift();

      if (response instanceof Error) {
        throw response;
      }

      return response;
    },
  };
}

function createIdeaPayload(overrides = {}) {
  return {
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,

    title: "Organização do atendimento",
    topic: "Organização de conversas",
    editorial_pillar: "Atendimento",

    objective: "educacao",
    editorial_category: "educacao",
    brand_exposure: "contextual",

    source: "ai_generated",

    research_context: null,
    editorial_score: null,
    selection_context: null,

    priority: 0,
    scheduled_for: null,

    status: "DRAFT",

    ...overrides,
  };
}

/**
 * ============================================================
 * MARCAS
 * ============================================================
 */

test("consulta uma marca pelo identificador", async () => {
  const brand = {
    id: BRAND_ID,
    slug: "assertchat",
    name: "AssertChat",
    active: true,
  };

  const db = createMockDatabase([{ rows: [brand] }]);

  const result = await repository.findBrandById(BRAND_ID, db);

  assert.deepEqual(result, brand);

  assert.deepEqual(db.calls[0].params, [BRAND_ID]);

  assert.match(db.calls[0].sql, /WHERE id = \$1/);
});

test("retorna null para marca inexistente", async () => {
  const db = createMockDatabase([{ rows: [] }]);

  const result = await repository.findBrandById(BRAND_ID, db);

  assert.equal(result, null);
});

test("bloqueia a marca durante uma transação", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          id: BRAND_ID,
          active: true,
        },
      ],
    },
  ]);

  await repository.lockBrandById(BRAND_ID, db);

  assert.match(db.calls[0].sql, /FOR UPDATE/);
});

/**
 * ============================================================
 * BRAND KITS
 * ============================================================
 */

test("consulta uma versão específica do Brand Kit", async () => {
  const kit = {
    id: BRAND_KIT_ID,
    brand_id: BRAND_ID,
    version: 2,
    active: true,
    data: {},
  };

  const db = createMockDatabase([{ rows: [kit] }]);

  const result = await repository.findBrandKitById(BRAND_KIT_ID, db);

  assert.deepEqual(result, kit);

  assert.deepEqual(db.calls[0].params, [BRAND_KIT_ID]);
});

test("permite consultar Brand Kits históricos", async () => {
  const kit = {
    id: BRAND_KIT_ID,
    brand_id: BRAND_ID,
    version: 1,
    active: false,
    data: {},
  };

  const db = createMockDatabase([{ rows: [kit] }]);

  const result = await repository.findBrandKitById(BRAND_KIT_ID, db);

  assert.equal(result.active, false);

  assert.doesNotMatch(db.calls[0].sql, /active\s*=\s*TRUE/i);
});

test("retorna null para Brand Kit inexistente", async () => {
  const db = createMockDatabase([{ rows: [] }]);

  const result = await repository.findBrandKitById(BRAND_KIT_ID, db);

  assert.equal(result, null);
});

test("protege o Brand Kit contra alterações concorrentes", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          id: BRAND_KIT_ID,
          active: true,
        },
      ],
    },
  ]);

  await repository.lockBrandKitById(BRAND_KIT_ID, db);

  assert.match(db.calls[0].sql, /FOR SHARE/);
});

/**
 * ============================================================
 * CRIACAO DE PAUTAS
 * ============================================================
 */

test("insere uma pauta utilizando parâmetros SQL", async () => {
  const payload = createIdeaPayload();

  const inserted = {
    id: IDEA_ID,
    ...payload,
  };

  const db = createMockDatabase([{ rows: [inserted] }]);

  const result = await repository.createIdea(payload, db);

  assert.deepEqual(result, inserted);

  assert.match(db.calls[0].sql, /INSERT INTO content_ideas/);

  assert.equal(db.calls[0].params.length, 14);

  assert.equal(db.calls[0].params[0], BRAND_ID);

  assert.equal(db.calls[0].params[1], BRAND_KIT_ID);
});

test("força o status inicial DRAFT na inserção", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          id: IDEA_ID,
          status: "DRAFT",
        },
      ],
    },
  ]);

  await repository.createIdea(
    createIdeaPayload({
      status: "USED",
    }),
    db,
  );

  assert.match(db.calls[0].sql, /'DRAFT'/);

  assert.ok(!db.calls[0].params.includes("USED"));
});

test("serializa os contextos JSON corretamente", async () => {
  const researchContext = {
    sources: [
      {
        title: "Fonte de teste",
      },
    ],
  };

  const selectionContext = {
    scores: {
      originality: 90,
    },
  };

  const db = createMockDatabase([{ rows: [{ id: IDEA_ID }] }]);

  await repository.createIdea(
    createIdeaPayload({
      research_context: researchContext,
      editorial_score: 90,
      selection_context: selectionContext,
    }),
    db,
  );

  const params = db.calls[0].params;

  assert.deepEqual(JSON.parse(params[9]), researchContext);

  assert.equal(params[10], 90);

  assert.deepEqual(JSON.parse(params[11]), selectionContext);
});

test("preserva valores opcionais nulos", async () => {
  const db = createMockDatabase([{ rows: [{ id: IDEA_ID }] }]);

  await repository.createIdea(createIdeaPayload(), db);

  const params = db.calls[0].params;

  assert.equal(params[9], null);
  assert.equal(params[10], null);
  assert.equal(params[11], null);
  assert.equal(params[13], null);
});

/**
 * ============================================================
 * CONSULTAS INDIVIDUAIS
 * ============================================================
 */

test("consulta pauta restringindo a marca", async () => {
  const idea = {
    id: IDEA_ID,
    brand_id: BRAND_ID,
  };

  const db = createMockDatabase([{ rows: [idea] }]);

  const result = await repository.findIdeaById(IDEA_ID, BRAND_ID, db);

  assert.deepEqual(result, idea);

  assert.deepEqual(db.calls[0].params, [IDEA_ID, BRAND_ID]);

  assert.match(db.calls[0].sql, /WHERE id = \$1 AND brand_id = \$2/);
});

test("retorna null quando a pauta não é encontrada", async () => {
  const db = createMockDatabase([{ rows: [] }]);

  const result = await repository.findIdeaById(IDEA_ID, BRAND_ID, db);

  assert.equal(result, null);
});

test("bloqueia pauta para atualização transacional", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          id: IDEA_ID,
          status: "DRAFT",
        },
      ],
    },
  ]);

  await repository.lockIdeaById(IDEA_ID, BRAND_ID, db);

  assert.match(db.calls[0].sql, /FOR UPDATE/);

  assert.deepEqual(db.calls[0].params, [IDEA_ID, BRAND_ID]);
});

/**
 * ============================================================
 * LISTAGEM E PAGINACAO
 * ============================================================
 */

test("lista pautas com paginação padrão", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          total: "1",
          ideas: [
            {
              id: IDEA_ID,
            },
          ],
        },
      ],
    },
  ]);

  const result = await repository.listIdeas(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.equal(result.total, 1);

  assert.equal(result.ideas.length, 1);

  assert.deepEqual(db.calls[0].params, [BRAND_ID, 20, 0]);
});

test("aplica todos os filtros editoriais", async () => {
  const filters = {
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,

    status: "APPROVED",
    editorial_category: "produto",
    editorial_pillar: "Atendimento",
    brand_exposure: "direct",

    days: 60,
    limit: 40,
    offset: 20,
  };

  const db = createMockDatabase([
    {
      rows: [
        {
          total: "0",
          ideas: [],
        },
      ],
    },
  ]);

  await repository.listIdeas(filters, db);

  const call = db.calls[0];

  assert.deepEqual(call.params, [BRAND_ID, BRAND_KIT_ID, "APPROVED", "produto", "Atendimento", "direct", 60, 40, 20]);

  assert.match(call.sql, /brand_id = \$1/);
  assert.match(call.sql, /brand_kit_id = \$2/);
  assert.match(call.sql, /status = \$3/);
  assert.match(call.sql, /editorial_category = \$4/);
  assert.match(call.sql, /editorial_pillar = \$5/);
  assert.match(call.sql, /brand_exposure = \$6/);
  assert.match(call.sql, /LIMIT \$8 OFFSET \$9/);
});

test("ordena resultados de forma determinística", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          total: "0",
          ideas: [],
        },
      ],
    },
  ]);

  await repository.listIdeas(
    {
      brand_id: BRAND_ID,
    },
    db,
  );

  assert.match(db.calls[0].sql, /ORDER BY created_at DESC, id DESC/);
});

test("preserva o total quando a página está vazia", async () => {
  const db = createMockDatabase([
    {
      rows: [
        {
          total: "15",
          ideas: [],
        },
      ],
    },
  ]);

  const result = await repository.listIdeas(
    {
      brand_id: BRAND_ID,
      limit: 20,
      offset: 100,
    },
    db,
  );

  assert.equal(result.total, 15);
  assert.deepEqual(result.ideas, []);
});

test("não concatena valores dos filtros diretamente no SQL", async () => {
  const maliciousValue = "produto' OR 1=1 --";

  const db = createMockDatabase([
    {
      rows: [
        {
          total: "0",
          ideas: [],
        },
      ],
    },
  ]);

  await repository.listIdeas(
    {
      brand_id: BRAND_ID,
      editorial_category: maliciousValue,
    },
    db,
  );

  assert.equal(db.calls[0].sql.includes(maliciousValue), false);

  assert.ok(db.calls[0].params.includes(maliciousValue));
});

/**
 * ============================================================
 * ATUALIZACAO DE STATUS
 * ============================================================
 */

test("atualiza status restringindo pauta, marca e estado anterior", async () => {
  const updated = {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "APPROVED",
  };

  const db = createMockDatabase([{ rows: [updated] }]);

  const result = await repository.updateIdeaStatus(
    {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      current_status: "DRAFT",
      status: "APPROVED",
    },
    db,
  );

  assert.deepEqual(result, updated);

  assert.deepEqual(db.calls[0].params, ["APPROVED", IDEA_ID, BRAND_ID, "DRAFT"]);

  assert.match(db.calls[0].sql, /WHERE id = \$2 AND brand_id = \$3 AND status = \$4/);
});

test("retorna null quando a atualização não encontra estado elegível", async () => {
  const db = createMockDatabase([{ rows: [] }]);

  const result = await repository.updateIdeaStatus(
    {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      current_status: "DRAFT",
      status: "APPROVED",
    },
    db,
  );

  assert.equal(result, null);
});

test("evita atualizar pauta que já possui o status solicitado", async () => {
  const db = createMockDatabase([{ rows: [] }]);

  await repository.updateIdeaStatus(
    {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      current_status: "APPROVED",
      status: "APPROVED",
    },
    db,
  );

  assert.match(db.calls[0].sql, /AND status <> \$1/);
});

test("propaga erros PostgreSQL para tratamento no service", async () => {
  const db = createMockDatabase([new Error("Falha simulada no PostgreSQL")]);

  await assert.rejects(repository.findBrandById(BRAND_ID, db), /Falha simulada no PostgreSQL/);
});
