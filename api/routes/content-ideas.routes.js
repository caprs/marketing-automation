const router = require("express").Router();

const controller = require("../controllers/content-ideas.controller");

const { authenticateReviewApi } = require("../middlewares/auth");

/**
 * Cria uma nova pauta editorial.
 */
router.post("/api/content-ideas", authenticateReviewApi, controller.createIdea);

/**
 * Consulta pautas editoriais.
 */
router.get("/api/content-ideas", authenticateReviewApi, controller.listIdeas);

/**
 * Atualiza o status de uma pauta editorial.
 */
router.patch("/api/content-ideas/:id/status", authenticateReviewApi, controller.updateIdeaStatus);

module.exports = router;
