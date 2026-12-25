-- ============================================================
-- DASHBOARD DO YOUTUBE (Schema: luizart)
-- Aba Marketing > YouTube: canal @Luizzzart via YouTube Data API v3
-- + YouTube Analytics API (projeto Google Cloud "Noxus Luizart").
--
-- SEGURANÇA: ID do cliente, segredo do cliente, chave de API e
-- tokens OAuth ficam SOMENTE nesta tabela, com RLS ativado e acesso
-- revogado para anon/authenticated. Só a Edge Function
-- `youtube-insights` (service_role) lê/escreve. Nenhum segredo vai
-- para o front-end nem para o localStorage; a tela só recebe estado
-- (configurado/conectado), nome do canal e métricas.
--
-- Rodar este arquivo no SQL Editor do Supabase ANTES do deploy da
-- Edge Function youtube-insights. (Arquivo versionado; a execução
-- é manual e aprovada pelo Luiz — nada aqui roda sozinho.)
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.youtube_connection (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id TEXT NULL,
    client_secret TEXT NULL,
    api_key TEXT NULL,
    refresh_token TEXT NULL,
    access_token TEXT NULL,
    access_token_expires_at TIMESTAMPTZ NULL,
    oauth_state TEXT NULL,
    channel_id TEXT NULL,
    channel_title TEXT NULL,
    channel_handle TEXT NULL,
    connected_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Um único canal conectado por vez (o do estúdio).
CREATE UNIQUE INDEX IF NOT EXISTS idx_luizart_youtube_connection_singleton
    ON luizart.youtube_connection ((true));

ALTER TABLE luizart.youtube_connection ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.youtube_connection FROM anon, authenticated;

GRANT USAGE ON SCHEMA luizart TO service_role;
GRANT ALL ON TABLE luizart.youtube_connection TO service_role;

-- A Edge Function valida o usuário do Noxus na tabela de equipe
-- (login atual é por código de acesso, não Supabase Auth).
GRANT SELECT ON TABLE luizart.team TO service_role;

-- Snapshots diários próprios (padrão instagram_snapshots): a Edge Function
-- grava 1 linha/dia ao abrir o dashboard, para histórico absoluto de
-- inscritos/views independente do atraso/limites do Analytics.
CREATE TABLE IF NOT EXISTS luizart.youtube_snapshots (
    snapshot_date DATE PRIMARY KEY,
    subscribers BIGINT NULL,
    total_views BIGINT NULL,
    video_count BIGINT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE luizart.youtube_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.youtube_snapshots FROM anon, authenticated;

GRANT ALL ON TABLE luizart.youtube_snapshots TO service_role;
