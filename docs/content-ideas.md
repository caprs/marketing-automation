# Módulo Content Ideas

## 1. Objetivo

O módulo Content Ideas é responsável pelo gerenciamento
das pautas editoriais que serão utilizadas na geração
automatizada de conteúdo das marcas.

Sua implementação permite separar a geração de ideias
da geração efetiva de publicações, garantindo maior
controle sobre a estratégia editorial, diversidade,
qualidade e rastreabilidade dos conteúdos.

O módulo foi desenvolvido inicialmente para o AssertChat,
utilizando o Brand Kit V2 como referência editorial.

## 2. Arquitetura

O módulo segue a arquitetura modular da API:

- Routes: disponibilização dos endpoints.
- Controller: tratamento das requisições e respostas HTTP.
- Validator: validação e normalização dos dados recebidos.
- Service: aplicação das regras de negócio.
- Repository: comunicação com o PostgreSQL.

### Arquivos principais

| Arquivo                                      | Responsabilidade       |
| -------------------------------------------- | ---------------------- |
| api/routes/content-ideas.routes.js           | Rotas autenticadas     |
| api/controllers/content-ideas.controller.js  | Respostas HTTP         |
| api/validators/content-ideas.validator.js    | Validação dos dados    |
| api/services/content-ideas.service.js        | Política editorial     |
| api/repositories/content-ideas.repository.js | Persistência           |
| scripts/homologar-content-ideas.js           | Homologação PostgreSQL |

## 3. Autenticação

Todos os endpoints do módulo exigem o header:

```http
x-internal-api-key: SUA_CHAVE
```

A chave deve corresponder à variável de ambiente:

```env
MARKETING_API_KEY=
```

A autenticação utiliza comparação segura de credenciais.

Respostas possíveis:

- HTTP 401: chave ausente ou inválida.
- HTTP 503: chave não configurada na API.

A autenticação é compartilhada entre as marcas.

Não existe autorização individual por marca neste módulo.
O isolamento dos registros é realizado pelo brand_id
informado nas operações e pelas constraints do banco.

Nenhuma credencial deve ser armazenada no Git.

## 4. Identificação da política editorial

Antes de gerar uma pauta, o consumidor deve consultar
o Brand Kit ativo da marca.

### Endpoint

GET /api/brands/:slug/brand-kit

Exemplo:

GET /api/brands/assertchat/brand-kit

A resposta contém:

- brand_id
- brand_kit_id
- slug
- name
- version
- data

O brand_kit_id deve ser utilizado na criação das pautas.

Caso uma nova versão seja ativada durante a geração
do conteúdo, a API rejeitará a criação utilizando
a versão anteriormente ativa.

Nesse cenário, o consumidor deve consultar novamente
o Brand Kit e reavaliar a pauta.

## 5. Endpoints

| Método | Endpoint                      | Finalidade       |
| ------ | ----------------------------- | ---------------- |
| POST   | /api/content-ideas            | Criar pauta      |
| GET    | /api/content-ideas            | Consultar pautas |
| PATCH  | /api/content-ideas/:id/status | Alterar status   |

## 6. Criar pauta editorial

### Endpoint

POST /api/content-ideas

### Headers

```http
Content-Type: application/json
x-internal-api-key: SUA_CHAVE
```

### Campos obrigatórios

| Campo              | Tipo   | Limite         |
| ------------------ | ------ | -------------- |
| brand_id           | UUID   | -              |
| brand_kit_id       | UUID   | -              |
| title              | string | 255 caracteres |
| topic              | string | 150 caracteres |
| editorial_pillar   | string | 100 caracteres |
| objective          | string | 100 caracteres |
| editorial_category | string | 50 caracteres  |
| brand_exposure     | string | 30 caracteres  |
| source             | string | 50 caracteres  |

### Campos opcionais

| Campo             | Tipo                | Comportamento                 |
| ----------------- | ------------------- | ----------------------------- |
| research_context  | objeto JSON ou null | Contexto das pesquisas        |
| editorial_score   | number ou null      | Nota recebida do consumidor   |
| selection_context | objeto JSON ou null | Critérios de seleção          |
| priority          | integer             | Padrão 0                      |
| scheduled_for     | ISO 8601 ou null    | Data sugerida para utilização |
| status            | string              | Somente DRAFT                 |

Quando editorial_score for informado, o consumidor
deve fornecer os componentes individuais da pontuação
em selection_context.scores.

A nota final será recalculada pelo backend.

A data scheduled_for não agenda uma publicação no Buffer
nem cria uma execução automática.

