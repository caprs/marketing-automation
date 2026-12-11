const test = require("node:test");

const assert = require("node:assert/strict");

const { createContentPostsController } = require("../api/controllers/content-posts.controller");

const { ContentPostError } = require("../api/services/content-posts.service");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const IDEA_ID = "10000000-0000-4000-8000-000000000002";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000003";

const POST_ID = "10000000-0000-4000-8000-000000000004";

const OTHER_ID = "10000000-0000-4000-8000-000000000005";

function payload(overrides = {}) {
  return {
    brand_id: BRAND_ID,

    ...overrides,
  };
}

/**
 * Simula a resposta Express.
 */
function createResponse() {
  return {
    statusCode: 200,

    body: null,

    status(code) {
      this.statusCode = code;

      return this;
    },

    json(body) {
      this.body = body;

      return this;
    },
  };
}

/**
 * Cria um Controller com Service simulado.
 */
function createFixture(options = {}) {
  const calls = [];

  const service = {
    async createPost(data) {
      calls.push(data);

      if (options.error) {
        throw options.error;
      }

      return {
        ...data,
        id: POST_ID,
      };
    },
  };

  const controller = createContentPostsController({
    service,
  });

  return {
    controller,

    calls,
  };
}

async function execute(fixture, body) {
  const res = createResponse();

  await fixture.controller.createPost({ body }, res);

  return res;
}

/**
 * ============================================================
 * CRIACAO DE PUBLICACOES
 * ============================================================
 */

test("retorna HTTP 201 para publicação legada válida", async () => {
  const fixture = createFixture();

  const res = await execute(fixture, payload());

  assert.equal(res.statusCode, 201);

  assert.equal(res.body.success, true);

  assert.equal(res.body.post.id, POST_ID);

  assert.equal(res.body.post.idea_id, null);
});

test("preserva a estrutura de resposta anterior", async () => {
  const fixture = createFixture();

  const res = await execute(fixture, payload());

  assert.deepEqual(Object.keys(res.body).sort(), ["post", "success"]);
});

test("retorna HTTP 201 para publicação vinculada", async () => {
  const fixture = createFixture();

  const res = await execute(
    fixture,
    payload({
      idea_id: IDEA_ID,
    }),
  );

  assert.equal(res.statusCode, 201);

  assert.equal(res.body.post.idea_id, IDEA_ID);
});

test("normaliza o identificador legado antes do Service", async () => {
  const fixture = createFixture();

  const res = await execute(
    fixture,
    payload({
      ideia_id: IDEA_ID,
    }),
  );

  assert.equal(res.statusCode, 201);

  assert.equal(fixture.calls[0].idea_id, IDEA_ID);

  assert.equal(fixture.calls[0].ideia_id, undefined);
});

test("encaminha os novos metadados ao Service", async () => {
  const fixture = createFixture();

  await execute(
    fixture,
    payload({
      idea_id: IDEA_ID,
      brand_kit_id: BRAND_KIT_ID,
      visual_style: "editorial_moderno",
      content_angle: "Atendimento organizado",
      prompt_version: "v2",
      workflow_version: "v2",
    }),
  );

  const data = fixture.calls[0];

  assert.equal(data.brand_kit_id, BRAND_KIT_ID);

  assert.equal(data.visual_style, "editorial_moderno");

  assert.equal(data.content_angle, "Atendimento organizado");

  assert.equal(data.prompt_version, "v2");

  assert.equal(data.workflow_version, "v2");
});

test("preserva espaços e quebras de linha da legenda", async () => {
  const fixture = createFixture();

  const caption = "Primeiro parágrafo.\n\nSegundo parágrafo.";

  await execute(fixture, payload({ caption }));

  assert.equal(fixture.calls[0].caption, caption);
});

test("encaminha somente campos conhecidos", async () => {
  const fixture = createFixture();

  await execute(
    fixture,
    payload({
      id: OTHER_ID,
      published_at: "2026-12-11",
      campo_desconhecido: "teste",
    }),
  );

  const data = fixture.calls[0];

  assert.equal(data.id, undefined);

  assert.equal(data.published_at, undefined);

  assert.equal(data.campo_desconhecido, undefined);
});

