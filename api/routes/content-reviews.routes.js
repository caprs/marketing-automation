const router = require("express").Router();
const controller = require("../controllers/content-reviews.controller");
const { authenticateReviewApi } = require("../middlewares/auth");
router.post("/api/content-reviews/human", authenticateReviewApi, controller.createReview);
router.get("/api/content-reviews/human/:postId", authenticateReviewApi, controller.getReview);
router.patch("/api/content-reviews/human/:reviewId", authenticateReviewApi, controller.updateReview);
module.exports = router;
