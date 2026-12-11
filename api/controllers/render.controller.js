const fs = require("fs");
const path = require("path");
const paths = require("../config/paths");
const { renderCarouselSlide } = require("../services/render.service");

async function renderSlide(req, res) {
  try {
    const { slide_id, content, source_image } = req.body;
    if (!slide_id) return res.status(400).json({ success: false, error: "slide_id é obrigatório" });
    if (!source_image?.url) return res.status(400).json({ success: false, error: "source_image.url é obrigatório" });
    if (!content?.headline) return res.status(400).json({ success: false, error: "content.headline é obrigatório" });
    return res.json(await renderCarouselSlide(req.body));
  } catch (error) {
    console.error("Erro ao renderizar slide:", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

function getRenderedSlide(req, res) {
  try {
    const { postId, slideId, fileName } = req.params;
    const safeUuid = /^[0-9a-f-]{36}$/i;
    const safeFile = /^slide-\d{2}\.webp$/;
    if (!safeUuid.test(postId)) return res.status(400).json({ success: false, error: "postId inválido" });
    if (!safeUuid.test(slideId)) return res.status(400).json({ success: false, error: "slideId inválido" });
    if (!safeFile.test(fileName)) return res.status(400).json({ success: false, error: "fileName inválido" });
    const filePath = path.join(paths.renderedOutputDir, postId, slideId, fileName);
    if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, error: "Arquivo renderizado não encontrado" });
    res.setHeader("Content-Type", "image/webp");
    return res.sendFile(filePath);
  } catch (error) {
    console.error("Erro ao servir slide renderizado: ", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = { renderSlide, getRenderedSlide };
