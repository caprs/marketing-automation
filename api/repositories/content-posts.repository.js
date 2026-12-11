const pool = require("../config/database");

async function createPost(data, db = pool) {
  return db.query(`
    INSERT INTO content_posts (
      brand_id, idea_id, format, objective, title, hook, caption, cta,
      content_angle, hook_type, content_structure, target_audience, key_message,
      status, generation_model, prompt_version, workflow_version
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
    RETURNING *
  `, [
    data.brand_id, data.ideia_id ?? null, data.format ?? "CAROUSEL", data.objective ?? null,
    data.title ?? null, data.hook ?? null, data.caption ?? null, data.cta ?? null,
    data.content_angle ?? null, data.hook_type ?? null, data.content_structure ?? null,
    data.target_audience ?? null, data.key_message ?? null, data.status ?? "DRAFT",
    data.generation_model ?? null, data.prompt_version ?? null, data.workflow_version ?? null,
  ]);
}

async function findPost(postId, db = pool) {
  return db.query(`SELECT * FROM content_posts WHERE id = $1::uuid LIMIT 1`, [postId]);
}

async function updateContent(id, data, db = pool) {
  const fields = [];
  const values = [];
  let index = 1;
  for (const field of ["title", "hook", "caption", "cta"]) {
    if (data[field] !== undefined) {
      fields.push(`${field} = $${index}::text`);
      values.push(data[field]);
      index += 1;
    }
  }
  if (fields.length === 0) return null;
  fields.push("updated_at = NOW()");
  values.push(id);
  return db.query(`UPDATE content_posts SET ${fields.join(", ")} WHERE id = $${index}::uuid RETURNING *`, values);
}

async function findEditorialHistory(brandId, historyDays, limit, db = pool) {
  return db.query(`
    WITH ranked_contents AS (
      SELECT cp.title, cp.hook, cp.format, cp.status, cp.created_at, cp.published_at,
        ROW_NUMBER() OVER (
          PARTITION BY LOWER(TRIM(COALESCE(cp.title, ''))), LOWER(TRIM(COALESCE(cp.hook, '')))
          ORDER BY cp.created_at DESC, cp.id DESC
        ) AS duplicate_rank
      FROM content_posts cp
      WHERE cp.brand_id = $1::uuid
        AND cp.created_at >= NOW() - ($2::integer * INTERVAL '1 day')
        AND (NULLIF(TRIM(cp.title), '') IS NOT NULL OR NULLIF(TRIM(cp.hook), '') IS NOT NULL)
    )
    SELECT title AS topic, hook, format, status,
      CASE WHEN published_at IS NOT NULL THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - published_at)) / 86400)::integer) ELSE NULL END AS published_days_ago
    FROM ranked_contents
    WHERE duplicate_rank = 1
    ORDER BY created_at DESC
    LIMIT $3::integer
  `, [brandId, historyDays, limit]);
}

module.exports = { createPost, findPost, updateContent, findEditorialHistory };
