const { cloudflare } = require("../config/env");
const { presign } = require("../services/r2.service");

async function presignObject(req, res) {
  try {
    const { key, expires_in = 86400 } = req.body;
    if (!key) return res.status(400).json({ success: false, error: "key é obrigatório" });
    if (!cloudflare.accountId || !cloudflare.accessKeyId || !cloudflare.secretAccessKey) return res.status(500).json({ success: false, error: "Credenciais R2 não configuradas no servidor" });
    const expiresIn = Math.min(Math.max(Number(expires_in) || 86400, 1), 604800);
    return res.json({ success: true, ...(await presign(key, expiresIn)) });
  } catch (error) {
    console.error("Erro ao gerar URL presigned do R2: ", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = { presignObject };
