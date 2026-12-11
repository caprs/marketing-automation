const test = require("node:test");
const assert = require("node:assert/strict");

const { createContentIdeasService, ContentIdeaError } = require("../api/services/content-ideas.service");

const assertchatKit = require("../brand-kits/assertchat.json");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000002";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

const OTHER_BRAND_ID = "10000000-0000-4000-8000-000000000004";

const NOW = Date.parse("2026-12-11T12:00:00Z");

/**
 * Pauta válida.
 */
function validIdea(overrides = {}) {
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

    research_context: null,
    editorial_score: null,
    selection_context: null,

    priority: 0,
    scheduled_for: null,

    status: "DRAFT",

    ...overrides,
  };
}

function validScores(overrides = {}) {
  return {
    engagement_potential: 90,
    originality: 85,
    audience_relevance: 95,
    timeliness: 70,
    brand_alignment: 100,

    ...overrides,
  };
}

/**
 * Fonte exclusivamente fictícia para testes.
 */
function validSource(overrides = {}) {
  return {
    title: "Fonte fictícia de teste",

    url: "https://example.com/teste",

    publisher: "Publicador fictício",

    published_at: "2026-12-08T10:00:00Z",

    retrieved_at: "2026-12-10T10:00:00Z",

    supported_claims: ["Afirmação fictícia para teste."],

    ...overrides,
  };
}

function newsIdea(overrides = {}) {
  return validIdea({
    objective: "autoridade",

    editorial_category: "noticias_tendencias",

    editorial_pillar: "Notícias e tendências",

    brand_exposure: "institutional",

    research_context: {
      sources: [validSource()],
    },

    ...overrides,
  });
}

/**
 * Ambiente simulado.
 */
function createHarness(options = {}) {
  const events = [];

  const storedIdeas = [];

  const brand = {
    id: BRAND_ID,
    slug: "assertchat",
    name: "AssertChat",
    active: true,
  };

  const brandKit = {
    id: BRAND_KIT_ID,
    brand_id: BRAND_ID,
    version: 2,
    active: true,

    data: structuredClone(assertchatKit),
  };

  const currentIdea = {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "DRAFT",

    updated_at: "2026-12-10T10:00:00Z",
  };

  const selectedBrand = options.brand === undefined ? brand : options.brand;

  const selectedKit = options.brandKit === undefined ? brandKit : options.brandKit;

  const selectedIdea = options.currentIdea === undefined ? currentIdea : options.currentIdea;

  const client = {
    async query(sql) {
      events.push(sql);

      if (options.failCommand === sql) {
        throw new Error(`Falha simulada: ${sql}`);
      }

      return { rows: [] };
    },

    release(error) {
      events.push(error ? "RELEASE_ERROR" : "RELEASE");
    },
  };

  const database = {
    async connect() {
      events.push("CONNECT");

      return client;
    },
  };

  const ideasRepository = {
    async lockBrandById(id, db) {
      assert.equal(db, client);

      events.push("LOCK_BRAND");

      return selectedBrand;
    },

    async findBrandById(id) {
      events.push("FIND_BRAND");

      return selectedBrand;
    },

    async findBrandKitById(id, db) {
      if (db !== undefined) {
        assert.equal(db, client);
      }

      events.push("FIND_BRAND_KIT");

      return selectedKit;
    },

    async lockBrandKitById(id, db) {
      assert.equal(db, client);

      events.push("LOCK_BRAND_KIT");

      return selectedKit;
    },

    async createIdea(idea, db) {
      assert.equal(db, client);

      events.push("INSERT_IDEA");

      if (options.insertError) {
        throw options.insertError;
      }

      const created = {
        id: IDEA_ID,
        ...idea,
      };

      storedIdeas.push(created);

      return created;
    },

    async listIdeas(filters) {
      events.push("LIST_IDEAS");

      return (
        options.listResult ?? {
          total: 1,

          ideas: [
            {
              id: IDEA_ID,

              brand_id: filters.brand_id,
            },
          ],
        }
      );
    },

    async lockIdeaById(id, brandId, db) {
      assert.equal(db, client);

      events.push("LOCK_IDEA");

      if (!selectedIdea || selectedIdea.id !== id || selectedIdea.brand_id !== brandId) {
        return null;
      }

      return selectedIdea;
    },

    async updateIdeaStatus(payload, db) {
      assert.equal(db, client);

      events.push("UPDATE_IDEA");

      if (options.updateConflict) {
        return null;
      }

      return {
        ...selectedIdea,

        status: payload.status,

        updated_at: "2026-12-11T12:00:00Z",
      };
    },
  };

  const service = createContentIdeasService({
    database,
    ideasRepository,
    clock: () => NOW,
  });

  return {
    service,
    events,
    storedIdeas,
    brand,
    brandKit,
    currentIdea,
  };
}

