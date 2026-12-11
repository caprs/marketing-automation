const health = require("../repositories/health.repository");

async function getHealth(req, res) {
  try {
    const result = await health.check();
    return res.json({ status: "ok", database: "connected", timestamp: result.rows[0].now });
  } catch (error) {
    console.error("Erro no health check:", error);
    return res.status(500).json({ status: "error", database: "disconnected", message: error.message });
  }
}

module.exports = { getHealth };
