const test = require("node:test");
const assert = require("node:assert/strict");

const {
  POST_FORMATS,
  POST_STATUSES,
  TEXT_FIELDS,
  validatePostCreation,
} = require("../api/validators/content-posts.validator");

const BRAND_ID = "10000000-0000-4000-8000-000000000001";

const IDEA_ID = "10000000-0000-4000-8000-000000000002";

const BRAND_KIT_ID = "10000000-0000-4000-8000-000000000003";

const OTHER_ID = "10000000-0000-4000-8000-000000000004";

function payload(overrides = {}) {
  return {
    brand_id: BRAND_ID,
    ...overrides,
  };
}

function expectValid(body) {
  const result = validatePostCreation(body);

  assert.equal(result.error, null, result.error ?? undefined);

  assert.ok(result.data);

  return result.data;
}

function expectInvalid(body, pattern) {
  const result = validatePostCreation(body);

  assert.equal(result.data, null);

  assert.ok(result.error);

  if (pattern) {
    assert.match(result.error, pattern);
  }
}

/**
 * ============================================================
 * COMPATIBILIDADE COM O WORKFLOW LEGADO
 * ============================================================
 */

test("aceita publicação legada somente com brand_id", () => {
  const result = expectValid(payload());

  assert.equal(result.brand_id, BRAND_ID);

  assert.equal(result.idea_id, null);

  assert.equal(result.brand_kit_id, null);
});

test("aplica formato padrão CAROUSEL", () => {
  const result = expectValid(payload());

  assert.equal(result.format, "CAROUSEL");
});

test("aplica status padrão DRAFT", () => {
  const result = expectValid(payload());

  assert.equal(result.status, "DRAFT");
});

test("aceita payload completo do workflow legado", () => {
  const input = payload({
    format: "CAROUSEL",
    title: "Atendimento organizado",
    hook: "Sua equipe perde oportunidades?",
    caption: "Legenda da publicação.",
    cta: "Conheça o AssertChat",
    objective: "educacao",
    status: "DRAFT",
    generation_model: "groq",
    workflow_version: "v1",
  });

  const result = expectValid(input);

  for (const [field, value] of Object.entries(input)) {
    assert.equal(result[field], value);
  }
});

/**
 * ============================================================
 * VALIDACAO DO CORPO
 * ============================================================
 */

test("rejeita corpo que não seja objeto", () => {
  for (const value of [null, undefined, [], "texto", 123, true]) {
    expectInvalid(value, /objeto/);
  }
});

test("rejeita brand_id ausente", () => {
  expectInvalid({}, /brand_id/);
});

test("rejeita brand_id inválido", () => {
  for (const value of [null, "", "marca-invalida", 123]) {
    expectInvalid(
      payload({
        brand_id: value,
      }),
      /brand_id/,
    );
  }
});

test("normaliza identificadores UUID para minúsculas", () => {
  const uuid = "ABCDEF00-0000-4000-8000-000000000001";

  const result = expectValid(
    payload({
      brand_id: uuid,
      idea_id: uuid,
      brand_kit_id: uuid,
    }),
  );

  assert.equal(result.brand_id, uuid.toLowerCase());

  assert.equal(result.idea_id, uuid.toLowerCase());

  assert.equal(result.brand_kit_id, uuid.toLowerCase());
});

/**
 * ============================================================
 * IDENTIFICADORES DE PAUTAS
 * ============================================================
 */

test("aceita idea_id como identificador oficial", () => {
  const result = expectValid(
    payload({
      idea_id: IDEA_ID,
    }),
  );

  assert.equal(result.idea_id, IDEA_ID);
});

test("aceita ideia_id para compatibilidade legada", () => {
  const result = expectValid(
    payload({
      ideia_id: IDEA_ID,
    }),
  );

  assert.equal(result.idea_id, IDEA_ID);

  assert.equal(result.ideia_id, undefined);
});

test("aceita os dois identificadores quando iguais", () => {
  const result = expectValid(
    payload({
      idea_id: IDEA_ID,
      ideia_id: IDEA_ID,
    }),
  );

  assert.equal(result.idea_id, IDEA_ID);
});

test("rejeita identificadores de pauta divergentes", () => {
  expectInvalid(
    payload({
      idea_id: IDEA_ID,
      ideia_id: OTHER_ID,
    }),
    /valores diferentes/,
  );
});

