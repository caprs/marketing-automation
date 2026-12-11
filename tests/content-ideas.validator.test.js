const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateIdeaCreation,
  validateIdeaList,
  validateIdeaStatusUpdate,
} = require("../api/validators/content-ideas.validator");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000002";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

function validPayload(overrides = {}) {
  return {
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,

    title: "Organize seu atendimento",
    topic: "Organização de conversas",
    editorial_pillar: "Atendimento",

    objective: "educacao",
    editorial_category: "educacao",

    brand_exposure: "contextual",
    source: "ai_generated",

    ...overrides,
  };
}

/**
 * ============================================================
 * CRIACAO DE PAUTAS
 * ============================================================
 */

test("aceita uma pauta editorial válida", () => {
  const result = validateIdeaCreation(validPayload());

  assert.equal(result.error, null);
  assert.equal(result.data.status, "DRAFT");
  assert.equal(result.data.priority, 0);
  assert.equal(result.data.brand_id, BRAND_ID);
  assert.equal(result.data.brand_kit_id, BRAND_KIT_ID);
});

test("rejeita corpo que não seja objeto", () => {
  for (const body of [null, [], "", 123]) {
    const result = validateIdeaCreation(body);

    assert.ok(result.error);
  }
});

test("rejeita campos obrigatórios ausentes", () => {
  const required = [
    "brand_id",
    "brand_kit_id",
    "title",
    "topic",
    "editorial_pillar",
    "objective",
    "editorial_category",
    "brand_exposure",
    "source",
  ];

  for (const field of required) {
    const payload = validPayload();

    delete payload[field];

    const result = validateIdeaCreation(payload);

    assert.ok(result.error, field);
  }
});

test("rejeita brand_id inválido", () => {
  const result = validateIdeaCreation(
    validPayload({
      brand_id: "invalid",
    }),
  );

  assert.ok(result.error);
});

test("rejeita brand_kit_id inválido", () => {
  const result = validateIdeaCreation(
    validPayload({
      brand_kit_id: "invalid",
    }),
  );

  assert.ok(result.error);
});

test("rejeita textos vazios", () => {
  const result = validateIdeaCreation(
    validPayload({
      title: "   ",
    }),
  );

  assert.ok(result.error);
});

test("normaliza espaços dos campos textuais", () => {
  const result = validateIdeaCreation(
    validPayload({
      title: "  Atendimento organizado  ",
    }),
  );

  assert.equal(result.error, null);

  assert.equal(result.data.title, "Atendimento organizado");
});

test("respeita os limites das colunas", () => {
  const limits = {
    title: 255,
    topic: 150,
    editorial_pillar: 100,
    objective: 100,
    editorial_category: 50,
    source: 50,
  };

  for (const [field, limit] of Object.entries(limits)) {
    const result = validateIdeaCreation(
      validPayload({
        [field]: "a".repeat(limit + 1),
      }),
    );

    assert.ok(result.error, field);
  }
});

test("rejeita caracteres nulos em textos", () => {
  const result = validateIdeaCreation(
    validPayload({
      title: "Teste\u0000inválido",
    }),
  );

  assert.ok(result.error);
});

test("não fixa categorias editoriais no validator", () => {
  const result = validateIdeaCreation(
    validPayload({
      editorial_category: "categoria_futura",
    }),
  );

  assert.equal(result.error, null);
});

test("aceita as três exposições comerciais", () => {
  for (const exposure of ["direct", "contextual", "institutional"]) {
    const result = validateIdeaCreation(
      validPayload({
        brand_exposure: exposure,
      }),
    );

    assert.equal(result.error, null);
  }
});

test("rejeita exposição comercial inválida", () => {
  const result = validateIdeaCreation(
    validPayload({
      brand_exposure: "invalid",
    }),
  );

  assert.ok(result.error);
});

test("rejeita pontuações inválidas", () => {
  for (const score of [-1, 101, "90", Infinity, NaN]) {
    const result = validateIdeaCreation(
      validPayload({
        editorial_score: score,
        selection_context: {},
      }),
    );

    assert.ok(result.error);
  }
});

test("aceita pontuações nos limites permitidos", () => {
  for (const score of [0, 87.5, 100]) {
    const result = validateIdeaCreation(
      validPayload({
        editorial_score: score,
        selection_context: {},
      }),
    );

    assert.equal(result.error, null);
  }
});

test("exige selection_context quando há pontuação", () => {
  const result = validateIdeaCreation(
    validPayload({
      editorial_score: 90,
    }),
  );

  assert.ok(result.error);
});

test("rejeita research_context inválido", () => {
  const result = validateIdeaCreation(
    validPayload({
      research_context: [],
    }),
  );

  assert.ok(result.error);
});

