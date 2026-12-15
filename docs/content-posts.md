# Content Posts — Publicações editoriais

## 1. Objetivo

O módulo Content Posts é responsável pela criação e persistência
das publicações editoriais do Marketing Automation.

A implementação permite:

- Criar publicações a partir de pautas editoriais aprovadas.
- Vincular publicações ao Brand Kit utilizado no planejamento.
- Persistir metadados editoriais e estilos visuais.
- Consumir pautas automaticamente após a criação da publicação.
- Impedir a criação de múltiplas publicações para uma mesma pauta.
- Preservar a compatibilidade com o workflow legado do n8n.
- Garantir isolamento dos registros entre marcas.

A criação da publicação não representa sua publicação efetiva
nas redes sociais.

## 2. Arquitetura

O módulo utiliza a arquitetura modular da API:

```text
HTTP Request
    |
    v
Routes
    |
    v
Authentication Middleware
    |
    v
Controller
    |
    v
Validator
    |
    v
Service
    |
    v
Repositories
    |
    v
PostgreSQL
```

### Arquivos principais

| Arquivo                                      | Responsabilidade                |
| -------------------------------------------- | ------------------------------- |
| api/routes/content-posts.routes.js           | Definição das rotas             |
| api/middlewares/content-posts-auth.js        | Autenticação condicional        |
| api/controllers/content-posts.controller.js  | Tratamento das requisições HTTP |
| api/validators/content-posts.validator.js    | Validação e normalização        |
| api/services/content-posts.service.js        | Regras de negócio e transações  |
| api/repositories/content-posts.repository.js | Persistência das publicações    |
| api/repositories/content-ideas.repository.js | Consulta e consumo das pautas   |

## 3. Endpoint de criação

```http
POST /api/content-posts
Content-Type: application/json
```

O endpoint suporta dois fluxos:

1. Criação vinculada a uma pauta editorial.
2. Criação legada sem pauta vinculada.

Ambos preservam a estrutura de resposta HTTP 201 utilizada
pela API anteriormente.

## 4. Autenticação

### 4.1. Publicação vinculada

A criação vinculada a uma pauta exige autenticação por meio
do header:

```http
x-internal-api-key: <MARKETING_API_KEY>
```

A chave deve corresponder à variável de ambiente:

```env
MARKETING_API_KEY=
```

A chave não deve ser versionada ou registrada em logs.

A autenticação é obrigatória quando existe um identificador
não nulo em qualquer um dos campos:

- idea_id
- ideia_id

Identificadores inválidos também exigem autenticação antes
de serem processados pelo Validator.

A utilização de um identificador nulo não neutraliza a
autenticação exigida pelo outro campo.

### 4.2. Publicação legada

Publicações sem identificador de pauta permanecem temporariamente
compatíveis com o workflow anterior, sem exigir autenticação
neste endpoint.

Essa exceção existe exclusivamente para evitar a interrupção
do workflow legado durante a migração editorial.

### 4.3. Limitação de segurança conhecida

A criação legada sem autenticação permite o cadastro de
publicações sem pauta por consumidores que tenham acesso
à rota.

Essa compatibilidade é temporária.

Após a migração do workflow n8n, deverá ser avaliada a exigência
de autenticação em todas as operações de criação.

A API não deve ser exposta publicamente sem os controles de
acesso apropriados.

## 5. Campos aceitos

| Campo             | Tipo   | Obrigatório | Limite ou regra                |
| ----------------- | ------ | ----------- | ------------------------------ |
| brand_id          | UUID   | Sim         | Marca existente e ativa        |
| idea_id           | UUID   | Não         | Identificador oficial da pauta |
| ideia_id          | UUID   | Não         | Alias legado                   |
| brand_kit_id      | UUID   | Não         | Brand Kit associado à marca    |
| format            | String | Não         | Formato permitido              |
| objective         | String | Não         | 100 caracteres                 |
| title             | String | Não         | 255 caracteres                 |
| hook              | String | Não         | Coluna text                    |
| caption           | String | Não         | Coluna text                    |
| cta               | String | Não         | Coluna text                    |
| content_angle     | String | Não         | 150 caracteres                 |
| hook_type         | String | Não         | 100 caracteres                 |
| content_structure | String | Não         | 150 caracteres                 |
| target_audience   | String | Não         | 150 caracteres                 |
| key_message       | String | Não         | Coluna text                    |
| visual_style      | String | Não         | 50 caracteres                  |
| status            | String | Não         | Estado permitido               |
| generation_model  | String | Não         | 100 caracteres                 |
| prompt_version    | String | Não         | 50 caracteres                  |
| workflow_version  | String | Não         | 50 caracteres                  |

