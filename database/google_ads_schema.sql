-- ============================================================
-- GOOGLE ADS (Schema: luizart)
-- Aba Marketing > Google Ads: conta de anúncios do Luiz via
-- Google Ads API v26 (projeto Google Cloud "Noxus Luizart",
-- mesmo cliente OAuth da aba YouTube).
--
-- SEGURANÇA: developer token (legado/opcional — aposentado pelo
-- Google em 09/09/2026; acesso hoje é por nível do projeto Cloud)
-- e tokens OAuth ficam SOMENTE nesta tabela, com RLS ativado e
-- acesso revogado para anon/authenticated. Só a Edge Function
-- `google-ads` (service_role) lê/escreve. O cliente OAuth
-- (ID/segredo) é reaproveitado de luizart.youtube_connection,
-- lido apenas no servidor. Nenhum segredo vai para o front-end.
--
-- Rodar este arquivo no SQL Editor do Supabase ANTES do deploy da
-- Edge Function google-ads. (Arquivo versionado; a execução é
-- manual e aprovada pelo Luiz — nada aqui roda sozinho.)
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.google_ads_connection (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id TEXT NULL,
    login_customer_id TEXT NULL,
    developer_token TEXT NULL,
    refresh_token TEXT NULL,
    access_token TEXT NULL,
    access_token_expires_at TIMESTAMPTZ NULL,
    oauth_state TEXT NULL,
    account_name TEXT NULL,
    currency TEXT NULL,
    connected_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Uma única conta de anúncios conectada por vez (a do estúdio).
CREATE UNIQUE INDEX IF NOT EXISTS idx_luizart_google_ads_connection_singleton
    ON luizart.google_ads_connection ((true));

ALTER TABLE luizart.google_ads_connection ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.google_ads_connection FROM anon, authenticated;

GRANT USAGE ON SCHEMA luizart TO service_role;
GRANT ALL ON TABLE luizart.google_ads_connection TO service_role;

-- A Edge Function valida o usuário do Noxus na tabela de equipe e
-- lê o cliente OAuth da conexão do YouTube (mesmo projeto Cloud).
GRANT SELECT ON TABLE luizart.team TO service_role;
GRANT SELECT ON TABLE luizart.youtube_connection TO service_role;
