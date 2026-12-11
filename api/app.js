const express = require("express");
require("./config/env");
const routes = require("./routes");

const app = express();
app.use(express.json());
app.use(routes);

module.exports = app;