### 5.1. Valores padrão

Quando não informados ou explicitamente nulos:

```json
{
  "format": "CAROUSEL",
  "status": "DRAFT"
}
```

### 5.2. Formatos permitidos

- CAROUSEL
- STATIC
- REEL
- STORY

### 5.3. Estados permitidos

- DRAFT
- GENERATING
- GENERATED
- QA_PENDING
- QA_FAILED
- REVIEW_PENDING
- APPROVED
- REJECTED
- SCHEDULED
- PUBLISHED
- FAILED

Publicações vinculadas a pautas devem iniciar obrigatoriamente
com status DRAFT.

O fluxo legado preserva os demais estados permitidos por
compatibilidade com a implementação anterior.

A aceitação de um estado pelo endpoint não representa a
execução automática das operações externas correspondentes.

## 6. Normalização e validação

O Validator:

- Exige que o payload seja um objeto JSON.
- Valida os identificadores UUID.
- Normaliza UUIDs para letras minúsculas.
- Respeita os limites varchar do PostgreSQL.
- Contabiliza caracteres Unicode corretamente.
- Rejeita caracteres nulos.
- Rejeita sequências Unicode inválidas.
- Rejeita tipos incompatíveis.
- Preserva espaços e quebras de linha dos textos.
- Preserva strings vazias por compatibilidade.
- Preserva valores opcionais nulos.
- Encaminha somente campos reconhecidos ao Service.
- Não modifica o objeto original recebido.

Campos adicionais não reconhecidos não são encaminhados
para persistência.

A validação de criação não substitui a validação editorial
de qualidade, claims, roteiro ou conteúdo.

## 7. Compatibilidade de identificadores

O identificador oficial da pauta é:

```json
{
  "idea_id": "<UUID_DA_PAUTA>"
}
```

O identificador legado permanece aceito:

```json
{
  "ideia_id": "<UUID_DA_PAUTA>"
}
```

Quando os dois campos são informados, seus valores normalizados
devem ser equivalentes.

Identificadores divergentes são rejeitados com HTTP 400.

A divergência entre um identificador UUID e um identificador
explicitamente nulo também é rejeitada.

Novas integrações devem utilizar exclusivamente idea_id.

## 8. Publicação vinculada a uma pauta

### 8.1. Regras de elegibilidade

A criação exige:

- Marca existente.
- Marca ativa.
- Pauta existente e pertencente à marca informada.
- Pauta com status APPROVED.
- Pauta ainda não consumida.
- Ausência de publicação anteriormente vinculada à pauta.
- Brand Kit associado à pauta.
- Brand Kit pertencente à mesma marca.
- Objetivo editorial válido associado à pauta.
- Status inicial DRAFT.

Pautas DRAFT, REJECTED ou USED não podem gerar novas
publicações.

### 8.2. Herança do Brand Kit

Quando brand_kit_id não é informado, a publicação herda
o Brand Kit da pauta.

Caso seja informado explicitamente, deve corresponder ao
Brand Kit associado à pauta.

O módulo permite utilizar versões históricas do Brand Kit,
inclusive versões inativas, quando já estiverem associadas
a uma pauta aprovada.

Uma publicação não deve substituir automaticamente o Brand Kit
histórico pela versão atualmente ativa.

Essa regra garante a rastreabilidade da política editorial
utilizada no planejamento.

### 8.3. Herança do objetivo editorial

Quando objective não é informado, a publicação herda
o objetivo da pauta.

Caso seja informado explicitamente, deve corresponder
ao objetivo editorial da pauta.

Objetivos divergentes são rejeitados.

### 8.4. Exemplo de requisição

