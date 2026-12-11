const pool = require("../config/database");

async function findPackage(postId, db = pool) {
  const postResult = await db.query(`SELECT * FROM content_posts WHERE id = $1::uuid LIMIT 1`, [postId]);
  if (postResult.rowCount === 0) return { postResult, slidesResult: null, originalAssetsResult: null, assetsResult: null };
  const slidesResult = await db.query(`SELECT * FROM content_slides WHERE post_id = $1::uuid ORDER BY position ASC`, [postId]);
  const originalAssetsResult = await db.query(`
    SELECT selected.* FROM (
      SELECT DISTINCT ON (ca.slide_id) ca.*, cs.position
      FROM content_assets ca INNER JOIN content_slides cs ON cs.id = ca.slide_id
      WHERE ca.post_id = $1::uuid AND cs.post_id = $1::uuid
        AND ca.asset_type = 'CAROUSEL_SLIDE' AND ca.provider = 'gemini'
        AND ca.storage_provider = 'R2' AND ca.status = 'READY' AND ca.deleted_at IS NULL
        AND ca.storage_key IS NOT NULL AND ca.storage_bucket IS NOT NULL
      ORDER BY ca.slide_id, ca.created_at DESC, ca.id DESC
    ) selected ORDER BY selected.position ASC
  `, [postId]);
  const assetsResult = await db.query(`
    SELECT selected.* FROM (
      SELECT DISTINCT ON (ca.slide_id) ca.*, cs.position
      FROM content_assets ca INNER JOIN content_slides cs ON cs.id = ca.slide_id
      WHERE ca.post_id = $1::uuid AND ca.asset_type = 'CAROUSEL_SLIDE'
        AND ca.provider = 'sharp' AND ca.status = 'READY' AND ca.deleted_at IS NULL
      ORDER BY ca.slide_id, ca.created_at DESC
    ) selected ORDER BY selected.position ASC
  `, [postId]);
  return { postResult, slidesResult, originalAssetsResult, assetsResult };
}

module.exports = { findPackage };