### Exemplo de requisição

```json
{
  "brand_id": "{{brand_id}}",
  "brand_kit_id": "{{brand_kit_id}}",
  "title": "Como organizar o atendimento sem perder oportunidades",
  "topic": "Organização de conversas",
  "editorial_pillar": "Atendimento",
  "objective": "educacao",
  "editorial_category": "educacao",
  "brand_exposure": "contextual",
  "source": "ai_generated",
  "selection_context": {
    "scores": {
      "engagement_potential": 90,
      "originality": 85,
      "audience_relevance": 95,
      "timeliness": 70,
      "brand_alignment": 100
    }
  },
  "priority": 0
}
```

### Resposta de sucesso

HTTP 201 Created

Exemplo resumido:

```json
{
  "success": true,
  "idea": {
    "id": "UUID_DA_PAUTA",
    "brand_id": "UUID_DA_MARCA",
    "brand_kit_id": "UUID_DO_BRAND_KIT",
    "title": "Como organizar o atendimento sem perder oportunidades",
    "editorial_category": "educacao",
    "brand_exposure": "contextual",
    "editorial_score": 87.75,
    "status": "DRAFT"
  }
}
```

A resposta real inclui os demais campos persistidos.

### Regras de criação

- A marca deve existir e estar ativa.
- O Brand Kit deve existir e pertencer à marca.
- O Brand Kit deve estar ativo.
- A política editorial deve ser compatível.
- A categoria deve existir no Brand Kit.
- O objetivo deve corresponder à categoria.
- O pilar deve existir no Brand Kit.
- A exposição comercial deve ser permitida.
- As pesquisas devem atender às regras editoriais.
- A pauta sempre será criada como DRAFT.

A criação não gera slides, imagens ou publicações.

O endpoint POST não possui mecanismo de idempotência
para novas pautas. Repetir uma requisição bem-sucedida
pode criar outro registro.

O consumidor não deve repetir automaticamente uma criação
cujo resultado seja desconhecido sem antes avaliar
a possibilidade de duplicidade.

## 7. Consultar pautas editoriais

### Endpoint

GET /api/content-ideas

### Parâmetros

| Parâmetro          | Obrigatório | Descrição                  |
| ------------------ | ----------- | -------------------------- |
| brand_id           | Sim         | Identificador da marca     |
| brand_kit_id       | Não         | Versão do Brand Kit        |
| status             | Não         | Situação da pauta          |
| editorial_category | Não         | Categoria editorial        |
| editorial_pillar   | Não         | Pilar editorial            |
| brand_exposure     | Não         | Exposição comercial        |
| days               | Não         | Período entre 1 e 365 dias |
| limit              | Não         | Entre 1 e 100; padrão 20   |
| offset             | Não         | Deslocamento; padrão 0     |

Todos os filtros informados são combinados.

O filtro days utiliza a data de criação da pauta.

A ordenação é realizada por:

1. created_at DESC
2. id DESC

### Exemplo

```http
GET /api/content-ideas?brand_id={{brand_id}}&status=APPROVED&limit=20&offset=0
```

### Resposta

HTTP 200 OK

```json
{
  "success": true,
  "brand_id": "UUID_DA_MARCA",
  "total": 0,
  "limit": 20,
  "offset": 0,
  "ideas": []
}
```

O campo total representa todos os registros que
correspondem aos filtros, independentemente da paginação.

Uma página vazia não altera o total encontrado.

A consulta permite acessar o histórico de marcas
inativas e versões históricas dos Brand Kits.

A consulta não permite utilizar o Brand Kit de outra marca.

## 8. Alterar status de uma pauta

### Endpoint

PATCH /api/content-ideas/:id/status

### Exemplo de aprovação

```json
{
  "brand_id": "{{brand_id}}",
  "status": "APPROVED"
}
```

### Exemplo de rejeição

```json
{
  "brand_id": "{{brand_id}}",
  "status": "REJECTED"
}
```

### Resposta

HTTP 200 OK

Exemplo resumido:

```json
{
  "success": true,
  "changed": true,
  "idea": {
    "id": "UUID_DA_PAUTA",
    "status": "APPROVED"
  }
}
```

### Transições permitidas

| Status atual | Próximo status permitido |
| ------------ | ------------------------ |
| DRAFT        | APPROVED, REJECTED       |
| APPROVED     | REJECTED                 |
| REJECTED     | Nenhuma transição        |
| USED         | Nenhuma transição        |

Repetir o status atual retorna changed: false,
sem modificar updated_at, exceto para USED,
que não pode ser solicitado diretamente.