```json
{
  "brand_id": "11111111-1111-4111-8111-111111111111",
  "idea_id": "22222222-2222-4222-8222-222222222222",
  "format": "CAROUSEL",
  "title": "Como organizar o atendimento da sua empresa",
  "hook": "Sua equipe perde tempo procurando conversas?",
  "caption": "Organize seus canais de atendimento.",
  "cta": "Conheça o AssertChat.",
  "content_angle": "Eficiência operacional",
  "hook_type": "question",
  "content_structure": "problem_solution",
  "target_audience": "Gestores de atendimento",
  "key_message": "Organização do atendimento",
  "visual_style": "editorial",
  "generation_model": "modelo-utilizado",
  "prompt_version": "v2",
  "workflow_version": "v2"
}
```

Os identificadores apresentados são exemplos fictícios.

O Brand Kit e o objetivo editorial são herdados da pauta
neste exemplo.

## 9. Criação legada

A publicação sem pauta continua sendo permitida.

Exemplo:

```json
{
  "brand_id": "11111111-1111-4111-8111-111111111111",
  "format": "CAROUSEL",
  "objective": "educacao",
  "title": "Organização do atendimento",
  "hook": "Melhore a rotina da sua equipe",
  "caption": "Organização e produtividade no atendimento.",
  "cta": "Conheça nossas soluções.",
  "status": "DRAFT"
}
```

Nesse fluxo:

- A marca deve existir e estar ativa.
- idea_id permanece nulo.
- Nenhuma pauta é consultada ou consumida.
- brand_kit_id pode permanecer nulo.
- Quando informado, o Brand Kit deve existir e pertencer
  à marca.
- Múltiplas publicações sem pauta continuam permitidas.

A criação legada não deve ser utilizada como padrão do
novo workflow editorial.

## 10. Respostas HTTP

### 10.1. Sucesso

```http
HTTP/1.1 201 Created
```

Exemplo resumido da resposta:

```json
{
  "success": true,
  "post": {
    "id": "33333333-3333-4333-8333-333333333333",
    "brand_id": "11111111-1111-4111-8111-111111111111",
    "idea_id": "22222222-2222-4222-8222-222222222222",
    "brand_kit_id": "44444444-4444-4444-8444-444444444444",
    "format": "CAROUSEL",
    "objective": "educacao",
    "title": "Como organizar o atendimento da sua empresa",
    "status": "DRAFT",
    "visual_style": "editorial"
  }
}
```

A resposta real contém o registro retornado pelo PostgreSQL,
incluindo os demais campos e timestamps.

O HTTP 201 confirma a criação do registro.

Não confirma:

- Geração das imagens.
- Renderização do carrossel.
- Criação dos slides.
- Aprovação humana.
- Criação de rascunho no Buffer.
- Agendamento.
- Publicação nas redes sociais.

### 10.2. Erro de validação

```http
HTTP/1.1 400 Bad Request
```

Estrutura:

```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "error": "Mensagem descritiva da falha de validação."
}
```

### 10.3. Erro de negócio

Exemplo:

```http
HTTP/1.1 409 Conflict
```

```json
{
  "success": false,
  "code": "IDEA_ALREADY_USED",
  "error": "A pauta já foi consumida."
}
```

### 10.4. Códigos de erro

| HTTP | Código                      | Motivo                                         |
| ---- | --------------------------- | ---------------------------------------------- |
| 400  | VALIDATION_ERROR            | Payload inválido                               |
| 400  | INVALID_INITIAL_POST_STATUS | Estado inicial incompatível                    |
| 401  | Não aplicável               | Chave de autenticação ausente ou inválida      |
| 404  | BRAND_NOT_FOUND             | Marca inexistente                              |
| 404  | BRAND_KIT_NOT_FOUND         | Brand Kit inexistente                          |
| 404  | IDEA_NOT_FOUND              | Pauta inexistente ou pertencente a outra marca |
| 409  | BRAND_INACTIVE              | Marca inativa                                  |
| 409  | BRAND_KIT_MISMATCH          | Brand Kit de outra marca                       |
| 409  | IDEA_NOT_APPROVED           | Pauta não aprovada                             |
| 409  | IDEA_ALREADY_USED           | Pauta anteriormente consumida                  |
| 409  | IDEA_ALREADY_LINKED         | Pauta já vinculada a uma publicação            |
| 409  | IDEA_BRAND_KIT_REQUIRED     | Pauta sem Brand Kit associado                  |
| 409  | IDEA_BRAND_KIT_MISMATCH     | Brand Kit informado diverge da pauta           |
| 409  | IDEA_OBJECTIVE_REQUIRED     | Pauta sem objetivo editorial válido            |
| 409  | IDEA_OBJECTIVE_MISMATCH     | Objetivo informado diverge da pauta            |
| 409  | IDEA_CONSUMPTION_CONFLICT   | Falha ao consumir a pauta                      |
| 500  | POST_CREATION_FAILED        | Não foi possível confirmar a criação           |
| 500  | Não aplicável               | Erro interno inesperado                        |
| 503  | Não aplicável               | Chave de autenticação não configurada na API   |

