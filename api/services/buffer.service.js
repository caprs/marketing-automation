const publications = require("../repositories/buffer-publications.repository");

async function registerDraft(data) {
  const postResult = await publications.findPostForBrand(data.post_id, data.brand_id);
  if (postResult.rowCount === 0) return { kind: "not_found" };
  if (postResult.rows[0].format !== "CAROUSEL") return { kind: "invalid_format" };

  const insertResult = await publications.createDraft(data);
  if (insertResult.rowCount > 0) return { kind: "created", publication: insertResult.rows[0] };

  const existingResult = await publications.findByPost(data.post_id);
  const existing = existingResult.rows[0];
  if (!existing || existing.buffer_post_id !== data.external_post_id || existing.channel_id !== data.channel_id) return { kind: "conflict" };
  return { kind: "existing", publication: existing };
}

module.exports = { registerDraft };