async function expectError(operation, statusCode, code) {
  await assert.rejects(operation, (error) => {
    assert.ok(error instanceof ContentIdeaError);

    assert.equal(error.statusCode, statusCode);

    assert.equal(error.code, code);

    return true;
  });
}

/**
 * ============================================================
 * CRIACAO E TRANSACOES
 * ============================================================
 */

test("cria uma pauta válida em uma transação", async () => {
  const h = createHarness();

  const idea = await h.service.createIdea(validIdea());

  assert.equal(idea.id, IDEA_ID);
  assert.equal(idea.status, "DRAFT");

  assert.deepEqual(h.events, [
    "CONNECT",
    "BEGIN",
    "LOCK_BRAND",
    "FIND_BRAND_KIT",
    "LOCK_BRAND_KIT",
    "INSERT_IDEA",
    "COMMIT",
    "RELEASE",
  ]);
});

test("rejeita marca inexistente", async () => {
  const h = createHarness({
    brand: null,
  });

  await expectError(h.service.createIdea(validIdea()), 404, "BRAND_NOT_FOUND");

  assert.ok(h.events.includes("ROLLBACK"));

  assert.equal(h.storedIdeas.length, 0);
});

test("rejeita marca inativa", async () => {
  const h = createHarness({
    brand: {
      id: BRAND_ID,
      active: false,
    },
  });

  await expectError(h.service.createIdea(validIdea()), 409, "BRAND_INACTIVE");
});

test("rejeita Brand Kit inexistente", async () => {
  const h = createHarness({
    brandKit: null,
  });

  await expectError(h.service.createIdea(validIdea()), 404, "BRAND_KIT_NOT_FOUND");
});

test("rejeita Brand Kit pertencente a outra marca", async () => {
  const h = createHarness({
    brandKit: {
      id: BRAND_KIT_ID,
      brand_id: OTHER_BRAND_ID,
      active: true,
    },
  });

  await expectError(h.service.createIdea(validIdea()), 409, "BRAND_KIT_MISMATCH");

  assert.ok(!h.events.includes("LOCK_BRAND_KIT"));
});

test("rejeita Brand Kit inativo", async () => {
  const h = createHarness({
    brandKit: {
      id: BRAND_KIT_ID,
      brand_id: BRAND_ID,
      active: false,
    },
  });

  await expectError(h.service.createIdea(validIdea()), 409, "BRAND_KIT_INACTIVE");
});

test("rejeita política editorial incompatível", async () => {
  const h = createHarness({
    brandKit: {
      id: BRAND_KIT_ID,
      brand_id: BRAND_ID,
      active: true,

      data: {},
    },
  });

  await expectError(h.service.createIdea(validIdea()), 409, "EDITORIAL_POLICY_UNAVAILABLE");
});

test("executa rollback quando a inserção falha", async () => {
  const h = createHarness({
    insertError: new Error("Falha simulada de inserção"),
  });

  await assert.rejects(h.service.createIdea(validIdea()), /Falha simulada de inserção/);

  assert.ok(h.events.includes("ROLLBACK"));

  assert.ok(!h.events.includes("COMMIT"));

  assert.equal(h.events.at(-1), "RELEASE");
});

/**
 * ============================================================
 * POLITICA EDITORIAL
 * ============================================================
 */

