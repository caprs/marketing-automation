const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const paths = require("../config/paths");
const { escapeXml, wrapText, buildTspans } = require("../helpers/render");

async function renderCarouselSlide({ slide_id, post_id, position, role, content, source_image, template }) {
  const width = Number(template?.width || 1080);
  const height = Number(template?.height || 1350);
  const safeArea = {
    top: Number(template?.safe_area?.top ?? 100), right: Number(template?.safe_area?.right ?? 90),
    bottom: Number(template?.safe_area?.bottom ?? 100), left: Number(template?.safe_area?.left ?? 90),
  };
  const colors = {
    primary: template?.colors?.primary || "#7a2ee8", secondary: template?.colors?.secondary || "#d11dce",
    textInverse: template?.colors?.text_inverse || "#ffffff",
  };
  const headlineFontSize = 62;
  const headlineLineHeight = 74;
  const bodyFontSize = 32;
  const bodyLineHeight = 46;
  const headlineLines = wrapText(content.headline, 24);
  const bodyLines = wrapText(content.body || "", 42);
  const headlineBlockHeight = headlineLines.length > 0 ? headlineFontSize + (headlineLines.length - 1) * headlineLineHeight : 0;
  const bodyBlockHeight = bodyLines.length > 0 ? bodyFontSize + (bodyLines.length - 1) * bodyLineHeight : 0;

  const logoEnabled = template?.composition?.logo_enabled !== false;
  const logoRelativePath = template?.logo?.dark || template?.logo?.source || "/brand/assertchat-logo-mark-preta.png";
  const normalizedLogoPath = logoRelativePath ? logoRelativePath.replace(/^\/+/, "") : null;
  const logoPath = normalizedLogoPath ? path.join(paths.rootDir, normalizedLogoPath) : null;
  let logoBuffer = null;
  let logoMeta = null;
  if (logoEnabled && logoPath && fs.existsSync(logoPath)) {
    logoBuffer = await sharp(logoPath).resize({ width: 260, withoutEnlargement: true }).png().toBuffer();
    logoMeta = await sharp(logoBuffer).metadata();
  }

  const logoPaddingX = 20;
  const logoPaddingY = 16;
  const logoBoxWidth = logoMeta ? logoMeta.width + logoPaddingX * 2 : 0;
  const logoBoxHeight = logoMeta ? logoMeta.height + logoPaddingY * 2 : 0;
  const logoBoxX = logoMeta ? Math.round((width - logoBoxWidth) / 2) : 0;
  const logoBoxY = 28;
  const accentHeight = 8;
  const accentWidth = 110;
  const gapAccentToHeadline = 54;
  const gapHeadlineToBody = 26;
  const textBlockHeight = accentHeight + gapAccentToHeadline + headlineBlockHeight + (bodyBlockHeight > 0 ? gapHeadlineToBody + bodyBlockHeight : 0);
  const minTextStartY = Math.max(Math.round(height * 0.56), logoBoxY + logoBoxHeight + 56);
  const preferredTextStartY = height - safeArea.bottom - textBlockHeight;
  const textStartY = preferredTextStartY < minTextStartY ? minTextStartY : preferredTextStartY;
  const accentY = textStartY;
  const headlineY = accentY + accentHeight + gapAccentToHeadline + headlineFontSize;
  const bodyY = headlineY + headlineBlockHeight + gapHeadlineToBody;
  const headlineSvg = buildTspans(headlineLines, safeArea.left, headlineLineHeight);
  const bodySvg = buildTspans(bodyLines, safeArea.left, bodyLineHeight);

  const response = await fetch(source_image.url);
  if (!response.ok) throw new Error(`Não foi possível baixar imagem-base: HTTP ${response.status}`);
  const sourceBuffer = Buffer.from(await response.arrayBuffer());
  const outputDir = path.join(paths.renderedOutputDir, post_id, slide_id);
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, `slide-${String(position).padStart(2, "0")}.webp`);
  const overlay = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="overlay" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000000" stop-opacity="0.05"/><stop offset="45%" stop-color="#000000" stop-opacity="0.14"/><stop offset="100%" stop-color="#000000" stop-opacity="0.82"/></linearGradient>
      <linearGradient id="brand" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${escapeXml(colors.secondary)}"/><stop offset="100%" stop-color="${escapeXml(colors.primary)}"/></linearGradient>
    </defs>
    <rect x="0" y="0" width="${width}" height="${height}" fill="url(#overlay)"/>
    <rect x="${safeArea.left}" y="${accentY}" width="${accentWidth}" height="${accentHeight}" rx="4" fill="url(#brand)"/>
    <text x="${safeArea.left}" y="${headlineY}" fill="${escapeXml(colors.textInverse)}" font-family="Roboto, Arial, sans-serif" font-size="${headlineFontSize}" font-weight="700">${headlineSvg}</text>
    ${bodyLines.length > 0 ? `<text x="${safeArea.left}" y="${bodyY}" fill="${escapeXml(colors.textInverse)}" fill-opacity="0.92" font-family="Roboto, Arial, sans-serif" font-size="${bodyFontSize}" font-weight="400">${bodySvg}</text>` : ""}
  </svg>`;
  const composites = [{ input: Buffer.from(overlay), top: 0, left: 0 }];
  if (logoMeta && logoBuffer) composites.push({ input: logoBuffer, top: logoBoxY + logoPaddingY, left: logoBoxX + logoPaddingX });
  await sharp(sourceBuffer).resize(width, height, { fit: "cover" }).composite(composites).webp({ quality: 92 }).toFile(outputPath);
  return { success: true, render: { slide_id, post_id, position, role, width, height, mime_type: "image/webp", file_name: path.basename(outputPath), local_path: outputPath, status: "RENDERED" } };
}

module.exports = { renderCarouselSlide };
