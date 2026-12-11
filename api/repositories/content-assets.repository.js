const pool = require("../config/database");

async function createAsset(data, db = pool) {
  return db.query(`
    INSERT INTO content_assets(
      brand_id, post_id, slide_id, asset_type, provider, storage_provider,
      storage_bucket, storage_key, public_url, generation_prompt, prompt_hash,
      mime_type, width, height, file_size_bytes, expires_at, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
      NOW() + INTERVAL '7 days', $16)
    RETURNING *
  `, [
    data.brand_id, data.post_id ?? null, data.slide_id ?? null, data.asset_type,
    data.provider ?? null, data.storage_provider ?? "R2", data.storage_bucket ?? null,
    data.storage_key, data.public_url ?? null, data.generation_prompt ?? null,
    data.promptHash, data.mime_type ?? null, data.width ?? null, data.height ?? null,
    data.file_size_bytes ?? null, data.status ?? "READY",
  ]);
}

module.exports = { createAsset };
