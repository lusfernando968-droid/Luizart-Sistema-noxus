-- ============================================================
-- ESTOQUE: API ATÔMICA + CONSISTÊNCIA (Schema: luizart)
-- 17/12/2026 — entrada/saída/baixa e cadastro de item em uma
-- única transação: saldo e histórico nunca divergem.
-- ============================================================

-- Saldo e custos nunca negativos; movimentação sempre positiva
-- (ajuste guarda a nova quantidade, também >= 0).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_quantity_nonneg') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_quantity_nonneg CHECK (quantity >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_min_nonneg') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_min_nonneg CHECK (min_quantity >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_cost_nonneg') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_cost_nonneg CHECK (unit_cost >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_quantity_nonneg') THEN
    ALTER TABLE luizart.inventory_movements
      ADD CONSTRAINT inventory_movements_quantity_nonneg CHECK (quantity >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_new_quantity_nonneg') THEN
    ALTER TABLE luizart.inventory_movements
      ADD CONSTRAINT inventory_movements_new_quantity_nonneg CHECK (new_quantity >= 0);
  END IF;
END $$;

-- Normaliza categorias/unidades cadastradas fora do padrão da tela
-- (compra Questa 17/12/2026) para os filtros do app funcionarem.
UPDATE luizart.inventory_items SET category = 'Agulhas & Cartuchos' WHERE category = 'Cartucho';
UPDATE luizart.inventory_items SET category = 'Tintas & Pigmentos' WHERE category = 'Tinta';
UPDATE luizart.inventory_items SET category = 'Descartáveis & EPI'
 WHERE category = 'Material estúdio' AND (name ILIKE 'fita%' OR name ILIKE 'máscara%' OR name ILIKE 'mascara%');
UPDATE luizart.inventory_items SET category = 'Higienização & Cuidados'
 WHERE category = 'Material estúdio' AND name ILIKE 'vaselina%';
UPDATE luizart.inventory_items SET unit = 'cx' WHERE unit = 'caixa';
UPDATE luizart.inventory_items SET unit = 'pct' WHERE unit = 'pacote';

-- Cadastro de item + entrada inicial (se houver) numa transação só.
CREATE OR REPLACE FUNCTION luizart.inventory_create_item(
  p_name text,
  p_category text DEFAULT 'Equipamentos & Outros',
  p_unit text DEFAULT 'un',
  p_quantity numeric DEFAULT 0,
  p_min_quantity numeric DEFAULT 0,
  p_unit_cost numeric DEFAULT 0,
  p_supplier text DEFAULT '',
  p_notes text DEFAULT '',
  p_batch_number text DEFAULT '',
  p_expiration_date date DEFAULT NULL,
  p_is_sellable boolean DEFAULT false,
  p_sale_price numeric DEFAULT 0,
  p_reason text DEFAULT 'Saldo inicial',
  p_financial_transaction_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE
  v_item luizart.inventory_items%ROWTYPE;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'Informe o nome do material.';
  END IF;
  IF COALESCE(p_quantity, 0) < 0 OR COALESCE(p_min_quantity, 0) < 0 OR COALESCE(p_unit_cost, 0) < 0 THEN
    RAISE EXCEPTION 'Quantidade, mínimo e custo não podem ser negativos.';
  END IF;

  INSERT INTO luizart.inventory_items
    (name, category, unit, quantity, min_quantity, unit_cost, supplier, notes,
     batch_number, expiration_date, is_sellable, sale_price)
  VALUES
    (btrim(p_name), COALESCE(NULLIF(btrim(p_category), ''), 'Equipamentos & Outros'),
     COALESCE(NULLIF(btrim(p_unit), ''), 'un'), COALESCE(p_quantity, 0),
     COALESCE(p_min_quantity, 0), COALESCE(p_unit_cost, 0), COALESCE(p_supplier, ''),
     COALESCE(p_notes, ''), COALESCE(p_batch_number, ''), p_expiration_date,
     COALESCE(p_is_sellable, false), COALESCE(p_sale_price, 0))
  RETURNING * INTO v_item;

  IF v_item.quantity > 0 THEN
    INSERT INTO luizart.inventory_movements
      (item_id, item_name, movement_type, quantity, previous_quantity, new_quantity,
       unit_cost, total_cost, batch_number, expiration_date, reason, financial_transaction_id)
    VALUES
      (v_item.id, v_item.name, 'entrada', v_item.quantity, 0, v_item.quantity,
       v_item.unit_cost, round(v_item.quantity * v_item.unit_cost, 2),
       v_item.batch_number, v_item.expiration_date,
       COALESCE(NULLIF(btrim(p_reason), ''), 'Saldo inicial'), p_financial_transaction_id);
  END IF;

  RETURN to_jsonb(v_item);
END;
$$;

-- Entrada, saída/baixa ou ajuste com trava na linha do item:
-- valida saldo (saída nunca maior que o estoque) e grava
-- saldo novo + movimentação na mesma transação.
CREATE OR REPLACE FUNCTION luizart.inventory_register_movement(
  p_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_reason text DEFAULT '',
  p_unit_cost numeric DEFAULT NULL,
  p_batch_number text DEFAULT NULL,
  p_expiration_date date DEFAULT NULL,
  p_financial_transaction_id uuid DEFAULT NULL,
  p_total_cost numeric DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = luizart, pg_temp
AS $$
DECLARE
  v_item luizart.inventory_items%ROWTYPE;
  v_previous numeric;
  v_new numeric;
  v_unit_cost numeric;
  v_movement luizart.inventory_movements%ROWTYPE;
BEGIN
  IF p_movement_type NOT IN ('entrada', 'saida', 'ajuste') THEN
    RAISE EXCEPTION 'Tipo de movimentação inválido: %', p_movement_type;
  END IF;
  IF p_quantity IS NULL OR p_quantity < 0 THEN
    RAISE EXCEPTION 'Informe uma quantidade válida.';
  END IF;
  IF p_movement_type <> 'ajuste' AND p_quantity <= 0 THEN
    RAISE EXCEPTION 'A quantidade deve ser maior que zero.';
  END IF;

  SELECT * INTO v_item
    FROM luizart.inventory_items
   WHERE id = p_item_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item de estoque não encontrado.';
  END IF;

  v_previous := v_item.quantity;
  v_new := CASE p_movement_type
             WHEN 'entrada' THEN v_previous + p_quantity
             WHEN 'saida' THEN v_previous - p_quantity
             ELSE p_quantity
           END;

  IF v_new < 0 THEN
    RAISE EXCEPTION 'Saída maior que o estoque atual (% % disponíveis).',
      v_previous, v_item.unit;
  END IF;

  v_unit_cost := CASE
                   WHEN p_movement_type = 'entrada' AND p_unit_cost IS NOT NULL
                     THEN GREATEST(p_unit_cost, 0)
                   ELSE v_item.unit_cost
                 END;

  UPDATE luizart.inventory_items
     SET quantity = v_new,
         unit_cost = v_unit_cost,
         batch_number = CASE WHEN p_movement_type = 'entrada' AND p_batch_number IS NOT NULL
                             THEN p_batch_number ELSE batch_number END,
         expiration_date = CASE WHEN p_movement_type = 'entrada'
                                THEN p_expiration_date ELSE expiration_date END,
         updated_at = now()
   WHERE id = v_item.id
  RETURNING * INTO v_item;

  INSERT INTO luizart.inventory_movements
    (item_id, item_name, movement_type, quantity, previous_quantity, new_quantity,
     unit_cost, total_cost, batch_number, expiration_date, reason, financial_transaction_id)
  VALUES
    (v_item.id, v_item.name, p_movement_type, p_quantity, v_previous, v_new,
     v_unit_cost,
     COALESCE(p_total_cost,
              CASE WHEN p_movement_type = 'ajuste' THEN 0
                   ELSE round(p_quantity * v_unit_cost, 2) END),
     v_item.batch_number, v_item.expiration_date, COALESCE(p_reason, ''),
     p_financial_transaction_id)
  RETURNING * INTO v_movement;

  RETURN jsonb_build_object('item', to_jsonb(v_item), 'movement', to_jsonb(v_movement));
END;
$$;

-- Mesmo padrão de acesso atual do front (anon key + policy "Allow all");
-- a proteção real segue sendo o projeto de auth no servidor.
GRANT EXECUTE ON FUNCTION luizart.inventory_create_item(
  text, text, text, numeric, numeric, numeric, text, text, text, date, boolean, numeric, text, uuid
) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION luizart.inventory_register_movement(
  uuid, text, numeric, text, numeric, text, date, uuid, numeric
) TO anon, authenticated, service_role;
