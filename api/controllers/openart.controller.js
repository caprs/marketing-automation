const fs = require("fs");
const path = require("path");
const { generateImage } = require("../services/openart.service");
const { OPENART_UUID_REGEX } = require("../helpers/uuid");
const paths = require("../config/paths");

async function createImage(req, res) {
  try {
    const { prompt, model = "nano-banana-2-lite", dry_run = false } = req.body;
    if (!prompt) return res.status(400).json({ error: "prompt é obrigatório" });
    if (dry_run) return res.json({ status: "dry_run", model, prompt, target: { width: 1080, height: 1350, aspect_ratio: "4:5" } });
    return res.json(await generateImage({ prompt, model }));
  } catch (error) {
    console.error("Erro no endpoint OpenArt:", error);
    if (error.stage === "openart") return res.status(500).json({ error: "Erro ao gerar imagem", message: error.message });
    if (error.stage === "normalize") return res.status(500).json({ error: "Erro ao normalizar imagem", message: error.message });
    if (error.message === "Nenhuma imagem gerada pelo OpenArt") return res.status(500).json({ error: error.message });
    return res.status(500).json({ error: "Erro interno", message: error.message });
  }
}

function getNormalizedImage(req, res) {
  try {
    const { generationId } = req.params;
    if (!OPENART_UUID_REGEX.test(generationId)) return res.status(400).json({ error: "generationId inválido" });
    const imagePath = path.join(paths.openartOutputDir, generationId, "normalized-1080x1350.webp");
    if (!fs.existsSync(imagePath)) return res.status(404).json({ error: "Imagem normalizada não encontrada" });
    res.type("image/webp");
    return res.sendFile(imagePath);
  } catch (error) {
    console.error("Erro ao entregar imagem:", error);
    return res.status(500).json({ error: "Erro interno", message: error.message });
  }
}

module.exports = { createImage, getNormalizedImage };
