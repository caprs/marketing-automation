const { test, before, after, beforeEach } = require("node:test");

const assert = require("node:assert/strict");

const express = require("express");

const postsService = require("../api/services/content-posts.service");

const { ContentPostError } = postsService;

const router = require("../api/routes/content-posts.routes");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const IDEA_ID = "10000000-0000-4000-8000-000000000002";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000003";

const POST_ID = "10000000-0000-4000-8000-000000000004";

const OTHER_ID = "10000000-0000-4000-8000-000000000005";

const TEST_API_KEY = "content-posts-regression-test-key";

const originalCreatePost = postsService.createPost;

const originalApiKey = process.env.MARKETING_API_KEY;

let server;

let baseUrl;

let calls = [];

let serviceError = null;

/**
 * Inicia um servidor HTTP local em porta aleatória.
 *
 * Não utiliza a porta da API em execução.
 * Não realiza chamadas externas.
 * Não grava registros no PostgreSQL.
 */
before(async () => {
  process.env.MARKETING_API_KEY = TEST_API_KEY;

  postsService.createPost = async function (data) {
    calls.push(structuredClone(data));

    if (serviceError) {
      throw serviceError;
    }

    return {
      ...data,
      id: POST_ID,
    };
  };

  const app = express();

  app.use(express.json());

  app.use(router);

  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));

    instance.once("error", reject);
  });

  const address = server.address();

  baseUrl = `http://127.0.0.1:${address.port}`;
});

/**
 * Reinicia o estado simulado antes de cada teste.
 */
beforeEach(() => {
  calls = [];

  serviceError = null;

  process.env.MARKETING_API_KEY = TEST_API_KEY;
});

/**
 * Encerra o servidor e restaura as dependências.
 */
after(async () => {
  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  } finally {
    postsService.createPost = originalCreatePost;

    if (originalApiKey === undefined) {
      delete process.env.MARKETING_API_KEY;
    } else {
      process.env.MARKETING_API_KEY = originalApiKey;
    }
  }
});

/**
 * Payload mínimo de criação.
 */
function payload(overrides = {}) {
  return {
    brand_id: BRAND_ID,
    ...overrides,
  };
}

/**
 * Executa uma requisição HTTP real.
 */
async function request(body, apiKey) {
  const headers = {
    "content-type": "application/json",
  };

  if (apiKey !== undefined) {
    headers["x-internal-api-key"] = apiKey;
  }

  const response = await fetch(`${baseUrl}/api/content-posts`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });

  const data = await response.json();

  return {
    status: response.status,
    data,
  };
}

function expectValidationError(result) {
  assert.equal(result.status, 400);

  assert.equal(result.data.success, false);

  assert.equal(result.data.code, "VALIDATION_ERROR");

  assert.equal(calls.length, 0);
}

function expectUnauthorized(result) {
  assert.equal(result.status, 401);

  assert.equal(result.data.success, false);

  assert.equal(calls.length, 0);
}

/**
 * ============================================================
 * COMPATIBILIDADE COM O WORKFLOW LEGADO
 * ============================================================
 */

test("POST legado funciona sem autenticação", async () => {
  const result = await request(payload());

  assert.equal(result.status, 201);

  assert.equal(result.data.success, true);

  assert.equal(result.data.post.id, POST_ID);

  assert.equal(result.data.post.idea_id, null);

  assert.equal(calls.length, 1);
});

test("preserva payload utilizado pelo n8n legado", async () => {
  const input = payload({
    format: "CAROUSEL",
    objective: "educacao",
    title: "Título editorial",
    hook: "Gancho editorial",
    caption: "Legenda original",
    cta: "Conheça o AssertChat",
    status: "DRAFT",
    generation_model: "groq",
    workflow_version: "v1",
  });

  const result = await request(input);

  assert.equal(result.status, 201);

  for (const [field, value] of Object.entries(input)) {
    assert.equal(result.data.post[field], value);
  }
});

test("preserva estrutura de resposta HTTP 201", async () => {
  const result = await request(payload());

  assert.equal(result.status, 201);

  assert.deepEqual(Object.keys(result.data).sort(), ["post", "success"]);
});

test("aceita identificadores de pauta explicitamente nulos", async () => {
  const result = await request(
    payload({
      idea_id: null,
      ideia_id: null,
    }),
  );

  assert.equal(result.status, 201);

  assert.equal(calls[0].idea_id, null);
});