test("rejeita divergência entre UUID e null", () => {
  expectInvalid(
    payload({
      idea_id: IDEA_ID,
      ideia_id: null,
    }),
    /valores diferentes/,
  );
});

test("aceita os dois identificadores nulos", () => {
  const result = expectValid(
    payload({
      idea_id: null,
      ideia_id: null,
    }),
  );

  assert.equal(result.idea_id, null);
});

test("rejeita idea_id inválido", () => {
  expectInvalid(
    payload({
      idea_id: "pauta-invalida",
    }),
    /idea_id/,
  );
});

test("rejeita ideia_id legado inválido", () => {
  expectInvalid(
    payload({
      ideia_id: "pauta-invalida",
    }),
    /ideia_id/,
  );
});

/**
 * ============================================================
 * BRAND KIT
 * ============================================================
 */

test("aceita Brand Kit informado", () => {
  const result = expectValid(
    payload({
      brand_kit_id: BRAND_KIT_ID,
    }),
  );

  assert.equal(result.brand_kit_id, BRAND_KIT_ID);
});

test("permite ausência de Brand Kit", () => {
  const result = expectValid(
    payload({
      idea_id: IDEA_ID,
    }),
  );

  assert.equal(result.brand_kit_id, null);
});

test("rejeita Brand Kit inválido", () => {
  expectInvalid(
    payload({
      brand_kit_id: "kit-invalido",
    }),
    /brand_kit_id/,
  );
});

/**
 * ============================================================
 * FORMATOS
 * ============================================================
 */

test("aceita todos os formatos previstos no PostgreSQL", () => {
  for (const format of POST_FORMATS) {
    const result = expectValid(payload({ format }));

    assert.equal(result.format, format);
  }
});

test("rejeita formato não permitido", () => {
  for (const format of ["VIDEO", "carousel", "", 123]) {
    expectInvalid(payload({ format }), /format/);
  }
});

test("utiliza formato padrão quando informado null", () => {
  const result = expectValid(
    payload({
      format: null,
    }),
  );

  assert.equal(result.format, "CAROUSEL");
});

/**
 * ============================================================
 * STATUS
 * ============================================================
 */

test("preserva estados permitidos para publicações legadas", () => {
  for (const status of POST_STATUSES) {
    const result = expectValid(payload({ status }));

    assert.equal(result.status, status);
  }
});

test("rejeita estados não previstos", () => {
  for (const status of ["USED", "INVALID", "draft", "", 123]) {
    expectInvalid(payload({ status }), /status/);
  }
});

test("publicação vinculada inicia como DRAFT", () => {
  const result = expectValid(
    payload({
      idea_id: IDEA_ID,
    }),
  );

  assert.equal(result.status, "DRAFT");
});

test("rejeita status diferente de DRAFT quando há pauta", () => {
  for (const status of POST_STATUSES) {
    if (status === "DRAFT") {
      continue;
    }

    expectInvalid(
      payload({
        idea_id: IDEA_ID,
        status,
      }),
      /devem iniciar com status DRAFT/,
    );
  }
});

test("aplica status padrão quando informado null", () => {
  const result = expectValid(
    payload({
      status: null,
    }),
  );

  assert.equal(result.status, "DRAFT");
});

/**
 * ============================================================
 * METADADOS EDITORIAIS
 * ============================================================
 */

test("aceita todos os metadados editoriais", () => {
  const input = payload({
    idea_id: IDEA_ID,
    brand_kit_id: BRAND_KIT_ID,
    objective: "educacao",
    title: "Atendimento inteligente",
    hook: "Quantas oportunidades você perde?",
    caption: "Legenda contextual.",
    cta: "Conheça nossa plataforma.",
    content_angle: "Impacto da demora",
    hook_type: "pergunta",
    content_structure: "problema_solucao",
    target_audience: "Gestores de atendimento",
    key_message: "Organização melhora o atendimento.",
    visual_style: "editorial_moderno",
    generation_model: "groq",
    prompt_version: "v2",
    workflow_version: "v2",
  });

  const result = expectValid(input);

  for (const [field, value] of Object.entries(input)) {
    assert.equal(result[field], value);
  }
});

