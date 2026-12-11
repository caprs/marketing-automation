const router = require("express").Router();
const controller = require("../controllers/openart.controller");
router.post("/api/openart/image", controller.createImage);
router.get("/api/openart/image/:generationId/normalized", controller.getNormalizedImage);
module.exports = router;
