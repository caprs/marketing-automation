const test = require("node:test");
const assert = require("node:assert/strict");

const express = require("express");

const routes = require("../api/routes/content-ideas.routes");

const TEST_API_KEY = "marketing-api-key-exclusiva-para-testes";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

const ENDPOINTS = [
  {
    method: "POST",
    path: "/api/content-ideas",
    body: {},
  },
  {
    method: "GET",
    path: "/api/content-ideas",
  },
  {
    method: "PATCH",
    path: `/api/content-ideas/${IDEA_ID}/status`,
    body: {},
  },
];

let server;
let baseUrl;

const originalApiKey = process.env.MARKETING_API_KEY;

/**
 * Inicializa um servidor HTTP exclusivo
 * para os testes das rotas.
 */
test.before(async () => {
  process.env.MARKETING_API_KEY = TEST_API_KEY;

  const app = express();

  app.use(express.json());

  app.use(routes);

  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));

    instance.once("error", reject);
  });

  const address = server.address();

  baseUrl = `http://127.0.0.1:${address.port}`;
});

/**
 * Finaliza o servidor e restaura
 * a configuração original do ambiente.
 */
test.after(async () => {
  if (originalApiKey === undefined) {
    delete process.env.MARKETING_API_KEY;
  } else {
    process.env.MARKETING_API_KEY = originalApiKey;
  }

  if (server) {
    server.closeAllConnections();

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
});

/**
 * Executa uma requisição HTTP local.
 */
async function request({ method = "GET", path, apiKey, body }) {
  const headers = {};

  if (apiKey !== undefined) {
    headers["x-internal-api-key"] = apiKey;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,

    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data = await response.json();

  return {
    status: response.status,
    data,
  };
}

/**
 * ============================================================
 * AUTENTICACAO AUSENTE
 * ============================================================
 */

for (const endpoint of ENDPOINTS) {
  test(`${endpoint.method} exige autenticação`, async () => {
    const result = await request(endpoint);

    assert.equal(result.status, 401);

    assert.equal(result.data.success, false);

    assert.equal(result.data.error, "Não autorizado.");
  });
}

/**
 * ============================================================
 * AUTENTICACAO INVALIDA
 * ============================================================
 */

for (const endpoint of ENDPOINTS) {
  test(`${endpoint.method} rejeita chave inválida`, async () => {
    const result = await request({
      ...endpoint,

      apiKey: "chave-invalida",
    });

    assert.equal(result.status, 401);

    assert.equal(result.data.success, false);
  });
}

test("rejeita chave incorreta com o mesmo tamanho", async () => {
  const invalidKey = "x".repeat(TEST_API_KEY.length);

  const result = await request({
    method: "GET",

    path: "/api/content-ideas",

    apiKey: invalidKey,
  });

  assert.equal(result.status, 401);

  assert.equal(result.data.success, false);
});

/**
 * ============================================================
 * AUTENTICACAO VALIDA
 * ============================================================
 */

for (const endpoint of ENDPOINTS) {
  test(`${endpoint.method} autenticado alcança o validator`, async () => {
    const result = await request({
      ...endpoint,

      apiKey: TEST_API_KEY,
    });

    // O payload inválido é intencional.
    // Não deve alcançar o PostgreSQL.

    assert.equal(result.status, 400);

    assert.equal(result.data.success, false);

    assert.equal(result.data.code, "VALIDATION_ERROR");
  });
}

/**
 * ============================================================
 * CONFIGURACAO INDISPONIVEL
 * ============================================================
 */

for (const endpoint of ENDPOINTS) {
  test(`${endpoint.method} retorna 503 sem chave configurada`, async () => {
    const previousKey = process.env.MARKETING_API_KEY;

    delete process.env.MARKETING_API_KEY;

    try {
      const result = await request({
        ...endpoint,

        apiKey: TEST_API_KEY,
      });

      assert.equal(result.status, 503);

      assert.equal(result.data.success, false);
    } finally {
      if (previousKey === undefined) {
        delete process.env.MARKETING_API_KEY;
      } else {
        process.env.MARKETING_API_KEY = previousKey;
      }
    }
  });
}

/**
 * ============================================================
 * VALIDACOES HTTP
 * ============================================================
 */

test("rejeita identificador inválido pela rota PATCH", async () => {
  const result = await request({
    method: "PATCH",

    path: "/api/content-ideas/invalid/status",

    apiKey: TEST_API_KEY,

    body: {
      brand_id: "10000000-0000-4000-8000-000000000001",

      status: "APPROVED",
    },
  });

  assert.equal(result.status, 400);

  assert.equal(result.data.code, "VALIDATION_ERROR");
});

test("impede definir USED diretamente pela API", async () => {
  const result = await request({
    method: "PATCH",

    path: `/api/content-ideas/${IDEA_ID}/status`,

    apiKey: TEST_API_KEY,

    body: {
      brand_id: "10000000-0000-4000-8000-000000000001",

      status: "USED",
    },
  });

  assert.equal(result.status, 400);

  assert.equal(result.data.code, "VALIDATION_ERROR");
});

test("rejeita parâmetros duplicados de paginação", async () => {
  const result = await request({
    method: "GET",

    path: "/api/content-ideas" + "?brand_id=10000000-0000-4000-8000-000000000001" + "&limit=10&limit=20",

    apiKey: TEST_API_KEY,
  });

  assert.equal(result.status, 400);

  assert.equal(result.data.code, "VALIDATION_ERROR");
});
