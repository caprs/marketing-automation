const router = require("express").Router();
const controller = require("../controllers/editorial-history.controller");
const { authenticateEditorialHistory } = require("../middlewares/auth");
router.get("/api/editorial-history/:brandId", authenticateEditorialHistory, controller.getHistory);
module.exports = router;
