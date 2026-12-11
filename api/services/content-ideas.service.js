const pool = require("../config/database");

const repository = require("../repositories/content-ideas.repository");

const { BRAND_EXPOSURES } = require("../validators/content-ideas.validator");

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Erro de negócio do módulo de pautas editoriais.
 *
 * O controller utilizará statusCode e code
 * para construir as respostas HTTP.
 */
class ContentIdeaError extends Error {
  constructor(statusCode, code, message) {
    super(message);

    this.name = "ContentIdeaError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function fail(statusCode, code, message) {
  throw new ContentIdeaError(statusCode, code, message);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFC")
    .trim()
    .toLowerCase();
}

function roundScore(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * ============================================================
 * TRANSACOES
 * ============================================================
 */

async function withTransaction(database, callback) {
  const client = await database.connect();

  let transactionStarted = false;
  let releaseError;

  try {
    await client.query("BEGIN");

    transactionStarted = true;

    const result = await callback(client);

    await client.query("COMMIT");

    transactionStarted = false;

    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        // Descarta uma conexão cujo rollback falhou.
        releaseError = rollbackError;

        console.error("Falha ao reverter transação de pauta editorial.");
      }
    } else {
      releaseError = error;
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}

/**
 * ============================================================
 * POLITICA EDITORIAL
 * ============================================================
 */

function getEditorialStrategy(brandKit) {
  const strategy = brandKit?.data?.editorial_strategy;

  if (
    !isObject(strategy) ||
    !Array.isArray(strategy.categories) ||
    strategy.categories.length === 0 ||
    !Array.isArray(brandKit.data.editorial_pillars) ||
    !isObject(brandKit.data.research_rules)
  ) {
    fail(409, "EDITORIAL_POLICY_UNAVAILABLE", "O Brand Kit não possui uma política editorial compatível.");
  }

  return strategy;
}

function validateEditorialPolicy(idea, brandKit) {
  const strategy = getEditorialStrategy(brandKit);

  /**
   * Categoria editorial.
   */
  const category = strategy.categories.find((item) => item.id === idea.editorial_category);

  if (!category) {
    fail(400, "INVALID_EDITORIAL_CATEGORY", "A categoria editorial não está prevista no Brand Kit.");
  }

  /**
   * Objetivo editorial.
   */
  if (!hasText(category.objective)) {
    fail(409, "INVALID_EDITORIAL_POLICY", "A categoria não possui um objetivo configurado.");
  }

  if (idea.objective !== category.objective) {
    fail(400, "INVALID_EDITORIAL_OBJECTIVE", `A categoria ${category.id} exige o objetivo ${category.objective}.`);
  }

  /**
   * Pilar editorial.
   *
   * Os tópicos do Brand Kit são referências
   * temáticas, não uma lista fechada de pautas.
   */
  const pillars = brandKit.data.editorial_pillars;

  const pillar = pillars.find((item) => normalizeText(item.name) === normalizeText(idea.editorial_pillar));

  if (!pillar) {
    fail(400, "INVALID_EDITORIAL_PILLAR", "O pilar editorial não está previsto no Brand Kit.");
  }

  /**
   * Exposição comercial.
   */
  if (!BRAND_EXPOSURES.includes(idea.brand_exposure)) {
    fail(400, "INVALID_BRAND_EXPOSURE", "A exposição comercial informada é inválida.");
  }

  const exposureTargets = strategy.brand_exposure_targets;

  if (!isObject(exposureTargets) || !Object.prototype.hasOwnProperty.call(exposureTargets, idea.brand_exposure)) {
    fail(400, "BRAND_EXPOSURE_NOT_ALLOWED", "A exposição comercial não está prevista na política editorial.");
  }

  // Categorias com exposição explicitamente definida.
  if (category.brand_exposure && idea.brand_exposure !== category.brand_exposure) {
    fail(400, "BRAND_EXPOSURE_MISMATCH", `A categoria ${category.id} exige exposição ${category.brand_exposure}.`);
  }

  /**
   * Compatibilidade com a política editorial V2.
   *
   * Na versão atual, categorias sem exposição
   * explícita permitem contextual ou institutional.
   *
   * Não interpretamos textos das rotation_rules
   * automaticamente.
   */
  if (strategy.policy_version === 2 && !category.brand_exposure && idea.brand_exposure === "direct") {
    fail(400, "BRAND_EXPOSURE_MISMATCH", "A exposição direta não é permitida para esta categoria.");
  }

  return {
    ...idea,

    editorial_pillar: pillar.name,

    editorial_category: category.id,

    objective: category.objective,
  };
}

/**
 * ============================================================
 * FONTES E PESQUISAS
 * ============================================================
 */

function isValidHttpUrl(value) {
  if (!hasText(value)) {
    return false;
  }

  try {
    const url = new URL(value);

    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function parseSourceDate(value, field) {
  if (!hasText(value)) {
    fail(400, "INVALID_SOURCE_DATE", `${field} deve possuir uma data válida.`);
  }

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/,
  );

  if (!match) {
    fail(400, "INVALID_SOURCE_DATE", `${field} deve utilizar o formato ISO 8601.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  if (year < 1 || month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]) {
    fail(400, "INVALID_SOURCE_DATE", `${field} contém uma data inexistente.`);
  }

  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    fail(400, "INVALID_SOURCE_DATE", `${field} deve possuir uma data válida.`);
  }

  return timestamp;
}

function validateResearchSource(source, requiredMetadata, now) {
  if (!isObject(source)) {
    fail(400, "INVALID_RESEARCH_SOURCE", "Cada fonte deve ser um objeto JSON.");
  }

  /**
   * Metadados obrigatórios definidos pelo Brand Kit.
   */
  for (const field of requiredMetadata) {
    if (!Object.prototype.hasOwnProperty.call(source, field) || source[field] == null) {
      fail(400, "MISSING_SOURCE_METADATA", `O campo ${field} é obrigatório nas fontes.`);
    }

    if (field !== "supported_claims" && !hasText(source[field])) {
      fail(400, "INVALID_SOURCE_METADATA", `O campo ${field} deve possuir um texto válido.`);
    }
  }

  if (source.title !== undefined && !hasText(source.title)) {
    fail(400, "INVALID_SOURCE_TITLE", "O título da fonte é inválido.");
  }

  if (source.publisher !== undefined && !hasText(source.publisher)) {
    fail(400, "INVALID_SOURCE_PUBLISHER", "O publicador da fonte é inválido.");
  }

  if (!isValidHttpUrl(source.url)) {
    fail(400, "INVALID_SOURCE_URL", "A URL da fonte deve utilizar HTTP ou HTTPS.");
  }

  if (
    !Array.isArray(source.supported_claims) ||
    source.supported_claims.length === 0 ||
    !source.supported_claims.every(hasText)
  ) {
    fail(400, "INVALID_SUPPORTED_CLAIMS", "A fonte deve identificar as afirmações que sustenta.");
  }

  const publishedAt = parseSourceDate(source.published_at, "published_at");

  const retrievedAt = parseSourceDate(source.retrieved_at, "retrieved_at");

  if (publishedAt > now || retrievedAt > now) {
    fail(400, "SOURCE_DATE_IN_FUTURE", "As datas da fonte não podem estar no futuro.");
  }

  if (retrievedAt < publishedAt) {
    fail(400, "INVALID_SOURCE_CHRONOLOGY", "A consulta da fonte não pode ser anterior à publicação.");
  }

  return {
    ...source,

    title: source.title?.trim(),
    publisher: source.publisher?.trim(),
    url: source.url.trim(),

    supported_claims: source.supported_claims.map((claim) => claim.trim()),
  };
}

function validateResearchContext(idea, brandKit, now) {
  const rules = brandKit.data.research_rules;

  const context = idea.research_context;

  if (context != null && !isObject(context)) {
    fail(400, "INVALID_RESEARCH_CONTEXT", "research_context deve ser um objeto JSON.");
  }

  /**
   * Indicações explícitas do conteúdo pesquisado.
   *
   * Esses campos deverão ser enviados pelo n8n
   * quando a pauta depender de informações externas.
   */
  for (const field of ["has_statistics", "has_external_claims"]) {
    if (context?.[field] !== undefined && typeof context[field] !== "boolean") {
      fail(400, "INVALID_RESEARCH_FLAG", `${field} deve ser booleano.`);
    }
  }

  const requiredFor = rules.required_for;

  if (!Array.isArray(requiredFor)) {
    fail(409, "INVALID_RESEARCH_POLICY", "As regras de obrigatoriedade de pesquisa não estão configuradas.");
  }

  const requiresResearch =
    requiredFor.includes(idea.editorial_category) ||
    (context?.has_statistics === true && requiredFor.includes("estatísticas")) ||
    (context?.has_external_claims === true && requiredFor.includes("afirmações externas específicas"));

  const sources = context?.sources;

  if (sources != null && !Array.isArray(sources)) {
    fail(400, "INVALID_RESEARCH_SOURCES", "research_context.sources deve ser uma lista.");
  }

  if (requiresResearch && (!Array.isArray(sources) || sources.length === 0)) {
    fail(400, "RESEARCH_REQUIRED", "Esta pauta exige fontes de pesquisa.");
  }

  if (!sources || sources.length === 0) {
    return context ?? null;
  }

  if (rules.external_sources_allowed === false) {
    fail(400, "EXTERNAL_RESEARCH_NOT_ALLOWED", "A política editorial não permite fontes externas.");
  }

  const requiredMetadata = rules.source_metadata;

  if (!Array.isArray(requiredMetadata) || !requiredMetadata.every(hasText)) {
    fail(409, "INVALID_RESEARCH_POLICY", "Os metadados obrigatórios das fontes não estão configurados.");
  }

  const validatedSources = sources.map((source) => validateResearchSource(source, requiredMetadata, now));

  /**
   * Atualidade das notícias.
   *
   * Fontes históricas podem complementar
   * uma pauta, mas ao menos uma fonte precisa
   * estar dentro da janela máxima configurada.
   */
  if (idea.editorial_category === "noticias_tendencias") {
    const maxDays = rules.news_max_age_days;

    if (!Number.isInteger(maxDays) || maxDays < 1) {
      fail(409, "INVALID_NEWS_POLICY", "O limite de atualidade das notícias não está configurado.");
    }

    const hasRecentSource = validatedSources.some((source) => {
      const publishedAt = Date.parse(source.published_at);

      const age = now - publishedAt;

      return age <= maxDays * DAY_MS;
    });

    if (!hasRecentSource) {
      fail(400, "OUTDATED_NEWS", `A pauta deve possuir ao menos uma fonte publicada nos últimos ${maxDays} dias.`);
    }
  }

  return {
    ...context,

    sources: validatedSources,

    // A validação de estrutura não comprova
    // a veracidade do conteúdo publicado.
    verification_status: "metadata_validated",
  };
}

/**
 * ============================================================
 * PONTUACAO EDITORIAL
 * ============================================================
 */

function calculateEditorialScore(idea, strategy) {
  const context = idea.selection_context;

  const scores = context?.scores;

  const scoreRequested = idea.editorial_score != null || scores !== undefined;

  if (!scoreRequested) {
    return {
      editorial_score: null,
      selection_context: context ?? null,
    };
  }

  if (!isObject(scores)) {
    fail(400, "MISSING_SCORE_COMPONENTS", "Informe os componentes de pontuação em selection_context.scores.");
  }

  const weights = strategy.selection_weights;

  if (!isObject(weights) || Object.keys(weights).length === 0) {
    fail(409, "INVALID_SELECTION_WEIGHTS", "Os pesos de seleção editorial não estão configurados.");
  }

  const weightEntries = Object.entries(weights);

  const totalWeight = weightEntries.reduce((sum, [, weight]) => {
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
      fail(409, "INVALID_SELECTION_WEIGHTS", "A política possui pesos editoriais inválidos.");
    }

    return sum + weight;
  }, 0);

  if (Math.abs(totalWeight - 100) > 0.000001) {
    fail(409, "INVALID_SELECTION_WEIGHTS", "A soma dos pesos editoriais deve ser igual a 100.");
  }

  let weightedScore = 0;

  const normalizedScores = {};

  for (const [field, weight] of weightEntries) {
    const score = scores[field];

    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) {
      fail(400, "INVALID_SCORE_COMPONENT", `O componente ${field} deve possuir uma pontuação entre 0 e 100.`);
    }

    normalizedScores[field] = score;

    weightedScore += score * (weight / 100);
  }

  const finalScore = roundScore(weightedScore);

  return {
    editorial_score: finalScore,

    selection_context: {
      ...context,

      scores: normalizedScores,

      scoring: {
        method: "weighted_average",
        scale: "0-100",
        policy_version: strategy.policy_version,
        weights: { ...weights },

        provided_score: idea.editorial_score ?? null,

        calculated_score: finalScore,
      },
    },
  };
}

/**
 * ============================================================
 * SERVICE
 * ============================================================
 */

function createContentIdeasService({ database = pool, ideasRepository = repository, clock = Date.now } = {}) {
  /**
   * Criação de pauta editorial.
   */
  async function createIdea(idea) {
    return withTransaction(database, async (client) => {
      const brand = await ideasRepository.lockBrandById(idea.brand_id, client);

      if (!brand) {
        fail(404, "BRAND_NOT_FOUND", "Marca não encontrada.");
      }

      if (!brand.active) {
        fail(409, "BRAND_INACTIVE", "A marca está inativa.");
      }

      /**
       * Primeiro verificamos o pertencimento,
       * sem bloquear registros de outras marcas.
       */
      const existingKit = await ideasRepository.findBrandKitById(idea.brand_kit_id, client);

      if (!existingKit) {
        fail(404, "BRAND_KIT_NOT_FOUND", "Brand Kit não encontrado.");
      }

      if (existingKit.brand_id !== brand.id) {
        fail(409, "BRAND_KIT_MISMATCH", "O Brand Kit não pertence à marca informada.");
      }

      /**
       * Mantemos a ordem de bloqueio:
       * primeiro a marca, depois o Brand Kit.
       */
      const brandKit = await ideasRepository.lockBrandKitById(idea.brand_kit_id, client);

      if (!brandKit) {
        fail(404, "BRAND_KIT_NOT_FOUND", "Brand Kit não encontrado.");
      }

      if (brandKit.brand_id !== brand.id) {
        fail(409, "BRAND_KIT_MISMATCH", "O Brand Kit não pertence à marca informada.");
      }

      if (!brandKit.active) {
        fail(409, "BRAND_KIT_INACTIVE", "O Brand Kit não está mais ativo. Recarregue a política editorial.");
      }

      const strategy = getEditorialStrategy(brandKit);

      const normalizedIdea = validateEditorialPolicy(idea, brandKit);

      const researchContext = validateResearchContext(normalizedIdea, brandKit, clock());

      const scoring = calculateEditorialScore(normalizedIdea, strategy);

      const created = await ideasRepository.createIdea(
        {
          ...normalizedIdea,

          research_context: researchContext,

          editorial_score: scoring.editorial_score,

          selection_context: scoring.selection_context,

          status: "DRAFT",
        },
        client,
      );

      return created;
    });
  }

  /**
   * Consulta de pautas editoriais.
   */
  async function listIdeas(filters) {
    const brand = await ideasRepository.findBrandById(filters.brand_id);

    if (!brand) {
      fail(404, "BRAND_NOT_FOUND", "Marca não encontrada.");
    }

    /**
     * Consultas históricas continuam disponíveis,
     * mesmo quando a marca está inativa.
     */
    if (filters.brand_kit_id) {
      const brandKit = await ideasRepository.findBrandKitById(filters.brand_kit_id);

      if (!brandKit) {
        fail(404, "BRAND_KIT_NOT_FOUND", "Brand Kit não encontrado.");
      }

      if (brandKit.brand_id !== brand.id) {
        fail(409, "BRAND_KIT_MISMATCH", "O Brand Kit não pertence à marca informada.");
      }
    }

    const result = await ideasRepository.listIdeas(filters);

    return {
      brand_id: filters.brand_id,
      total: result.total,
      limit: filters.limit ?? 20,
      offset: filters.offset ?? 0,
      ideas: result.ideas,
    };
  }

  /**
   * Atualização do status da pauta.
   */
  async function updateIdeaStatus({ id, brand_id, status }) {
    const transitions = {
      DRAFT: ["APPROVED", "REJECTED"],

      APPROVED: ["REJECTED"],

      REJECTED: [],

      USED: [],
    };

    if (!Object.prototype.hasOwnProperty.call(transitions, status)) {
      fail(400, "INVALID_IDEA_STATUS", "Status de pauta inválido.");
    }

    if (status === "USED") {
      fail(400, "DIRECT_USED_NOT_ALLOWED", "O status USED deve ser definido pela vinculação da pauta ao post.");
    }

    return withTransaction(database, async (client) => {
      const currentIdea = await ideasRepository.lockIdeaById(id, brand_id, client);

      if (!currentIdea) {
        fail(404, "IDEA_NOT_FOUND", "Pauta editorial não encontrada.");
      }

      /**
       * Idempotência.
       *
       * Uma repetição não deve modificar
       * updated_at.
       */
      if (currentIdea.status === status) {
        return {
          changed: false,
          idea: currentIdea,
        };
      }

      const allowed = transitions[currentIdea.status] ?? [];

      if (!allowed.includes(status)) {
        fail(
          409,
          "INVALID_STATUS_TRANSITION",
          `Não é permitido alterar uma pauta de ${currentIdea.status} para ${status}.`,
        );
      }

      const updated = await ideasRepository.updateIdeaStatus(
        {
          id,
          brand_id,

          current_status: currentIdea.status,

          status,
        },
        client,
      );

      if (!updated) {
        fail(409, "IDEA_STATUS_CONFLICT", "O estado da pauta foi alterado. Consulte novamente.");
      }

      return {
        changed: true,
        idea: updated,
      };
    });
  }

  return {
    createIdea,
    listIdeas,
    updateIdeaStatus,
  };
}

const service = createContentIdeasService();

module.exports = {
  ...service,

  ContentIdeaError,

  createContentIdeasService,
};
