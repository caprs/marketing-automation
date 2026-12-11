const pool = require("../config/database");

async function createBulk(postId, slides, db = pool) {
  const inserted = [];
  for (const slide of slides) {
    const result = await db.query(`
      INSERT INTO content_slides (post_id, position, headline, body, visual_description, visual_prompt, status, qa_status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *
    `, [postId, slide.position, slide.headline || null, slide.body || null, slide.visual_description || null,
      slide.visual_prompt || null, slide.status || "PENDING", slide.qa_status || "PENDING"]);
    inserted.push(result.rows[0]);
  }
  return inserted;
}

async function updateStatus(id, data, db = pool) {
  const fields = [];
  const values = [];
  let index = 1;
  for (const [field, cast] of [["status", "varchar"], ["qa_status", "varchar"], ["visual_prompt", "text"]]) {
    if (data[field] !== undefined) {
      fields.push(`${field} = $${index}::${cast}`);
      values.push(data[field]);
      index += 1;
    }
  }
  if (fields.length === 0) return null;
  values.push(id);
  return db.query(`UPDATE content_slides SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${index}::uuid RETURNING *`, values);
}

async function updateContent(id, data, db = pool) {
  const fields = [];
  const values = [];
  let index = 1;
  for (const field of ["headline", "body", "visual_description", "visual_prompt"]) {
    if (data[field] !== undefined) {
      fields.push(`${field} = $${index}::text`);
      values.push(data[field]);
      index += 1;
    }
  }
  if (fields.length === 0) return null;
  values.push(id);
  return db.query(`UPDATE content_slides SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${index}::uuid RETURNING *`, values);
}

async function findByPost(postId, db = pool) {
  return db.query(`SELECT * FROM content_slides WHERE post_id = $1::uuid ORDER BY position ASC`, [postId]);
}

module.exports = { createBulk, updateStatus, updateContent, findByPost };
