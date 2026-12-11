const pool = require("../config/database");
const publications = require("../repositories/buffer-publications.repository");
const reviews = require("../repositories/reviews.repository");

async function rollbackResult(client, value) {
  await client.query("ROLLBACK");
  return value;
}

async function createHumanReview(postId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [postId]);
    const publicationResult = await publications.findReviewPublication(postId, client);
    if (publicationResult.rowCount === 0) return rollbackResult(client, { kind: "not_found" });
    const publication = publicationResult.rows[0];
    if (publication.status !== "DRAFT" || publication.assets_received !== 6) return rollbackResult(client, { kind: "not_ready" });
    const existingResult = await reviews.findPending(postId, client);
    if (existingResult.rowCount > 0) {
      await client.query("COMMIT");
      return { kind: "existing", review: existingResult.rows[0], publication };
    }
    const approvedResult = await reviews.findApproved(postId, client);
    if (approvedResult.rowCount > 0 || publication.review_status === "APPROVED") return rollbackResult(client, { kind: "approved" });
    const insertResult = await reviews.createPending(postId, client);
    await publications.updateReviewStatusByPost(postId, "PENDING_REVIEW", client);
    await client.query("COMMIT");
    return { kind: "created", review: insertResult.rows[0], publication: { ...publication, review_status: "PENDING_REVIEW" } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function decideHumanReview(reviewId, status, reviewer, notes) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reviewResult = await reviews.lockById(reviewId, client);
    if (reviewResult.rowCount === 0) return rollbackResult(client, { kind: "review_not_found" });
    const existingReview = reviewResult.rows[0];
    if (existingReview.status !== "PENDING") return rollbackResult(client, { kind: "already_decided", current_status: existingReview.status });
    const publicationResult = await publications.lockByPost(existingReview.post_id, client);
    if (publicationResult.rowCount === 0) return rollbackResult(client, { kind: "publication_not_found" });
    const publication = publicationResult.rows[0];
    if (publication.status !== "DRAFT" || publication.review_status !== "PENDING_REVIEW") return rollbackResult(client, { kind: "publication_not_ready" });
    const updateReview = await reviews.updateDecision(reviewId, status, reviewer.trim(), notes?.trim() || null, client);
    const updatePublication = await publications.updateReviewStatusById(publication.id, status, client);
    await client.query("COMMIT");
    return { kind: "updated", review: updateReview.rows[0], publication: updatePublication.rows[0] };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createHumanReview, decideHumanReview };