test("fluxo legado funciona sem chave configurada", async () => {
  delete process.env.MARKETING_API_KEY;

  const result = await request(payload());

  assert.equal(result.status, 201);
});

/**
 * ============================================================
 * AUTENTICACAO DO FLUXO EDITORIAL
 * ============================================================
 */

test("bloqueia idea_id sem autenticação", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),
  );

  expectUnauthorized(result);
});

test("bloqueia ideia_id legado sem autenticação", async () => {
  const result = await request(
    payload({
      ideia_id: IDEA_ID,
    }),
  );

  expectUnauthorized(result);
});

test("bloqueia chave incorreta", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),

    "chave-incorreta",
  );

  expectUnauthorized(result);
});

test("bloqueia chave incorreta com o mesmo comprimento", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),

    "x".repeat(TEST_API_KEY.length),
  );

  expectUnauthorized(result);
});

test("permite criação vinculada com chave correta", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),

    TEST_API_KEY,
  );

  assert.equal(result.status, 201);

  assert.equal(result.data.post.idea_id, IDEA_ID);

  assert.equal(calls.length, 1);
});

test("permite identificador legado com chave correta", async () => {
  const result = await request(
    payload({
      ideia_id: IDEA_ID,
    }),

    TEST_API_KEY,
  );

  assert.equal(result.status, 201);

  assert.equal(calls[0].idea_id, IDEA_ID);

  assert.equal(calls[0].ideia_id, undefined);
});

test("retorna HTTP 503 quando falta chave no servidor", async () => {
  delete process.env.MARKETING_API_KEY;

  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),

    TEST_API_KEY,
  );

  assert.equal(result.status, 503);

  assert.equal(calls.length, 0);
});

/**
 * ============================================================
 * PROTECAO CONTRA CONTORNO DA AUTENTICACAO
 * ============================================================
 */

test("idea_id nulo não neutraliza alias preenchido", async () => {
  const result = await request(
    payload({
      idea_id: null,
      ideia_id: IDEA_ID,
    }),
  );

  expectUnauthorized(result);
});

test("alias nulo não neutraliza idea_id preenchido", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
      ideia_id: null,
    }),
  );

  expectUnauthorized(result);
});

test("identificadores vazios exigem autenticação", async () => {
  for (const field of ["idea_id", "ideia_id"]) {
    const result = await request(
      payload({
        [field]: "",
      }),
    );

    expectUnauthorized(result);
  }
});

test("identificadores booleanos exigem autenticação", async () => {
  const result = await request(
    payload({
      idea_id: false,
    }),
  );

  expectUnauthorized(result);
});

test("identificadores numéricos exigem autenticação", async () => {
  const result = await request(
    payload({
      idea_id: 0,
    }),
  );

  expectUnauthorized(result);
});

test("identificadores estruturados exigem autenticação", async () => {
  for (const value of [[], {}]) {
    const result = await request(
      payload({
        idea_id: value,
      }),
    );

    expectUnauthorized(result);
  }
});

/**
 * ============================================================
 * VALIDACAO HTTP
 * ============================================================
 */

test("rejeita ausência de brand_id", async () => {
  const result = await request({});

  expectValidationError(result);
});

test("rejeita UUID de marca inválido", async () => {
  const result = await request({
    brand_id: "marca-invalida",
  });

  expectValidationError(result);
});

test("rejeita UUID de pauta inválido após autenticação", async () => {
  const result = await request(
    payload({
      idea_id: "pauta-invalida",
    }),

    TEST_API_KEY,
  );

  expectValidationError(result);
});

test("rejeita identificadores divergentes após autenticação", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
      ideia_id: OTHER_ID,
    }),

    TEST_API_KEY,
  );

  expectValidationError(result);
});

test("rejeita divergência entre identificador nulo e preenchido", async () => {
  const result = await request(
    payload({
      idea_id: null,
      ideia_id: IDEA_ID,
    }),

    TEST_API_KEY,
  );

  expectValidationError(result);
});

test("aceita identificadores equivalentes nos dois campos", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
      ideia_id: IDEA_ID,
    }),

    TEST_API_KEY,
  );

  assert.equal(result.status, 201);

  assert.equal(calls[0].idea_id, IDEA_ID);
});

test("rejeita publicação vinculada com status PUBLISHED", async () => {
  const result = await request(
    payload({
      idea_id: IDEA_ID,
      status: "PUBLISHED",
    }),

    TEST_API_KEY,
  );

  expectValidationError(result);
});

