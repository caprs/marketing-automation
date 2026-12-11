const router = require("express").Router();

// A ordem mantém as precedências da
// implementação original.

for (const route of [
  "health.routes",
  "brands.routes",
  "openart.routes",
  "content-assets.routes",
  "content-posts.routes",
  "content-slides.routes",
  "render.routes",
  "r2.routes",
  "buffer-publications.routes",
  "editorial-history.routes",
  "content-reviews.routes",
  "content-ideas.routes",
]) {
  router.use(require(`./${route}`));
}

module.exports = router;
