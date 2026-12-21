-- ============================================================
-- ESTOQUE COM VALORES + EQUIPAMENTOS/DEPRECIAÇÃO (luizart)
-- 21/12/2026 — contagem física do estúdio como fonte da verdade.
-- Migration aditiva; seed roda uma única vez (guard pela coluna nova).
-- Valor em estoque (consumível) = quantity × unit_cost ×
--   COALESCE(percent_remaining,100)/100, arredondado por item.
-- unit_cost = preço de referência cheio (Questa, antes dos 5% Pix).
-- ============================================================

DO $$
DECLARE
  v_first_run boolean;
BEGIN
  v_first_run := NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'luizart' AND table_name = 'inventory_items'
      AND column_name = 'percent_remaining'
  );

  ALTER TABLE luizart.inventory_items
    ADD COLUMN IF NOT EXISTS brand TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS capacity_value NUMERIC NULL,
    ADD COLUMN IF NOT EXISTS capacity_unit TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS percent_remaining NUMERIC NULL,
    ADD COLUMN IF NOT EXISTS item_type TEXT NOT NULL DEFAULT 'consumivel',
    ADD COLUMN IF NOT EXISTS count_status TEXT NOT NULL DEFAULT 'contado',
    ADD COLUMN IF NOT EXISTS seed_key TEXT NULL,
    ADD COLUMN IF NOT EXISTS purchase_value NUMERIC NULL,
    ADD COLUMN IF NOT EXISTS acquisition_date DATE NULL,
    ADD COLUMN IF NOT EXISTS acquisition_estimated BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS useful_life_years NUMERIC NULL;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_percent_range') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_percent_range
      CHECK (percent_remaining IS NULL OR (percent_remaining >= 0 AND percent_remaining <= 100));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_type_check') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_type_check
      CHECK (item_type IN ('consumivel', 'equipamento'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_count_status_check') THEN
    ALTER TABLE luizart.inventory_items
      ADD CONSTRAINT inventory_items_count_status_check
      CHECK (count_status IN ('contado', 'a_contar'));
  END IF;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_luizart_inventory_items_seed_key
    ON luizart.inventory_items(seed_key) WHERE seed_key IS NOT NULL;

  IF NOT v_first_run THEN
    RETURN;
  END IF;

  -- Itens antigos ainda não contados: manter, marcados "a contar"
  -- (fora do total de consumíveis até a contagem física).
  UPDATE luizart.inventory_items
     SET count_status = 'a_contar',
         notes = TRIM(BOTH ' ' FROM notes || ' A contar (contagem física pendente em 21/12/2026).'),
         updated_at = now()
   WHERE name ILIKE 'agulha soldada%' OR name ILIKE 'biqueira%';

  -- Casa itens antigos com a contagem para migrar no lugar (sem apagar histórico).
  UPDATE luizart.inventory_items SET seed_key = 'cartucho-1207rs' WHERE name ILIKE 'cartucho on skin bucha 1207rs%';
  UPDATE luizart.inventory_items SET seed_key = 'cartucho-1211rs' WHERE name ILIKE 'cartucho on skin bucha 1211rs%';
  UPDATE luizart.inventory_items SET seed_key = 'cartucho-1011mr' WHERE name ILIKE 'cartucho on skin pintura 1011mr%';
  UPDATE luizart.inventory_items SET seed_key = 'cartucho-1005rl' WHERE name ILIKE 'cartucho on skin traço 1005rl%';
  UPDATE luizart.inventory_items SET seed_key = 'fita-crepe' WHERE name ILIKE 'fita crepe%';
  UPDATE luizart.inventory_items SET seed_key = 'mascaras' WHERE name ILIKE 'máscara%medix%';
  UPDATE luizart.inventory_items SET seed_key = 'papel-toalha' WHERE name ILIKE 'papel toalha%';
  UPDATE luizart.inventory_items SET seed_key = 'cleanup-refil' WHERE name ILIKE 'clean up%refil%';
  UPDATE luizart.inventory_items SET seed_key = 'vaselina' WHERE name ILIKE 'vaselina%';
  UPDATE luizart.inventory_items SET seed_key = 'filme-mboah' WHERE name ILIKE 'filme protetor m boah%';
  UPDATE luizart.inventory_items SET seed_key = 'tinta-ferrari' WHERE name ILIKE '%vermelho ferrari%';

  -- Seed consumíveis contados (21/12/2026): upsert pela seed_key.
  INSERT INTO luizart.inventory_items
    (seed_key, name, brand, category, unit, quantity, min_quantity, unit_cost,
     capacity_value, capacity_unit, percent_remaining, item_type, count_status, supplier, notes)
  VALUES
    ('cartucho-1211rs','Cartucho bucha 1211RS','ON SKIN','Agulhas & Cartuchos','un',19,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('cartucho-1207rs','Cartucho bucha 1207RS','ON SKIN','Agulhas & Cartuchos','un',23,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('cartucho-1005rl','Cartucho traço 1005RL','ON SKIN','Agulhas & Cartuchos','un',28,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('cartucho-1011mr','Cartucho pintura 1011MR','ON SKIN','Agulhas & Cartuchos','un',17,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('cartucho-3rl','Cartucho traço 3RL','Big Wasp','Agulhas & Cartuchos','un',7,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 (promoção) na Questa. Contagem 21/12/2026.'),
    ('cartucho-27mr','Cartucho magnum 27MR','Big Wasp','Agulhas & Cartuchos','un',1,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 (promoção) na Questa. Contagem 21/12/2026.'),
    ('cartucho-13mr','Cartucho pintura 13MR','ON SKIN','Agulhas & Cartuchos','un',6,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('cartucho-7mr','Cartucho pintura 7MR','ON SKIN','Agulhas & Cartuchos','un',15,0,3.95,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa 20 = R$ 79,00 na Questa. Contagem 21/12/2026.'),
    ('mascaras','Máscaras triplas','Talge + Medix','Descartáveis & EPI','un',65,0,0.178,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Caixa aberta Talge ~15 un + pacote fechado Medix 50 un. Pacote 50 = R$ 8,90.'),
    ('stencil-transfer','Stencil transfer THE GLOO','Electric Ink','Higienização & Cuidados','frasco',1,0,87.90,240,'ml',70,'consumivel','contado','Questa Tattoo & Piercing','~70% restante (~168ml). Contagem 21/12/2026.'),
    ('bandagem','Bandagem elástica preta 5cm','QTP','Descartáveis & EPI','rolo',5,0,5.75,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','4 fechados + 1 aberto. Pacote 12 = R$ 69,00.'),
    ('vaselina','Vaselina sólida 800g','RESIM','Higienização & Cuidados','un',2,0,39.00,800,'g',52.5,'consumivel','contado','Questa Tattoo & Piercing','Pote aberto ~5% + 1 pote fechado (média 52,5%).'),
    ('batoque-p','Batoque silicone P (pote 140 un)','Electric Ink Ink Cap','Descartáveis & EPI','pote',1,0,24.90,140,'un',100,'consumivel','contado','Questa Tattoo & Piercing','Pote cheio ~140 un.'),
    ('batoque-m','Batoque silicone M (pote 300 un)','Electric Ink Ink Cap','Descartáveis & EPI','pote',1,0,49.90,300,'un',65,'consumivel','contado','Questa Tattoo & Piercing','~60–70% do pote (~180–210 un; usado 65%).'),
    ('removedor','Removedor de decalque Alta Remoção','TTs','Higienização & Cuidados','frasco',1,0,38.90,240,'ml',80,'consumivel','contado','Questa Tattoo & Piercing','~80% (~190ml). Preço promocional Questa (de R$ 49,90).'),
    ('cleanup-refil','Clean UP refil','Electric Ink','Higienização & Cuidados','frasco',1,0,44.90,1000,'ml',40,'consumivel','contado','Questa Tattoo & Piercing','~40% (~400ml).'),
    ('cleanup-espuma','Clean UP espuma','Electric Ink','Higienização & Cuidados','frasco',1,0,41.90,200,'ml',70,'consumivel','contado','Questa Tattoo & Piercing','~70% (~140ml).'),
    ('fita-crepe','Fita crepe 18mm × 10m','Fit-Pel','Descartáveis & EPI','un',10,2,2.90,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','10 un, 1 aberta.'),
    ('tinta-preta','Tinta preta 240ml','Electric Ink','Tintas & Pigmentos','frasco',1,0,274.90,240,'ml',80,'consumivel','contado','Questa Tattoo & Piercing','~80% (~190ml). Confirmar qual preto (linha/tribal).'),
    ('tinta-branca','Tinta branca 240ml','Easy Glow','Tintas & Pigmentos','frasco',1,0,274.90,240,'ml',50,'consumivel','contado','Questa Tattoo & Piercing','~50% (~120ml).'),
    ('filme-mboah','Filme protetor No Plastic 200g','M Boah','Produtos / Pós-sessão','un',1,0,49.90,200,'g',100,'consumivel','contado','Questa Tattoo & Piercing','Recém-aberto ~100%.'),
    ('plastico-filme','Plástico filme PVC 28cm × 300m','Dispafilm','Descartáveis & EPI','rolo',1,0,39.90,300,'m',80,'consumivel','contado','Questa Tattoo & Piercing','~80% (~240m). Preço promocional Questa (de R$ 49,90).'),
    ('tktx','Pomada anestésica','TKTX','Produtos / Pós-sessão','un',2,0,58.00,NULL,'',NULL,'consumivel','contado','Compra direta','Compra direta fora da Questa: R$ 290 por 5 un. Registrar entrada sempre que pegar.'),
    ('borrifador','Borrifador plástico preto 240ml','Questa','Higienização & Cuidados','un',1,0,7.90,240,'ml',NULL,'consumivel','contado','Questa Tattoo & Piercing','Álcool dentro: rateio do estúdio, sem valor próprio.'),
    ('saco-lixo','Saco de lixo 16L (rolo ~50 un)','','Descartáveis & EPI','rolo',2,0,13.50,50,'un',NULL,'consumivel','contado','','Preço base estimado de mercado (~R$ 13,50/rolo).'),
    ('papel-toalha','Papel toalha (pacote 2 rolos, 120 folhas)','Snob','Descartáveis & EPI','pct',3.15,0,7.98,120,'folhas',NULL,'consumivel','contado','Mercado','3 pacotes fechados + 1 rolo aberto ~30% (= 3,15 pct).'),
    ('tinta-ferrari','Tinta Vermelho Ferrari 30ml','Electric Ink','Tintas & Pigmentos','frasco',1,0,89.90,30,'ml',100,'consumivel','contado','Questa Tattoo & Piercing','100%.'),
    ('tinta-deepest-pink','Tinta Deepest Pink ~30ml','','Tintas & Pigmentos','frasco',1,0,89.90,30,'ml',15,'consumivel','contado','','~15%. Marca/ml a confirmar; preço estimado (tinta colorida 30ml).'),
    ('tinta-verde-claro','Tinta verde claro 15ml','Electric Ink','Tintas & Pigmentos','frasco',1,0,49.90,15,'ml',20,'consumivel','contado','Questa Tattoo & Piercing','~20%. Preço estimado (tinta 15ml).'),
    ('tinta-canary-yellow','Tinta Canary Yellow ~30ml','','Tintas & Pigmentos','frasco',1,0,89.90,30,'ml',80,'consumivel','contado','','~80%. Marca/ml a confirmar; preço estimado (tinta colorida 30ml).'),
    ('luvas-talge','Luva nitrílica preta M sem pó (caixa 100 un)','Talge','Descartáveis & EPI','cx',3,0,25.46,100,'un',NULL,'consumivel','contado','Mercado Livre','3 caixas fechadas no estúdio (+ mais em casa, a contabilizar). Kit 10 cx = R$ 254,59.'),
    ('pele-artificial','Pele artificial redonda 16cm','Dherma Art','Equipamentos & Outros','un',2,0,19.90,NULL,'',NULL,'consumivel','contado','Questa Tattoo & Piercing','Referência Dherma 16×16 na Questa.')
  ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO UPDATE SET
    name = EXCLUDED.name, brand = EXCLUDED.brand, category = EXCLUDED.category,
    unit = EXCLUDED.unit, quantity = EXCLUDED.quantity,
    min_quantity = EXCLUDED.min_quantity, unit_cost = EXCLUDED.unit_cost,
    capacity_value = EXCLUDED.capacity_value, capacity_unit = EXCLUDED.capacity_unit,
    percent_remaining = EXCLUDED.percent_remaining, item_type = EXCLUDED.item_type,
    count_status = EXCLUDED.count_status, supplier = EXCLUDED.supplier,
    notes = EXCLUDED.notes, updated_at = now();

  -- Seed equipamentos (valor pago; data só onde há base).
  INSERT INTO luizart.inventory_items
    (seed_key, name, brand, category, unit, quantity, min_quantity, unit_cost,
     item_type, count_status, purchase_value, acquisition_date,
     acquisition_estimated, useful_life_years, supplier, notes)
  VALUES
    ('equip-maca','Maca','Pontual','Equipamentos & Outros','un',1,0,3000,'equipamento','contado',3000,NULL,false,10,'','Valor pago pelo Luiz.'),
    ('equip-apoio-braco','Apoio de braço','Pontual','Equipamentos & Outros','un',1,0,800,'equipamento','contado',800,NULL,false,10,'','Valor pago pelo Luiz.'),
    ('equip-ipad','iPad 9','Apple','Equipamentos & Outros','un',1,0,2200,'equipamento','contado',2200,NULL,false,5,'','Tablet do estúdio.'),
    ('equip-pharaoh','Pen Pharaoh (uso diário)','Pharaoh','Equipamentos & Outros','un',1,0,900,'equipamento','contado',900,NULL,false,5,'Lucas','Comprada do Lucas, pagando R$ 900.'),
    ('equip-pen2','Pen 2','Electric Ink','Equipamentos & Outros','un',1,0,800,'equipamento','contado',800,NULL,false,5,'','Valor aproximado pago.'),
    ('equip-mocho','Mocho','','Equipamentos & Outros','un',1,0,350,'equipamento','contado',350,NULL,false,10,'','Valor aproximado pago.'),
    ('equip-fonte','Fonte RCA','Assassin','Equipamentos & Outros','un',1,0,300,'equipamento','contado',300,NULL,false,5,'','Valor aproximado pago.'),
    ('equip-luz','Luz com tripé (painel LED/softbox)','','Equipamentos & Outros','un',1,0,220,'equipamento','contado',220,NULL,false,5,'','Valor aproximado pago.'),
    ('equip-suporte-tablet','Suporte de tablet','','Equipamentos & Outros','un',1,0,220,'equipamento','contado',220,NULL,false,10,'','Valor aproximado pago.'),
    ('equip-tripe','Tripé de celular','','Equipamentos & Outros','un',1,0,150,'equipamento','contado',150,NULL,false,10,'','Valor aproximado pago.'),
    ('equip-bancada','Bancada auxiliar 30×50cm','','Equipamentos & Outros','un',1,0,108.12,'equipamento','contado',108.12,'2026-09-16',false,10,'Mercado Livre','Comprada no Mercado Livre em set/2026.'),
    ('equip-kemei','Máquina de barbear','Kemei','Equipamentos & Outros','un',1,0,100,'equipamento','contado',100,NULL,false,5,'','Valor aproximado pago.'),
    ('equip-lixeira','Lixeira com sensor','','Equipamentos & Outros','un',1,0,60,'equipamento','contado',60,NULL,false,5,'Mercado Livre','Valor lembrado (~R$ 60), a confirmar.'),
    ('equip-soprador','Soprador portátil genérico','','Equipamentos & Outros','un',1,0,50,'equipamento','contado',50,NULL,false,5,'','Secar produto na pele. Valor aproximado.'),
    ('equip-kit-lente','Kit lente polarizada + refletor LED','','Equipamentos & Outros','un',1,0,38,'equipamento','contado',38,'2021-01-01',true,5,'','Comprado há ~5 anos (data estimada).'),
    ('equip-bandeja','Bandeja aço inox 40×30','','Equipamentos & Outros','un',1,0,29.68,'equipamento','contado',29.68,'2026-09-16',false,10,'Mercado Livre','Comprada no Mercado Livre em set/2026.'),
    ('equip-mixer','Mixer de tinta','','Equipamentos & Outros','un',1,0,20,'equipamento','contado',20,NULL,false,5,'','Valor aproximado pago.')
  ON CONFLICT (seed_key) WHERE seed_key IS NOT NULL DO NOTHING;
END $$;

-- Mesmo padrão de acesso atual do front (anon + policy "Allow all").
ALTER TABLE luizart.inventory_items ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'luizart' AND tablename = 'inventory_items'
      AND policyname = 'Allow all'
  ) THEN
    CREATE POLICY "Allow all" ON luizart.inventory_items
      FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT ALL ON TABLE luizart.inventory_items TO anon, authenticated, service_role;
