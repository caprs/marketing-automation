const test = require("node:test");
const assert = require("node:assert/strict");

const { createContentIdeasController } = require("../api/controllers/content-ideas.controller");

const { ContentIdeaError } = require("../api/services/content-ideas.service");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000002";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

/**
 * Payload válido para criação de pauta.
 */
function validPayload(overrides = {}) {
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

    ...overrides,
  };
}

/**
 * Simula o objeto de resposta do Express.
 */
function createResponse() {
  return {
    statusCode: 200,
    body: null,

    status(code) {
      this.statusCode = code;

      return this;
    },

    json(payload) {
      this.body = payload;

      return this;
    },
  };
}

/**
 * Cria um ambiente isolado de testes.
 */
function createHarness(overrides = {}) {
  const calls = [];

  const ideasService = {
    async createIdea(data) {
      calls.push({
        operation: "createIdea",
        data,
      });

      return {
        id: IDEA_ID,
        ...data,
      };
    },

    async listIdeas(data) {
      calls.push({
        operation: "listIdeas",
        data,
      });

      return {
        brand_id: data.brand_id,
        total: 1,
        limit: data.limit,
        offset: data.offset,

        ideas: [
          {
            id: IDEA_ID,
            brand_id: data.brand_id,
            status: "DRAFT",
          },
        ],
      };
    },

    async updateIdeaStatus(data) {
      calls.push({
        operation: "updateIdeaStatus",
        data,
      });

      return {
        changed: true,

        idea: {
          id: data.id,
          brand_id: data.brand_id,
          status: data.status,
        },
      };
    },

    ...overrides,
  };

  const controller = createContentIdeasController({
    ideasService,
  });

  return {
    controller,
    calls,
  };
}

/**
 * ============================================================
 * CRIACAO DE PAUTAS
 * ============================================================
 */

test("retorna HTTP 201 ao criar uma pauta válida", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload(),
    },
    res,
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.idea.id, IDEA_ID);
  assert.equal(res.body.idea.status, "DRAFT");
});

test("retorna HTTP 400 para pauta inválida", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: {},
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);

  assert.equal(res.body.code, "VALIDATION_ERROR");
});

test("não chama o service quando a criação é inválida", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload({
        status: "USED",
      }),
    },
    res,
  );

  assert.equal(res.statusCode, 400);

  assert.equal(h.calls.length, 0);
});

test("encaminha somente dados normalizados ao service", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload({
        title: "  Atendimento organizado  ",
        unexpected_field: true,
      }),
    },
    res,
  );

  assert.equal(res.statusCode, 201);

  assert.equal(h.calls[0].data.title, "Atendimento organizado");

  assert.equal(h.calls[0].data.unexpected_field, undefined);
});

test("retorna HTTP 400 para erro de política editorial", async () => {
  const h = createHarness({
    async createIdea() {
      throw new ContentIdeaError(400, "INVALID_EDITORIAL_CATEGORY", "Categoria editorial inválida.");
    },
  });

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload(),
    },
    res,
  );

  assert.equal(res.statusCode, 400);

  assert.deepEqual(res.body, {
    success: false,
    code: "INVALID_EDITORIAL_CATEGORY",
    error: "Categoria editorial inválida.",
  });
});

test("retorna HTTP 404 para marca inexistente", async () => {
  const h = createHarness({
    async createIdea() {
      throw new ContentIdeaError(404, "BRAND_NOT_FOUND", "Marca não encontrada.");
    },
  });

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload(),
    },
    res,
  );

  assert.equal(res.statusCode, 404);

  assert.equal(res.body.code, "BRAND_NOT_FOUND");
});

test("retorna HTTP 409 para Brand Kit inativo", async () => {
  const h = createHarness({
    async createIdea() {
      throw new ContentIdeaError(409, "BRAND_KIT_INACTIVE", "O Brand Kit não está mais ativo.");
    },
  });

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload(),
    },
    res,
  );

  assert.equal(res.statusCode, 409);

  assert.equal(res.body.code, "BRAND_KIT_INACTIVE");
});

test("não expõe detalhes internos de erros inesperados", async () => {
  const h = createHarness({
    async createIdea() {
      throw new Error("Detalhes internos simulados do PostgreSQL");
    },
  });

  const res = createResponse();

  await h.controller.createIdea(
    {
      body: validPayload(),
    },
    res,
  );

  assert.equal(res.statusCode, 500);

  assert.deepEqual(res.body, {
    success: false,
    code: "INTERNAL_ERROR",
    error: "Erro interno ao processar a pauta editorial.",
  });

  assert.equal(JSON.stringify(res.body).includes("PostgreSQL"), false);
});