test("rejeita categoria fora do Brand Kit", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_category: "inexistente",
      }),
    ),
    400,
    "INVALID_EDITORIAL_CATEGORY",
  );
});

test("rejeita objetivo incompatível com categoria", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        objective: "conversao",
      }),
    ),
    400,
    "INVALID_EDITORIAL_OBJECTIVE",
  );
});

test("rejeita pilar inexistente", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_pillar: "Inexistente",
      }),
    ),
    400,
    "INVALID_EDITORIAL_PILLAR",
  );
});

test("normaliza o nome do pilar editorial", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      editorial_pillar: " atendimento ",
    }),
  );

  assert.equal(result.editorial_pillar, "Atendimento");
});

test("permite tópicos novos dentro de pilares existentes", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      topic: "Organização de uma equipe híbrida",
    }),
  );

  assert.equal(result.topic, "Organização de uma equipe híbrida");
});

test("exige exposição direta para produto", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_category: "produto",
        objective: "conversao",
        brand_exposure: "institutional",
      }),
    ),
    400,
    "BRAND_EXPOSURE_MISMATCH",
  );
});

test("aceita pauta de produto com exposição direta", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      editorial_category: "produto",
      objective: "conversao",
      brand_exposure: "direct",
    }),
  );

  assert.equal(result.brand_exposure, "direct");
});

test("rejeita exposição incompatível com educação", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        brand_exposure: "institutional",
      }),
    ),
    400,
    "BRAND_EXPOSURE_MISMATCH",
  );
});

test("permite exposição institucional em humor", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      editorial_category: "humor_interacao",

      objective: "engajamento",

      brand_exposure: "institutional",
    }),
  );

  assert.equal(result.brand_exposure, "institutional");
});

test("rejeita exposição direta em humor na política V2", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_category: "humor_interacao",

        objective: "engajamento",

        brand_exposure: "direct",
      }),
    ),
    400,
    "BRAND_EXPOSURE_MISMATCH",
  );
});

/**
 * ============================================================
 * PESQUISAS E FONTES
 * ============================================================
 */

test("aceita notícia com fontes válidas e recentes", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(newsIdea());

  assert.equal(result.research_context.sources.length, 1);

  assert.equal(result.research_context.verification_status, "metadata_validated");
});

test("rejeita notícia sem fontes", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: null,
      }),
    ),
    400,
    "RESEARCH_REQUIRED",
  );
});

test("rejeita comparativo sem fontes", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_category: "ferramentas_comparativos",

        objective: "consideracao",

        brand_exposure: "institutional",
      }),
    ),
    400,
    "RESEARCH_REQUIRED",
  );
});

test("exige fontes quando há estatísticas declaradas", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        research_context: {
          has_statistics: true,
        },
      }),
    ),
    400,
    "RESEARCH_REQUIRED",
  );
});

test("exige fontes para afirmações externas declaradas", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        research_context: {
          has_external_claims: true,
        },
      }),
    ),
    400,
    "RESEARCH_REQUIRED",
  );
});

test("rejeita fonte com URL inválida", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              url: "ftp://example.com",
            }),
          ],
        },
      }),
    ),
    400,
    "INVALID_SOURCE_URL",
  );
});

test("rejeita URL contendo credenciais", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              url: "https://user:password@example.com",
            }),
          ],
        },
      }),
    ),
    400,
    "INVALID_SOURCE_URL",
  );
});

test("rejeita fonte sem metadados obrigatórios", async () => {
  const h = createHarness();

  const source = validSource();

  delete source.publisher;

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [source],
        },
      }),
    ),
    400,
    "MISSING_SOURCE_METADATA",
  );
});

test("rejeita fonte sem afirmações sustentadas", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              supported_claims: [],
            }),
          ],
        },
      }),
    ),
    400,
    "INVALID_SUPPORTED_CLAIMS",
  );
});

test("rejeita data inexistente em fonte", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              published_at: "2026-02-30",
            }),
          ],
        },
      }),
    ),
    400,
    "INVALID_SOURCE_DATE",
  );
});

