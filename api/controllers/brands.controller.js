const brands = require("../repositories/brands.repository");

async function getBrandKit(req, res) {
  try {
    const result = await brands.findActiveBrandKit(req.params.slug);
    if (result.rows.length === 0) return res.status(404).json({ error: "Brand Kit não encontrado" });
    return res.json(result.rows[0]);
  } catch (error) {
    console.error("Erro ao buscar Brand Kit:", error);
    return res.status(500).json({ error: "Erro interno", message: error.message });
  }
}

module.exports = { getBrandKit };
