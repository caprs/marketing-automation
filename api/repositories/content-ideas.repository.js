const pool = require("../config/database");

/**
 * Campos retornados nas consultas de pautas.
 */
const IDEA_COLUMNS = `
  id,
  brand_id,
  brand_kit_id,
  title,
  topic,
  editorial_pillar,
  objective,
  editorial_category,
  brand_exposure,
  source,
  research_context,
  editorial_score,
  selection_context,
  status,
  priority,
  scheduled_for,
  created_at,
  updated_at
`;

/**
 * Normaliza os tipos retornados pelo PostgreSQL.
 *
 * O driver pg retorna colunas numeric como string,
 * enquanto consultas com agregação JSONB podem
 * retornar esses mesmos valores como number.
 *
 * O contrato de pautas utiliza number ou null
 * para editorial_score.
 */
function normalizeIdea(idea) {
  if (!idea) {
    return null;
  }

  // Preserva objetos que não possuem este campo.
  if (!Object.prototype.hasOwnProperty.call(idea, "editorial_score")) {
    return idea;
  }

  if (idea.editorial_score == null) {
    return {
      ...idea,
      editorial_score: null,
    };
  }

  const score = Number(idea.editorial_score);

  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new Error("Pontuação editorial inválida retornada pelo PostgreSQL.");
  }

  return {
    ...idea,
    editorial_score: score,
  };
}

/**
 * Busca uma marca pelo identificador.
 */
async function findBrandById(brandId, db = pool) {
  const result = await db.query(
    `
      SELECT
        id,
        slug,
        name,
        active
      FROM brands
      WHERE id = $1
    `,
    [brandId],
  );

  return result.rows[0] ?? null;
}

/**
 * Busca e bloqueia a marca durante uma transação.
 *
 * Deve receber um client com transação ativa.
 */
async function lockBrandById(brandId, db) {
  const result = await db.query(
    `
      SELECT
        id,
        slug,
        name,
        active
      FROM brands
      WHERE id = $1
      FOR UPDATE
    `,
    [brandId],
  );

  return result.rows[0] ?? null;
}

/**
 * Consulta uma versão específica do Brand Kit,
 * incluindo versões históricas.
 */
async function findBrandKitById(brandKitId, db = pool) {
  const result = await db.query(
    `
      SELECT
        id,
        brand_id,
        version,
        data,
        active
      FROM brand_kits
      WHERE id = $1
    `,
    [brandKitId],
  );

  return result.rows[0] ?? null;
}

/**
 * Bloqueia o Brand Kit contra alterações durante
 * a criação de uma pauta.
 */
async function lockBrandKitById(brandKitId, db) {
  const result = await db.query(
    `
      SELECT
        id,
        brand_id,
        version,
        data,
        active
      FROM brand_kits
      WHERE id = $1
      FOR SHARE
    `,
    [brandKitId],
  );

  return result.rows[0] ?? null;
}

/**
 * Insere uma nova pauta editorial.
 */
async function createIdea(idea, db = pool) {
  const result = await db.query(
    `
      INSERT INTO content_ideas (
        brand_id,
        brand_kit_id,
        title,
        topic,
        editorial_pillar,
        objective,
        editorial_category,
        brand_exposure,
        source,
        research_context,
        editorial_score,
        selection_context,
        priority,
        scheduled_for,
        status
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10::jsonb,
        $11,
        $12::jsonb,
        $13,
        $14,
        'DRAFT'
      )
      RETURNING
        ${IDEA_COLUMNS}
    `,
    [
      idea.brand_id,
      idea.brand_kit_id,
      idea.title,
      idea.topic,
      idea.editorial_pillar,
      idea.objective,
      idea.editorial_category,
      idea.brand_exposure,
      idea.source,

      idea.research_context == null ? null : JSON.stringify(idea.research_context),

      idea.editorial_score ?? null,

      idea.selection_context == null ? null : JSON.stringify(idea.selection_context),

      idea.priority ?? 0,
      idea.scheduled_for ?? null,
    ],
  );

  return normalizeIdea(result.rows[0]);
}

/**
 * Consulta uma pauta específica, garantindo
 * o isolamento entre marcas.
 */
async function findIdeaById(ideaId, brandId, db = pool) {
  const result = await db.query(
    `
      SELECT
        ${IDEA_COLUMNS}
      FROM content_ideas
      WHERE id = $1
        AND brand_id = $2
    `,
    [ideaId, brandId],
  );

  return normalizeIdea(result.rows[0]);
}

