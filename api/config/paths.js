const path = require("path");
const { rootDir } = require("./env");

module.exports = {
  rootDir,
  brandDir: path.join(rootDir, "brand"),
  outputDir: path.join(rootDir, "output"),
  openartOutputDir: path.join(rootDir, "output", "openart"),
  renderedOutputDir: path.join(rootDir, "output", "rendered"),
  openartExecutable: path.join(process.env.HOME || "", ".local", "bin", "openart"),
};
