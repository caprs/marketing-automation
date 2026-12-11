const { isUuid } = require("../helpers/uuid");

const IDEA_STATUSES = Object.freeze(["DRAFT", "APPROVED", "USED", "REJECTED"]);

const BRAND_EXPOSURES = Object.freeze(["direct", "contextual", "institutional"]);

const REQUIRED_TEXT_FIELDS = Object.freeze({
  title: 255,
  topic: 150,
  editorial_pillar: 100,
  objective: 100,
  editorial_category: 50,
  brand_exposure: 30,
  source: 50,
});

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const MAX_HISTORY_DAYS = 365;

const MAX_POSTGRES_INTEGER = 2147483647;
const MIN_POSTGRES_INTEGER = -2147483648;

/**
 * ============================================================
 * HELPERS DE VALIDACAO
 * ============================================================
 */

function isObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function hasField(object, field) {
  return Object.prototype.hasOwnProperty.call(object, field);
}

function validateText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    return `${field} é obrigatório e deve ser um texto.`;
  }

  if (value.includes("\u0000")) {
    return `${field} contém caracteres inválidos.`;
  }

  if ([...value.trim()].length > maxLength) {
    return `${field} deve possuir no máximo ${maxLength} caracteres.`;
  }

  return null;
}

function isValidDateTime(value) {
  if (typeof value !== "string") {
    return false;
  }

  // Exige data, horario e fuso explicito.
  const pattern =
    /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

  const match = value.match(pattern);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

  const daysPerMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  if (day > daysPerMonth[month - 1]) {
    return false;
  }

  return Number.isFinite(Date.parse(value));
}

function parseQueryInteger(value, field, min, max) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return {
      error: `${field} deve ser um número inteiro.`,
    };
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return {
      error: `${field} deve estar entre ${min} e ${max}.`,
    };
  }

  return {
    error: null,
    value: parsed,
  };
}

function invalid(message) {
  return {
    error: message,
    data: null,
  };
}

function valid(data) {
  return {
    error: null,
    data,
  };
}

/**
 * ============================================================
 * POST /api/content-ideas
 * ============================================================
 */

function validateIdeaCreation(body) {
  if (!isObject(body)) {
    return invalid("O corpo da requisição deve ser um objeto JSON.");
  }

  // A pauta sempre nasce como DRAFT.
  if (hasField(body, "status") && body.status !== "DRAFT") {
    return invalid("Uma nova pauta deve possuir status DRAFT.");
  }

  if (!isUuid(body.brand_id)) {
    return invalid("brand_id inválido.");
  }

  if (!isUuid(body.brand_kit_id)) {
    return invalid("brand_kit_id inválido.");
  }

  // Campos textuais obrigatorios.
  for (const [field, maxLength] of Object.entries(REQUIRED_TEXT_FIELDS)) {
    const error = validateText(body[field], field, maxLength);

    if (error) {
      return invalid(error);
    }
  }

  const brandExposure = body.brand_exposure.trim();

  if (!BRAND_EXPOSURES.includes(brandExposure)) {
    return invalid("brand_exposure deve ser direct, contextual ou institutional.");
  }

  // Contexto de pesquisa.
  if (body.research_context != null && !isObject(body.research_context)) {
    return invalid("research_context deve ser um objeto JSON.");
  }

  // Contexto de selecao.
  if (body.selection_context != null && !isObject(body.selection_context)) {
    return invalid("selection_context deve ser um objeto JSON.");
  }

  // Pontuacao editorial.
  if (body.editorial_score != null) {
    if (
      typeof body.editorial_score !== "number" ||
      !Number.isFinite(body.editorial_score) ||
      body.editorial_score < 0 ||
      body.editorial_score > 100
    ) {
      return invalid("editorial_score deve ser um número entre 0 e 100.");
    }

    if (!isObject(body.selection_context)) {
      return invalid("selection_context é obrigatório quando editorial_score é informado.");
    }
  }

  // Prioridade.
  const priority = body.priority ?? 0;

  if (!Number.isInteger(priority) || priority < MIN_POSTGRES_INTEGER || priority > MAX_POSTGRES_INTEGER) {
    return invalid("priority deve ser um número inteiro válido.");
  }

  // Planejamento editorial futuro.
  if (body.scheduled_for != null && !isValidDateTime(body.scheduled_for)) {
    return invalid("scheduled_for deve ser uma data ISO 8601 válida com fuso horário.");
  }

  /**
   * Normaliza somente os campos permitidos.
   * Campos adicionais nao sao encaminhados ao repository.
   */

  return valid({
    brand_id: body.brand_id.toLowerCase(),
    brand_kit_id: body.brand_kit_id.toLowerCase(),

    title: body.title.trim(),
    topic: body.topic.trim(),
    editorial_pillar: body.editorial_pillar.trim(),
    objective: body.objective.trim(),

    editorial_category: body.editorial_category.trim(),
    brand_exposure: brandExposure,

    source: body.source.trim(),

    research_context: body.research_context ?? null,
    editorial_score: body.editorial_score ?? null,
    selection_context: body.selection_context ?? null,

    priority,

    scheduled_for: body.scheduled_for ?? null,

    status: "DRAFT",
  });
}

