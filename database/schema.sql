-- =====================================================
-- MARKETING AUTOMATION - SCHEMA BASE
-- =====================================================
--
-- Este arquivo representa a estrutura inicial do banco.
--
-- As evolucoes estruturais devem ser aplicadas pelos
-- arquivos localizados em database/migrations.
--
-- Migration editorial:
-- 001_editorial_metadata_v2.sql
--
-- Executor:
-- node database/run-migration.js NOME_DA_MIGRATION --execute
--
-- Nao replicar no schema base as alteracoes que serao
-- executadas pelas migrations.
--
-- Nao executar este schema novamente em bancos existentes.
-- =====================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";


-- 1. MARCAS

CREATE TABLE brands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    slug VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    website VARCHAR(255),

    active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 2. BRAND KITS
-- =========================================================

CREATE TABLE brand_kits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    version INTEGER NOT NULL DEFAULT 1,

    data JSONB NOT NULL,

    active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (brand_id, version)
);

-- =========================================================
-- 3. PAUTAS / IDEIAS
-- =========================================================

CREATE TABLE content_ideas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    title VARCHAR(255) NOT NULL,
    topic VARCHAR(150),
    editorial_pillar VARCHAR(100),
    objective VARCHAR(100),

    source VARCHAR(50),

    research_context JSONB,

    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',

    priority INTEGER NOT NULL DEFAULT 0,

    scheduled_for TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT content_ideas_status_check
        CHECK (
            status IN (
                'DRAFT',
                'APPROVED',
                'USED',
                'REJECTED'
            )
        )
);

-- =========================================================
-- 4. POSTS
-- =========================================================

CREATE TABLE content_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    idea_id UUID
        REFERENCES content_ideas(id)
        ON DELETE SET NULL,

    format VARCHAR(30) NOT NULL DEFAULT 'CAROUSEL',

    objective VARCHAR(100),

    title VARCHAR(255),
    hook TEXT,
    caption TEXT,
    cta TEXT,

    -- Campos importantes para aprendizado editorial
    content_angle VARCHAR(150),
    hook_type VARCHAR(100),
    content_structure VARCHAR(150),
    target_audience VARCHAR(150),
    key_message TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',

    generation_model VARCHAR(100),
    prompt_version VARCHAR(50),
    workflow_version VARCHAR(50),

    scheduled_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT content_posts_format_check
        CHECK (
            format IN (
                'CAROUSEL',
                'STATIC',
                'REEL',
                'STORY'
            )
        ),

    CONSTRAINT content_posts_status_check
        CHECK (
            status IN (
                'DRAFT',
                'GENERATING',
                'GENERATED',
                'QA_PENDING',
                'QA_FAILED',
                'REVIEW_PENDING',
                'APPROVED',
                'REJECTED',
                'SCHEDULED',
                'PUBLISHED',
                'FAILED'
            )
        )
);

-- =========================================================
-- 5. SLIDES DE CARROSSEL
-- =========================================================

CREATE TABLE content_slides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    post_id UUID NOT NULL
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    position INTEGER NOT NULL,

    headline TEXT,
    body TEXT,

    visual_description TEXT,
    visual_prompt TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    qa_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (post_id, position),

    CONSTRAINT content_slides_status_check
        CHECK (
            status IN (
                'PENDING',
                'GENERATING',
                'GENERATED',
                'FAILED'
            )
        ),

    CONSTRAINT content_slides_qa_status_check
        CHECK (
            qa_status IN (
                'PENDING',
                'APPROVED',
                'REJECTED'
            )
        )
);

-- =========================================================
-- 6. ASSETS / MÍDIAS
-- =========================================================

CREATE TABLE content_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    post_id UUID
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    slide_id UUID
        REFERENCES content_slides(id)
        ON DELETE CASCADE,

    asset_type VARCHAR(50) NOT NULL,

    -- Quem gerou o asset
    provider VARCHAR(50),

    -- Storage
    storage_provider VARCHAR(30) NOT NULL DEFAULT 'R2',
    storage_bucket VARCHAR(150),
    storage_key TEXT,
    public_url TEXT,

    -- Geração
    generation_prompt TEXT,
    prompt_hash VARCHAR(128),

    -- Metadados do arquivo
    mime_type VARCHAR(100),
    width INTEGER,
    height INTEGER,
    duration_seconds NUMERIC(10,2),
    file_size_bytes BIGINT,

    -- Retenção no R2
    expires_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,

    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT content_assets_type_check
        CHECK (
            asset_type IN (
                'BACKGROUND',
                'ILLUSTRATION',
                'MOCKUP',
                'CAROUSEL_SLIDE',
                'THUMBNAIL',
                'VIDEO',
                'VOICEOVER',
                'AUDIO'
            )
        ),

    CONSTRAINT content_assets_status_check
        CHECK (
            status IN (
                'PENDING',
                'GENERATING',
                'READY',
                'FAILED',
                'DELETED'
            )
        )
);

-- =========================================================
-- 7. REVISÕES
-- =========================================================

CREATE TABLE content_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    post_id UUID NOT NULL
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    review_type VARCHAR(30) NOT NULL,

    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',

    reviewer VARCHAR(150),
    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT content_reviews_type_check
        CHECK (
            review_type IN (
                'AUTOMATIC',
                'HUMAN'
            )
        ),

    CONSTRAINT content_reviews_status_check
        CHECK (
            status IN (
                'PENDING',
                'APPROVED',
                'REJECTED',
                'CHANGES_REQUESTED'
            )
        )
);

-- =========================================================
-- 8. EXECUÇÕES DO N8N
-- =========================================================

