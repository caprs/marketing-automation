const service = require("../services/content-ideas.service");

const { ContentIdeaError } = service;

const {
  validateIdeaCreation,
  validateIdeaList,
  validateIdeaStatusUpdate,
} = require("../validators/content-ideas.validator");

/**
 * Retorna erros de validação dos dados recebidos.
 */
function validationError(res, message) {
  return res.status(400).json({
    success: false,
    code: "VALIDATION_ERROR",
    error: message,
  });
}

/**
 * Tratamento centralizado dos erros do módulo.
 *
 * Erros de negócio possuem mensagens controladas.
 * Erros inesperados não expõem informações internas
 * do PostgreSQL ou da infraestrutura.
 */
function handleError(res, error, operation) {
  if (error instanceof ContentIdeaError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      error: error.message,
    });
  }

  console.error(`[Content Ideas] Falha inesperada ao ${operation}.`);

  return res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    error: "Erro interno ao processar a pauta editorial.",
  });
}

/**
 * Cria o controller permitindo a injeção
 * do service para testes automatizados.
 */
function createContentIdeasController({ ideasService = service } = {}) {
  /**
   * POST /api/content-ideas
   *
   * Cadastra uma nova pauta editorial.
   */
  async function createIdea(req, res) {
    try {
      const validation = validateIdeaCreation(req.body);

      if (validation.error) {
        return validationError(res, validation.error);
      }

      const idea = await ideasService.createIdea(validation.data);

      return res.status(201).json({
        success: true,
        idea,
      });
    } catch (error) {
      return handleError(res, error, "criar pauta");
    }
  }

  /**
   * GET /api/content-ideas
   *
   * Consulta pautas com filtros e paginação.
   */
  async function listIdeas(req, res) {
    try {
      // Normaliza req.query, que pode possuir
      // protótipo nulo dependendo da versão do Express.
      const validation = validateIdeaList({
        ...req.query,
      });

      if (validation.error) {
        return validationError(res, validation.error);
      }

      const result = await ideasService.listIdeas(validation.data);

      return res.status(200).json({
        success: true,
        brand_id: result.brand_id,
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        ideas: result.ideas,
      });
    } catch (error) {
      return handleError(res, error, "consultar pautas");
    }
  }

  /**
   * PATCH /api/content-ideas/:id/status
   *
   * Atualiza a situação de uma pauta editorial.
   */
  async function updateIdeaStatus(req, res) {
    try {
      const validation = validateIdeaStatusUpdate(req.params.id, req.body);

      if (validation.error) {
        return validationError(res, validation.error);
      }

      const result = await ideasService.updateIdeaStatus(validation.data);

      return res.status(200).json({
        success: true,
        changed: result.changed,
        idea: result.idea,
      });
    } catch (error) {
      return handleError(res, error, "atualizar status da pauta");
    }
  }

  return {
    createIdea,
    listIdeas,
    updateIdeaStatus,
  };
}

const controller = createContentIdeasController();

module.exports = {
  ...controller,
  createContentIdeasController,
};
