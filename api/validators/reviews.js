const { isValidReviewUuid } = require("../helpers/uuid");

function validateReviewCreation(body) {
  if (!isValidReviewUuid(body.post_id)) return "post_id inválido.";
  return null;
}

function validateReviewUpdate(reviewId, body) {
  const { status, reviewer, notes } = body;
  if (!isValidReviewUuid(reviewId)) return "reviewId inválido.";
  if (!["APPROVED", "REJECTED", "CHANGES_REQUESTED"].includes(status)) return "Status de revisão inválido.";
  if (typeof reviewer !== "string" || !reviewer.trim() || reviewer.trim().length > 150) {
    return "reviewer é obrigatório (máximo 150 caracteres).";
  }
  if (notes != null && (typeof notes !== "string" || notes.length > 10000)) return "notes inválido.";
  if (status !== "APPROVED" && (typeof notes !== "string" || !notes.trim())) {
    return "Informe o motivo da rejeição ou alteração.";
  }
  return null;
}

module.exports = { validateReviewCreation, validateReviewUpdate };
