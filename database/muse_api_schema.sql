-- ============================================================
-- API DE RELATÓRIOS & INTEGRAÇÃO MUSE IA (Schema: luizart)
-- Tabelas de controle de chaves (hash SHA-256) e auditoria.
-- RLS ativado sem acesso público (anon/authenticated):
-- apenas a Edge Function via service_role pode ler/escrever.
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.luizart_muse_api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    scopes TEXT[] NOT NULL DEFAULT ARRAY['read:reports']::TEXT[],
    is_active BOOLEAN NOT NULL DEFAULT true,
    rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_min > 0 AND rate_limit_per_min <= 300),
    last_used_at TIMESTAMPTZ NULL,
    expires_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS luizart.luizart_muse_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key_id UUID NULL REFERENCES luizart.luizart_muse_api_keys(id) ON DELETE SET NULL,
    key_prefix TEXT NOT NULL DEFAULT '',
    transport TEXT NOT NULL CHECK (transport IN ('mcp', 'rest', 'admin', 'unknown')),
    action TEXT NOT NULL,
    status_code INTEGER NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_luizart_muse_keys_hash
    ON luizart.luizart_muse_api_keys(key_hash);

CREATE INDEX IF NOT EXISTS idx_luizart_muse_audit_created
    ON luizart.luizart_muse_audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_luizart_muse_audit_key_created
    ON luizart.luizart_muse_audit_logs(key_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_luizart_muse_audit_ip_status_created
    ON luizart.luizart_muse_audit_logs(ip_hash, status_code, created_at DESC);

ALTER TABLE luizart.luizart_muse_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE luizart.luizart_muse_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.luizart_muse_api_keys FROM anon, authenticated;
REVOKE ALL ON TABLE luizart.luizart_muse_audit_logs FROM anon, authenticated;

ALTER TABLE luizart.appointments
  ADD COLUMN IF NOT EXISTS drive_link TEXT NULL;

GRANT USAGE ON SCHEMA luizart TO service_role;
GRANT SELECT ON ALL TABLES IN SCHEMA luizart TO service_role;
GRANT UPDATE ON TABLE luizart.appointments, luizart.clientes, luizart.inventory_items, luizart.mentorship_meetings TO service_role;

-- INSERT em appointments: necessário para a tool create_appointment da Edge
-- Function luizart-muse-api (criação de agendamentos via MCP/REST). Rodar este
-- arquivo no SQL Editor do Supabase após o deploy da função.
GRANT INSERT ON TABLE luizart.appointments TO service_role;
GRANT INSERT ON TABLE luizart.financial_transactions, luizart.inventory_movements TO service_role;
GRANT ALL ON TABLE luizart.luizart_muse_api_keys TO service_role;
GRANT ALL ON TABLE luizart.luizart_muse_audit_logs TO service_role;

-- Finanças (app Sistema-financeiro-2026, schema public): leitura de carteiras,
-- categorias, regras de distribuição e caixinhas, e INSERT de transações,
-- faturamentos e movimentos de caixinha para as tools add_transaction e
-- register_revenue da Edge Function luizart-muse-api. Rodar este arquivo no
-- SQL Editor do Supabase após o deploy da função.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT ON TABLE public.wallets, public.categories, public.distributions, public.boxes TO service_role;
GRANT INSERT ON TABLE public.transactions, public.billings, public.box_transactions TO service_role;
