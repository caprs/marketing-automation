const test = require("node:test");
const assert = require("node:assert/strict");

const { ContentPostError, createContentPostsService } = require("../api/services/content-posts.service");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const IDEA_ID = "10000000-0000-4000-8000-000000000002";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000003";

const POST_ID = "10000000-0000-4000-8000-000000000004";

const OTHER_ID = "10000000-0000-4000-8000-000000000005";

/**
 * Payload normalizado do fluxo legado.
 */
function legacyPayload(overrides = {}) {
  return {
    brand_id: BRAND_ID,
    idea_id: null,
    brand_kit_id: null,
    format: "CAROUSEL",
    objective: "educacao",
    title: "Publicação de teste",
    hook: "Gancho editorial",
    caption: "Legenda editorial",
    cta: "Conheça o AssertChat",
    status: "DRAFT",

    ...overrides,
  };
}

/**
 * Payload normalizado do novo fluxo editorial.
 */
function linkedPayload(overrides = {}) {
  return legacyPayload({
    idea_id: IDEA_ID,

    objective: null,

    ...overrides,
  });
}

/**
 * Cria dependências simuladas para testar
 * exclusivamente as regras do Service.
 */
function createFixture(options = {}) {
  const calls = [];

  const inserted = [];

  const brand = {
    id: BRAND_ID,
    active: true,
  };

  const idea = {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
    objective: "educacao",
    status: "APPROVED",
  };

  const kit = {
    id: BRAND_KIT_ID,
    brand_id: BRAND_ID,
    version: 2,
    active: true,
  };

  const client = {
    async query(sql) {
      calls.push({
        name: sql,
      });

      if (options.queryErrors?.[sql]) {
        throw options.queryErrors[sql];
      }

      return {
        rows: [],
      };
    },

    release(error) {
      calls.push({
        name: "release",
        error,
      });
    },
  };

  const database = {
    async connect() {
      calls.push({
        name: "connect",
      });

      if (options.connectError) {
        throw options.connectError;
      }

      return client;
    },
  };

  function record(name, args, db) {
    calls.push({
      name,
      args,
      db,
    });

    assert.strictEqual(db, client, `${name} utilizou uma conexão diferente.`);
  }

  function configured(field, fallback) {
    return Object.prototype.hasOwnProperty.call(options, field) ? options[field] : fallback;
  }

  const ideas = {
    async lockBrandById(id, db) {
      record("lockBrandById", [id], db);

      return configured("brand", brand);
    },

    async lockIdeaById(ideaId, brandId, db) {
      record("lockIdeaById", [ideaId, brandId], db);

      return configured("idea", idea);
    },

    async findBrandKitById(id, db) {
      record("findBrandKitById", [id], db);

      return configured("kit", kit);
    },

    async lockBrandKitById(id, db) {
      record("lockBrandKitById", [id], db);

      return configured("lockedKit", configured("kit", kit));
    },

    async markIdeaAsUsed(data, db) {
      record("markIdeaAsUsed", [data], db);

      if (options.consumeError) {
        throw options.consumeError;
      }

      return configured("consumedIdea", {
        ...idea,
        status: "USED",
      });
    },
  };

  const posts = {
    async findPostByIdeaId(ideaId, brandId, db) {
      record("findPostByIdeaId", [ideaId, brandId], db);

      return configured("existingPost", null);
    },

    async createPost(data, db) {
      record("createPost", [data], db);

      if (options.insertError) {
        throw options.insertError;
      }

      inserted.push(data);

      return configured("insertResult", {
        rows: [
          {
            ...data,
            id: POST_ID,
          },
        ],

        rowCount: 1,
      });
    },
  };

  const service = createContentPostsService({
    database,
    posts,
    ideas,
  });

  return {
    service,

    calls,

    inserted,

    client,

    brand,

    idea,

    kit,
  };
}

function callNames(fixture) {
  return fixture.calls.map((call) => call.name);
}

function expectRollback(fixture) {
  const names = callNames(fixture);

  assert.ok(names.includes("ROLLBACK"));

  assert.equal(names.includes("COMMIT"), false);

  assert.equal(names.at(-1), "release");
}

async function expectBusinessError(promise, statusCode, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof ContentPostError);

    assert.equal(error.statusCode, statusCode);

    assert.equal(error.code, code);

    return true;
  });
}

/**
 * ============================================================
 * FLUXO LEGADO
 * ============================================================
 */

test("cria publicação sem pauta vinculada", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(legacyPayload());

  assert.equal(post.id, POST_ID);

  assert.equal(post.idea_id, null);
});

test("preserva publicação legada sem Brand Kit", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(legacyPayload());

  assert.equal(post.brand_kit_id, null);

  assert.equal(callNames(fixture).includes("findBrandKitById"), false);
});