test("rejeita fonte com data futura", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              published_at: "2027-01-01",
            }),
          ],
        },
      }),
    ),
    400,
    "SOURCE_DATE_IN_FUTURE",
  );
});

test("rejeita consulta anterior à publicação", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              retrieved_at: "2026-12-01",
            }),
          ],
        },
      }),
    ),
    400,
    "INVALID_SOURCE_CHRONOLOGY",
  );
});

test("rejeita notícia sem fontes na janela de atualidade", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      newsIdea({
        research_context: {
          sources: [
            validSource({
              published_at: "2026-10-01",
            }),
          ],
        },
      }),
    ),
    400,
    "OUTDATED_NEWS",
  );
});

test("permite fonte histórica complementar a uma recente", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    newsIdea({
      research_context: {
        sources: [
          validSource({
            published_at: "2026-10-01",
          }),

          validSource(),
        ],
      },
    }),
  );

  assert.equal(result.research_context.sources.length, 2);
});

/**
 * ============================================================
 * PONTUACAO EDITORIAL
 * ============================================================
 */

test("calcula a pontuação ponderada pelo Brand Kit", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      selection_context: {
        scores: validScores(),
      },
    }),
  );

  assert.equal(result.editorial_score, 87.75);

  assert.equal(result.selection_context.scoring.calculated_score, 87.75);
});

test("recalcula pontuação enviada pelo consumidor", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(
    validIdea({
      editorial_score: 100,

      selection_context: {
        scores: validScores(),
      },
    }),
  );

  assert.equal(result.editorial_score, 87.75);

  assert.equal(result.selection_context.scoring.provided_score, 100);
});

test("rejeita pontuação sem componentes", async () => {
  const h = createHarness();

  await expectError(
    h.service.createIdea(
      validIdea({
        editorial_score: 90,

        selection_context: {},
      }),
    ),
    400,
    "MISSING_SCORE_COMPONENTS",
  );
});

test("rejeita componente de pontuação ausente", async () => {
  const h = createHarness();

  const scores = validScores();

  delete scores.originality;

  await expectError(
    h.service.createIdea(
      validIdea({
        selection_context: {
          scores,
        },
      }),
    ),
    400,
    "INVALID_SCORE_COMPONENT",
  );
});

test("rejeita notas fora da escala editorial", async () => {
  for (const score of [-1, 101, "90"]) {
    const h = createHarness();

    await expectError(
      h.service.createIdea(
        validIdea({
          selection_context: {
            scores: validScores({
              originality: score,
            }),
          },
        }),
      ),
      400,
      "INVALID_SCORE_COMPONENT",
    );
  }
});

test("utiliza pesos dinâmicos da política", async () => {
  const h = createHarness();

  h.brandKit.data.editorial_strategy.selection_weights = {
    engagement_potential: 100,
    originality: 0,
    audience_relevance: 0,
    timeliness: 0,
    brand_alignment: 0,
  };

  const result = await h.service.createIdea(
    validIdea({
      selection_context: {
        scores: validScores(),
      },
    }),
  );

  assert.equal(result.editorial_score, 90);
});

test("rejeita política com soma inválida de pesos", async () => {
  const h = createHarness();

  h.brandKit.data.editorial_strategy.selection_weights.originality = 100;

  await expectError(
    h.service.createIdea(
      validIdea({
        selection_context: {
          scores: validScores(),
        },
      }),
    ),
    409,
    "INVALID_SELECTION_WEIGHTS",
  );
});

test("permite cadastrar pauta ainda não pontuada", async () => {
  const h = createHarness();

  const result = await h.service.createIdea(validIdea());

  assert.equal(result.editorial_score, null);
});

/**
 * ============================================================
 * CONSULTAS
 * ============================================================
 */

test("consulta pautas por marca", async () => {
  const h = createHarness();

  const result = await h.service.listIdeas({
    brand_id: BRAND_ID,
    limit: 20,
    offset: 0,
  });

  assert.equal(result.brand_id, BRAND_ID);
  assert.equal(result.total, 1);
  assert.equal(result.limit, 20);
  assert.equal(result.offset, 0);
});

