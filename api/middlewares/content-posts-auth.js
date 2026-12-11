const { authenticateReviewApi } = require("./auth");

/**
 * Identifica requisições que tentam vincular
 * uma publicação a uma pauta editorial.
 *
 * Considera o identificador oficial e o legado.
 *
 * Valores inválidos também exigem autenticação,
 * desde que não sejam nulos ou ausentes.
 */
function requiresEditorialAuthentication(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return false;
  }

  return ["idea_id", "ideia_id"].some((field) => {
    return Object.prototype.hasOwnProperty.call(body, field) && body[field] !== null && body[field] !== undefined;
  });
}

/**
 * Exige autenticação para publicações
 * vinculadas a pautas editoriais.
 *
 * Publicações sem pauta preservam temporariamente
 * o comportamento do workflow legado.
 */
function authenticateContentPostCreation(req, res, next) {
  if (!requiresEditorialAuthentication(req.body)) {
    return next();
  }

  return authenticateReviewApi(req, res, next);
}

module.exports = {
  requiresEditorialAuthentication,

  authenticateContentPostCreation,
};