test("fluxo legado não consulta nem consome pautas", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(legacyPayload());

  const names = callNames(fixture);

  for (const name of ["lockIdeaById", "findPostByIdeaId", "markIdeaAsUsed"]) {
    assert.equal(names.includes(name), false);
  }
});

test("preserva status legado informado", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(
    legacyPayload({
      status: "GENERATED",
    }),
  );

  assert.equal(post.status, "GENERATED");
});

test("aceita Brand Kit válido no fluxo legado", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(
    legacyPayload({
      brand_kit_id: BRAND_KIT_ID,
    }),
  );

  assert.equal(post.brand_kit_id, BRAND_KIT_ID);
});

test("rejeita Brand Kit de outra marca no fluxo legado", async () => {
  const fixture = createFixture({
    kit: {
      id: BRAND_KIT_ID,
      brand_id: OTHER_ID,
      active: true,
    },
  });

  await expectBusinessError(
    fixture.service.createPost(
      legacyPayload({
        brand_kit_id: BRAND_KIT_ID,
      }),
    ),
    409,
    "BRAND_KIT_MISMATCH",
  );

  expectRollback(fixture);
});

test("rejeita Brand Kit inexistente no fluxo legado", async () => {
  const fixture = createFixture({
    kit: null,
  });

  await expectBusinessError(
    fixture.service.createPost(
      legacyPayload({
        brand_kit_id: BRAND_KIT_ID,
      }),
    ),
    404,
    "BRAND_KIT_NOT_FOUND",
  );

  expectRollback(fixture);
});

/**
 * ============================================================
 * VALIDACAO DA MARCA
 * ============================================================
 */

test("rejeita marca inexistente", async () => {
  const fixture = createFixture({
    brand: null,
  });

  await expectBusinessError(fixture.service.createPost(legacyPayload()), 404, "BRAND_NOT_FOUND");

  expectRollback(fixture);
});

test("rejeita marca inativa", async () => {
  const fixture = createFixture({
    brand: {
      id: BRAND_ID,
      active: false,
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "BRAND_INACTIVE");

  expectRollback(fixture);
});

test("valida a marca antes da consulta da pauta", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const names = callNames(fixture);

  assert.ok(names.indexOf("lockBrandById") < names.indexOf("lockIdeaById"));
});

/**
 * ============================================================
 * VINCULACAO COM PAUTAS
 * ============================================================
 */

test("cria publicação vinculada a uma pauta aprovada", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(linkedPayload());

  assert.equal(post.id, POST_ID);

  assert.equal(post.idea_id, IDEA_ID);

  assert.equal(post.status, "DRAFT");
});

test("restringe consulta da pauta à marca correta", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const call = fixture.calls.find((item) => item.name === "lockIdeaById");

  assert.deepEqual(call.args, [IDEA_ID, BRAND_ID]);
});