test("preserva campos textuais opcionais nulos", () => {
  const result = expectValid(payload());

  for (const field of Object.keys(TEXT_FIELDS)) {
    assert.equal(result[field], null);
  }
});

test("aceita campos textuais explicitamente nulos", () => {
  const fields = Object.fromEntries(Object.keys(TEXT_FIELDS).map((field) => [field, null]));

  const result = expectValid(payload(fields));

  for (const field of Object.keys(TEXT_FIELDS)) {
    assert.equal(result[field], null);
  }
});

test("preserva strings vazias por compatibilidade", () => {
  const result = expectValid(
    payload({
      title: "",
      caption: "",
      cta: "",
    }),
  );

  assert.equal(result.title, "");
  assert.equal(result.caption, "");
  assert.equal(result.cta, "");
});

test("preserva espaços e quebras de linha da legenda", () => {
  const caption = "Primeiro parágrafo.\n\nSegundo parágrafo.\n\n#atendimento";

  const result = expectValid(
    payload({
      caption,
      title: "  Título original  ",
    }),
  );

  assert.equal(result.caption, caption);

  assert.equal(result.title, "  Título original  ");
});

test("rejeita tipos inválidos nos campos textuais", () => {
  for (const field of Object.keys(TEXT_FIELDS)) {
    for (const value of [123, true, [], {}]) {
      expectInvalid(
        payload({
          [field]: value,
        }),
        new RegExp(field),
      );
    }
  }
});

/**
 * ============================================================
 * LIMITES DO POSTGRESQL
 * ============================================================
 */

test("aceita os limites máximos das colunas varchar", () => {
  for (const [field, maxLength] of Object.entries(TEXT_FIELDS)) {
    if (maxLength === null) {
      continue;
    }

    const result = expectValid(
      payload({
        [field]: "a".repeat(maxLength),
      }),
    );

    assert.equal(result[field].length, maxLength);
  }
});

test("rejeita valores superiores aos limites das colunas", () => {
  for (const [field, maxLength] of Object.entries(TEXT_FIELDS)) {
    if (maxLength === null) {
      continue;
    }

    expectInvalid(
      payload({
        [field]: "a".repeat(maxLength + 1),
      }),
      new RegExp(field),
    );
  }
});

test("contabiliza caracteres Unicode corretamente", () => {
  const title = "🚀".repeat(255);

  const result = expectValid(payload({ title }));

  assert.equal(result.title, title);

  expectInvalid(
    payload({
      title: "🚀".repeat(256),
    }),
    /title/,
  );
});

test("não impõe limite varchar às colunas text", () => {
  const text = "a".repeat(10000);

  const result = expectValid(
    payload({
      hook: text,
      caption: text,
      cta: text,
      key_message: text,
    }),
  );

  assert.equal(result.caption, text);

  assert.equal(result.key_message, text);
});

/**
 * ============================================================
 * CARACTERES INVALIDOS
 * ============================================================
 */

test("rejeita caracteres nulos incompatíveis com PostgreSQL", () => {
  for (const field of Object.keys(TEXT_FIELDS)) {
    expectInvalid(
      payload({
        [field]: "texto\u0000invalido",
      }),
      /caracteres inválidos/,
    );
  }
});

test("rejeita sequências Unicode inválidas", () => {
  for (const value of ["\ud800", "\udfff"]) {
    expectInvalid(
      payload({
        caption: value,
      }),
      /caracteres inválidos/,
    );
  }
});

/**
 * ============================================================
 * SEGURANCA E NORMALIZACAO
 * ============================================================
 */

test("não encaminha campos adicionais ao service", () => {
  const result = expectValid(
    payload({
      id: OTHER_ID,
      created_at: "2026-12-11",
      updated_at: "2026-12-11",
      published_at: "2026-12-11",
      scheduled_at: "2026-12-11",
      editorial_score: 100,
      campo_desconhecido: "teste",
    }),
  );

  for (const field of [
    "id",
    "created_at",
    "updated_at",
    "published_at",
    "scheduled_at",
    "editorial_score",
    "campo_desconhecido",
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(result, field), false);
  }
});

test("não modifica o objeto original recebido", () => {
  const input = payload({
    ideia_id: IDEA_ID,
    caption: "Legenda original.",
  });

  const original = structuredClone(input);

  expectValid(input);

  assert.deepEqual(input, original);
});
