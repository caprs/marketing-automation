const { Pool } = require("pg");
const { postgres } = require("./env");

// Este é o único Pool da aplicação. Repositórios aceitam um client explícito
// nas transações e nunca abrem uma conexão paralela durante o fluxo.
const pool = new Pool(postgres);

module.exports = pool;
