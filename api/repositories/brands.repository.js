const pool = require("../config/database");

async function findActiveBrandKit(slug, db = pool) {
  const result = await db.query(
    `
      SELECT
        b.id AS brand_id,
        b.slug,
        b.name,
        bk.id AS brand_kit_id,
        bk.version,
        bk.data
      FROM brands AS b
      INNER JOIN brand_kits AS bk
        ON bk.brand_id = b.id
      WHERE b.slug = $1
        AND b.active = TRUE
        AND bk.active = TRUE
      ORDER BY bk.version DESC
      LIMIT 1
    `,
    [slug],
  );

  return result;
}

module.exports = { findActiveBrandKit };