O código INVALID_INITIAL_POST_STATUS é uma proteção adicional
do Service. Requisições HTTP normalmente são rejeitadas
anteriormente pelo Validator com VALIDATION_ERROR.

Respostas de autenticação e erros inesperados não precisam
conter a propriedade code.

### 10.5. Erro interno

Erros inesperados retornam uma mensagem genérica, sem expor
consultas SQL, credenciais ou detalhes internos do servidor.

## 11. Transação de criação

A criação vinculada utiliza uma única conexão PostgreSQL
durante toda a operação.

Fluxo:

```text
BEGIN
  |
  +-- Bloquear marca para atualização
  |
  +-- Validar existência e estado da marca
  |
  +-- Bloquear pauta para atualização
  |
  +-- Validar elegibilidade da pauta
  |
  +-- Verificar publicação anteriormente vinculada
  |
  +-- Validar e bloquear Brand Kit
  |
  +-- Resolver objetivo editorial
  |
  +-- Inserir publicação com status DRAFT
  |
  +-- Atualizar pauta para USED
  |
COMMIT
```

Se qualquer operação falhar antes da confirmação:

```text
ROLLBACK
```

A criação da publicação e o consumo da pauta constituem
uma única operação transacional.

Não deve existir publicação vinculada criada por essa
operação sem o correspondente consumo da pauta.

### 11.1. Ordem dos bloqueios

A ordem utilizada é:

1. Marca: SELECT FOR UPDATE.
2. Pauta: SELECT FOR UPDATE.
3. Brand Kit: SELECT FOR SHARE.

A marca é bloqueada antes da pauta para manter a ordem
transacional compatível com as demais operações editoriais.

Os bloqueios são mantidos até a conclusão da transação.

### 11.2. Recuperação de falhas

Se ocorrer falha após a inserção da publicação, mas antes
da conclusão da transação:

- A publicação inserida é desfeita.
- O consumo da pauta é desfeito.
- A pauta permanece ou retorna ao status APPROVED.
- Uma nova tentativa pode ser realizada após a confirmação
  do rollback.

Caso ocorra perda de comunicação durante o COMMIT, o estado
final pode ser desconhecido pelo consumidor.

Nessa situação, o consumidor deve verificar o estado da pauta
e da publicação antes de realizar uma nova tentativa.

O módulo não executa retries automáticos.

## 12. Consumo da pauta

O consumo ocorre somente após a criação da publicação.

Transição:

```text
APPROVED -> USED
```

O Repository verifica:

- Existência da pauta.
- Correspondência da marca.
- Status APPROVED.
- Existência do Brand Kit associado.
- Existência da publicação criada.
- Correspondência entre publicação e pauta.
- Correspondência entre os Brand Kits.
- Status DRAFT da publicação.

O consumo exige um cliente PostgreSQL transacional explícito.

Não deve ser executado diretamente pelo pool padrão.

A API de Content Ideas não permite definir USED diretamente.

O estado USED é controlado pela criação transacional
da publicação.

## 13. Unicidade por pauta

A migration:

```text
database/migrations/002_unique_content_post_idea.sql
```

Cria o índice único parcial:

```sql
CREATE UNIQUE INDEX uq_content_posts_idea_id
ON public.content_posts (idea_id)
WHERE idea_id IS NOT NULL;
```

Garantias:

