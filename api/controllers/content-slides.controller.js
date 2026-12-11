const slides = require("../repositories/content-slides.repository");

async function updateStatus(req, res) {
  try {
    const { status, qa_status, visual_prompt } = req.body;
    const allowedStatus = ["PENDING", "GENERATING", "GENERATED", "FAILED"];
    const allowedQaStatus = ["PENDING", "APPROVED", "REJECTED"];
    if (status && !allowedStatus.includes(status)) return res.status(400).json({ success: false, error: `status inválido: ${status}` });
    if (qa_status && !allowedQaStatus.includes(qa_status)) return res.status(400).json({ success: false, error: `qa_status inválido: ${qa_status}` });
    const result = await slides.updateStatus(req.params.id, { status, qa_status, visual_prompt });
    if (!result) return res.status(400).json({ success: false, error: "Nenhum campo válido para atualização." });
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: "Slide não encontrado" });
    return res.json({ success: true, slide: result.rows[0] });
  } catch (error) {
    console.error("Erro  ao atualizar status do slide: ", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

async function updateContent(req, res) {
  try {
    const result = await slides.updateContent(req.params.id, req.body);
    if (!result) return res.status(400).json({ success: false, error: "Nenhum campo válido para atualização." });
    if (result.rowCount === 0) return res.status(404).json({ success: false, error: "Slide não encontrado." });
    return res.json({ success: true, slide: result.rows[0] });
  } catch (error) {
    console.error("Erro ao atualizar conteúdo do slide. ", error);
    return res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = { updateStatus, updateContent };
