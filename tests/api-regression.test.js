const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../api/app");

/**
 * Simula uma requisição e resposta do Express.
 */
async function invoke(handler, req = {}) {
  const response = {
    statusCode: 200,
    body: undefined,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(value) {
      this.body = value;
      return this;
    },

    type() {
      return this;
    },

    setHeader() {
      return this;
    },

    sendFile(value) {
      this.body = value;
      return this;
    },
  };

  await handler(
    {
      body: {},
      params: {},
      query: {},
      headers: {},
      ...req,
    },
    response,
  );

  return {
    status: response.statusCode,
    body: response.body,
  };
}

/**
 * Endpoints oficiais da aplicação.
 *
 * A lista deve ser atualizada sempre que uma rota
 * for adicionada ou removida intencionalmente.
 */
const EXPECTED_ENDPOINTS = [
  // Saúde da aplicação
  "GET /health",

  // Marcas
  "GET /api/brands/:slug/brand-kit",

  // OpenArt
  "POST /api/openart/image",
  "GET /api/openart/image/:generationId/normalized",

  // Recursos de conteúdo
  "POST /api/content-assets",

  // Publicações
  "POST /api/content-posts",
  "GET /api/content-posts/:postId/slides",
  "GET /api/content-posts/:postId/package",
  "PATCH /api/content-posts/:id/content",

  // Slides
  "POST /api/content-slides/bulk",
  "PATCH /api/content-slides/:id/status",
  "PATCH /api/content-slides/:id/content",

  // Renderização
  "POST /api/render/carousel-slide",
  "GET /api/render/carousel-slide/:postId/:slideId/:fileName",

  // Cloudflare R2
  "POST /api/r2/presign",

  // Buffer
  "GET /api/buffer-publications/:postId",
  "POST /api/buffer-publications",

  // Histórico editorial
  "GET /api/editorial-history/:brandId",

  // Revisões humanas
  "POST /api/content-reviews/human",
  "GET /api/content-reviews/human/:postId",
  "PATCH /api/content-reviews/human/:reviewId",

  // Pautas editoriais
  "POST /api/content-ideas",
  "GET /api/content-ideas",
  "PATCH /api/content-ideas/:id/status",
];

/**
 * Verifica todos os endpoints da aplicação.
 */
test("a aplicação expõe os 24 endpoints sem iniciar um servidor no import", () => {
  const stack = [];

  function collect(layers) {
    for (const layer of layers || []) {
      if (layer.route) {
        const methods = Object.keys(layer.route.methods);

        for (const method of methods) {
          stack.push(`${method.toUpperCase()} ${layer.route.path}`);
        }
      } else if (layer.handle?.stack) {
        collect(layer.handle.stack);
      }
    }
  }

  collect(app.router?.stack);

  assert.equal(EXPECTED_ENDPOINTS.length, 24, "A lista oficial deve possuir 24 endpoints.");

  assert.equal(stack.length, EXPECTED_ENDPOINTS.length, "A quantidade de endpoints foi alterada.");

  assert.equal(new Set(stack).size, stack.length, "Existem endpoints duplicados.");

  assert.deepEqual(
    [...stack].sort(),
    [...EXPECTED_ENDPOINTS].sort(),
    "As rotas registradas não correspondem ao contrato esperado.",
  );
});

/**
 * Preserva o comportamento de simulação do OpenArt.
 */
test("OpenArt dry-run não chama a integração externa", async () => {
  const { createImage } = require("../api/controllers/openart.controller");

  const response = await invoke(createImage, {
    body: {
      prompt: "teste",
      dry_run: true,
    },
  });

  assert.equal(response.status, 200);

  assert.equal(response.body.status, "dry_run");

  assert.deepEqual(response.body.target, {
    width: 1080,
    height: 1350,
    aspect_ratio: "4:5",
  });
});

/**
 * Preserva as validações dos endpoints anteriores.
 */
test("validações locais mantêm os contratos dos endpoints", async () => {
  const openart = require("../api/controllers/openart.controller");

  const render = require("../api/controllers/render.controller");

  const posts = require("../api/controllers/content-posts.controller");

  assert.equal((await invoke(openart.createImage)).status, 400);

  assert.equal(
    (
      await invoke(openart.getNormalizedImage, {
        params: {
          generationId: "not-a-uuid",
        },
      })
    ).status,
    400,
  );

  assert.equal((await invoke(render.renderSlide)).status, 400);

  assert.equal((await invoke(posts.createPost)).status, 400);
});

/**
 * Preserva as respostas de autenticação
 * específicas dos módulos existentes.
 */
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
