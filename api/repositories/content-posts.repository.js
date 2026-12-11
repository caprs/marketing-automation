const pool = require("../config/database");

/**
 * Cria uma publicação editorial.
 *
 * Aceita um cliente PostgreSQL explícito para permitir
 * a participação em transações compartilhadas.
 *
 * A validação das regras de negócio pertence ao service.
 */
async function createPost(data, db = pool) {
  const ideaId = data.idea_id ?? data.ideia_id ?? null;

  return db.query(
    `
      INSERT INTO content_posts (
        brand_id,
        idea_id,
        brand_kit_id,
        format,
        objective,
        title,
        hook,
        caption,
        cta,
        content_angle,
        hook_type,
        content_structure,
        target_audience,
        key_message,
        visual_style,
        status,
        generation_model,
        prompt_version,
        workflow_version
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, $19
      )
      RETURNING *
    `,
    [
      data.brand_id,
      ideaId,
      data.brand_kit_id ?? null,
      data.format ?? "CAROUSEL",
      data.objective ?? null,
      data.title ?? null,
      data.hook ?? null,
      data.caption ?? null,
      data.cta ?? null,
      data.content_angle ?? null,
      data.hook_type ?? null,
      data.content_structure ?? null,
      data.target_audience ?? null,
      data.key_message ?? null,
      data.visual_style ?? null,
      data.status ?? "DRAFT",
      data.generation_model ?? null,
      data.prompt_version ?? null,
      data.workflow_version ?? null,
    ],
  );
}

/**
 * Consulta uma publicação pelo identificador.
 *
 * Mantém o contrato anterior.
 */
async function findPost(postId, db = pool) {
  return db.query(
    `
      SELECT *
      FROM content_posts
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [postId],
  );
}

/**
 * Consulta uma publicação vinculada a uma pauta.
 *
 * A consulta restringe os resultados à marca informada.
 *
 * O índice único parcial garante a existência de,
 * no máximo, uma publicação por pauta.
 */
async function findPostByIdeaId(ideaId, brandId, db = pool) {
  const result = await db.query(
    `
      SELECT *
      FROM content_posts
      WHERE idea_id = $1::uuid
        AND brand_id = $2::uuid
      LIMIT 1
    `,
    [ideaId, brandId],
  );

  return result.rows[0] ?? null;
}

/**
 * Atualiza os campos editáveis de uma publicação.
 *
 * Mantém os campos permitidos e o contrato anterior.
 *
 * Não permite alterar pauta, marca, Brand Kit,
 * status ou identificadores através deste método.
 */
async function updateContent(id, data, db = pool) {
  const fields = [];

  const values = [];

  let index = 1;

  for (const field of ["title", "hook", "caption", "cta"]) {
    if (data[field] !== undefined) {
      fields.push(`${field} = $${index}::text`);

      values.push(data[field]);

      index += 1;
    }
  }

  if (fields.length === 0) {
    return null;
  }

  fields.push("updated_at = NOW()");

  values.push(id);

  return db.query(
    `
      UPDATE content_posts
      SET ${fields.join(", ")}
      WHERE id = $${index}::uuid
      RETURNING *
    `,
    values,
  );
}

/**
 * Consulta o histórico editorial.
 *
 * Mantém integralmente as regras anteriores.
 *
 * A evolução da consulta para controle semântico
 * de duplicidade será realizada em etapa posterior.
 */
async function findEditorialHistory(brandId, historyDays, limit, db = pool) {
  return db.query(
    `
      WITH ranked_contents AS (
        SELECT
          cp.title,
          cp.hook,
          cp.format,
          cp.status,
          cp.created_at,
          cp.published_at,

          ROW_NUMBER() OVER (
            PARTITION BY
              LOWER(TRIM(COALESCE(cp.title, ''))),
              LOWER(TRIM(COALESCE(cp.hook, '')))

            ORDER BY
              cp.created_at DESC,
              cp.id DESC
          ) AS duplicate_rank

        FROM content_posts cp

        WHERE cp.brand_id = $1::uuid

          AND cp.created_at >=
            NOW() - ($2::integer * INTERVAL '1 day')

          AND (
            NULLIF(TRIM(cp.title), '') IS NOT NULL
            OR
            NULLIF(TRIM(cp.hook), '') IS NOT NULL
          )
      )

      SELECT
        title AS topic,
        hook,
        format,
        status,

        CASE
          WHEN published_at IS NOT NULL
          THEN GREATEST(
            0,
            FLOOR(
              EXTRACT(
                EPOCH FROM (NOW() - published_at)
              ) / 86400
            )::integer
          )
          ELSE NULL
        END AS published_days_ago

      FROM ranked_contents

      WHERE duplicate_rank = 1

      ORDER BY created_at DESC

      LIMIT $3::integer
    `,
    [brandId, historyDays, limit],
  );
}

module.exports = {
  createPost,
  findPost,
  findPostByIdeaId,
  updateContent,
  findEditorialHistory,
};
