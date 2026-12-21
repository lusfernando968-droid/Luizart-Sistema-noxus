-- ============================================================
-- CRÉDITO DO CLIENTE (Schema: luizart) — 21/12/2026
-- Cliente antecipa o pagamento de uma sessão que ainda vai
-- agendar. O dinheiro entra no caixa UMA vez, na criação do
-- crédito (entrada categoria 'credito'). O resgate/baixa só
-- consome o saldo — nunca gera nova entrada no financeiro.
-- Resgate pode ser vinculado a um agendamento (baixa na
-- agenda/checkout) ou avulso pelo perfil do cliente.
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.client_credits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES luizart.clientes(id) ON DELETE CASCADE,
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    remaining_amount NUMERIC(10,2) NOT NULL CHECK (remaining_amount >= 0),
    status TEXT NOT NULL DEFAULT 'disponivel'
        CHECK (status IN ('disponivel', 'parcial', 'usado', 'cancelado')),
    origin TEXT NOT NULL DEFAULT '',
    credit_date DATE NOT NULL DEFAULT CURRENT_DATE,
    financial_transaction_id UUID NULL
        REFERENCES luizart.financial_transactions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (remaining_amount <= amount)
);

CREATE TABLE IF NOT EXISTS luizart.client_credit_redemptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_id UUID NOT NULL REFERENCES luizart.client_credits(id) ON DELETE CASCADE,
    client_id UUID NOT NULL REFERENCES luizart.clientes(id) ON DELETE CASCADE,
    appointment_id UUID NULL REFERENCES luizart.appointments(id) ON DELETE SET NULL,
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Quanto de crédito já foi abatido em cada agendamento, para o
-- restante (valor - sinal - crédito) nunca cobrar duas vezes.
ALTER TABLE luizart.appointments
  ADD COLUMN IF NOT EXISTS credit_applied NUMERIC(10,2) NOT NULL DEFAULT 0
  CHECK (credit_applied >= 0);

CREATE INDEX IF NOT EXISTS idx_luizart_client_credits_client
  ON luizart.client_credits(client_id, status);
