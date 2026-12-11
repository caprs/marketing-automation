const router = require("express").Router();
const controller = require("../controllers/render.controller");
router.post("/api/render/carousel-slide", controller.renderSlide);
router.get("/api/render/carousel-slide/:postId/:slideId/:fileName", controller.getRenderedSlide);
module.exports = router;
