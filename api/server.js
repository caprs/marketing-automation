const app = require("./app");
const { api } = require("./config/env");

const server = app.listen(api.port, "127.0.0.1", () => {
  console.log(`Marketing API rodando em http://127.0.0.1:${api.port}`);
});

module.exports = server;
