const pool = require("../config/database");

async function findByPost(postId, db = pool) {
  return db.query(`SELECT * FROM buffer_publications WHERE post_id = $1::uuid LIMIT 1`, [postId]);
}

async function findPostForBrand(postId, brandId, db = pool) {
  return db.query(`SELECT id, brand_id, format FROM content_posts WHERE id = $1::uuid AND brand_id = $2::uuid LIMIT 1`, [postId, brandId]);
}

async function createDraft(data, db = pool) {
  return db.query(`
    INSERT INTO buffer_publications (
      post_id, buffer_post_id, organization_id, channel_id, platform, format,
      status, review_status, assets_received, scheduled_at, homologation, metadata
    ) VALUES ($1::uuid, $2, $3, $4, 'INSTAGRAM', 'CAROUSEL', 'DRAFT', 'PENDING_REVIEW', $5, NULL, $6, $7::jsonb)
    ON CONFLICT (post_id) DO NOTHING RETURNING *
  `, [data.post_id, data.external_post_id, data.organization_id ?? null, data.channel_id, 6,
    data.homologation === true, JSON.stringify(data.metadata ?? {})]);
}

async function findReviewPublication(postId, db = pool) {
  return db.query(`
    SELECT bp.id, bp.post_id, bp.buffer_post_id, bp.status, bp.review_status, bp.channel_id, bp.assets_received
    FROM buffer_publications bp INNER JOIN content_posts cp ON cp.id = bp.post_id
    WHERE bp.post_id = $1::uuid LIMIT 1
  `, [postId]);
}

async function updateReviewStatusByPost(postId, status, db = pool) {
  return db.query(`UPDATE buffer_publications SET review_status = $2, updated_at = NOW() WHERE post_id = $1::uuid RETURNING *`, [postId, status]);
}

async function lockByPost(postId, db) {
  return db.query(`SELECT * FROM buffer_publications WHERE post_id = $1::uuid FOR UPDATE`, [postId]);
}

async function updateReviewStatusById(id, status, db) {
  return db.query(`UPDATE buffer_publications SET review_status = $2, updated_at = NOW() WHERE id = $1::uuid RETURNING *`, [id, status]);
}

module.exports = { findByPost, findPostForBrand, createDraft, findReviewPublication, updateReviewStatusByPost, lockByPost, updateReviewStatusById };
