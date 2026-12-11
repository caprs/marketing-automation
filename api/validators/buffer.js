const { isUuid } = require("../helpers/uuid");

function validateBufferPublication(body) {
  const {
    post_id, brand_id, provider, platform, external_post_id, external_status,
    organization_id, channel_id, format, media_count, assets_received, due_at, metadata,
  } = body;

  if (!isUuid(post_id) || !isUuid(brand_id)) return "post_id ou brand_id inválido.";
  if (typeof external_post_id !== "string" || !external_post_id.trim() || external_post_id.length > 100) return "external_post_id inválido.";
  if (typeof channel_id !== "string" || !channel_id.trim() || channel_id.length > 100) return "channel_id inválido.";
  if (organization_id != null && (typeof organization_id !== "string" || organization_id.length > 100)) return "organization_id inválido.";
  if (provider !== "buffer" || platform !== "instagram" || external_status !== "draft" || format !== "CAROUSEL") return "Dados incompatíveis com um rascunho de carrossel do Buffer.";
  if (Number(media_count) !== 6 || Number(assets_received) !== 6) return "O Buffer precisa ter recebido os 6 slides.";
  if (due_at != null) return "O rascunho não deve possuir agendamento.";
  if (metadata != null && (typeof metadata !== "object" || Array.isArray(metadata))) return "metadata deve ser um objeto JSON.";
  return null;
}

module.exports = { validateBufferPublication };
