const reviews = require("../repositories/reviews.repository");
const { validateReviewCreation, validateReviewUpdate } = require("../validators/reviews");
const { createHumanReview, decideHumanReview } = require("../services/content-reviews.service");
const { isValidReviewUuid } = require("../helpers/uuid");

async function createReview(req, res) {
  const validationError = validateReviewCreation(req.body || {});
  if (validationError) return res.status(400).json({ success: false, error: validationError });
  try {
    const result = await createHumanReview(req.body.post_id);
    if (result.kind === "not_found") return res.status(404).json({ success: false, error: "Publicação Buffer não encontrada." });
    if (result.kind === "not_ready") return res.status(409).json({ success: false, error: "Publicação não está pronta para revisão." });
    if (result.kind === "approved") return res.status(409).json({ success: false, error: "Este post já possui revisão humana aprovada." });
    if (result.kind === "existing") return res.json({ success: true, created: false, already_exists: true, review: result.review, publication: result.publication });
    return res.status(201).json({ success: true, created: true, already_exists: false, review: result.review, publication: result.publication });
  } catch (error) {
    console.error("Erro ao registrar revisão humana:", error);
    return res.status(500).json({ success: false, error: "Erro ao registrar revisão humana." });
  }
}

async function getReview(req, res) {
  const { postId } = req.params;
  if (!isValidReviewUuid(postId)) return res.status(400).json({ success: false, error: "postId inválido." });
  try {
    const result = await reviews.findLatestWithPublication(postId);
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: "Revisão humana não encontrada." });
    const review = result.rows[0];
    const approved = review.review_status === "APPROVED" && review.buffer_review_status === "APPROVED" && review.publication_status === "DRAFT";
    return res.json({ success: true, post_id: review.post_id, review_id: review.review_id, review_status: review.review_status, reviewer: review.reviewer, notes: review.notes, buffer_post_id: review.buffer_post_id, publication_status: review.publication_status, buffer_review_status: review.buffer_review_status, approved, ready_for_scheduling: approved, created_at: review.created_at, updated_at: review.updated_at });
  } catch (error) {
    console.error("Erro ao consultar revisão humana:", error);
    return res.status(500).json({ success: false, error: "Erro ao consultar revisão humana." });
  }
}

async function updateReview(req, res) {
  const validationError = validateReviewUpdate(req.params.reviewId, req.body || {});
  if (validationError) return res.status(400).json({ success: false, error: validationError });
  const { status, reviewer, notes } = req.body;
  try {
    const result = await decideHumanReview(req.params.reviewId, status, reviewer, notes);
    if (result.kind === "review_not_found") return res.status(404).json({ success: false, error: "Revisão humana não encontrada." });
    if (result.kind === "already_decided") return res.status(409).json({ success: false, error: "Esta revisão já recebeu uma decisão.", current_status: result.current_status });
    if (result.kind === "publication_not_found") return res.status(404).json({ success: false, error: "Publicação Buffer não encontrada." });
    if (result.kind === "publication_not_ready") return res.status(409).json({ success: false, error: "A publicação não está aguardando revisão." });
    return res.json({ success: true, review: result.review, publication: result.publication, approved: status === "APPROVED", ready_for_scheduling: status === "APPROVED", message: status === "APPROVED" ? "Conteúdo aprovado. Aguardando agendamento." : status === "REJECTED" ? "Conteúdo rejeitado." : "Alterações solicitadas." });
  } catch (error) {
    console.error("Erro ao registrar decisão humana:", error);
    return res.status(500).json({ success: false, error: "Erro ao registrar decisão humana." });
  }
}

module.exports = { createReview, getReview, updateReview };