CREATE INDEX IF NOT EXISTS idx_luizart_credit_redemptions_client
  ON luizart.client_credit_redemptions(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_luizart_credit_redemptions_appointment
  ON luizart.client_credit_redemptions(appointment_id);

ALTER TABLE luizart.client_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE luizart.client_credit_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all" ON luizart.client_credits;
CREATE POLICY "Allow all" ON luizart.client_credits
  FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all" ON luizart.client_credit_redemptions;
CREATE POLICY "Allow all" ON luizart.client_credit_redemptions
  FOR ALL USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  luizart.client_credits, luizart.client_credit_redemptions
  TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- Adicionar crédito: cria o crédito e, por padrão, a entrada
-- no caixa (uma única vez). p_register_financial = false só
-- para migração de valor que já entrou no caixa antes.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION luizart.client_credit_add(
  p_client_id uuid,
  p_amount numeric,
  p_origin text DEFAULT '',
  p_credit_date date DEFAULT CURRENT_DATE,
  p_register_financial boolean DEFAULT true
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE
  v_client_name text;
  v_tx_id uuid;
  v_credit luizart.client_credits%ROWTYPE;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor de crédito maior que zero.';
  END IF;
  SELECT name INTO v_client_name FROM luizart.clientes WHERE id = p_client_id;
  IF v_client_name IS NULL THEN
    RAISE EXCEPTION 'Cliente não encontrado.';
  END IF;

  IF COALESCE(p_register_financial, true) THEN
    INSERT INTO luizart.financial_transactions
      (description, value, date, type, status, category, is_deductible)
    VALUES
      ('Crédito antecipado - ' || btrim(v_client_name),
       round(p_amount, 2), COALESCE(p_credit_date, CURRENT_DATE),
       'entrada', 'Pago', 'credito', false)
    RETURNING id INTO v_tx_id;
  END IF;

  INSERT INTO luizart.client_credits
    (client_id, amount, remaining_amount, status, origin, credit_date,
     financial_transaction_id)
  VALUES
    (p_client_id, round(p_amount, 2), round(p_amount, 2), 'disponivel',
     COALESCE(btrim(p_origin), ''), COALESCE(p_credit_date, CURRENT_DATE), v_tx_id)
  RETURNING * INTO v_credit;

  RETURN to_jsonb(v_credit);
END $$;

-- ------------------------------------------------------------
-- Resgatar/baixar crédito: consome o saldo (mais antigo
-- primeiro), registra a baixa e, se vinculado a um
-- agendamento, soma em appointments.credit_applied.
-- NÃO gera entrada no financeiro (já entrou na criação).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION luizart.client_credit_redeem(
  p_client_id uuid,
  p_amount numeric,
  p_appointment_id uuid DEFAULT NULL,
  p_note text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE
  v_remaining numeric := round(p_amount, 2);
  v_balance numeric;
  v_credit luizart.client_credits%ROWTYPE;
  v_take numeric;
  v_redemptions jsonb := '[]'::jsonb;
  v_redemption_id uuid;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Informe um valor de resgate maior que zero.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM luizart.clientes WHERE id = p_client_id) THEN
    RAISE EXCEPTION 'Cliente não encontrado.';
  END IF;
  IF p_appointment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM luizart.appointments
    WHERE id = p_appointment_id AND client_id = p_client_id
  ) THEN
    RAISE EXCEPTION 'Agendamento não encontrado para este cliente.';
  END IF;

  SELECT COALESCE(sum(remaining_amount), 0) INTO v_balance
  FROM luizart.client_credits
  WHERE client_id = p_client_id AND status IN ('disponivel', 'parcial');

  IF v_remaining > v_balance THEN
    RAISE EXCEPTION 'Saldo de crédito insuficiente: disponível R$ %, resgate R$ %.',
      v_balance, v_remaining;
  END IF;

  FOR v_credit IN
    SELECT * FROM luizart.client_credits
    WHERE client_id = p_client_id AND status IN ('disponivel', 'parcial')
      AND remaining_amount > 0
    ORDER BY credit_date ASC, created_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_take := LEAST(v_credit.remaining_amount, v_remaining);

    INSERT INTO luizart.client_credit_redemptions
      (credit_id, client_id, appointment_id, amount, note)
    VALUES
      (v_credit.id, p_client_id, p_appointment_id, v_take,
       COALESCE(btrim(p_note), ''))
    RETURNING id INTO v_redemption_id;

    UPDATE luizart.client_credits SET
      remaining_amount = remaining_amount - v_take,
      status = CASE WHEN remaining_amount - v_take <= 0
                    THEN 'usado' ELSE 'parcial' END,
      updated_at = now()
    WHERE id = v_credit.id;

    v_redemptions := v_redemptions || jsonb_build_object(
      'redemption_id', v_redemption_id,
      'credit_id', v_credit.id,
      'amount', v_take
    );
    v_remaining := v_remaining - v_take;
  END LOOP;

  IF p_appointment_id IS NOT NULL THEN
    UPDATE luizart.appointments
    SET credit_applied = COALESCE(credit_applied, 0) + round(p_amount, 2)
    WHERE id = p_appointment_id;
  END IF;

  RETURN jsonb_build_object(
    'redeemed', round(p_amount, 2),
    'balance_after', v_balance - round(p_amount, 2),
    'redemptions', v_redemptions
  );
END $$;

-- ------------------------------------------------------------
-- Cancelar crédito ainda não usado (ex.: lançamento errado):
-- remove também a entrada do caixa criada junto, para o
-- caixa não ficar com dinheiro que não existe.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION luizart.client_credit_cancel(
  p_credit_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE
  v_credit luizart.client_credits%ROWTYPE;
BEGIN
  SELECT * INTO v_credit FROM luizart.client_credits
  WHERE id = p_credit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crédito não encontrado.';
  END IF;
  IF v_credit.status <> 'disponivel'
     OR v_credit.remaining_amount <> v_credit.amount THEN
    RAISE EXCEPTION 'Só é possível cancelar crédito ainda não usado.';
  END IF;

  UPDATE luizart.client_credits
  SET status = 'cancelado', remaining_amount = 0, updated_at = now()
  WHERE id = p_credit_id;

  IF v_credit.financial_transaction_id IS NOT NULL THEN
    DELETE FROM luizart.financial_transactions
    WHERE id = v_credit.financial_transaction_id;
  END IF;

  RETURN jsonb_build_object('cancelled', p_credit_id, 'amount', v_credit.amount);
END $$;

GRANT EXECUTE ON FUNCTION luizart.client_credit_add(uuid, numeric, text, date, boolean)
  TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION luizart.client_credit_redeem(uuid, numeric, uuid, text)
  TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION luizart.client_credit_cancel(uuid)
  TO anon, authenticated, service_role;
