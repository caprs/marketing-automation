const test = require("node:test");
const assert = require("node:assert/strict");

const repository = require("../api/repositories/content-ideas.repository");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000002";

const IDEA_ID = "10000000-0000-4000-8000-000000000003";

function mockDatabase(rows) {
  return {
    async query() {
      return { rows };
    },
  };
}

function ideaRow(score) {
  return {
    id: IDEA_ID,
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
    status: "DRAFT",
    editorial_score: score,
  };
}

function payload() {
  return {
    brand_id: BRAND_ID,
    brand_kit_id: BRAND_KIT_ID,
    title: "Pauta de teste",
    topic: "Atendimento",
    editorial_pillar: "Atendimento",
    objective: "educacao",
    editorial_category: "educacao",
    brand_exposure: "contextual",
    source: "unit_test",
  };
}

test("normaliza pontuação retornada na criação", async () => {
  const result = await repository.createIdea(payload(), mockDatabase([ideaRow("87.75")]));

  assert.equal(result.editorial_score, 87.75);

  assert.equal(typeof result.editorial_score, "number");
});

test("normaliza pontuação na consulta individual", async () => {
  const result = await repository.findIdeaById(IDEA_ID, BRAND_ID, mockDatabase([ideaRow("87.75")]));

  assert.equal(result.editorial_score, 87.75);
});

test("normaliza pontuação durante bloqueio da pauta", async () => {
  const result = await repository.lockIdeaById(IDEA_ID, BRAND_ID, mockDatabase([ideaRow("87.75")]));

  assert.equal(result.editorial_score, 87.75);
});

test("normaliza pontuação na atualização de status", async () => {
  const result = await repository.updateIdeaStatus(
    {
      id: IDEA_ID,
      brand_id: BRAND_ID,
      current_status: "DRAFT",
      status: "APPROVED",
    },
    mockDatabase([
      {
        ...ideaRow("87.75"),
        status: "APPROVED",
      },
    ]),
  );

  assert.equal(result.editorial_score, 87.75);

  assert.equal(result.status, "APPROVED");
});

test("normaliza pontuações na listagem", async () => {
  const result = await repository.listIdeas(
    {
      brand_id: BRAND_ID,
    },
    mockDatabase([
      {
        total: "3",
        ideas: [ideaRow("87.75"), ideaRow(95), ideaRow(null)],
      },
    ]),
  );

  assert.deepEqual(
    result.ideas.map((idea) => idea.editorial_score),
    [87.75, 95, null],
  );
});

test("preserva pontuação nula", async () => {
  const result = await repository.createIdea(payload(), mockDatabase([ideaRow(null)]));

  assert.equal(result.editorial_score, null);
});

test("preserva pontuação zero", async () => {
  const result = await repository.createIdea(payload(), mockDatabase([ideaRow("0.00")]));

  assert.equal(result.editorial_score, 0);
});

test("preserva pontuação máxima", async () => {
  const result = await repository.createIdea(payload(), mockDatabase([ideaRow("100.00")]));

  assert.equal(result.editorial_score, 100);
});

test("rejeita pontuação inválida retornada pelo banco", async () => {
  for (const score of ["invalid", "NaN", "-1", "101", Infinity]) {
    await assert.rejects(
      () => repository.createIdea(payload(), mockDatabase([ideaRow(score)])),
      /Pontuação editorial inválida/,
    );
  }
});

test("preserva os demais campos da pauta", async () => {
  const original = {
    ...ideaRow("87.75"),
    title: "Pauta original",
    research_context: {
      sources: [],
    },
    selection_context: {
      scores: {
        originality: 90,
      },
    },
  };

  const result = await repository.findIdeaById(IDEA_ID, BRAND_ID, mockDatabase([original]));

  assert.deepEqual(result, {
    ...original,
    editorial_score: 87.75,
  });

  assert.equal(original.editorial_score, "87.75");
});
