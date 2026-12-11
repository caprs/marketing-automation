# Arquitetura da API

## Estrutura

```text
api/
├── app.js                 # Express configurável e exportável
├── server.js              # único bootstrap HTTP
├── config/                # ambiente, Pool, R2 e caminhos
├── routes/                # declaração dos 21 endpoints
├── controllers/           # req/res e tradução de respostas HTTP
├── services/              # regras de negócio e integrações
├── repositories/          # SQL parametrizado
├── helpers/               # UUID, hash, XML e renderização
├── middlewares/           # autenticação por domínio
└── validators/            # validações de payload
```

Os diretórios `brand/`, `brand-kits/` e `output/` continuam no mesmo local. A API usa `config/paths.js` para que a movimentação dos módulos JavaScript não altere os caminhos dos arquivos.

## Fluxo de uma requisição

`server.js` carrega `app.js` e abre o listener em `127.0.0.1`. `app.js` carrega o `.env`, instala `express.json()` e registra `routes/index.js`. Cada rota aplica seu middleware, chama um controller, que valida a entrada e delega ao service ou repository. O controller é a única camada que conhece `req` e `res`.

## Configuração e PostgreSQL

`config/env.js` carrega o `.env` antes de criar clientes. `config/database.js` exporta um único `pg.Pool`. Repositories recebem opcionalmente um client; em uma transação, services passam sempre o mesmo client para todas as consultas.

Os fluxos de slides e revisão usam `BEGIN`, `COMMIT`, `ROLLBACK` e `client.release()`. A revisão humana mantém o advisory lock por post e os locks `FOR UPDATE` existentes.

## Evolução da API

Para adicionar endpoint: crie ou escolha uma rota em `routes/`, crie controller, extraia regras para service e SQL para repository, e registre o módulo na ordem correta em `routes/index.js`. Para integrações, coloque o cliente em `config/` e a operação em `services/`. Para uma consulta, adicione um método ao repository do domínio e aceite o client transacional como último argumento.

## Execução

```bash
npm start
npm test
```

Para testes, importe `api/app.js`; isso configura a aplicação, mas não inicia o servidor HTTP. O listener é aberto somente por `api/server.js`.
