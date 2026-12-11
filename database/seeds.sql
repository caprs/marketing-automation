INSERT INTO brands (slug, name, website)
VALUES
    ('assertech', 'AsserTech', 'https://assertech.com.br/'),
    ('assertchat', 'AssertChat', 'https://www.assertchat.com.br/')
ON CONFLICT (slug) DO UPDATE
SET
    name = EXCLUDED.name,
    website = EXCLUDED.website,
    active = TRUE,
    updated_at = NOW();