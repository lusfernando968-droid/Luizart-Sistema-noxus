-- ============================================================
-- WEBHOOKS DO INSTAGRAM (Schema: luizart)
-- Eventos recebidos do app Meta "Noxus Luizart" (login unificado):
-- messages (DM), comments e mentions da @luizzz.art.
-- A Edge Function `instagram-webhook` grava o evento bruto +
-- campos extraídos. Só receber e registrar — nenhuma resposta
-- automática é enviada a partir daqui (fase futura).
--
-- SEGURANÇA: RLS ativado e acesso revogado para anon/authenticated.
-- Só a Edge Function (service_role) lê/escreve. O verify token e o
-- app secret ficam nos secrets da função, nunca nesta tabela/front.
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.instagram_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL,              -- message | comment | mention | outro campo
    field TEXT NULL,                       -- campo assinado (messages/comments/mentions/...)
    ig_user_id TEXT NULL,                  -- conta IG que recebeu (entry.id)
    sender_id TEXT NULL,                   -- quem enviou/comentou
    sender_username TEXT NULL,
    text TEXT NULL,                        -- texto da DM/comentário
    media_id TEXT NULL,
    comment_id TEXT NULL,
    message_id TEXT NULL,
    signature_valid BOOLEAN NULL,          -- null = app secret não configurado
    event_timestamp TIMESTAMPTZ NULL,      -- timestamp do evento na Meta
    raw JSONB NOT NULL,                    -- payload bruto (entry/change/messaging)
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_luizart_instagram_events_received
    ON luizart.instagram_events(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_luizart_instagram_events_type
    ON luizart.instagram_events(event_type, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_luizart_instagram_events_sender
    ON luizart.instagram_events(sender_id);

ALTER TABLE luizart.instagram_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE luizart.instagram_events FROM anon, authenticated;

GRANT USAGE ON SCHEMA luizart TO service_role;
GRANT ALL ON TABLE luizart.instagram_events TO service_role;
