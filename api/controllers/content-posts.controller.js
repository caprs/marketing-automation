const posts = require("../repositories/content-posts.repository");
const slides = require("../repositories/content-slides.repository");
const packageRepository = require("../repositories/content-package.repository");
const slidesService = require("../services/content-slides.service");

async function createPost(req, res) {
  try {
    if (!req.body.brand_id) return res.status(400).json({ success: false, error: "brand_id é obrigatório" });
    const result = await posts.createPost(req.body);
    return res.status(201).json({ success: true, post: result.rows[0] });
  } catch (error) {
    console.error("Erro ao salvar content_post: ", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function createSlides(req, res) {
  const { post_id, slides: slideList } = req.body;
  if (!post_id) return res.status(400).json({ success: false, error: "post_id é obrigatório" });
  if (!Array.isArray(slideList) || slideList.length === 0) return res.status(400).json({ success: false, error: "slides deve ser um array com pelo menos 1 item" });
  try {
    const insertedSlides = await slidesService.createBulk(post_id, slideList);
    return res.json({ success: true, post_id, slides: insertedSlides });
  } catch (error) {
    console.error("Erro ao salvar slides:", error);
    return res.status(500).json({ success: false, error: "Erro ao salvar slides", message: error.message });
  }
}

async function getSlides(req, res) {
  try {
    const result = await slides.findByPost(req.params.postId);
    return res.json({ success: true, post_id: req.params.postId, total: result.rows.length, slides: result.rows });
  } catch (error) {
    console.error("Erro ao consultar slides do post", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function getPackage(req, res) {
  try {
    const result = await packageRepository.findPackage(req.params.postId);
    if (result.postResult.rowCount === 0) return res.status(404).json({ success: false, error: "Post não encontrado" });
    return res.json({ success: true, post: result.postResult.rows[0], slides: result.slidesResult.rows, original_assets: result.originalAssetsResult.rows, final_assets: result.assetsResult.rows });
  } catch (error) {
    console.error("Erro ao preparar pacote do post:", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function updatePostContent(req, res) {
  try {
    const result = await posts.updateContent(req.params.id, req.body);
    if (!result) return res.status(400).json({ success: false, error: "Nenhum campo permitido foi enviado." });
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: "Post não encontrado." });
    return res.json({ success: true, post: result.rows[0] });
  } catch (error) {
    console.error("Erro ao atualizar conteúdo do post", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = { createPost, createSlides, getSlides, getPackage, updatePostContent };