/**
 * ============================================================
 * CONSULTA DE PAUTAS
 * ============================================================
 */

test("retorna HTTP 200 e paginação padrão", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.brand_id, BRAND_ID);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.limit, 20);
  assert.equal(res.body.offset, 0);
  assert.equal(res.body.ideas.length, 1);
});

test("normaliza filtros e parâmetros de paginação", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
        brand_kit_id: BRAND_KIT_ID,
        status: "APPROVED",
        days: "60",
        limit: "40",
        offset: "20",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);

  const filters = h.calls[0].data;

  assert.equal(filters.days, 60);
  assert.equal(filters.limit, 40);
  assert.equal(filters.offset, 20);

  assert.equal(filters.brand_kit_id, BRAND_KIT_ID);

  assert.equal(filters.status, "APPROVED");
});

test("aceita objeto query com protótipo nulo", async () => {
  const h = createHarness();

  const res = createResponse();

  const query = Object.assign(Object.create(null), {
    brand_id: BRAND_ID,
    limit: "10",
  });

  await h.controller.listIdeas({ query }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.limit, 10);
});

test("retorna HTTP 400 quando brand_id está ausente", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {},
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(h.calls.length, 0);
});

test("rejeita paginação inválida sem chamar o service", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
        limit: "101",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(h.calls.length, 0);
});

test("retorna lista vazia preservando o total", async () => {
  const h = createHarness({
    async listIdeas(filters) {
      return {
        brand_id: filters.brand_id,
        total: 15,
        limit: filters.limit,
        offset: filters.offset,
        ideas: [],
      };
    },
  });

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
        offset: "100",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.total, 15);

  assert.deepEqual(res.body.ideas, []);
});

test("retorna HTTP 404 quando a marca consultada não existe", async () => {
  const h = createHarness({
    async listIdeas() {
      throw new ContentIdeaError(404, "BRAND_NOT_FOUND", "Marca não encontrada.");
    },
  });

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
      },
    },
    res,
  );

  assert.equal(res.statusCode, 404);

  assert.equal(res.body.code, "BRAND_NOT_FOUND");
});

test("retorna HTTP 500 para falha inesperada na consulta", async () => {
  const h = createHarness({
    async listIdeas() {
      throw new Error("Falha simulada de consulta");
    },
  });

  const res = createResponse();

  await h.controller.listIdeas(
    {
      query: {
        brand_id: BRAND_ID,
      },
    },
    res,
  );

  assert.equal(res.statusCode, 500);

  assert.equal(res.body.code, "INTERNAL_ERROR");
});

/**
 * ============================================================
 * ATUALIZACAO DE STATUS
 * ============================================================
 */

test("retorna HTTP 200 ao aprovar uma pauta", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.changed, true);

  assert.equal(res.body.idea.status, "APPROVED");
});

test("retorna HTTP 200 para atualização idempotente", async () => {
  const h = createHarness({
    async updateIdeaStatus(data) {
      return {
        changed: false,

        idea: {
          id: data.id,
          brand_id: data.brand_id,
          status: data.status,
          updated_at: "2026-12-10T10:00:00Z",
        },
      };
    },
  });

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.changed, false);

  assert.equal(res.body.idea.updated_at, "2026-12-10T10:00:00Z");
});

test("retorna HTTP 400 para identificador inválido", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: "invalid",
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(h.calls.length, 0);
});

test("impede atualização direta para USED", async () => {
  const h = createHarness();

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "USED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(h.calls.length, 0);
});

test("retorna HTTP 404 para pauta inexistente", async () => {
  const h = createHarness({
    async updateIdeaStatus() {
      throw new ContentIdeaError(404, "IDEA_NOT_FOUND", "Pauta editorial não encontrada.");
    },
  });

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 404);

  assert.equal(res.body.code, "IDEA_NOT_FOUND");
});

test("retorna HTTP 409 para transição inválida", async () => {
  const h = createHarness({
    async updateIdeaStatus() {
      throw new ContentIdeaError(409, "INVALID_STATUS_TRANSITION", "Transição de status inválida.");
    },
  });

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 409);

  assert.equal(res.body.code, "INVALID_STATUS_TRANSITION");
});

test("retorna HTTP 500 para falha inesperada na atualização", async () => {
  const h = createHarness({
    async updateIdeaStatus() {
      throw new Error("Falha simulada de atualização");
    },
  });

  const res = createResponse();

  await h.controller.updateIdeaStatus(
    {
      params: {
        id: IDEA_ID,
      },

      body: {
        brand_id: BRAND_ID,
        status: "APPROVED",
      },
    },
    res,
  );

  assert.equal(res.statusCode, 500);

  assert.equal(res.body.code, "INTERNAL_ERROR");
});
