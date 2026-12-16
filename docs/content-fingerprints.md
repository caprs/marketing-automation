# Content Fingerprints

## 1. Objetivo

Implementar uma estrutura determinística de identificação textual, editorial e visual das publicações, permitindo o controle de repetição de conteúdo.

O escopo operacional é o Instagram do AssertChat, preservando a arquitetura multimarcas do projeto.

## 2. Persistência

Migration: `database/migrations/003_content_fingerprints.sql`

A migration amplia a tabela `content_fingerprints`, preservando suas colunas anteriores.

Recursos:

- Integridade composta entre publicação e marca.
- Brand Kit opcional, pertencente à mesma marca.
- Versionamento de algoritmo, normalização e schema.
- Hashes SHA-256.
- Metadados estruturados em JSONB.
- Tokens para comparação lexical.
- Snapshots históricos.
- Idempotência por publicação, versões e source_hash.
- Apenas um fingerprint selecionado como atual por publicação.

## 3. Configuração inicial

| Configuração              | Valor                  |
| ------------------------- | ---------------------- |
| Algoritmo                 | SHA-256                |
| algorithm_version         | text-editorial-v1      |
| normalization_version     | pt-br-normalization-v1 |
| schema_version            | 1                      |
| Comparação lexical futura | Jaccard                |
| Geração                   | Síncrona, sob demanda  |
| Embeddings                | Não utilizados         |

## 4. Autenticação

Todos os endpoints exigem autenticação interna pelo header `x-internal-api-key`, utilizando a configuração existente `MARKETING_API_KEY`.

## 5. POST /api/content-fingerprints

Gera ou reutiliza um fingerprint.

### Request

```json
{
  "post_id": "UUID_DA_PUBLICACAO"
}
```

A marca, Brand Kit, versões, hashes e metadados são determinados internamente pela aplicação.

### Comportamento

1. Validar a requisição.
2. Carregar publicação, slides e metadados.
3. Validar a disponibilidade do conteúdo.
4. Calcular o snapshot e os hashes.
5. Consultar a chave de idempotência.
6. Reutilizar o fingerprint existente ou criar uma nova versão.
7. Selecionar o fingerprint correspondente como atual.
8. Preservar as demais versões históricas.

Caso o conteúdo retorne a um snapshot anterior, reutilizar o fingerprint histórico correspondente.

### Response

```json
{
  "success": true,
  "created": true,
  "data": {
    "id": "UUID_DO_FINGERPRINT",
    "post_id": "UUID_DA_PUBLICACAO",
    "brand_id": "UUID_DA_MARCA",
    "brand_kit_id": null,
    "algorithm_version": "text-editorial-v1",
    "normalization_version": "pt-br-normalization-v1",
    "schema_version": 1,
    "is_current": true,
    "freshness": "CURRENT",
    "created_at": "2026-12-16T16:00:00.000Z"
  }
}
```

HTTP 201 para criação.

HTTP 200 para reutilização, com `created: false`.

## 6. GET /api/content-fingerprints/:postId

Consulta o fingerprint atual de uma publicação.

### Query parameters

| Parâmetro       | Padrão |
| --------------- | ------ |
| include_history | false  |
| include_payload | false  |

A consulta não modifica registros.

### Estados de atualização

- CURRENT: fingerprint correspondente ao conteúdo atual.
- STALE: conteúdo ou versão vigente diferente do fingerprint selecionado.
- NOT_GENERATED: publicação existente sem fingerprint selecionado como atual.

Uma publicação existente sem fingerprint atual retorna HTTP 200:

```json
{
  "success": true,
  "freshness": "NOT_GENERATED",
  "data": null
}
```

## 7. Códigos HTTP

| Código | Descrição                                  |
| ------ | ------------------------------------------ |
| 200    | Consulta ou reutilização                   |
| 201    | Fingerprint criado                         |
| 400    | Parâmetros inválidos                       |
| 401    | Autenticação inválida ou ausente           |
| 404    | Publicação inexistente                     |
| 409    | Conteúdo incompleto ou conflito de geração |
| 503    | Autenticação interna não configurada       |
| 500    | Erro interno inesperado                    |

## 8. Regras de negócio

- Não alterar o status das publicações.
- Não realizar chamadas externas de IA.
- Não enviar conteúdo ao Buffer ou Instagram.
- Não gerar fingerprints históricos automaticamente.
- Não disponibilizar endpoint de exclusão.
- Preservar snapshots anteriores.
- Restringir futuras comparações à mesma marca.
- Não inventar metadados históricos ausentes.
- Diferenciar características visuais planejadas de características verificadas.
- Calcular hashes internamente.
- Validar versões suportadas e estruturas JSONB na aplicação.
- Garantir consistência do snapshot e segurança concorrente.

## 9. Homologação da migration

Data: 16/12/2026.

- Auditoria estrutural aprovada.
- Dry-run aprovado.
- Testes funcionais: 13/13.
- Registros residuais após homologação: 0.
- Aplicação definitiva autorizada e concluída.
- Proteção contra reaplicação confirmada.
- 82 posts históricos preservados.
- 14 registros Buffer preservados.
- 3 Brand Kits preservados.

Checksum SHA-256:

`7bed3726229800b5bf37967112df8820e2078f501a231abad851785c36a08e40`

## 10. Pendências

- Implementação do Validator e Repository.
- Implementação do Service e algoritmos.
- Implementação do Controller e rotas.
- Testes automatizados.
- Homologação PostgreSQL consolidada.
- Homologação HTTP.
- Definição detalhada dos payloads e erros.
- Comparação editorial na etapa 11.
- Reestruturação do n8n na etapa 15.

O contrato HTTP está aprovado, mas os endpoints ainda não estão implementados.
