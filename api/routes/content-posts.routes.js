const router = require("express").Router();

const controller = require("../controllers/content-posts.controller");

const { authenticateContentPostCreation } = require("../middlewares/content-posts-auth");

/**
 * Criação de publicações.
 *
 * A autenticação é obrigatória quando existe
 * uma tentativa de vinculação com pauta editorial.
 */
router.post(
  "/api/content-posts",

  authenticateContentPostCreation,

  controller.createPost,
);

/**
 * Consulta de slides.
 */
router.get(
  "/api/content-posts/:postId/slides",

  controller.getSlides,
);

/**
 * Consulta do pacote completo.
 */
router.get(
  "/api/content-posts/:postId/package",

  controller.getPackage,
);

/**
 * Atualização do conteúdo.
 */
router.patch(
  "/api/content-posts/:id/content",

  controller.updatePostContent,
);

module.exports = router;