O status USED será definido futuramente pelo processo
de vinculação da pauta a uma publicação.

A aprovação de uma pauta não equivale à aprovação
humana de uma publicação no Buffer.

## 9. Estratégia editorial do AssertChat

A política editorial V2 estabelece a seguinte
distribuição desejada de publicações:

| Categoria                | Distribuição | Objetivo     |
| ------------------------ | -----------: | ------------ |
| produto                  |          30% | conversao    |
| educacao                 |          25% | educacao     |
| noticias_tendencias      |          20% | autoridade   |
| ferramentas_comparativos |          15% | consideracao |
| humor_interacao          |          10% | engajamento  |

A distribuição deve ser considerada pelo futuro
mecanismo de seleção editorial.

O módulo Content Ideas valida categorias e objetivos,
mas não controla automaticamente a proporção de
publicações de cada categoria.

## 10. Exposição comercial

A política define três modalidades:

- direct: divulgação direta da marca e seus produtos.
- contextual: apresentação da marca dentro do contexto.
- institutional: conteúdo editorial com presença institucional.

Distribuição desejada:

| Modalidade    | Percentual |
| ------------- | ---------: |
| direct        |        30% |
| contextual    |        40% |
| institutional |        30% |

Quando uma categoria possui exposição explicitamente
definida no Brand Kit, essa configuração é obrigatória.

Na política V2, categorias sem exposição explícita
não permitem exposição direta.

Os percentuais são metas editoriais, não cotas
automaticamente aplicadas pelo endpoint.

## 11. Pontuação editorial

O backend utiliza os pesos definidos no Brand Kit.

Pesos atuais do AssertChat V2:

| Critério                | Campo                | Peso |
| ----------------------- | -------------------- | ---: |
| Engajamento             | engagement_potential |  30% |
| Originalidade           | originality          |  25% |
| Relevância              | audience_relevance   |  20% |
| Atualidade              | timeliness           |  15% |
| Alinhamento com a marca | brand_alignment      |  10% |

Cada componente deve possuir valor numérico entre
0 e 100.

A pontuação final utiliza a média ponderada:

```text
Pontuação = soma(nota * peso / 100)
```

Exemplo:

```text
90 * 0,30 = 27,00
85 * 0,25 = 21,25
95 * 0,20 = 19,00
70 * 0,15 = 10,50
100 * 0,10 = 10,00

Total = 87,75
```

O backend registra os pesos utilizados, a nota
recebida e a nota calculada em:

selection_context.scoring

O campo editorial_score é retornado como number
ou null nas operações do repository.

No PostgreSQL, o armazenamento utiliza numeric(5,2).

A validação garante a consistência matemática,
mas não comprova a qualidade das notas individuais
atribuídas pela inteligência artificial.

## 12. Pesquisas e fontes

As pesquisas são obrigatórias conforme a configuração
research_rules.required_for do Brand Kit.

No AssertChat V2, incluem:

- Notícias e tendências.
- Ferramentas e comparativos.
- Estatísticas declaradas.
- Afirmações externas específicas declaradas.

### Estrutura

```json
{
  "research_context": {
    "has_statistics": false,
    "has_external_claims": true,
    "sources": [
      {
        "title": "Título da fonte",
        "url": "https://example.com/referencia",
        "publisher": "Publicador",
        "published_at": "2026-12-08T10:00:00Z",
        "retrieved_at": "2026-12-10T10:00:00Z",
        "supported_claims": ["Afirmação sustentada pela fonte."]
      }
    ]
  }
}
```

O exemplo acima é fictício e possui finalidade
exclusivamente documental.

O consumidor deverá utilizar fontes reais e datas
correspondentes às pesquisas realizadas.

### Validações

- URL HTTP ou HTTPS.
- URL sem credenciais embutidas.
- Metadados obrigatórios.
- Afirmações sustentadas não vazias.
- Datas válidas.
- Datas não futuras.
- Consulta não anterior à publicação.

Para notícias, pelo menos uma fonte precisa estar
dentro da janela máxima definida no Brand Kit.

Atualmente:

- Janela preferencial: 7 dias.
- Janela máxima: 30 dias.

A janela preferencial será utilizada futuramente
na classificação das pautas.

Fontes históricas podem complementar uma notícia
que possua uma fonte recente.

O backend registra:

verification_status: metadata_validated

Isso significa que os metadados foram validados,
não que a fonte foi acessada ou verificada.

A veracidade das informações, relevância da fonte
e data do acontecimento deverão ser avaliadas
pelo processo de pesquisa editorial.

