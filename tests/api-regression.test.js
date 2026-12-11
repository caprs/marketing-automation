const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../api/app");

async function invoke(handler, req = {}) {
  const response = {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    type() { return this; },
    setHeader() { return this; },
    sendFile(value) { this.body = value; return this; },
  };
  await handler({ body: {}, params: {}, query: {}, headers: {}, ...req }, response);
  return { status: response.statusCode, body: response.body };
}

test("a aplicação expõe os 21 endpoints sem iniciar um servidor no import", () => {
  const stack = [];
  function collect(layers) {
    for (const layer of layers || []) {
      if (layer.route) stack.push(`${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`);
      else if (layer.handle?.stack) collect(layer.handle.stack);
    }
  }
  collect(app.router?.stack);
  assert.equal(stack.length, 21);
  assert.ok(stack.includes("GET /health"));
  assert.ok(stack.includes("POST /api/content-reviews/human"));
  assert.ok(stack.includes("PATCH /api/content-posts/:id/content"));
});

test("OpenArt dry-run não chama a integração externa", async () => {
  const { createImage } = require("../api/controllers/openart.controller");
  const response = await invoke(createImage, { body: { prompt: "teste", dry_run: true } });
  assert.equal(response.status, 200);
  assert.equal(response.body.status, "dry_run");
  assert.deepEqual(response.body.target, { width: 1080, height: 1350, aspect_ratio: "4:5" });
});

test("validações locais mantêm os contratos dos endpoints", async () => {
  const openart = require("../api/controllers/openart.controller");
  const render = require("../api/controllers/render.controller");
  const posts = require("../api/controllers/content-posts.controller");
  assert.equal((await invoke(openart.createImage)).status, 400);
  assert.equal((await invoke(openart.getNormalizedImage, { params: { generationId: "not-a-uuid" } })).status, 400);
  assert.equal((await invoke(render.renderSlide)).status, 400);
  assert.equal((await invoke(posts.createPost)).status, 400);
});

test("respostas de autenticação continuam específicas por domínio", async () => {
  const auth = require("../api/middlewares/auth");
  const review = await invoke((req, res) => auth.authenticateReviewApi(req, res, () => {}));
  const buffer = await invoke((req, res) => auth.authenticateBufferGet(req, res, () => {}));
  const history = await invoke((req, res) => auth.authenticateEditorialHistory(req, res, () => {}));
  const configured = Boolean(process.env.MARKETING_API_KEY);
  assert.equal(review.status, configured ? 401 : 503);
  assert.equal(buffer.status, configured ? 401 : 500);
  assert.equal(history.status, configured ? 401 : 503);
});
