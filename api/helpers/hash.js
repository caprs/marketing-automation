const crypto = require("crypto");

function sha256(value) {
  return value ? crypto.createHash("sha256").update(value).digest("hex") : null;
}

module.exports = { sha256 };