- Uma pauta pode estar vinculada a no máximo uma publicação.
- Publicações sem pauta continuam permitidas.
- Múltiplos valores nulos não violam o índice.
- A integridade não depende exclusivamente do código JavaScript.
- O PostgreSQL impede duplicações concorrentes.

A migration verifica previamente a existência de vínculos
duplicados.

Nenhum registro histórico é removido automaticamente.

O índice anterior não único permanece preservado.

### 13.1. Tratamento de conflitos

Violações PostgreSQL com:

```text
SQLSTATE: 23505
Constraint: uq_content_posts_idea_id
```

São convertidas para:

```text
HTTP 409
IDEA_ALREADY_LINKED
```

Violações de outras constraints não são classificadas
indevidamente como conflitos editoriais.

## 14. Idempotência e concorrência

A criação vinculada não possui comportamento idempotente
de resposta.

Após uma criação bem-sucedida, uma nova tentativa com
a mesma pauta retorna conflito HTTP 409.

O consumidor não deve interpretar esse conflito como uma
falha que exige retry automático.

Dependendo da condição identificada, o retorno poderá ser:

- IDEA_ALREADY_USED
- IDEA_ALREADY_LINKED

O bloqueio transacional e o índice único impedem a criação
de múltiplas publicações para uma mesma pauta.

A homologação de duas requisições HTTP simultâneas utilizando
commits reais foi concluída na etapa 09.11.

## 15. Metadados editoriais

A publicação mantém os seguintes campos:

- content_angle
- hook_type
- content_structure
- target_audience
- key_message
- visual_style
- generation_model
- prompt_version
- workflow_version
- brand_kit_id
- idea_id

Esses campos permitem rastrear:

- Abordagem editorial.
- Estratégia de abertura.
- Estrutura narrativa.
- Público-alvo.
- Mensagem principal.
- Estilo visual.
- Modelo utilizado.
- Versão do prompt.
- Versão do workflow.
- Política editorial associada.

A categoria editorial e a exposição comercial permanecem
registradas na pauta.

Podem ser recuperadas pelo relacionamento entre
content_posts.idea_id e content_ideas.id.

Não é necessário duplicar esses campos na publicação
nesta etapa.

## 16. Isolamento entre marcas

A implementação protege os relacionamentos entre:

- brands
- brand_kits
- content_ideas
- content_posts

As validações impedem:

- Utilização de pauta de outra marca.
- Utilização de Brand Kit de outra marca.
- Consulta de publicação vinculada a uma pauta utilizando
  marca divergente.

O isolamento é reforçado pelas constraints compostas
introduzidas na migration:

```text
database/migrations/001_editorial_metadata_v2.sql
```

As duas marcas atualmente existentes são:

- AssertChat
- Assertech

O módulo não fixa os identificadores dessas marcas no
código funcional.

## 17. Preservação dos registros históricos

As publicações anteriores à implementação continuam válidas.

Não foi realizada:

- Exclusão automática de publicações.
- Associação retroativa de pautas.
- Classificação editorial automática dos registros antigos.
- Alteração dos estados das publicações existentes.
- Substituição de Brand Kits históricos.
- Alteração das publicações existentes no Buffer.

Campos editoriais anteriormente ausentes permanecem nulos.

Uma eventual classificação retroativa deverá ser tratada
em uma etapa específica.

## 18. Compatibilidade com os endpoints anteriores

A implementação preserva as demais operações existentes
do módulo:

```http
GET /api/content-posts/:postId/slides

GET /api/content-posts/:postId/package

PATCH /api/content-posts/:id/content
```

A atualização de conteúdo continua restrita aos campos:

- title
- hook
- caption
- cta

A consulta de histórico editorial existente também permanece
compatível com o comportamento anterior.

A aplicação continua expondo 24 endpoints.

A etapa atual não altera os contratos de integração com
OpenArt, R2, Buffer ou renderização de imagens.

## 19. Integração futura com o n8n

O novo workflow editorial deverá seguir a sequência:

```text
Consultar Brand Kit ativo
    |
Consultar histórico editorial
    |
Gerar pautas candidatas
    |
Validar política editorial
    |
Selecionar e registrar pauta
    |
Aprovar pauta
    |
Gerar e validar roteiro
    |
Criar publicação vinculada
    |
Gerar imagens e renderizar slides
    |
Executar controles de qualidade
    |
Encaminhar para revisão humana
```

