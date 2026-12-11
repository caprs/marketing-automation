const router = require("express").Router();
const controller = require("../controllers/brands.controller");
router.get("/api/brands/:slug/brand-kit", controller.getBrandKit);
module.exports = router;
