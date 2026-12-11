const router = require("express").Router();
const controller = require("../controllers/content-assets.controller");
router.post("/api/content-assets", controller.createAsset);
module.exports = router;
