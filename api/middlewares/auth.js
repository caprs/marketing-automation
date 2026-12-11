const crypto = require("crypto");

function compareApiKey(configuredKey, receivedKey) {
  if (typeof receivedKey !== "string") return false;
  const expected = Buffer.from(configuredKey, "utf8");
  const received = Buffer.from(receivedKey, "utf8");
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function authenticateReviewApi(req, res, next) {
  const configuredKey = process.env.MARKETING_API_KEY;
  const receivedKey = req.headers["x-internal-api-key"];

  if (!configuredKey) {
    return res.status(503).json({ success: false, error: "MARKETING_API_KEY não configurada." });
  }
  if (!compareApiKey(configuredKey, receivedKey)) {
    return res.status(401).json({ success: false, error: "Não autorizado." });
  }
  return next();
}

function authenticateBufferGet(req, res, next) {
  const apiKey = process.env.MARKETING_API_KEY;
  const receivedKey = req.headers["x-internal-api-key"];
  if (!apiKey) return res.status(500).json({ success: false, error: "MARKETING_API_KEY não configurada na API." });
  if (!compareApiKey(apiKey, receivedKey)) return res.status(401).json({ success: false, error: "Não autorizado" });
  return next();
}

function authenticateBufferWrite(req, res, next) {
  const apiKey = process.env.MARKETING_API_KEY;
  const receivedKey = req.headers["x-internal-api-key"];
  if (!apiKey) return res.status(503).json({ success: false, error: "MARKETING_API_KEY não configurada na API." });
  if (!compareApiKey(apiKey, receivedKey)) return res.status(401).json({ success: false, error: "Não autorizado." });
  return next();
}

function authenticateEditorialHistory(req, res, next) {
  const apiKey = process.env.MARKETING_API_KEY;
  const receivedKey = req.headers["x-internal-api-key"];
  if (!apiKey) return res.status(503).json({ success: false, error: "MARKETING_API_KEY não configurada." });
  if (!compareApiKey(apiKey, receivedKey)) return res.status(401).json({ success: false, error: "Não autorizado." });
  return next();
}

module.exports = { authenticateReviewApi, authenticateBufferGet, authenticateBufferWrite, authenticateEditorialHistory };