## 13. Tratamento de erros

Os erros de validação e negócio possuem a estrutura:

```json
{
  "success": false,
  "code": "CODIGO_DO_ERRO",
  "error": "Descrição do erro."
}
```

### Principais códigos

| HTTP | Código                        | Significado                       |
| ---: | ----------------------------- | --------------------------------- |
|  400 | VALIDATION_ERROR              | Dados inválidos                   |
|  400 | INVALID_EDITORIAL_CATEGORY    | Categoria inválida                |
|  400 | INVALID_EDITORIAL_OBJECTIVE   | Objetivo incompatível             |
|  400 | INVALID_EDITORIAL_PILLAR      | Pilar inválido                    |
|  400 | INVALID_BRAND_EXPOSURE        | Exposição inválida                |
|  400 | BRAND_EXPOSURE_NOT_ALLOWED    | Exposição não permitida           |
|  400 | BRAND_EXPOSURE_MISMATCH       | Exposição incompatível            |
|  400 | RESEARCH_REQUIRED             | Pesquisa obrigatória              |
|  400 | INVALID_RESEARCH_CONTEXT      | Contexto inválido                 |
|  400 | INVALID_RESEARCH_FLAG         | Indicador de pesquisa inválido    |
|  400 | INVALID_RESEARCH_SOURCES      | Lista de fontes inválida          |
|  400 | INVALID_RESEARCH_SOURCE       | Fonte inválida                    |
|  400 | INVALID_SOURCE_URL            | URL inválida                      |
|  400 | MISSING_SOURCE_METADATA       | Metadado ausente                  |
|  400 | INVALID_SOURCE_METADATA       | Metadado inválido                 |
|  400 | INVALID_SOURCE_TITLE          | Título da fonte inválido          |
|  400 | INVALID_SOURCE_PUBLISHER      | Publicador inválido               |
|  400 | INVALID_SUPPORTED_CLAIMS      | Afirmações inválidas              |
|  400 | INVALID_SOURCE_DATE           | Data inválida                     |
|  400 | SOURCE_DATE_IN_FUTURE         | Data futura                       |
|  400 | INVALID_SOURCE_CHRONOLOGY     | Cronologia inválida               |
|  400 | EXTERNAL_RESEARCH_NOT_ALLOWED | Pesquisa externa proibida         |
|  400 | OUTDATED_NEWS                 | Notícia desatualizada             |
|  400 | MISSING_SCORE_COMPONENTS      | Componentes de nota ausentes      |
|  400 | INVALID_SCORE_COMPONENT       | Componente de nota inválido       |
|  400 | DIRECT_USED_NOT_ALLOWED       | Uso direto de USED proibido       |
|  404 | BRAND_NOT_FOUND               | Marca inexistente                 |
|  404 | BRAND_KIT_NOT_FOUND           | Brand Kit inexistente             |
|  404 | IDEA_NOT_FOUND                | Pauta inexistente para a marca    |
|  409 | BRAND_INACTIVE                | Marca inativa                     |
|  409 | BRAND_KIT_MISMATCH            | Brand Kit de outra marca          |
|  409 | BRAND_KIT_INACTIVE            | Brand Kit inativo                 |
|  409 | EDITORIAL_POLICY_UNAVAILABLE  | Política incompatível             |
|  409 | INVALID_EDITORIAL_POLICY      | Política inválida                 |
|  409 | INVALID_RESEARCH_POLICY       | Configuração de pesquisa inválida |
|  409 | INVALID_NEWS_POLICY           | Política de notícias inválida     |
|  409 | INVALID_SELECTION_WEIGHTS     | Pesos editoriais inválidos        |
|  409 | INVALID_STATUS_TRANSITION     | Transição proibida                |
|  409 | IDEA_STATUS_CONFLICT          | Conflito de atualização           |
|  500 | INTERNAL_ERROR                | Erro interno                      |

O validator pode interceptar uma operação antes
do service e retornar VALIDATION_ERROR.

Isso ocorre, por exemplo, ao solicitar USED
diretamente pelo endpoint HTTP.

Os erros de autenticação seguem o contrato do
middleware existente, sem o campo code.

## 14. Persistência e integridade

Tabela principal:

public.content_ideas

A criação de pautas utiliza transações PostgreSQL.

O service bloqueia a marca e o Brand Kit durante
a validação e inserção da pauta.

As atualizações utilizam bloqueio da pauta e
verificação do estado anterior.

As constraints protegem:

