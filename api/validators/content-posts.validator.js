const { isUuid } = require("../helpers/uuid");

/**
 * Formatos permitidos pela estrutura do PostgreSQL.
 */
const POST_FORMATS = Object.freeze(["CAROUSEL", "STATIC", "REEL", "STORY"]);

/**
 * Estados permitidos pela estrutura do PostgreSQL.
 */
const POST_STATUSES = Object.freeze([
  "DRAFT",
  "GENERATING",
  "GENERATED",
  "QA_PENDING",
  "QA_FAILED",
  "REVIEW_PENDING",
  "APPROVED",
  "REJECTED",
  "SCHEDULED",
  "PUBLISHED",
  "FAILED",
]);

/**
 * Campos textuais aceitos na criação de publicações.
 *
 * Valores nulos representam colunas do tipo TEXT,
 * sem limite específico definido pelo PostgreSQL.
 */
const TEXT_FIELDS = Object.freeze({
  objective: 100,
  title: 255,
  hook: null,
  caption: null,
  cta: null,
  content_angle: 150,
  hook_type: 100,
  content_structure: 150,
  target_audience: 150,
  key_message: null,
  visual_style: 50,
  generation_model: 100,
  prompt_version: 50,
  workflow_version: 50,
});

/**
 * Verifica se o valor representa um objeto simples.
 */
function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Verifica se o campo pertence diretamente ao objeto.
 */
function hasField(object, field) {
  return Object.prototype.hasOwnProperty.call(object, field);
}

/**
 * Retorno padronizado de validação inválida.
 */
function invalid(message) {
  return {
    error: message,
    data: null,
  };
}

/**
 * Retorno padronizado de validação válida.
 */
function valid(data) {
  return {
    error: null,
    data,
  };
}

/**
 * Verifica caracteres incompatíveis com PostgreSQL.
 *
 * Também identifica sequências Unicode inválidas
 * que poderiam ser substituídas silenciosamente
 * durante a codificação UTF-8.
 */
function hasInvalidCharacters(value) {
  if (value.includes("\u0000")) {
    return true;
  }

  for (const character of value) {
    const codePoint = character.codePointAt(0);

    if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      return true;
    }
  }

  return false;
}

/**
 * Valida identificadores opcionais.
 */
function validateOptionalUuid(value, field) {
  if (value === undefined || value === null) {
    return {
      error: null,
      value: null,
    };
  }

  if (!isUuid(value)) {
    return {
      error: `${field} inválido.`,
      value: null,
    };
  }

  return {
    error: null,
    value: value.toLowerCase(),
  };
}

/**
 * Normaliza o identificador oficial da pauta.
 *
 * idea_id: campo oficial.
 * ideia_id: campo legado.
 *
 * Caso ambos sejam informados, devem representar
 * o mesmo identificador.
 */
function normalizeIdeaId(body) {
  const official = validateOptionalUuid(body.idea_id, "idea_id");

  if (official.error) {
    return official;
  }

  const legacy = validateOptionalUuid(body.ideia_id, "ideia_id");

  if (legacy.error) {
    return legacy;
  }

  if (hasField(body, "idea_id") && hasField(body, "ideia_id") && official.value !== legacy.value) {
    return {
      error: "idea_id e ideia_id não podem possuir valores diferentes.",
      value: null,
    };
  }

  return {
    error: null,
    value: official.value ?? legacy.value ?? null,
  };
}

/**
 * Valida um campo textual opcional.
 *
 * Os textos são preservados conforme recebidos,
 * incluindo espaços e quebras de linha.
 */
function validateOptionalText(value, field, maxLength) {
  if (value === undefined || value === null) {
    return {
      error: null,
      value: null,
    };
  }

  if (typeof value !== "string") {
    return {
      error: `${field} deve ser uma string.`,
      value: null,
    };
  }

  if (hasInvalidCharacters(value)) {
    return {
      error: `${field} contém caracteres inválidos.`,
      value: null,
    };
  }

  if (maxLength !== null && [...value].length > maxLength) {
    return {
      error: `${field} deve possuir no máximo ${maxLength} caracteres.`,
      value: null,
    };
  }

  return {
    error: null,
    value,
  };
}

/**
 * Valida o formato da publicação.
 */
function validateFormat(value) {
  const format = value ?? "CAROUSEL";

  if (typeof format !== "string" || !POST_FORMATS.includes(format)) {
    return {
      error: "format inválido.",
      value: null,
    };
  }

  return {
    error: null,
    value: format,
  };
}

/**
 * Valida o estado inicial da publicação.
 *
 * Publicações legadas preservam os estados
 * anteriormente aceitos pelo PostgreSQL.
 *
 * Publicações vinculadas a pautas devem iniciar
 * obrigatoriamente como DRAFT.
 */
function validateStatus(value, ideaId) {
  const status = value ?? "DRAFT";

  if (typeof status !== "string" || !POST_STATUSES.includes(status)) {
    return {
      error: "status inválido.",
      value: null,
    };
  }

  if (ideaId && status !== "DRAFT") {
    return {
      error: "Publicações vinculadas a pautas devem iniciar com status DRAFT.",
      value: null,
    };
  }

  return {
    error: null,
    value: status,
  };
}

/**
 * Validação principal da criação de publicações.
 */
function validatePostCreation(body) {
  if (!isObject(body)) {
    return invalid("O corpo da requisição deve ser um objeto.");
  }

  if (!isUuid(body.brand_id)) {
    return invalid("brand_id inválido.");
  }

  const ideaId = normalizeIdeaId(body);

  if (ideaId.error) {
    return invalid(ideaId.error);
  }

  const brandKitId = validateOptionalUuid(body.brand_kit_id, "brand_kit_id");

  if (brandKitId.error) {
    return invalid(brandKitId.error);
  }

  const format = validateFormat(body.format);

  if (format.error) {
    return invalid(format.error);
  }

  const status = validateStatus(body.status, ideaId.value);

  if (status.error) {
    return invalid(status.error);
  }

  const normalized = {
    brand_id: body.brand_id.toLowerCase(),

    idea_id: ideaId.value,

    brand_kit_id: brandKitId.value,

    format: format.value,

    status: status.value,
  };

  /**
   * Encaminha exclusivamente campos conhecidos.
   */
  for (const [field, maxLength] of Object.entries(TEXT_FIELDS)) {
    const result = validateOptionalText(body[field], field, maxLength);

    if (result.error) {
      return invalid(result.error);
    }

    normalized[field] = result.value;
  }

  return valid(normalized);
}

module.exports = {
  POST_FORMATS,
  POST_STATUSES,
  TEXT_FIELDS,
  validatePostCreation,
};