A criação da publicação deve utilizar idea_id e o header
x-internal-api-key.

O workflow não deve atualizar manualmente o status da
pauta para USED.

A criação transacional da publicação realiza essa operação.

A sequência descrita representa a integração planejada,
não um workflow já implantado e homologado.

## 20. Testes automatizados

Execução:

```bash
npm test
```

Arquivos relacionados ao módulo:

```text
tests/content-posts.validator.test.js
tests/content-posts.auth.test.js
tests/content-posts.repository.test.js
tests/content-posts.service.test.js
tests/content-posts.controller.test.js
tests/content-posts.routes.test.js
```

A cobertura inclui também a autenticação condicional
e o consumo de pautas no Repository de Content Ideas.

Os testes verificam:

- Validação de payloads.
- Autenticação.
- Compatibilidade com o fluxo legado.
- Persistência de metadados.
- Regras de negócio.
- Isolamento entre marcas.
- Controle transacional.
- Tratamento de conflitos.
- Preservação dos contratos HTTP.
- Tratamento de erros inesperados.

Resultado registrado em 15/12/2026:

```text
Testes automatizados: 388
Aprovados: 388
Reprovados: 0
```

## 21. Homologação de unicidade no PostgreSQL

Script:

```text
scripts/homologar-content-posts-uniqueness.js
```

Execução:

```bash
node scripts/homologar-content-posts-uniqueness.js --execute
```

Resultado homologado:

```text
Verificações: 13
Aprovadas: 13
Reprovadas: 0
Registros residuais: 0
```

Foram verificadas a unicidade das pautas vinculadas,
a preservação dos valores nulos e as violações de
unicidade durante inserções e atualizações.

## 22. Homologação transacional no PostgreSQL

Script:

```text
scripts/homologar-content-posts.js
```

### 22.1. Proteção de execução

Sem autorização explícita:

```bash
node scripts/homologar-content-posts.js
```

O script não realiza a homologação.

Execução autorizada:

```bash
node scripts/homologar-content-posts.js --execute
```

Antes de executar, manter os workflows que utilizam o banco
inativos para evitar interferência nas verificações de
contagem.

### 22.2. Estratégia

O script utiliza:

- Banco PostgreSQL real.
- Service e Repositories reais.
- Transação externa.
- Savepoints para operações transacionais internas.
- Segunda conexão para validar bloqueios concorrentes.
- Falha controlada após consumo da pauta.
- Rollback final.
- Verificação de contagens.
- Verificação de registros residuais.

Nenhuma integração externa é necessária.

### 22.3. Resultado homologado

Data: 15/12/2026.

```text
Verificações aprovadas: 30/30
Pautas temporárias criadas: 7
Publicações temporárias criadas: 6
Registros residuais: 0
```

### 22.4. Preservação das contagens

| Tabela               | Antes | Durante | Após rollback |
| -------------------- | ----: | ------: | ------------: |
| content_ideas        |     0 |       7 |             0 |
| content_posts        |    82 |      88 |            82 |
| content_slides       |   492 |     492 |           492 |
| content_assets       |   510 |     510 |           510 |
| content_fingerprints |     0 |       0 |             0 |
| buffer_publications  |    14 |      14 |            14 |
| content_reviews      |     3 |       3 |             3 |
| brand_kits           |     3 |       3 |             3 |

O rollback final foi concluído com sucesso.

As contagens originais foram preservadas e nenhum registro
temporário permaneceu no banco.

### 22.5. Limitação da homologação

Os commits internos do Service foram representados por
RELEASE SAVEPOINT dentro da transação externa.

Portanto, essa homologação comprova o comportamento das
operações SQL, dos bloqueios e dos rollbacks, mas não
substitui a homologação HTTP com commits definitivos.

Essa verificação foi concluída na etapa 09.11.

## 23. Resultado consolidado

| Grupo                             | Aprovados |
| --------------------------------- | --------: |
| Testes automatizados da aplicação |       388 |
| Homologação de unicidade          |        13 |
| Homologação transacional          |        30 |
| Homologação HTTP real | 30 |
| Total | 461 |