/**
 * ============================================================
 * GET /api/content-ideas
 * ============================================================
 */

function validateIdeaList(query) {
  if (!isObject(query)) {
    return invalid("Parâmetros de consulta inválidos.");
  }

  if (!isUuid(query.brand_id)) {
    return invalid("brand_id inválido ou ausente.");
  }

  if (query.brand_kit_id !== undefined && !isUuid(query.brand_kit_id)) {
    return invalid("brand_kit_id inválido.");
  }

  if (query.status !== undefined && !IDEA_STATUSES.includes(query.status)) {
    return invalid("status inválido.");
  }

  if (query.editorial_category !== undefined) {
    const error = validateText(query.editorial_category, "editorial_category", 50);

    if (error) {
      return invalid(error);
    }
  }

  if (query.editorial_pillar !== undefined) {
    const error = validateText(query.editorial_pillar, "editorial_pillar", 100);

    if (error) {
      return invalid(error);
    }
  }

  if (query.brand_exposure !== undefined && !BRAND_EXPOSURES.includes(query.brand_exposure)) {
    return invalid("brand_exposure inválido.");
  }

  let days = null;
  let limit = DEFAULT_LIMIT;
  let offset = 0;

  if (query.days !== undefined) {
    const result = parseQueryInteger(query.days, "days", 1, MAX_HISTORY_DAYS);

    if (result.error) {
      return invalid(result.error);
    }

    days = result.value;
  }

  if (query.limit !== undefined) {
    const result = parseQueryInteger(query.limit, "limit", 1, MAX_LIMIT);

    if (result.error) {
      return invalid(result.error);
    }

    limit = result.value;
  }

  if (query.offset !== undefined) {
    const result = parseQueryInteger(query.offset, "offset", 0, MAX_POSTGRES_INTEGER);

    if (result.error) {
      return invalid(result.error);
    }

    offset = result.value;
  }

  return valid({
    brand_id: query.brand_id.toLowerCase(),

    brand_kit_id: query.brand_kit_id?.toLowerCase() ?? null,

    status: query.status ?? null,

    editorial_category: query.editorial_category?.trim() ?? null,

    editorial_pillar: query.editorial_pillar?.trim() ?? null,

    brand_exposure: query.brand_exposure ?? null,

    days,
    limit,
    offset,
  });
}

/**
 * ============================================================
 * PATCH /api/content-ideas/:id/status
 * ============================================================
 */

function validateIdeaStatusUpdate(ideaId, body) {
  if (!isUuid(ideaId)) {
    return invalid("id da pauta inválido.");
  }

  if (!isObject(body)) {
    return invalid("O corpo da requisição deve ser um objeto JSON.");
  }

  if (!isUuid(body.brand_id)) {
    return invalid("brand_id inválido.");
  }

  if (!IDEA_STATUSES.includes(body.status)) {
    return invalid("status inválido.");
  }

  // USED sera definido posteriormente
  // pela operacao transacional de criacao do post.

  if (body.status === "USED") {
    return invalid("O status USED não pode ser definido diretamente.");
  }

  return valid({
    id: ideaId.toLowerCase(),
    brand_id: body.brand_id.toLowerCase(),
    status: body.status,
  });
}

module.exports = {
  IDEA_STATUSES,
  BRAND_EXPOSURES,

  validateIdeaCreation,
  validateIdeaList,
  validateIdeaStatusUpdate,
};
