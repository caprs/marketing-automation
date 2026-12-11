const router = require("express").Router();
const postsController = require("../controllers/content-posts.controller");
const controller = require("../controllers/content-slides.controller");
router.post("/api/content-slides/bulk", postsController.createSlides);
router.patch("/api/content-slides/:id/status", controller.updateStatus);
router.patch("/api/content-slides/:id/content", controller.updateContent);
module.exports = router;
