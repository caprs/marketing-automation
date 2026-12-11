const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const paths = require("../config/paths");

const execFileAsync = promisify(execFile);

async function generateImage({ prompt, model }) {
  const generationId = crypto.randomUUID();
  const outputDir = path.join(paths.openartOutputDir, generationId);
  fs.mkdirSync(outputDir, { recursive: true });

  let stdout;
  try {
    ({ stdout } = await execFileAsync(paths.openartExecutable,
      ["generate", "image", prompt, "--model", model, "--output", outputDir], { timeout: 180000 }));
  } catch (error) {
    error.stage = "openart";
    throw error;
  }

  const files = fs.readdirSync(outputDir).filter((file) => /\.(png|jpg|jpeg|webp)$/i.test(file));
  if (files.length === 0) throw new Error("Nenhuma imagem gerada pelo OpenArt");

  const originalFile = files[0];
  const originalPath = path.join(outputDir, originalFile);
  const normalizedFile = "normalized-1080x1350.webp";
  const normalizedPath = path.join(outputDir, normalizedFile);

  try {
    await execFileAsync("convert", [originalPath, "-gravity", "center", "-crop", "819x1024+0+0", "+repage", "-resize", "1080x1350", normalizedPath], { timeout: 60000 });
  } catch (error) {
    error.stage = "normalize";
    throw error;
  }

  return {
    status: "completed",
    generation_id: generationId,
    model,
    original: { file_name: originalFile, local_path: originalPath },
    normalized: { file_name: normalizedFile, local_path: normalizedPath, width: 1080, height: 1350, aspect_ratio: "4:5" },
    openart_output: stdout.trim(),
  };
}

module.exports = { generateImage };
