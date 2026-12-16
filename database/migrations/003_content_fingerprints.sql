
-- ============================================================
-- MIGRATION 003
-- Estrutura de Content Fingerprints
-- ============================================================
-- O controle transacional pertence ao executor de migrations.
-- Preserva os registros editoriais e as colunas existentes.
-- ============================================================

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================
-- 1. VALIDACAO PREVIA
-- ============================================================

LOCK TABLE public.content_fingerprints
    IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.content_fingerprints
    ) THEN
        RAISE EXCEPTION
            'Existem fingerprints anteriores. Migration interrompida para preservar os dados.';
    END IF;
END;
$$;

-- ============================================================
-- 2. INTEGRIDADE ENTRE POST E MARCA
-- ============================================================

ALTER TABLE public.content_posts
    ADD CONSTRAINT uq_content_posts_id_brand
    UNIQUE (id, brand_id);

-- ============================================================
-- 3. NOVAS COLUNAS
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD COLUMN brand_kit_id UUID,

    ADD COLUMN algorithm_version VARCHAR(30) NOT NULL,
    ADD COLUMN normalization_version VARCHAR(30) NOT NULL,
    ADD COLUMN schema_version INTEGER NOT NULL,

    ADD COLUMN source_hash VARCHAR(64) NOT NULL,
    ADD COLUMN raw_hash VARCHAR(64) NOT NULL,
    ADD COLUMN canonical_hash VARCHAR(64) NOT NULL,

    ADD COLUMN text_hashes JSONB NOT NULL,
    ADD COLUMN lexical_tokens JSONB NOT NULL,
    ADD COLUMN editorial_features JSONB NOT NULL,
    ADD COLUMN visual_features JSONB NOT NULL,
    ADD COLUMN source_snapshot JSONB NOT NULL,

    ADD COLUMN is_current BOOLEAN NOT NULL DEFAULT FALSE,

    ADD COLUMN source_post_updated_at TIMESTAMPTZ NOT NULL,
    ADD COLUMN source_slides_updated_at TIMESTAMPTZ,

    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- ============================================================
-- 4. RELACIONAMENTO COMPOSTO COM POST
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT fk_content_fingerprints_post_brand
    FOREIGN KEY (post_id, brand_id)
    REFERENCES public.content_posts (id, brand_id)
    ON DELETE CASCADE;

-- ============================================================
-- 5. RELACIONAMENTO COM BRAND KIT
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT fk_content_fingerprints_brand_kit
    FOREIGN KEY (brand_kit_id, brand_id)
    REFERENCES public.brand_kits (id, brand_id)
    ON DELETE NO ACTION;

-- ============================================================
-- 6. VALIDACAO DAS VERSOES
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT chk_content_fingerprints_versions
    CHECK (
        algorithm_version ~ '^[a-z0-9][a-z0-9._-]*$'
        AND normalization_version ~ '^[a-z0-9][a-z0-9._-]*$'
        AND schema_version > 0
    );

-- ============================================================
-- 7. VALIDACAO DOS HASHES SHA-256
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT chk_content_fingerprints_sha256
    CHECK (
        source_hash ~ '^[0-9a-f]{64}$'
        AND raw_hash ~ '^[0-9a-f]{64}$'
        AND canonical_hash ~ '^[0-9a-f]{64}$'
    );

-- ============================================================
-- 8. VALIDACAO DOS PAYLOADS JSONB
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT chk_content_fingerprints_payloads
    CHECK (
        jsonb_typeof(text_hashes) = 'object'
        AND jsonb_typeof(lexical_tokens) = 'object'
        AND jsonb_typeof(editorial_features) = 'object'
        AND jsonb_typeof(visual_features) = 'object'
        AND jsonb_typeof(source_snapshot) = 'object'
    );

-- ============================================================
-- 9. IDEMPOTENCIA
-- ============================================================

ALTER TABLE public.content_fingerprints
    ADD CONSTRAINT uq_content_fingerprints_source_version
    UNIQUE (
        post_id,
        algorithm_version,
        normalization_version,
        schema_version,
        source_hash
    );

-- ============================================================
-- 10. FINGERPRINT ATUAL
-- ============================================================

CREATE UNIQUE INDEX uq_content_fingerprints_current_post
    ON public.content_fingerprints (post_id)
    WHERE is_current = TRUE;

-- ============================================================
-- 11. INDICES PARA CONSULTAS EDITORIAIS
-- ============================================================

CREATE INDEX idx_content_fingerprints_brand_created
    ON public.content_fingerprints (
        brand_id,
        created_at DESC
    );

CREATE INDEX idx_content_fingerprints_post_created
    ON public.content_fingerprints (
        post_id,
        created_at DESC
    );

CREATE INDEX idx_content_fingerprints_brand_canonical
    ON public.content_fingerprints (
        brand_id,
        canonical_hash
    );

CREATE INDEX idx_content_fingerprints_brand_source
    ON public.content_fingerprints (
        brand_id,
        source_hash
    );

CREATE INDEX idx_content_fingerprints_brand_kit
    ON public.content_fingerprints (brand_kit_id);

-- ============================================================
-- 12. DOCUMENTACAO DAS COLUNAS
-- ============================================================

COMMENT ON COLUMN public.content_fingerprints.source_hash IS
    'SHA-256 do snapshot deterministico dos dados utilizados na geracao.';

COMMENT ON COLUMN public.content_fingerprints.raw_hash IS
    'SHA-256 da representacao textual bruta do conteudo.';

COMMENT ON COLUMN public.content_fingerprints.canonical_hash IS
    'SHA-256 da representacao textual normalizada do conteudo.';

COMMENT ON COLUMN public.content_fingerprints.text_hashes IS
    'Assinaturas textuais individuais e compostas, incluindo slides ordenados.';

COMMENT ON COLUMN public.content_fingerprints.lexical_tokens IS
    'Tokens normalizados utilizados na comparacao lexical.';

COMMENT ON COLUMN public.content_fingerprints.editorial_features IS
    'Metadados editoriais estruturados, com origem e confianca quando disponiveis.';

COMMENT ON COLUMN public.content_fingerprints.visual_features IS
    'Metadados visuais planejados, gerados ou verificados, identificados por origem.';

COMMENT ON COLUMN public.content_fingerprints.source_snapshot IS
    'Snapshot dos dados utilizados na geracao do fingerprint.';

COMMENT ON COLUMN public.content_fingerprints.schema_version IS
    'Versao conjunta das estruturas textual, editorial e visual.';

COMMENT ON COLUMN public.content_fingerprints.is_current IS
    'Fingerprint selecionado como atual. A atualidade real depende da verificacao do source_hash.';