/**
 * ============================================================
 * VALIDACAO DE REQUISICOES
 * ============================================================
 */

test("retorna HTTP 400 sem brand_id", async () => {
  const fixture = createFixture();

  const res = await execute(fixture, {});

  assert.equal(res.statusCode, 400);

  assert.equal(res.body.code, "VALIDATION_ERROR");

  assert.equal(res.body.success, false);
});

test("rejeita identificadores divergentes", async () => {
  const fixture = createFixture();

  const res = await execute(
    fixture,
    payload({
      idea_id: IDEA_ID,
      ideia_id: OTHER_ID,
    }),
  );

  assert.equal(res.statusCode, 400);

  assert.match(res.body.error, /valores diferentes/);

  assert.equal(fixture.calls.length, 0);
});

test("rejeita publicação vinculada com status inválido", async () => {
  const fixture = createFixture();

  const res = await execute(
    fixture,
    payload({
      idea_id: IDEA_ID,
      status: "PUBLISHED",
    }),
  );

  assert.equal(res.statusCode, 400);

  assert.equal(fixture.calls.length, 0);
});

test("não chama Service quando payload é inválido", async () => {
  const fixture = createFixture();

  for (const body of [null, undefined, [], "texto", { brand_id: "invalido" }]) {
    const res = await execute(fixture, body);

    assert.equal(res.statusCode, 400);
  }

  assert.equal(fixture.calls.length, 0);
});

test("aplica os valores padrão antes do Service", async () => {
  const fixture = createFixture();

  await execute(fixture, payload());

  assert.equal(fixture.calls[0].format, "CAROUSEL");

  assert.equal(fixture.calls[0].status, "DRAFT");
});

/**
 * ============================================================
 * ERROS DE NEGOCIO
 * ============================================================
 */

const businessErrors = [
  [404, "BRAND_NOT_FOUND", "Marca não encontrada."],

  [409, "BRAND_INACTIVE", "A marca está inativa."],

  [404, "IDEA_NOT_FOUND", "Pauta editorial não encontrada."],

  [409, "IDEA_NOT_APPROVED", "Somente pautas aprovadas podem gerar publicações."],

  [409, "IDEA_ALREADY_USED", "A pauta já foi consumida."],

  [409, "IDEA_ALREADY_LINKED", "A pauta já está vinculada a uma publicação."],

  [409, "IDEA_BRAND_KIT_MISMATCH", "O Brand Kit informado diverge do Brand Kit da pauta."],

  [409, "IDEA_OBJECTIVE_MISMATCH", "O objetivo informado diverge do objetivo da pauta."],

  [409, "IDEA_CONSUMPTION_CONFLICT", "Não foi possível consumir a pauta editorial."],

  [500, "POST_CREATION_FAILED", "Não foi possível confirmar a criação da publicação."],
];

for (const [status, code, message] of businessErrors) {
  test(`preserva erro de negócio ${code}`, async () => {
    const fixture = createFixture({
      error: new ContentPostError(status, code, message),
    });

    const res = await execute(
      fixture,
      payload({
        idea_id: IDEA_ID,
      }),
    );

    assert.equal(res.statusCode, status);

    assert.deepEqual(res.body, {
      success: false,
      code,
      error: message,
    });
  });
}

/**
 * ============================================================
 * ERROS INESPERADOS
 * ============================================================
 */

test("não expõe detalhes internos de erros inesperados", async () => {
  const fixture = createFixture({
    error: new Error("Detalhes internos do PostgreSQL"),
  });

  const res = await execute(fixture, payload());

  assert.equal(res.statusCode, 500);

  assert.deepEqual(res.body, {
    success: false,
    code: "INTERNAL_ERROR",
    error: "Erro interno ao criar publicação.",
  });

  assert.equal(JSON.stringify(res.body).includes("PostgreSQL"), false);
});

test("não confia em statusCode de erros desconhecidos", async () => {
  const error = Object.assign(new Error("Erro desconhecido"), {
    statusCode: 409,
    code: "UNKNOWN",
  });

  const fixture = createFixture({ error });

  const res = await execute(fixture, payload());

  assert.equal(res.statusCode, 500);

  assert.equal(res.body.code, "INTERNAL_ERROR");
});