CREATE TABLE automation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workflow_name VARCHAR(150) NOT NULL,
    workflow_version VARCHAR(50),

    brand_id UUID
        REFERENCES brands(id)
        ON DELETE SET NULL,

    post_id UUID
        REFERENCES content_posts(id)
        ON DELETE SET NULL,

    n8n_execution_id VARCHAR(100),

    status VARCHAR(30) NOT NULL DEFAULT 'RUNNING',

    current_step VARCHAR(100),

    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,

    error_message TEXT,

    metadata JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT automation_runs_status_check
        CHECK (
            status IN (
                'RUNNING',
                'SUCCESS',
                'FAILED',
                'CANCELLED'
            )
        )
);

-- =========================================================
-- 9. PUBLICAÇÕES NO METRICOOL
-- =========================================================

CREATE TABLE metricool_publications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    post_id UUID NOT NULL
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    metricool_brand_id VARCHAR(100),
    metricool_post_id VARCHAR(100),
    metricool_media_id VARCHAR(100),

    network VARCHAR(30) NOT NULL DEFAULT 'INSTAGRAM',

    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',

    scheduled_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,

    publication_url TEXT,

    raw_response JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT metricool_publications_network_check
        CHECK (
            network IN (
                'INSTAGRAM'
            )
        ),

    CONSTRAINT metricool_publications_status_check
        CHECK (
            status IN (
                'PENDING',
                'SENT',
                'PROCESSING',
                'SCHEDULED',
                'PUBLISHED',
                'FAILED'
            )
        )
);

-- =========================================================
-- 10. MÉTRICAS
-- =========================================================

CREATE TABLE content_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    post_id UUID NOT NULL
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    metricool_publication_id UUID
        REFERENCES metricool_publications(id)
        ON DELETE SET NULL,

    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    impressions BIGINT,
    reach BIGINT,
    views BIGINT,

    likes BIGINT,
    comments BIGINT,
    shares BIGINT,
    saves BIGINT,

    video_views BIGINT,
    watch_time NUMERIC(14,2),

    engagement_rate NUMERIC(10,4),
    like_rate NUMERIC(10,4),
    comment_rate NUMERIC(10,4),
    share_rate NUMERIC(10,4),
    save_rate NUMERIC(10,4),

    raw_data JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 11. FINGERPRINTS / ANTI-DUPLICAÇÃO
-- =========================================================

CREATE TABLE content_fingerprints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    post_id UUID NOT NULL
        REFERENCES content_posts(id)
        ON DELETE CASCADE,

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    topic_key VARCHAR(150),

    hook_normalized TEXT,

    script_summary TEXT,

    visual_concept TEXT,

    prompt_hash VARCHAR(128),

    -- Para comparação semântica futura
    embedding_reference TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 12. INSIGHTS EDITORIAIS
-- =========================================================

CREATE TABLE editorial_insights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    brand_id UUID NOT NULL
        REFERENCES brands(id)
        ON DELETE CASCADE,

    source_post_id UUID
        REFERENCES content_posts(id)
        ON DELETE SET NULL,

    insight_type VARCHAR(50) NOT NULL,

    insight TEXT NOT NULL,

    confidence NUMERIC(5,4),

    valid_from TIMESTAMPTZ,
    valid_until TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- ÍNDICES
-- =========================================================

CREATE INDEX idx_brand_kits_brand_active
    ON brand_kits (brand_id, active);

CREATE UNIQUE INDEX IF NOT EXISTS uq_brand_kits_active_per_brand
ON brand_kits (brand_id)
WHERE active = TRUE;

CREATE INDEX idx_content_ideas_brand_status
    ON content_ideas (brand_id, status);

CREATE INDEX idx_content_ideas_scheduled_for
    ON content_ideas (scheduled_for);

CREATE INDEX idx_content_posts_brand_status
    ON content_posts (brand_id, status);

CREATE INDEX idx_content_posts_format
    ON content_posts (format);

CREATE INDEX idx_content_posts_scheduled_at
    ON content_posts (scheduled_at);

CREATE INDEX idx_content_posts_published_at
    ON content_posts (published_at);

CREATE INDEX idx_content_slides_post
    ON content_slides (post_id);

CREATE INDEX idx_content_assets_brand
    ON content_assets (brand_id);

CREATE INDEX idx_content_assets_post
    ON content_assets (post_id);

CREATE INDEX idx_content_assets_slide
    ON content_assets (slide_id);

CREATE INDEX idx_content_assets_status
    ON content_assets (status);

CREATE INDEX idx_content_assets_expires_at
    ON content_assets (expires_at);

CREATE INDEX idx_content_reviews_post
    ON content_reviews (post_id);

CREATE INDEX idx_automation_runs_status
    ON automation_runs (status);

CREATE INDEX idx_automation_runs_post
    ON automation_runs (post_id);

CREATE INDEX idx_metricool_publications_post
    ON metricool_publications (post_id);

CREATE INDEX idx_metricool_publications_status
    ON metricool_publications (status);

CREATE INDEX idx_metricool_publications_metricool_post_id
    ON metricool_publications (metricool_post_id);

CREATE INDEX idx_content_metrics_post_captured
    ON content_metrics (post_id, captured_at);

CREATE INDEX idx_content_metrics_publication
    ON content_metrics (metricool_publication_id);

CREATE INDEX idx_content_fingerprints_brand
    ON content_fingerprints (brand_id);

CREATE INDEX idx_content_fingerprints_post
    ON content_fingerprints (post_id);

CREATE INDEX idx_content_fingerprints_prompt_hash
    ON content_fingerprints (prompt_hash);

CREATE INDEX idx_editorial_insights_brand
    ON editorial_insights (brand_id);

CREATE INDEX idx_editorial_insights_source_post
    ON editorial_insights (source_post_id);