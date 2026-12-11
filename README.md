# Marketing Automation

Plataforma de automação de marketing do AssertChat, preparada para operar com múltiplas marcas, geração de conteúdo, Brand Kits, renderização de carrosséis, PostgreSQL, Cloudflare R2 e integrações com n8n.

## Tecnologias

- Node.js 20 e CommonJS;
- Express 5;
- PostgreSQL 16;
- Sharp e ImageMagick para renderização e normalização de imagens;
- Cloudflare R2 via AWS SDK;
- OpenArt para geração de imagens;
- n8n para orquestração dos workflows.

## Arquitetura

A API está organizada por domínio em `api/`:

```text
api/
├── app.js                 # Express exportável para testes
├── server.js              # bootstrap HTTP
├── config/                # ambiente, PostgreSQL, R2 e caminhos
├── routes/                # endpoints
├── controllers/           # req/res
├── services/              # regras de negócio e integrações
├── repositories/          # SQL parametrizado
├── helpers/               # funções reutilizáveis
├── middlewares/           # autenticação
└── validators/            # validações de payload
```

Consulte [docs/architecture.md](docs/architecture.md) para o fluxo detalhado e [docs/api-refactor-report.md](docs/api-refactor-report.md) para o inventário dos endpoints.

## Pré-requisitos

- Node.js 20 ou superior;
- npm;
- Docker e Docker Compose para PostgreSQL local;
- ImageMagick (`convert`) se a geração/normalização OpenArt for utilizada;
- credenciais e ferramentas externas configuradas somente fora do versionamento.

## Instalação

```bash
npm ci
cp .env.example .env
```

Edite `.env` localmente. Nunca substitua valores de produção no `.env.example`, nunca versione `.env` e nunca coloque chaves em Brand Kits, scripts, testes ou documentação.

## PostgreSQL

Preencha no `.env` as variáveis `POSTGRES_*` e inicie o banco:

```bash
docker compose up -d postgres
```

Para comandos locais que não carregam `.env` automaticamente, exporte as variáveis na sessão:

```bash
set -a
. ./.env
set +a
```

Em uma instalação nova, crie a estrutura base uma única vez:

```bash
psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" -f database/schema.sql
```

Depois aplique migrations pelo executor, que valida o checksum e exige o banco esperado:

```bash
node database/run-migration.js 001_editorial_metadata_v2.sql --execute
```

Não execute esse procedimento em um banco já homologado sem revisar o estado de `schema_migrations`. Esta preparação do primeiro commit não executa migrations, seeds ou comandos contra o banco.

## Brand Kits

Os arquivos versionáveis ficam em `brand-kits/`. Para uma instalação nova, confira os JSONs e sincronize cada marca usando o modo dry-run do script:

```bash
node database/seed-brand-kits.js --brand=assertchat
node database/seed-brand-kits.js --brand=assertech
```

Somente depois de revisar a saída, e apenas em um banco apropriado, use `--execute`. O script mantém versões e permite restauração explícita; não execute seeds no banco de produção sem autorização.

## Inicialização da API

```bash
npm start
```

A API escuta por padrão em `http://127.0.0.1:3001`. O `API_PORT` pode ser alterado no `.env`; o bind permanece em `127.0.0.1` para compatibilidade com o ngrok e com o ambiente local.

Para testes, importe `api/app.js`; essa importação não inicia um listener HTTP.

## Testes

```bash
npm test
```

Os testes de regressão usam validações e mocks locais. Não geram imagens pagas, não publicam conteúdo e não fazem alterações no PostgreSQL.

## Integração com n8n

O n8n deve chamar a API pelos endpoints documentados, enviando `x-internal-api-key` quando exigido. Workflows não sanitizados não devem ser versionados; exportações sanitizadas podem ser adicionadas posteriormente em uma pasta explicitamente revisada.

Os endpoints de revisão humana somente atualizam estados editoriais. Aprovação não agenda nem publica automaticamente no Buffer.

## Segurança

- mantenha `.env` fora do Git;
- use valores diferentes por ambiente para `MARKETING_API_KEY`;
- não registre senhas, tokens ou URLs autenticadas em logs;
- use o header interno somente em canal protegido;
- revise Brand Kits e prompts antes de versionar;
- não inclua dumps, `postgres-data`, `output/`, backups ou workflows não sanitizados;
- rotacione imediatamente qualquer credencial que tenha sido exposta;
- valide o conteúdo de `git diff --cached` antes do primeiro commit.