test("rejeita pauta inexistente ou de outra marca", async () => {
  const fixture = createFixture({
    idea: null,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 404, "IDEA_NOT_FOUND");

  expectRollback(fixture);
});

for (const status of ["DRAFT", "REJECTED"]) {
  test(`rejeita pauta com status ${status}`, async () => {
    const fixture = createFixture({
      idea: {
        id: IDEA_ID,
        brand_id: BRAND_ID,
        brand_kit_id: BRAND_KIT_ID,
        objective: "educacao",
        status,
      },
    });

    await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_NOT_APPROVED");

    expectRollback(fixture);
  });
}

test("rejeita pauta anteriormente consumida", async () => {
  const fixture = createFixture({
    idea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      brand_kit_id: BRAND_KIT_ID,
      objective: "educacao",
      status: "USED",
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_ALREADY_USED");

  expectRollback(fixture);
});

test("rejeita pauta aprovada que já possui publicação", async () => {
  const fixture = createFixture({
    existingPost: {
      id: POST_ID,
      idea_id: IDEA_ID,
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_ALREADY_LINKED");

  assert.equal(fixture.inserted.length, 0);

  expectRollback(fixture);
});

test("rejeita status inicial diferente de DRAFT", async () => {
  const fixture = createFixture();

  await expectBusinessError(
    fixture.service.createPost(
      linkedPayload({
        status: "PUBLISHED",
      }),
    ),
    400,
    "INVALID_INITIAL_POST_STATUS",
  );

  expectRollback(fixture);
});

/**
 * ============================================================
 * BRAND KIT
 * ============================================================
 */

test("herda o Brand Kit da pauta", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(linkedPayload());

  assert.equal(post.brand_kit_id, BRAND_KIT_ID);
});

test("aceita Brand Kit informado quando corresponde à pauta", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(
    linkedPayload({
      brand_kit_id: BRAND_KIT_ID,
    }),
  );

  assert.equal(post.brand_kit_id, BRAND_KIT_ID);
});

test("rejeita Brand Kit divergente da pauta", async () => {
  const fixture = createFixture();

  await expectBusinessError(
    fixture.service.createPost(
      linkedPayload({
        brand_kit_id: OTHER_ID,
      }),
    ),
    409,
    "IDEA_BRAND_KIT_MISMATCH",
  );

  expectRollback(fixture);
});

test("rejeita pauta sem Brand Kit", async () => {
  const fixture = createFixture({
    idea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      brand_kit_id: null,
      objective: "educacao",
      status: "APPROVED",
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_BRAND_KIT_REQUIRED");

  expectRollback(fixture);
});

test("permite utilizar Brand Kit histórico da pauta", async () => {
  const fixture = createFixture({
    kit: {
      id: BRAND_KIT_ID,
      brand_id: BRAND_ID,
      version: 1,
      active: false,
    },
  });

  const post = await fixture.service.createPost(linkedPayload());

  assert.equal(post.brand_kit_id, BRAND_KIT_ID);

  assert.ok(callNames(fixture).includes("COMMIT"));
});

test("rejeita Brand Kit inexistente da pauta", async () => {
  const fixture = createFixture({
    kit: null,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 404, "BRAND_KIT_NOT_FOUND");

  expectRollback(fixture);
});

test("revalida existência do Brand Kit após bloqueio", async () => {
  const fixture = createFixture({
    lockedKit: null,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 404, "BRAND_KIT_NOT_FOUND");

  expectRollback(fixture);
});

test("revalida marca do Brand Kit após bloqueio", async () => {
  const fixture = createFixture({
    lockedKit: {
      id: BRAND_KIT_ID,
      brand_id: OTHER_ID,
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "BRAND_KIT_MISMATCH");

  expectRollback(fixture);
});

/**
 * ============================================================
 * OBJETIVO EDITORIAL
 * ============================================================
 */

test("herda objetivo editorial da pauta", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(linkedPayload());

  assert.equal(post.objective, "educacao");
});

test("aceita objetivo correspondente ao da pauta", async () => {
  const fixture = createFixture();

  const post = await fixture.service.createPost(
    linkedPayload({
      objective: "educacao",
    }),
  );

  assert.equal(post.objective, "educacao");
});

test("rejeita objetivo divergente da pauta", async () => {
  const fixture = createFixture();

  await expectBusinessError(
    fixture.service.createPost(
      linkedPayload({
        objective: "conversao",
      }),
    ),
    409,
    "IDEA_OBJECTIVE_MISMATCH",
  );

  expectRollback(fixture);
});

test("rejeita pauta sem objetivo editorial válido", async () => {
  const fixture = createFixture({
    idea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      brand_kit_id: BRAND_KIT_ID,
      objective: null,
      status: "APPROVED",
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_OBJECTIVE_REQUIRED");

  expectRollback(fixture);
});

/**
 * ============================================================
 * METADADOS
 * ============================================================
 */

test("preserva todos os metadados editoriais recebidos", async () => {
  const fixture = createFixture();

  const metadata = {
    content_angle: "Impacto no atendimento",

    hook_type: "pergunta_provocativa",

    content_structure: "problema_solucao",

    target_audience: "Gestores",

    key_message: "Organização melhora o atendimento.",

    visual_style: "editorial_moderno",

    generation_model: "groq",

    prompt_version: "v2",

    workflow_version: "v2",
  };

  const post = await fixture.service.createPost(linkedPayload(metadata));

  for (const [field, value] of Object.entries(metadata)) {
    assert.equal(post[field], value);
  }
});

test("preserva textos e quebras de linha", async () => {
  const fixture = createFixture();

  const caption = "Primeiro parágrafo.\n\nSegundo parágrafo.";

  const post = await fixture.service.createPost(
    linkedPayload({
      caption,
    }),
  );

  assert.equal(post.caption, caption);
});

test("não modifica o payload original", async () => {
  const fixture = createFixture();

  const input = linkedPayload();

  const original = structuredClone(input);

  await fixture.service.createPost(input);

  assert.deepEqual(input, original);
});

/**
 * ============================================================
 * CONSUMO E TRANSACAO
 * ============================================================
 */

test("consome a pauta utilizando o identificador do post criado", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const consumeCall = fixture.calls.find((call) => call.name === "markIdeaAsUsed");

  assert.deepEqual(consumeCall.args, [
    {
      id: IDEA_ID,

      brand_id: BRAND_ID,

      post_id: POST_ID,
    },
  ]);
});

test("cria publicação antes de consumir a pauta", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const names = callNames(fixture);

  assert.ok(names.indexOf("createPost") < names.indexOf("markIdeaAsUsed"));
});

test("confirma a transação somente após consumo da pauta", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const names = callNames(fixture);

  assert.ok(names.indexOf("markIdeaAsUsed") < names.indexOf("COMMIT"));
});

test("utiliza uma única conexão para todas as operações", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const databaseCalls = fixture.calls.filter((call) => call.db);

  assert.ok(databaseCalls.length > 0);

  for (const call of databaseCalls) {
    assert.strictEqual(call.db, fixture.client);
  }

  assert.equal(callNames(fixture).filter((name) => name === "connect").length, 1);
});

test("executa operações na ordem transacional correta", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  assert.deepEqual(callNames(fixture), [
    "connect",
    "BEGIN",
    "lockBrandById",
    "lockIdeaById",
    "findPostByIdeaId",
    "findBrandKitById",
    "lockBrandKitById",
    "createPost",
    "markIdeaAsUsed",
    "COMMIT",
    "release",
  ]);
});

test("executa rollback quando a pauta não pode ser consumida", async () => {
  const fixture = createFixture({
    consumedIdea: null,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_CONSUMPTION_CONFLICT");

  expectRollback(fixture);
});

test("executa rollback quando o consumo não retorna USED", async () => {
  const fixture = createFixture({
    consumedIdea: {
      id: IDEA_ID,
      status: "APPROVED",
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_CONSUMPTION_CONFLICT");

  expectRollback(fixture);
});

test("não consome a pauta quando a inserção falha", async () => {
  const error = new Error("Falha na inserção");

  const fixture = createFixture({
    insertError: error,
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  assert.equal(callNames(fixture).includes("markIdeaAsUsed"), false);

  expectRollback(fixture);
});

test("rejeita inserção sem registro retornado", async () => {
  const fixture = createFixture({
    insertResult: {
      rows: [],
      rowCount: 0,
    },
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 500, "POST_CREATION_FAILED");

  expectRollback(fixture);
});

test("executa rollback quando o repository de consumo falha", async () => {
  const error = new Error("Falha no consumo");

  const fixture = createFixture({
    consumeError: error,
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  expectRollback(fixture);
});

/**
 * ============================================================
 * TRATAMENTO DE DUPLICIDADES
 * ============================================================
 */

test("converte violação de unicidade em conflito editorial", async () => {
  const error = Object.assign(new Error("Duplicidade"), {
    code: "23505",

    constraint: "uq_content_posts_idea_id",
  });

  const fixture = createFixture({
    insertError: error,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 409, "IDEA_ALREADY_LINKED");

  expectRollback(fixture);
});

test("não converte violações de outras constraints", async () => {
  const error = Object.assign(new Error("Outra duplicidade"), {
    code: "23505",

    constraint: "content_posts_pkey",
  });

  const fixture = createFixture({
    insertError: error,
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  expectRollback(fixture);
});

/**
 * ============================================================
 * FALHAS TRANSACIONAIS
 * ============================================================
 */

test("libera a conexão após sucesso", async () => {
  const fixture = createFixture();

  await fixture.service.createPost(linkedPayload());

  const last = fixture.calls.at(-1);

  assert.equal(last.name, "release");

  assert.equal(last.error, undefined);
});

test("libera a conexão após rollback", async () => {
  const fixture = createFixture({
    idea: null,
  });

  await expectBusinessError(fixture.service.createPost(linkedPayload()), 404, "IDEA_NOT_FOUND");

  const last = fixture.calls.at(-1);

  assert.equal(last.name, "release");

  assert.equal(last.error, undefined);
});

test("propaga falha ao obter conexão", async () => {
  const error = new Error("Pool indisponível");

  const fixture = createFixture({
    connectError: error,
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  assert.deepEqual(callNames(fixture), ["connect"]);
});

test("descarta conexão quando BEGIN falha", async () => {
  const error = new Error("BEGIN falhou");

  const fixture = createFixture({
    queryErrors: {
      BEGIN: error,
    },
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  assert.deepEqual(callNames(fixture), ["connect", "BEGIN", "release"]);

  assert.strictEqual(fixture.calls.at(-1).error, error);
});

test("tenta rollback quando COMMIT falha", async () => {
  const error = new Error("COMMIT falhou");

  const fixture = createFixture({
    queryErrors: {
      COMMIT: error,
    },
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === error);

  const names = callNames(fixture);

  assert.ok(names.indexOf("COMMIT") < names.indexOf("ROLLBACK"));

  assert.equal(names.at(-1), "release");
});

test("descarta conexão quando ROLLBACK falha", async () => {
  const originalError = new Error("Falha original");

  const rollbackError = new Error("ROLLBACK falhou");

  const fixture = createFixture({
    insertError: originalError,

    queryErrors: {
      ROLLBACK: rollbackError,
    },
  });

  await assert.rejects(fixture.service.createPost(linkedPayload()), (received) => received === originalError);

  assert.strictEqual(fixture.calls.at(-1).error, rollbackError);
});