test("rejeita selection_context inválido", () => {
  const result = validateIdeaCreation(
    validPayload({
      selection_context: "invalid",
    }),
  );

  assert.ok(result.error);
});

test("rejeita prioridade incompatível com PostgreSQL", () => {
  for (const priority of [1.5, "10", 2147483648, -2147483649]) {
    const result = validateIdeaCreation(
      validPayload({
        priority,
      }),
    );

    assert.ok(result.error);
  }
});

test("aceita data ISO 8601 com fuso horário", () => {
  const result = validateIdeaCreation(
    validPayload({
      scheduled_for: "2027-01-15T09:00:00-03:00",
    }),
  );

  assert.equal(result.error, null);
});

test("rejeita datas inválidas ou sem fuso", () => {
  for (const scheduled_for of [
    "invalid",
    "2027-01-15",
    "2027-01-15T09:00:00",
    "2027-02-30T09:00:00Z",
    "2027-02-29T09:00:00Z",
  ]) {
    const result = validateIdeaCreation(
      validPayload({
        scheduled_for,
      }),
    );

    assert.ok(result.error);
  }
});

test("impede criação com status diferente de DRAFT", () => {
  for (const status of ["APPROVED", "USED", "REJECTED"]) {
    const result = validateIdeaCreation(validPayload({ status }));

    assert.ok(result.error);
  }
});

test("não encaminha campos adicionais ao service", () => {
  const result = validateIdeaCreation(
    validPayload({
      created_at: "invalid",
      updated_at: "invalid",
      unexpected_field: true,
    }),
  );

  assert.equal(result.error, null);

  assert.equal(result.data.created_at, undefined);

  assert.equal(result.data.updated_at, undefined);

  assert.equal(result.data.unexpected_field, undefined);
});

/**
 * ============================================================
 * CONSULTA DE PAUTAS
 * ============================================================
 */

test("utiliza paginação padrão", () => {
  const result = validateIdeaList({
    brand_id: BRAND_ID,
  });

  assert.equal(result.error, null);
  assert.equal(result.data.limit, 20);
  assert.equal(result.data.offset, 0);
  assert.equal(result.data.days, null);
});

test("aceita filtros editoriais válidos", () => {
  const result = validateIdeaList({
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
    status: "APPROVED",
    editorial_category: "produto",
    editorial_pillar: "Atendimento",
    brand_exposure: "direct",
    days: "60",
    limit: "40",
    offset: "20",
  });

  assert.equal(result.error, null);
  assert.equal(result.data.days, 60);
  assert.equal(result.data.limit, 40);
  assert.equal(result.data.offset, 20);
});

test("exige uma marca na consulta", () => {
  const result = validateIdeaList({});

  assert.ok(result.error);
});

test("rejeita filtros de status inválidos", () => {
  const result = validateIdeaList({
    brand_id: BRAND_ID,
    status: "INVALID",
  });

  assert.ok(result.error);
});

test("rejeita parâmetros de paginação inválidos", () => {
  const invalidQueries = [
    { limit: "0" },
    { limit: "101" },
    { limit: "1.5" },
    { limit: ["10", "20"] },
    { offset: "-1" },
    { days: "0" },
    { days: "366" },
  ];

  for (const query of invalidQueries) {
    const result = validateIdeaList({
      brand_id: BRAND_ID,
      ...query,
    });

    assert.ok(result.error);
  }
});

/**
 * ============================================================
 * ATUALIZACAO DE STATUS
 * ============================================================
 */

test("aceita solicitação de aprovação", () => {
  const result = validateIdeaStatusUpdate(IDEA_ID, {
    brand_id: BRAND_ID,
    status: "APPROVED",
  });

  assert.equal(result.error, null);
  assert.equal(result.data.status, "APPROVED");
});

test("aceita solicitação de rejeição", () => {
  const result = validateIdeaStatusUpdate(IDEA_ID, {
    brand_id: BRAND_ID,
    status: "REJECTED",
  });

  assert.equal(result.error, null);
});

test("rejeita atualização direta para USED", () => {
  const result = validateIdeaStatusUpdate(IDEA_ID, {
    brand_id: BRAND_ID,
    status: "USED",
  });

  assert.ok(result.error);
});

test("rejeita atualização com ID inválido", () => {
  const result = validateIdeaStatusUpdate("invalid", {
    brand_id: BRAND_ID,
    status: "APPROVED",
  });

  assert.ok(result.error);
});

test("rejeita atualização sem marca", () => {
  const result = validateIdeaStatusUpdate(IDEA_ID, {
    status: "APPROVED",
  });

  assert.ok(result.error);
});
