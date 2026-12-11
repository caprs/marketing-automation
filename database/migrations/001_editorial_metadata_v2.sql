BEGIN;

SET LOCAL lock_timeout = '5s';

-- =====================================================
-- 1. METADADOS DO PLANEJAMENTO EDITORIAL
-- =====================================================

ALTER TABLE public.content_ideas
    ADD COLUMN editorial_category VARCHAR(50),
    ADD COLUMN brand_exposure VARCHAR(30),
    ADD COLUMN brand_kit_id UUID,
    ADD COLUMN editorial_score NUMERIC(5,2),
    ADD COLUMN selection_context JSONB;

-- =====================================================
-- 2. METADADOS DA PUBLICACAO PRODUZIDA
-- =====================================================

ALTER TABLE public.content_posts
    ADD COLUMN brand_kit_id UUID,
    ADD COLUMN visual_style VARCHAR(50);

-- =====================================================
-- 3. CHAVES PARA INTEGRIDADE ENTRE MARCAS
-- =====================================================

ALTER TABLE public.brand_kits
    ADD CONSTRAINT uq_brand_kits_id_brand
    UNIQUE (id, brand_id);

ALTER TABLE public.content_ideas
    ADD CONSTRAINT uq_content_ideas_id_brand
    UNIQUE (id, brand_id);

-- =====================================================
-- 4. RELACIONAMENTO ENTRE PAUTA E BRAND KIT
-- =====================================================

ALTER TABLE public.content_ideas
    ADD CONSTRAINT fk_content_ideas_brand_kit
    FOREIGN KEY (brand_kit_id, brand_id)
    REFERENCES public.brand_kits (id, brand_id)
    ON DELETE NO ACTION;

-- =====================================================
-- 5. RELACIONAMENTO ENTRE POST E BRAND KIT
-- =====================================================

ALTER TABLE public.content_posts
    ADD CONSTRAINT fk_content_posts_brand_kit
    FOREIGN KEY (brand_kit_id, brand_id)
    REFERENCES public.brand_kits (id, brand_id)
    ON DELETE NO ACTION;

-- =====================================================
-- 6. INTEGRIDADE ENTRE POST E PAUTA
-- =====================================================

ALTER TABLE public.content_posts
    ADD CONSTRAINT fk_content_posts_idea_brand
    FOREIGN KEY (idea_id, brand_id)
    REFERENCES public.content_ideas (id, brand_id)
    ON DELETE NO ACTION;

-- =====================================================
-- 7. VALIDACAO DA EXPOSICAO COMERCIAL
-- =====================================================

ALTER TABLE public.content_ideas
    ADD CONSTRAINT chk_content_ideas_brand_exposure
    CHECK (
        brand_exposure IS NULL
        OR brand_exposure IN (
            'direct',
            'contextual',
            'institutional'
        )
    );

-- =====================================================
-- 8. VALIDACAO DA PONTUACAO EDITORIAL
-- =====================================================

ALTER TABLE public.content_ideas
    ADD CONSTRAINT chk_content_ideas_editorial_score
    CHECK (
        editorial_score IS NULL
        OR editorial_score BETWEEN 0 AND 100
    );

-- =====================================================
-- 9. VALIDACAO DOS METADADOS DE SELECAO
-- =====================================================

ALTER TABLE public.content_ideas
    ADD CONSTRAINT chk_content_ideas_selection_context
    CHECK (
        selection_context IS NULL
        OR jsonb_typeof(selection_context) = 'object'
    );

-- =====================================================
-- 10. INDICES PARA CONSULTAS EDITORIAIS
-- =====================================================

CREATE INDEX idx_content_ideas_brand_category_created
    ON public.content_ideas (
        brand_id,
        editorial_category,
        created_at DESC
    );

CREATE INDEX idx_content_ideas_brand_exposure_created
    ON public.content_ideas (
        brand_id,
        brand_exposure,
        created_at DESC
    );

CREATE INDEX idx_content_ideas_brand_kit
    ON public.content_ideas (brand_kit_id);

CREATE INDEX idx_content_posts_brand_kit
    ON public.content_posts (brand_kit_id);

CREATE INDEX idx_content_posts_idea_id
    ON public.content_posts (idea_id);

CREATE INDEX idx_content_posts_brand_created
    ON public.content_posts (
        brand_id,
        created_at DESC
    );

CREATE INDEX idx_content_posts_brand_visual_style
    ON public.content_posts (
        brand_id,
        visual_style,
        created_at DESC
    );

COMMIT;