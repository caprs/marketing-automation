const publications = require("../repositories/buffer-publications.repository");
const { validateBufferPublication } = require("../validators/buffer");
const { registerDraft } = require("../services/buffer.service");
const { isUuid } = require("../helpers/uuid");

async function getPublication(req, res) {
  try {
    const postId = String(req.params.postId || "").trim();
    if (!isUuid(postId)) return res.status(400).json({ success: false, error: "postId inválido" });
    const result = await publications.findByPost(postId);
    if (result.rowCount === 0) return res.status(200).json({ success: true, exists: false, post_id: postId, publication: null });
    return res.status(200).json({ success: true, exists: true, post_id: postId, publication: result.rows[0] });
  } catch (error) {
    console.error("[BUFFER] Erro ao consultar publicação: ", error);
    return res.status(500).json({ success: false, error: "Erro interno ao consultar publicação Buffer" });
  }
}

async function createPublication(req, res) {
  try {
    const body = req.body || {};
    const validationError = validateBufferPublication(body);
    if (validationError) return res.status(400).json({ success: false, error: validationError });
    const result = await registerDraft(body);
    if (result.kind === "not_found") return res.status(404).json({ success: false, error: "Post não encontrado para a marca informada." });
    if (result.kind === "invalid_format") return res.status(400).json({ success: false, error: "O post interno não é um carrossel." });
    if (result.kind === "created") return res.status(201).json({ success: true, created: true, already_exists: false, publication: result.publication });
    if (result.kind === "conflict") return res.status(409).json({ success: false, error: "Este post já está vinculado a outra publicação no Buffer." });
    return res.status(200).json({ success: true, created: false, already_exists: true, publication: result.publication });
  } catch (error) {
    console.error("Erro ao registrar publicação Buffer:", error);
    if (error.code === "23505") return res.status(409).json({ success: false, error: "buffer_post_id já vinculado a outra publicação." });
    if (error.code === "23503") return res.status(409).json({ success: false, error: "Referência de post inválida." });
    return res.status(500).json({ success: false, error: "Erro interno ao registrar publicação Buffer." });
  }
}

module.exports = { getPublication, createPublication };
