const pool = require("../config/database");

const postsRepository = require("../repositories/content-posts.repository");

const ideasRepository = require("../repositories/content-ideas.repository");

/**
 * Erros de negócio do módulo de publicações.
 */
class ContentPostError extends Error {
  constructor(statusCode, code, message) {
    super(message);

    this.name = "ContentPostError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Interrompe uma operação com erro de negócio.
 */
function fail(statusCode, code, message) {
  throw new ContentPostError(statusCode, code, message);
}

/**
 * Executa uma operação dentro de uma transação.
 *
 * Todos os repositories devem receber o mesmo
 * cliente PostgreSQL durante a operação.
 */
async function withTransaction(database, callback) {
  const client = await database.connect();

  let transactionStarted = false;

  let releaseError;

  try {
    await client.query("BEGIN");

    transactionStarted = true;

    const result = await callback(client);

    await client.query("COMMIT");

    transactionStarted = false;

    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError = rollbackError;

        console.error("[Content Posts] Falha durante rollback da transação.");
      }
    } else {
      releaseError = error;
    }

    throw error;
  } finally {
    client.release(releaseError);
  }
}

/**
 * Identifica especificamente a violação de
 * unicidade de pauta vinculada à publicação.
 */
function isDuplicateIdeaError(error) {
  return error?.code === "23505" && error?.constraint === "uq_content_posts_idea_id";
}

/**
 * Converte erros conhecidos do PostgreSQL
 * em erros de negócio.
 */
function handleDatabaseError(error) {
  if (isDuplicateIdeaError(error)) {
    fail(409, "IDEA_ALREADY_LINKED", "A pauta já está vinculada a uma publicação.");
  }

  throw error;
}

/**
 * Cria uma instância do Service.
 *
 * A injeção de dependências permite testes
 * automatizados sem acesso ao banco real.
 */
