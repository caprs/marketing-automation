const pool = require("../config/database");

async function findPending(postId, db) {
  return db.query(`
    SELECT * FROM content_reviews
    WHERE post_id = $1::uuid AND review_type = 'HUMAN' AND status = 'PENDING'
    ORDER BY created_at DESC LIMIT 1
  `, [postId]);
}

async function findApproved(postId, db) {
  return db.query(`SELECT id FROM content_reviews WHERE post_id = $1::uuid AND review_type = 'HUMAN' AND status = 'APPROVED' LIMIT 1`, [postId]);
}

async function createPending(postId, db) {
  return db.query(`
    INSERT INTO content_reviews (post_id, review_type, status, notes)
    VALUES ($1::uuid, 'HUMAN', 'PENDING', 'Aguardando revisão humana do rascunho no Buffer.')
    RETURNING *
  `, [postId]);
}

async function findLatestWithPublication(postId, db = pool) {
  return db.query(`
    SELECT cr.id AS review_id, cr.post_id, cr.review_type, cr.status AS review_status,
      cr.reviewer, cr.notes, cr.created_at, cr.updated_at,
      bp.id AS publication_id, bp.buffer_post_id, bp.channel_id,
      bp.status AS publication_status, bp.review_status AS buffer_review_status
    FROM content_reviews cr INNER JOIN buffer_publications bp ON bp.post_id = cr.post_id
    WHERE cr.post_id = $1::uuid AND cr.review_type = 'HUMAN'
    ORDER BY cr.created_at DESC, cr.id DESC LIMIT 1
  `, [postId]);
}

async function lockById(reviewId, db) {
  return db.query(`SELECT * FROM content_reviews WHERE id = $1::uuid AND review_type = 'HUMAN' FOR UPDATE`, [reviewId]);
}

async function updateDecision(reviewId, status, reviewer, notes, db) {
  return db.query(`
    UPDATE content_reviews SET status = $2, reviewer = $3, notes = $4, updated_at = NOW()
    WHERE id = $1::uuid RETURNING *
  `, [reviewId, status, reviewer, notes]);
}

module.exports = { findPending, findApproved, createPending, findLatestWithPublication, lockById, updateDecision };