Todas as execuções definitivas foram aprovadas. A falha de limpeza da primeira homologação HTTP foi corrigida.

O total representa verificações de diferentes níveis,
podendo existir sobreposição entre os comportamentos
cobertos.

## 24. Pendências conhecidas

- Integrar o novo contrato ao workflow n8n.
- Remover futuramente a exceção de autenticação do fluxo legado.
- Avaliar atualização do Node.js para a versão 22 ou superior,
  considerando o aviso de compatibilidade do AWS SDK.

O aviso de compatibilidade do AWS SDK não comprometeu
os testes realizados nesta etapa.

## 25. Status

A implementação do módulo Content Posts encontra-se
homologada nos testes automatizados e nas verificações
transacionais realizadas no PostgreSQL.

A homologação HTTP definitiva foi concluída. O merge na main foi concluído em 15/12/2026.

O workflow n8n ainda não foi alterado.


## 26. Homologação HTTP definitiva

Data: 15/12/2026.

### 26.1. Script

scripts/homologar-content-posts-http.js

Comando de execução autorizada:

    node scripts/homologar-content-posts-http.js --execute

### 26.2. Resultados

- Testes automatizados: 388/388.
- Homologação de unicidade: 13/13.
- Homologação transacional PostgreSQL: 30/30.
- Homologação HTTP real: 30/30.
- Total consolidado: 461 verificações aprovadas.
- Falhas na execução definitiva: 0.
- Registros residuais: 0.
- Tabelas monitoradas: 13.
- Publicações históricas preservadas: 82.
- Contagens e assinaturas dos registros preservadas.

### 26.3. Concorrência HTTP

Duas requisições simultâneas para a mesma pauta retornaram:

- HTTP 201: CREATED.
- HTTP 409: IDEA_ALREADY_USED.

Somente uma publicação foi persistida.
A pauta foi consumida corretamente com status USED.

### 26.4. Preservação dos registros

| Tabela | Antes | Durante | Depois |
|---|---:|---:|---:|
| automation_runs | 0 | 0 | 0 |
| brand_kits | 3 | 3 | 3 |
| brands | 2 | 2 | 2 |
| buffer_publications | 14 | 14 | 14 |
| content_assets | 510 | 510 | 510 |
| content_fingerprints | 0 | 0 | 0 |
| content_ideas | 0 | 5 | 0 |
| content_metrics | 0 | 0 | 0 |
| content_posts | 82 | 86 | 82 |
| content_reviews | 3 | 3 | 3 |
| content_slides | 492 | 492 | 492 |
| editorial_insights | 0 | 0 | 0 |
| metricool_publications | 0 | 0 | 0 |

### 26.5. Correção durante a homologação

A primeira execução aprovou os 30 testes HTTP, mas falhou
na validação das dependências durante a limpeza.

O driver PostgreSQL interpretava name[] como texto.

A consulta foi corrigida com SELECT a.attname::text.

Os nove registros temporários foram removidos por recuperação
controlada, sem alterações nos demais registros durante a limpeza.

A segunda execução foi concluída integralmente, incluindo
a limpeza automática e a comparação das assinaturas.

### 26.6. Evidências

Identificador da execução definitiva:

2d3ab2d5-24eb-46c9-a9e4-3b1122eeea58

Assinatura consolidada:

e38dd84af49fcf042a7e5c38de9a1d7eafe68c0eacc7e3eb822f50fa60c1f3fc

### 26.7. Conclusão

Etapa 09.11 tecnicamente homologada.

O merge na main foi concluído na etapa 09.12.

O workflow n8n permanece sem alterações.


## 27. Encerramento da etapa 09

Data: 15/12/2026.

- Merge fast-forward concluído na main.
- Commit de integração: 54af0be.
- Nove commits de desenvolvimento integrados.
- 388 testes automatizados aprovados na main.
- 461 verificações consolidadas aprovadas.
- Push confirmado.
- Nenhum registro temporário residual.
- Branch feature/content-posts preservada.
- Workflow n8n mantido sem alterações.

Status da etapa 09: CONCLUIDA.
Progresso: 100%.
