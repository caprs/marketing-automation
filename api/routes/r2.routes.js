const router = require("express").Router();
const controller = require("../controllers/r2.controller");
router.post("/api/r2/presign", controller.presignObject);
module.exports = router;
