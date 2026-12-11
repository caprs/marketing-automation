const { sha256 } = require("../helpers/hash");
const assets = require("../repositories/content-assets.repository");

async function createAsset(req, res) {
  try {
    const data = req.body;
    if (!data.brand_id) return res.status(400).json({ success: false, error: "brand_id é obrigatório" });
    if (!data.asset_type) return res.status(400).json({ success: false, error: "asset_type é obrigatório" });
    if (!data.storage_key) return res.status(400).json({ success: false, error: "storage_key é obrigatório" });
    const result = await assets.createAsset({ ...data, promptHash: sha256(data.generation_prompt) });
    return res.status(201).json({ success: true, asset: result.rows[0] });
  } catch (error) {
    console.error("Erro ao salvar content_asset:", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = { createAsset };
