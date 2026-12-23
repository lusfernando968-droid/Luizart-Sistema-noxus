-- ============================================================
-- RECEBÍVEIS DE CARTÃO DE CRÉDITO (Schema: luizart) — 23/12/2026
-- Venda no crédito não cai na hora: registra bruto, taxa, líquido
-- e data prevista (padrão D+30, configurável no checkout).
-- A receita já entra no financeiro na venda (competência);
-- a baixa do recebível só muda status — NUNCA cria nova entrada,
-- pra não duplicar faturamento. Baixa automática: ao abrir o
-- Financeiro, vencidos (expected_date <= hoje) viram 'recebido'.
-- ============================================================

CREATE TABLE IF NOT EXISTS luizart.card_receivables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NULL REFERENCES luizart.appointments(id) ON DELETE SET NULL,
    client_id UUID NULL REFERENCES luizart.clientes(id) ON DELETE SET NULL,
    client_name TEXT NOT NULL DEFAULT '',
    gross_amount NUMERIC(10,2) NOT NULL CHECK (gross_amount > 0),
    fee_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    net_amount NUMERIC(10,2) NOT NULL CHECK (net_amount > 0),
    installments INTEGER NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 24),
    installment_number INTEGER NOT NULL DEFAULT 1 CHECK (installment_number >= 1),
    sale_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expected_date DATE NOT NULL,
    received_date DATE NULL,
    status TEXT NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'recebido', 'cancelado')),
    financial_transaction_id UUID NULL
        REFERENCES luizart.financial_transactions(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (net_amount <= gross_amount),
    CHECK (installment_number <= installments)
);

-- Idempotência: mesma venda/parcela não registra duas vezes.
CREATE UNIQUE INDEX IF NOT EXISTS uq_luizart_card_receivables_sale
  ON luizart.card_receivables(appointment_id, sale_date, gross_amount, installment_number)
  WHERE appointment_id IS NOT NULL AND status <> 'cancelado';

CREATE INDEX IF NOT EXISTS idx_luizart_card_receivables_status_expected
  ON luizart.card_receivables(status, expected_date);

ALTER TABLE luizart.card_receivables ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all" ON luizart.card_receivables;
CREATE POLICY "Allow all" ON luizart.card_receivables
  FOR ALL USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  luizart.card_receivables TO anon, authenticated, service_role;

-- Baixa automática dos vencidos + baixa manual de um item.
-- Só muda status do recebível e do lançamento financeiro vinculado
-- (A receber -> Pago). Não insere entrada nova.
CREATE OR REPLACE FUNCTION luizart.card_receivables_settle_due(
  p_today date DEFAULT CURRENT_DATE
) RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE v_count integer;
BEGIN
  WITH due AS (
    UPDATE luizart.card_receivables
       SET status = 'recebido',
           received_date = expected_date,
           updated_at = now()
     WHERE status = 'pendente' AND expected_date <= COALESCE(p_today, CURRENT_DATE)
     RETURNING financial_transaction_id
  ), fin AS (
    UPDATE luizart.financial_transactions f
       SET status = 'Pago'
      FROM due d
     WHERE f.id = d.financial_transaction_id AND f.status <> 'Pago'
     RETURNING f.id
  )
  SELECT count(*) INTO v_count FROM due;
  RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION luizart.card_receivable_settle(
  p_id uuid,
  p_received_date date DEFAULT CURRENT_DATE
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE v_row luizart.card_receivables%ROWTYPE;
BEGIN
  UPDATE luizart.card_receivables
     SET status = 'recebido',
         received_date = COALESCE(p_received_date, CURRENT_DATE),
         updated_at = now()
   WHERE id = p_id AND status = 'pendente'
   RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    SELECT * INTO v_row FROM luizart.card_receivables WHERE id = p_id;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'Recebível não encontrado.'; END IF;
    RETURN to_jsonb(v_row); -- já baixado: idempotente
  END IF;
  IF v_row.financial_transaction_id IS NOT NULL THEN
    UPDATE luizart.financial_transactions
       SET status = 'Pago'
     WHERE id = v_row.financial_transaction_id AND status <> 'Pago';
  END IF;
  RETURN to_jsonb(v_row);
END $$;

GRANT EXECUTE ON FUNCTION luizart.card_receivables_settle_due(date),
  luizart.card_receivable_settle(uuid, date)
  TO anon, authenticated, service_role;

-- Caso Lucas 23/12/2026: Pix R$150 + crédito bruto R$155,75
-- (taxa R$5,75 repassada, líquido R$150), previsto D+30.
INSERT INTO luizart.card_receivables
  (appointment_id, client_id, client_name, gross_amount, fee_amount,
   net_amount, installments, installment_number, sale_date, expected_date, note)
SELECT a.id, a.client_id, COALESCE(c.name, 'Lucas'),
       155.75, 5.75, 150.00, 1, 1, DATE '2026-12-23', DATE '2027-01-22',
       'Sessão 23/12: Pix R$150 + crédito R$155,75 (taxa repassada)'
  FROM luizart.appointments a
  LEFT JOIN luizart.clientes c ON c.id = a.client_id
 WHERE a.id = 'b77d6000-2f92-4a17-96e3-0e90dba8ea8e'
ON CONFLICT DO NOTHING;
