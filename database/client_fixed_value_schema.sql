-- ============================================================
-- VALOR FIXO POR SESSÃO NO PERFIL DO CLIENTE (Schema: luizart)
-- Clientes de sessões podem ter um valor fixo por sessão
-- (ex.: Rafael R$ 235, André R$ 350). NULL = sem valor fixo
-- (trabalho único / valor avulso definido em cada agendamento).
-- Usado pelas tools set_client_fixed_value, get_clients_pricing
-- e como padrão de total_value em create_appointment.
--
-- ORDEM DE DEPLOY: rodar esta migration ANTES de publicar a
-- Edge Function luizart-muse-api v1.4.0, pois os selects de
-- clientes passam a incluir fixed_session_value.
-- Grants: nenhum novo necessário — muse_api_schema.sql já concede
-- SELECT em todas as tabelas do schema e UPDATE em luizart.clientes
-- e luizart.appointments para service_role.
-- ============================================================

ALTER TABLE luizart.clientes
  ADD COLUMN IF NOT EXISTS fixed_session_value NUMERIC(10,2) NULL
  CHECK (fixed_session_value IS NULL OR fixed_session_value >= 0);

COMMENT ON COLUMN luizart.clientes.fixed_session_value IS
  'Valor fixo por sessão em R$ para clientes de sessões; NULL = sem valor fixo.';
