const router = require("express").Router();
const controller = require("../controllers/content-posts.controller");
router.post("/api/content-posts", controller.createPost);
router.get("/api/content-posts/:postId/slides", controller.getSlides);
router.get("/api/content-posts/:postId/package", controller.getPackage);
router.patch("/api/content-posts/:id/content", controller.updatePostContent);
module.exports = router;