test("rejeita formato não permitido", async () => {
  const result = await request(
    payload({
      format: "INVALID",
    }),
  );

  expectValidationError(result);
});

test("rejeita título superior ao limite PostgreSQL", async () => {
  const result = await request(
    payload({
      title: "a".repeat(256),
    }),
  );

  expectValidationError(result);
});

test("rejeita texto contendo caractere nulo", async () => {
  const result = await request(
    payload({
      caption: "texto\u0000invalido",
    }),
  );

  expectValidationError(result);
});

/**
 * ============================================================
 * NORMALIZACAO DOS DADOS
 * ============================================================
 */

test("aplica valores padrão antes do Service", async () => {
  const result = await request(payload());

  assert.equal(result.status, 201);

  assert.equal(calls[0].format, "CAROUSEL");

  assert.equal(calls[0].status, "DRAFT");
});

test("encaminha os metadados editoriais corretamente", async () => {
  const metadata = {
    idea_id: IDEA_ID,
    brand_kit_id: BRAND_KIT_ID,
    content_angle: "Organização do atendimento",
    hook_type: "pergunta",
    content_structure: "problema_solucao",
    target_audience: "Gestores",
    key_message: "Melhorar a experiência do cliente",
    visual_style: "editorial_moderno",
    generation_model: "groq",
    prompt_version: "v2",
    workflow_version: "v2",
  };

  const result = await request(
    payload(metadata),

    TEST_API_KEY,
  );

  assert.equal(result.status, 201);

  for (const [field, value] of Object.entries(metadata)) {
    assert.equal(calls[0][field], value);
  }
});

test("preserva formatação e quebras de linha da legenda", async () => {
  const caption = "Primeiro parágrafo.\n\nSegundo parágrafo.\n\n#atendimento";

  const result = await request(payload({ caption }));

  assert.equal(result.status, 201);

  assert.equal(calls[0].caption, caption);
});

test("não encaminha campos não autorizados", async () => {
  const result = await request(
    payload({
      id: OTHER_ID,
      published_at: "2026-12-11",
      editorial_score: 100,
      campo_desconhecido: "teste",
    }),
  );

  assert.equal(result.status, 201);

  for (const field of ["id", "published_at", "editorial_score", "campo_desconhecido"]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(calls[0], field),

      false,
    );
  }
});

/**
 * ============================================================
 * CONTRATOS DE ERROS DE NEGOCIO
 * ============================================================
 */

const businessErrors = [
  [404, "BRAND_NOT_FOUND"],
  [409, "BRAND_INACTIVE"],
  [404, "IDEA_NOT_FOUND"],
  [409, "IDEA_NOT_APPROVED"],
  [409, "IDEA_ALREADY_USED"],
  [409, "IDEA_ALREADY_LINKED"],
  [409, "IDEA_BRAND_KIT_MISMATCH"],
  [409, "IDEA_OBJECTIVE_MISMATCH"],
  [409, "IDEA_CONSUMPTION_CONFLICT"],
];

for (const [status, code] of businessErrors) {
  test(`preserva resposta HTTP para ${code}`, async () => {
    const message = "Erro de negócio simulado.";

    serviceError = new ContentPostError(status, code, message);

    const result = await request(
      payload({
        idea_id: IDEA_ID,
      }),

      TEST_API_KEY,
    );

    assert.equal(result.status, status);

    assert.deepEqual(result.data, {
      success: false,
      code,
      error: message,
    });

    assert.equal(calls.length, 1);
  });
}

/**
 * ============================================================
 * PROTECAO DE INFORMACOES INTERNAS
 * ============================================================
 */

test("não expõe detalhes internos em erros HTTP 500", async () => {
  serviceError = new Error("Informação interna simulada do PostgreSQL");

  const result = await request(payload());

  assert.equal(result.status, 500);

  assert.deepEqual(result.data, {
    success: false,
    code: "INTERNAL_ERROR",
    error: "Erro interno ao criar publicação.",
  });

  assert.equal(
    JSON.stringify(result.data).includes("PostgreSQL"),

    false,
  );
});

test("requisições bloqueadas não alcançam o Service", async () => {
  serviceError = new Error("O Service não deveria ser chamado");

  const result = await request(
    payload({
      idea_id: IDEA_ID,
    }),
  );

  expectUnauthorized(result);
});
