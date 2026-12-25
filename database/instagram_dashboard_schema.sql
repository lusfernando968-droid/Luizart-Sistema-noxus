-- ============================================================
-- DASHBOARD DO INSTAGRAM (Schema: luizart)
-- Conexão com a Instagram API com login unificado (@luizzz.art):
-- token de usuário do sistema (SUAT) do app "Noxus Luizart", sem
-- expiração (token_expires_at/token_refreshed_at ficam null).
-- + snapshots diários de insights para o gráfico de evolução.
--
-- SEGURANÇA: o access_token do Instagram fica SOMENTE nesta tabela,
-- com RLS ativado e acesso revogado para anon/authenticated.
-- Só a Edge Function `instagram-insights` (service_role) lê/escreve.
-- O token nunca vai para o front-end nem para o localStorage.
--
-- Rodar este arquivo no SQL Editor do Supabase ANTES do deploy da
-- Edge Function instagram-insights. (Arquivo versionado; a execução
-- é manual e aprovada pelo Luiz — nada aqui roda sozinho.)
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.instagram_connection (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ig_user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    access_token TEXT NOT NULL,
    token_expires_at TIMESTAMPTZ NULL,
    token_refreshed_at TIMESTAMPTZ NULL,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uma única conta conectada por vez (a do estúdio).
CREATE UNIQUE INDEX IF NOT EXISTS idx_luizart_instagram_connection_singleton
    ON luizart.instagram_connection ((true));

CREATE TABLE IF NOT EXISTS luizart.instagram_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snapshot_date DATE NOT NULL UNIQUE,
    username TEXT NOT NULL,
    followers_count INTEGER NULL,
    views INTEGER NULL,
    total_interactions INTEGER NULL,
    metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_luizart_instagram_snapshots_date
    ON luizart.instagram_snapshots(snapshot_date DESC);

ALTER TABLE luizart.instagram_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE luizart.instagram_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.instagram_connection FROM anon, authenticated;
REVOKE ALL ON TABLE luizart.instagram_snapshots FROM anon, authenticated;

GRANT USAGE ON SCHEMA luizart TO service_role;
GRANT ALL ON TABLE luizart.instagram_connection TO service_role;
GRANT ALL ON TABLE luizart.instagram_snapshots TO service_role;

-- A Edge Function valida o usuário do Noxus na tabela de equipe
-- (login atual é por código de acesso, não Supabase Auth).
GRANT SELECT ON TABLE luizart.team TO service_role;

-- Crescimento (2026-12-24): backfill diário de alcance e delta de
-- seguidores nos snapshots (views/total_interactions já existiam).
ALTER TABLE luizart.instagram_snapshots
    ADD COLUMN IF NOT EXISTS reach INTEGER NULL,
    ADD COLUMN IF NOT EXISTS follower_delta INTEGER NULL;
