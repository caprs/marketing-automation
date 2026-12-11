-- ============================================================
-- MIGRATION 002
-- Unicidade de pautas vinculadas a publicações
-- ============================================================
--
-- Objetivos:
--
-- 1. Impedir que uma pauta seja vinculada a múltiplos posts.
-- 2. Preservar publicações existentes sem pauta.
-- 3. Manter compatibilidade com o workflow legado.
-- 4. Garantir integridade mesmo em operações diretas no banco.
--
-- Esta migration não altera nem remove registros existentes.
-- O controle transacional pertence ao executor de migrations.
-- ============================================================

SET LOCAL lock_timeout = '5s';

SET LOCAL statement_timeout = '60s';

-- Verifica previamente a existência de pautas duplicadas.

DO $$
BEGIN
    IF EXISTS (
        SELECT idea_id
        FROM public.content_posts
        WHERE idea_id IS NOT NULL
        GROUP BY idea_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION
            'Existem pautas vinculadas a múltiplas publicações. Migration interrompida.';
    END IF;
END;
$$;

-- Cria uma proteção de unicidade somente para posts
-- que possuem uma pauta vinculada.

CREATE UNIQUE INDEX uq_content_posts_idea_id
    ON public.content_posts (idea_id)
    WHERE idea_id IS NOT NULL;

-- Registra a finalidade do índice.

COMMENT ON INDEX public.uq_content_posts_idea_id IS
    'Impede que uma pauta editorial seja vinculada a mais de uma publicação, preservando posts sem pauta.';