- Pertencimento do Brand Kit à marca.
- Estados permitidos.
- Exposição comercial.
- Pontuação entre 0 e 100.
- Estrutura do contexto de seleção.

Em caso de erro durante uma transação, o service
executa rollback.

## 15. Integração futura com n8n

Fluxo proposto:

1. Identificar a marca.
2. Consultar o Brand Kit ativo.
3. Consultar o histórico editorial.
4. Identificar categorias e temas prioritários.
5. Realizar pesquisas quando necessárias.
6. Gerar candidatos editoriais.
7. Avaliar originalidade e qualidade.
8. Calcular os componentes da pontuação.
9. Persistir candidatos no módulo Content Ideas.
10. Selecionar e aprovar a pauta.
11. Gerar o roteiro da publicação.
12. Vincular a pauta ao post.
13. Gerar imagens e slides.
14. Encaminhar para revisão humana.

As etapas de seleção automática, controle de
duplicidade e vinculação aos posts ainda serão
implementadas.

O módulo Content Ideas não publica conteúdo
automaticamente.

## 16. Testes automatizados

Executar:

```bash
npm test
```

Resultado homologado em 11/12/2026:

| Suíte            | Testes aprovados |
| ---------------- | ---------------: |
| Regressão da API |                4 |
| Validator        |               32 |
| Repository       |               23 |
| Service          |               53 |
| Controller       |               23 |
| Routes           |               16 |
| Normalização     |               10 |
| Total            |              161 |

A aplicação possui 24 endpoints registrados.

## 17. Homologação PostgreSQL

Executar explicitamente:

```bash
node scripts/homologar-content-ideas.js --execute
```

O script realiza operações dentro de uma transação
principal utilizando savepoints para isolar as
transações internas do service.

Ao final, realiza rollback e verifica registros
residuais.

Resultado homologado em 11/12/2026:

- 34 testes aprovados.
- Nenhuma falha.
- Rollback confirmado.
- Nenhum registro residual.
- Quantidades das tabelas preservadas.

O script utiliza identificadores das marcas e
Brand Kits do ambiente homologado.

Caso uma nova versão do Brand Kit seja ativada,
os identificadores e expectativas deverão ser
reavaliados antes da execução.

## 18. Limitações e pendências

- Controle semântico de duplicidade não implementado.
- Distribuição automática das categorias não implementada.
- Seleção automática da pauta vencedora não implementada.
- Verificação factual das fontes não implementada.
- Vinculação transacional de pautas aos posts pendente.
- Integração com o workflow n8n pendente.
- Assertech V1 ainda não possui política compatível
  para criação de pautas neste módulo.
- A atualização do Node.js para a versão 22 ou superior
  deverá ser planejada separadamente devido aos avisos
  de compatibilidade futura do AWS SDK.

## 19. Controle de versão

Branch de desenvolvimento:

feature/content-ideas

Os commits e a documentação devem utilizar português,
preservando os prefixos convencionais:

- feat:
- fix:
- refactor:
- test:
- docs:

O merge com a main deverá ocorrer somente após
a homologação final e aprovação das alterações.

## 20. Homologação HTTP completa

Homologação realizada em 11/12/2026.

### Script de execução

scripts/homologar-content-ideas-http.js

### Comando

node scripts/homologar-content-ideas-http.js --execute

### Resultados

- 31 testes HTTP aprovados.
- Nenhum teste reprovado.
- 3 pautas persistidas com COMMIT real.
- Persistência confirmada por consulta independente.
- Autenticação validada.
- Isolamento entre marcas validado.
- Concorrência e idempotência validadas.
- Pontuação editorial retornada como number ou null.
- Limpeza controlada concluída.
- Nenhum registro residual.
- Quantidades originais das tabelas preservadas.

### Resultado consolidado do módulo

| Suíte                 | Testes aprovados |
| --------------------- | ---------------: |
| Regressão da API      |                4 |
| Validator             |               32 |
| Repository            |               23 |
| Service               |               53 |
| Controller            |               23 |
| Routes                |               16 |
| Normalização          |               10 |
| Integração PostgreSQL |               34 |
| Homologação HTTP      |               31 |
| Total                 |              226 |

### Conclusão

O módulo Content Ideas está homologado de ponta
a ponta e apto para integração à branch principal.

A integração com o workflow n8n será realizada
em uma etapa posterior.

A homologação HTTP deve ser executada somente
em ambiente controlado, sem workflows ativos e
com a tabela content_ideas vazia.

Não foram utilizadas ferramentas externas nem
coleções Postman para a homologação.
