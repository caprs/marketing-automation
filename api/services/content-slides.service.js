const pool = require("../config/database");
const slides = require("../repositories/content-slides.repository");

async function createBulk(postId, slideList) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const insertedSlides = await slides.createBulk(postId, slideList, client);
    await client.query("COMMIT");
    return insertedSlides;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createBulk };
