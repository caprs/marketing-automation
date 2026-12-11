const pool = require("../config/database");

async function check(db = pool) {
  return db.query("SELECT NOW() AS now");
}

module.exports = { check };