test("permite consultar histórico de marca inativa", async () => {
  const h = createHarness({
    brand: {
      id: BRAND_ID,
      active: false,
    },
  });

  const result = await h.service.listIdeas({
    brand_id: BRAND_ID,
  });

  assert.equal(result.total, 1);
});

test("permite consultar Brand Kit histórico", async () => {
  const h = createHarness({
    brandKit: {
      id: BRAND_KIT_ID,
      brand_id: BRAND_ID,
      active: false,
    },
  });

  const result = await h.service.listIdeas({
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
  });

  assert.equal(result.total, 1);
});

test("rejeita filtro de Brand Kit de outra marca", async () => {
  const h = createHarness({
    brandKit: {
      id: BRAND_KIT_ID,
      brand_id: OTHER_BRAND_ID,
      active: true,
    },
  });

  await expectError(
    h.service.listIdeas({
      brand_id: BRAND_ID,
      brand_kit_id: BRAND_KIT_ID,
    }),
    409,
    "BRAND_KIT_MISMATCH",
  );
});

/**
 * ============================================================
 * TRANSICOES DE STATUS
 * ============================================================
 */

test("aprova pauta DRAFT", async () => {
  const h = createHarness();

  const result = await h.service.updateIdeaStatus({
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "APPROVED",
  });

  assert.equal(result.changed, true);

  assert.equal(result.idea.status, "APPROVED");

  assert.ok(h.events.includes("COMMIT"));
});

test("rejeita pauta DRAFT", async () => {
  const h = createHarness();

  const result = await h.service.updateIdeaStatus({
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "REJECTED",
  });

  assert.equal(result.idea.status, "REJECTED");
});

test("permite rejeitar pauta APPROVED", async () => {
  const h = createHarness({
    currentIdea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "APPROVED",
    },
  });

  const result = await h.service.updateIdeaStatus({
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "REJECTED",
  });

  assert.equal(result.idea.status, "REJECTED");
});

test("mantém idempotência ao repetir status", async () => {
  const h = createHarness({
    currentIdea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "APPROVED",
      updated_at: "2026-12-10T10:00:00Z",
    },
  });

  const result = await h.service.updateIdeaStatus({
    id: IDEA_ID,
    brand_id: BRAND_ID,
    status: "APPROVED",
  });

  assert.equal(result.changed, false);

  assert.equal(result.idea.updated_at, "2026-12-10T10:00:00Z");

  assert.ok(!h.events.includes("UPDATE_IDEA"));
});

test("impede reativação de pauta rejeitada", async () => {
  const h = createHarness({
    currentIdea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "REJECTED",
    },
  });

  await expectError(
    h.service.updateIdeaStatus({
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "APPROVED",
    }),
    409,
    "INVALID_STATUS_TRANSITION",
  );
});

test("impede alteração de pauta USED", async () => {
  const h = createHarness({
    currentIdea: {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "USED",
    },
  });

  await expectError(
    h.service.updateIdeaStatus({
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "REJECTED",
    }),
    409,
    "INVALID_STATUS_TRANSITION",
  );
});

test("impede definir USED diretamente", async () => {
  const h = createHarness();

  await expectError(
    h.service.updateIdeaStatus({
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "USED",
    }),
    400,
    "DIRECT_USED_NOT_ALLOWED",
  );

  assert.ok(!h.events.includes("CONNECT"));
});

test("impede atualizar pauta pertencente a outra marca", async () => {
  const h = createHarness();

  await expectError(
    h.service.updateIdeaStatus({
      id: IDEA_ID,
      brand_id: OTHER_BRAND_ID,
      status: "APPROVED",
    }),
    404,
    "IDEA_NOT_FOUND",
  );
});

test("trata conflito durante atualização de status", async () => {
  const h = createHarness({
    updateConflict: true,
  });

  await expectError(
    h.service.updateIdeaStatus({
      id: IDEA_ID,
      brand_id: BRAND_ID,
      status: "APPROVED",
    }),
    409,
    "IDEA_STATUS_CONFLICT",
  );

  assert.ok(h.events.includes("ROLLBACK"));
});
