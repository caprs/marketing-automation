const posts = require("../repositories/content-posts.repository");

const slides = require("../repositories/content-slides.repository");

const packageRepository = require("../repositories/content-package.repository");

const slidesService = require("../services/content-slides.service");

const postsService = require("../services/content-posts.service");

const { ContentPostError } = postsService;

const { validatePostCreation } = require("../validators/content-posts.validator");

/**
 * Retorna um erro de validação padronizado.
 */
function validationError(res, message) {
  return res.status(400).json({
    success: false,
    code: "VALIDATION_ERROR",
    error: message,
  });
}

/**
 * Trata erros da criação de publicações.
 *
 * Erros conhecidos preservam seus respectivos
 * códigos HTTP e mensagens de negócio.
 *
 * Erros inesperados não expõem detalhes internos
 * do PostgreSQL ao consumidor.
 */
function handleCreationError(res, error) {
  if (error instanceof ContentPostError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      error: error.message,
    });
  }

  console.error("[Content Posts] Falha inesperada ao criar publicação.");

  return res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    error: "Erro interno ao criar publicação.",
  });
}

/**
 * Cria o Controller de publicações.
 *
 * A injeção do Service permite testes isolados
 * sem acesso ao PostgreSQL.
 */
function createContentPostsController({ service = postsService } = {}) {
  /**
   * Cria uma publicação editorial.
   */
  async function createPost(req, res) {
    try {
      const validation = validatePostCreation(req.body);

      if (validation.error) {
        return validationError(res, validation.error);
      }

      const post = await service.createPost(validation.data);

      return res.status(201).json({
        success: true,
        post,
      });
    } catch (error) {
      return handleCreationError(res, error);
    }
  }

  return {
    createPost,
  };
}

/**
 * Cria slides em lote.
 *
 * Comportamento anterior preservado.
 */
async function createSlides(req, res) {
  const { post_id, slides: slideList } = req.body;

  if (!post_id) {
    return res.status(400).json({
      success: false,
      error: "post_id é obrigatório",
    });
  }

  if (!Array.isArray(slideList) || slideList.length === 0) {
    return res.status(400).json({
      success: false,
      error: "slides deve ser um array com pelo menos 1 item",
    });
  }

  try {
    const insertedSlides = await slidesService.createBulk(post_id, slideList);

    return res.json({
      success: true,
      post_id,
      slides: insertedSlides,
    });
  } catch (error) {
    console.error("Erro ao salvar slides:", error);

    return res.status(500).json({
      success: false,
      error: "Erro ao salvar slides",
      message: error.message,
    });
  }
}

/**
 * Consulta os slides de uma publicação.
 *
 * Comportamento anterior preservado.
 */
async function getSlides(req, res) {
  try {
    const result = await slides.findByPost(req.params.postId);

    return res.json({
      success: true,

      post_id: req.params.postId,

      total: result.rows.length,

      slides: result.rows,
    });
  } catch (error) {
    console.error("Erro ao consultar slides do post", error);

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
}

/**
 * Consulta o pacote completo da publicação.
 *
 * Comportamento anterior preservado.
 */
async function getPackage(req, res) {
  try {
    const result = await packageRepository.findPackage(req.params.postId);

    if (result.postResult.rowCount === 0) {
      return res.status(404).json({
        success: false,
        error: "Post não encontrado",
      });
    }

    return res.json({
      success: true,

      post: result.postResult.rows[0],

      slides: result.slidesResult.rows,

      original_assets: result.originalAssetsResult.rows,

      final_assets: result.assetsResult.rows,
    });
  } catch (error) {
    console.error("Erro ao preparar pacote do post:", error);

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
}

/**
 * Atualiza os campos editáveis da publicação.
 *
 * Comportamento anterior preservado.
 */
async function updatePostContent(req, res) {
  try {
    const result = await posts.updateContent(req.params.id, req.body);

    if (!result) {
      return res.status(400).json({
        success: false,
        error: "Nenhum campo permitido foi enviado.",
      });
    }

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        error: "Post não encontrado.",
      });
    }

    return res.json({
      success: true,
      post: result.rows[0],
    });
  } catch (error) {
    console.error("Erro ao atualizar conteúdo do post", error);

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
}

const controller = createContentPostsController();

module.exports = {
  ...controller,

  createSlides,

  getSlides,

  getPackage,

  updatePostContent,

  createContentPostsController,
};