/**
 * Consulta e bloqueia uma pauta durante
 * uma atualização transacional.
 */
async function lockIdeaById(ideaId, brandId, db) {
  const result = await db.query(
    `
      SELECT
        ${IDEA_COLUMNS}
      FROM content_ideas
      WHERE id = $1
        AND brand_id = $2
      FOR UPDATE
    `,
    [ideaId, brandId],
  );

  return normalizeIdea(result.rows[0]);
}

/**
 * Constrói filtros utilizando parâmetros SQL
 * e nomes de colunas conhecidos.
 */
function buildIdeaFilters(filters) {
  const conditions = ["brand_id = $1"];

  const values = [filters.brand_id];

  const allowedFilters = ["brand_kit_id", "status", "editorial_category", "editorial_pillar", "brand_exposure"];

  for (const field of allowedFilters) {
    const value = filters[field];

    if (value != null) {
      values.push(value);

      conditions.push(`${field} = $${values.length}`);
    }
  }

  if (filters.days != null) {
    values.push(filters.days);

    conditions.push(
      `
        created_at >= (
          NOW() -
          ($${values.length}::integer * INTERVAL '1 day')
        )
      `,
    );
  }

  return {
    where: conditions.join(" AND "),
    values,
  };
}

/**
 * Consulta pautas editoriais com filtros
 * e paginação consistente.
 */
async function listIdeas(filters, db = pool) {
  const { where, values } = buildIdeaFilters(filters);

  const limitPosition = values.length + 1;
  const offsetPosition = values.length + 2;

  const result = await db.query(
    `
      WITH filtered_ideas AS (
        SELECT
          ${IDEA_COLUMNS}
        FROM content_ideas
        WHERE ${where}
      ),
      paginated_ideas AS (
        SELECT *
        FROM filtered_ideas
        ORDER BY
          created_at DESC,
          id DESC
        LIMIT $${limitPosition}
        OFFSET $${offsetPosition}
      )
      SELECT
        (
          SELECT COUNT(*)
          FROM filtered_ideas
        ) AS total,
        COALESCE(
          (
            SELECT jsonb_agg(
              p ORDER BY p.created_at DESC, p.id DESC
            )
            FROM paginated_ideas AS p
          ),
          '[]'::jsonb
        ) AS ideas
    `,
    [...values, filters.limit ?? 20, filters.offset ?? 0],
  );

  return {
    total: Number(result.rows[0].total),

    ideas: result.rows[0].ideas.map(normalizeIdea),
  };
}

/**
 * Atualiza o status de uma pauta, protegendo
 * contra estados desatualizados.
 */
async function updateIdeaStatus({ id, brand_id, current_status, status }, db = pool) {
  const result = await db.query(
    `
      UPDATE content_ideas
      SET
        status = $1,
        updated_at = NOW()
      WHERE id = $2
        AND brand_id = $3
        AND status = $4
        AND status <> $1
      RETURNING
        ${IDEA_COLUMNS}
    `,
    [status, id, brand_id, current_status],
  );

  return normalizeIdea(result.rows[0]);
}

async function markIdeaAsUsed({ id, brand_id, post_id }, db) {
  if (!db || db === pool || typeof db.query !== "function") {
    throw new Error("O consumo da pauta exige um cliente PostgreSQL transacional.");
  }

  const result = await db.query(
    `
      UPDATE content_ideas
      SET
        status = 'USED',
        updated_at = NOW()

      WHERE id = $1

        AND brand_id = $2

        AND status = 'APPROVED'

        AND brand_kit_id IS NOT NULL

        AND EXISTS (
          SELECT 1

          FROM content_posts AS cp

          WHERE cp.id = $3

            AND cp.idea_id = content_ideas.id

            AND cp.brand_id = content_ideas.brand_id

            AND cp.brand_kit_id = content_ideas.brand_kit_id

            AND cp.status = 'DRAFT'
        )

      RETURNING
        ${IDEA_COLUMNS}
    `,
    [id, brand_id, post_id],
  );

  return normalizeIdea(result.rows[0]);
}
module.exports = {
  findBrandById,
  lockBrandById,

  findBrandKitById,
  lockBrandKitById,

  createIdea,
  findIdeaById,
  lockIdeaById,

  listIdeas,
  updateIdeaStatus,

  markIdeaAsUsed,
};
