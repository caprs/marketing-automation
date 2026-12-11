const router = require("express").Router();
const controller = require("../controllers/buffer-publications.controller");
const { authenticateBufferGet, authenticateBufferWrite } = require("../middlewares/auth");
router.get("/api/buffer-publications/:postId", authenticateBufferGet, controller.getPublication);
router.post("/api/buffer-publications", authenticateBufferWrite, controller.createPublication);
module.exports = router;
