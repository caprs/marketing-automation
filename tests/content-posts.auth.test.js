const test = require("node:test");

const assert = require("node:assert/strict");

const {
  requiresEditorialAuthentication,

  authenticateContentPostCreation,
} = require("../api/middlewares/content-posts-auth");

const IDEA_ID = "10000000-0000-4000-8000-000000000001";

const TEST_API_KEY = "marketing-test-key";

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
 * Configura temporariamente uma credencial
 * exclusiva dos testes.
 */
async function withApiKey(apiKey, callback) {
  const previous = process.env.MARKETING_API_KEY;

  if (apiKey === undefined) {
    delete process.env.MARKETING_API_KEY;
  } else {
    process.env.MARKETING_API_KEY = apiKey;
  }

  try {
    return await callback();
  } finally {
    if (previous === undefined) {
      delete process.env.MARKETING_API_KEY;
    } else {
      process.env.MARKETING_API_KEY = previous;
    }
  }
}

async function execute(body, key) {
  const headers = {};

  if (key !== undefined) {
    headers["x-internal-api-key"] = key;
  }

  const req = {
    body,

    headers,

    get(name) {
      return headers[name.toLowerCase()];
    },

    header(name) {
      return this.get(name);
    },
  };

  const res = createResponse();

  let nextCalls = 0;

  await authenticateContentPostCreation(req, res, () => {
    nextCalls++;
  });

  return {
    res,
    nextCalls,
  };
}

/**
 * ============================================================
 * IDENTIFICACAO DO FLUXO
 * ============================================================
 */

test("não exige autenticação sem identificador de pauta", () => {
  assert.equal(requiresEditorialAuthentication({}), false);
});

test("não exige autenticação com identificadores nulos", () => {
  assert.equal(
    requiresEditorialAuthentication({
      idea_id: null,
      ideia_id: null,
    }),
    false,
  );
});

test("exige autenticação com idea_id", () => {
  assert.equal(
    requiresEditorialAuthentication({
      idea_id: IDEA_ID,
    }),
    true,
  );
});

test("exige autenticação com ideia_id legado", () => {
  assert.equal(
    requiresEditorialAuthentication({
      ideia_id: IDEA_ID,
    }),
    true,
  );
});

test("exige autenticação quando ambos os identificadores existem", () => {
  assert.equal(
    requiresEditorialAuthentication({
      idea_id: IDEA_ID,
      ideia_id: IDEA_ID,
    }),
    true,
  );
});

test("identificadores inválidos também exigem autenticação", () => {
  for (const value of ["", 0, false, [], {}]) {
    assert.equal(
      requiresEditorialAuthentication({
        idea_id: value,
      }),
      true,
    );

    assert.equal(
      requiresEditorialAuthentication({
        ideia_id: value,
      }),
      true,
    );
  }
});

test("um identificador nulo não neutraliza o outro", () => {
  assert.equal(
    requiresEditorialAuthentication({
      idea_id: null,
      ideia_id: IDEA_ID,
    }),
    true,
  );

  assert.equal(
    requiresEditorialAuthentication({
      idea_id: IDEA_ID,
      ideia_id: null,
    }),
    true,
  );
});

test("encaminha corpos inválidos sem lançar erro", () => {
  for (const body of [null, undefined, [], "texto", 123, false]) {
    assert.equal(requiresEditorialAuthentication(body), false);
  }
});

/**
 * ============================================================
 * COMPATIBILIDADE LEGADA
 * ============================================================
 */

test("permite fluxo legado sem chave", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute({});

      assert.equal(result.nextCalls, 1);
    },
  );
});

test("preserva fluxo legado sem chave configurada no servidor", async () => {
  await withApiKey(
    undefined,

    async () => {
      const result = await execute({
        idea_id: null,
      });

      assert.equal(result.nextCalls, 1);
    },
  );
});

/**
 * ============================================================
 * AUTENTICACAO OBRIGATORIA
 * ============================================================
 */

test("bloqueia vínculo oficial sem chave", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute({
        idea_id: IDEA_ID,
      });

      assert.equal(result.res.statusCode, 401);

      assert.equal(result.nextCalls, 0);
    },
  );
});

test("bloqueia vínculo legado sem chave", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute({
        ideia_id: IDEA_ID,
      });

      assert.equal(result.res.statusCode, 401);

      assert.equal(result.nextCalls, 0);
    },
  );
});

test("bloqueia chave inválida", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute(
        {
          idea_id: IDEA_ID,
        },

        "chave-incorreta",
      );

      assert.equal(result.res.statusCode, 401);

      assert.equal(result.nextCalls, 0);
    },
  );
});

test("permite vínculo oficial com chave correta", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute(
        {
          idea_id: IDEA_ID,
        },

        TEST_API_KEY,
      );

      assert.equal(result.nextCalls, 1);
    },
  );
});

test("permite vínculo legado com chave correta", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute(
        {
          ideia_id: IDEA_ID,
        },

        TEST_API_KEY,
      );

      assert.equal(result.nextCalls, 1);
    },
  );
});

test("retorna HTTP 503 sem configuração de chave", async () => {
  await withApiKey(
    undefined,

    async () => {
      const result = await execute({
        idea_id: IDEA_ID,
      });

      assert.equal(result.res.statusCode, 503);

      assert.equal(result.nextCalls, 0);
    },
  );
});

test("não permite neutralizar autenticação utilizando alias nulo", async () => {
  await withApiKey(
    TEST_API_KEY,

    async () => {
      const result = await execute({
        idea_id: null,
        ideia_id: IDEA_ID,
      });

      assert.equal(result.res.statusCode, 401);

      assert.equal(result.nextCalls, 0);
    },
  );
});