function createContentPostsService({
  database = pool,

  posts = postsRepository,

  ideas = ideasRepository,
} = {}) {
  /**
   * Valida e bloqueia a marca durante
   * a criação da publicação.
   */
  async function validateBrand(brandId, client) {
    const brand = await ideas.lockBrandById(brandId, client);

    if (!brand) {
      fail(404, "BRAND_NOT_FOUND", "Marca não encontrada.");
    }

    if (!brand.active) {
      fail(409, "BRAND_INACTIVE", "A marca está inativa.");
    }

    return brand;
  }

  /**
   * Valida uma versão específica do Brand Kit.
   *
   * Versões históricas são permitidas para
   * preservar a rastreabilidade editorial.
   */
  async function validateBrandKit(brandKitId, brandId, client) {
    const existingKit = await ideas.findBrandKitById(brandKitId, client);

    if (!existingKit) {
      fail(404, "BRAND_KIT_NOT_FOUND", "Brand Kit não encontrado.");
    }

    if (existingKit.brand_id !== brandId) {
      fail(409, "BRAND_KIT_MISMATCH", "O Brand Kit não pertence à marca informada.");
    }

    const brandKit = await ideas.lockBrandKitById(brandKitId, client);

    if (!brandKit) {
      fail(404, "BRAND_KIT_NOT_FOUND", "Brand Kit não encontrado.");
    }

    if (brandKit.brand_id !== brandId) {
      fail(409, "BRAND_KIT_MISMATCH", "O Brand Kit não pertence à marca informada.");
    }

    return brandKit;
  }

  /**
   * Persiste uma publicação e verifica
   * se o PostgreSQL retornou o registro.
   */
  async function insertPost(data, client) {
    const result = await posts.createPost(data, client);

    const post = result?.rows?.[0];

    if (!post || !post.id) {
      fail(500, "POST_CREATION_FAILED", "Não foi possível confirmar a criação da publicação.");
    }

    return post;
  }

  /**
   * Cria uma publicação sem pauta vinculada.
   *
   * Mantém compatibilidade com o workflow legado.
   * Não exige Brand Kit ou metadados adicionais.
   */
  async function createLegacyPost(data, client) {
    await validateBrand(data.brand_id, client);

    if (data.brand_kit_id) {
      await validateBrandKit(data.brand_kit_id, data.brand_id, client);
    }

    return insertPost(
      {
        ...data,

        idea_id: null,

        brand_kit_id: data.brand_kit_id ?? null,
      },
      client,
    );
  }

  /**
   * Valida o estado da pauta.
   */
  function validateIdeaStatus(idea) {
    if (idea.status === "USED") {
      fail(409, "IDEA_ALREADY_USED", "A pauta já foi consumida.");
    }

    if (idea.status !== "APPROVED") {
      fail(409, "IDEA_NOT_APPROVED", "Somente pautas aprovadas podem gerar publicações.");
    }
  }

  /**
   * Define o Brand Kit da publicação vinculada.
   *
   * A publicação deve utilizar exatamente a versão
   * registrada na pauta.
   */
  function resolveIdeaBrandKit(data, idea) {
    if (!idea.brand_kit_id) {
      fail(409, "IDEA_BRAND_KIT_REQUIRED", "A pauta não possui um Brand Kit associado.");
    }

    if (data.brand_kit_id != null && data.brand_kit_id !== idea.brand_kit_id) {
      fail(409, "IDEA_BRAND_KIT_MISMATCH", "O Brand Kit informado diverge do Brand Kit da pauta.");
    }

    return idea.brand_kit_id;
  }

  /**
   * Define o objetivo editorial da publicação.
   *
   * Quando não informado, utiliza o objetivo
   * originalmente registrado na pauta.
   */
  function resolveIdeaObjective(data, idea) {
    if (typeof idea.objective !== "string" || !idea.objective.trim()) {
      fail(409, "IDEA_OBJECTIVE_REQUIRED", "A pauta não possui um objetivo editorial válido.");
    }

    if (data.objective != null && data.objective !== idea.objective) {
      fail(409, "IDEA_OBJECTIVE_MISMATCH", "O objetivo informado diverge do objetivo da pauta.");
    }

    return idea.objective;
  }

  /**
   * Cria uma publicação vinculada a uma pauta.
   *
   * A criação e o consumo acontecem dentro
   * da mesma transação PostgreSQL.
   */
  async function createLinkedPost(data, client) {
    /**
     * Proteção adicional às validações
     * realizadas pelo Validator.
     */
    if (data.status != null && data.status !== "DRAFT") {
      fail(400, "INVALID_INITIAL_POST_STATUS", "Publicações vinculadas a pautas devem iniciar com status DRAFT.");
    }

    /**
     * 1. Valida a marca.
     */
    await validateBrand(data.brand_id, client);

    /**
     * 2. Consulta e bloqueia a pauta.
     *
     * O bloqueio impede dois consumidores
     * de processarem simultaneamente a mesma pauta.
     */
    const idea = await ideas.lockIdeaById(data.idea_id, data.brand_id, client);

    if (!idea) {
      fail(404, "IDEA_NOT_FOUND", "Pauta editorial não encontrada.");
    }

    /**
     * 3. Verifica se a pauta pode ser consumida.
     */
    validateIdeaStatus(idea);

    /**
     * 4. Confirma que não existe publicação
     * previamente vinculada.
     */
    const existingPost = await posts.findPostByIdeaId(idea.id, data.brand_id, client);

    if (existingPost) {
      fail(409, "IDEA_ALREADY_LINKED", "A pauta já está vinculada a uma publicação.");
    }

    /**
     * 5. Resolve a versão do Brand Kit.
     */
    const brandKitId = resolveIdeaBrandKit(data, idea);

    await validateBrandKit(brandKitId, data.brand_id, client);

    /**
     * 6. Resolve o objetivo editorial.
     */
    const objective = resolveIdeaObjective(data, idea);

    /**
     * 7. Cria a publicação.
     */
    const post = await insertPost(
      {
        ...data,

        idea_id: idea.id,

        brand_kit_id: brandKitId,

        objective,

        status: "DRAFT",
      },
      client,
    );

    /**
     * 8. Consome a pauta.
     *
     * Se esta operação não for concluída,
     * a publicação também será revertida.
     */
    const consumedIdea = await ideas.markIdeaAsUsed(
      {
        id: idea.id,

        brand_id: data.brand_id,

        post_id: post.id,
      },
      client,
    );

    if (!consumedIdea || consumedIdea.status !== "USED") {
      fail(409, "IDEA_CONSUMPTION_CONFLICT", "Não foi possível consumir a pauta editorial.");
    }

    return post;
  }

  /**
   * Método principal de criação.
   *
   * Recebe dados previamente normalizados
   * pelo Validator.
   */
  async function createPost(data) {
    try {
      return await withTransaction(database, async (client) => {
        if (data.idea_id) {
          return createLinkedPost(data, client);
        }

        return createLegacyPost(data, client);
      });
    } catch (error) {
      handleDatabaseError(error);
    }
  }

  return {
    createPost,
  };
}

const service = createContentPostsService();

module.exports = {
  ...service,

  ContentPostError,

  createContentPostsService,
};
