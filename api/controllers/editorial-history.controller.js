const posts = require("../repositories/content-posts.repository");
const { isUuid } = require("../helpers/uuid");

async function getHistory(req, res) {
  try {
    const brandId = String(req.params.brandId ?? "").trim();
    if (!isUuid(brandId)) return res.status(400).json({ success: false, error: "brandId inválido." });
    const rawHistoryDays = req.query.days ?? "30";
    const rawLimit = req.query.limit ?? "20";
    const historyDays = Number(rawHistoryDays);
    const limit = Number(rawLimit);
    if (!Number.isInteger(historyDays) || historyDays < 1 || historyDays > 365) return res.status(400).json({ success: false, error: "days deve ser um inteiro entre 1 e 365." });
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return res.status(400).json({ success: false, error: "limit deve ser um inteiro entre 1 e 50." });
    const result = await posts.findEditorialHistory(brandId, historyDays, limit);
    const recentContents = result.rows.map((row) => ({ topic: row.topic, hook: row.hook, format: row.format, status: row.status, published_days_ago: row.published_days_ago }));
    return res.status(200).json({ success: true, brand_id: brandId, history_days: historyDays, recent_contents: recentContents, top_performing_contents: [], total_recent_contents: recentContents.length, source: "postgresql" });
  } catch (error) {
    console.error("[EDITORIAL HISTORY] Erro ao consultar histórico:", error);
    return res.status(500).json({ success: false, error: "Erro interno ao consultar histórico editorial." });
  }
}

module.exports = { getHistory };
