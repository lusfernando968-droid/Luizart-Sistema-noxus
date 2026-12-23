import {
  buildAppointmentCheckoutPreview,
  CLIENT_CANCELLATION_REASONS,
  performCheckoutAppointment,
  performCreateAppointment,
  performGetClientsCredit,
  performGetCardReceivables,
  performGetClientsPricing,
  performSetClientFixedValue,
  performUpdateAppointmentStatus,
  performUpdateAppointmentValue,
  STUDIO_CANCELLATION_REASONS,
  VALID_APPOINTMENT_TYPES,
  VALID_CHECKOUT_STATUSES,
  VALID_PAYMENT_METHODS,
  type CheckoutAppointmentInput,
  type CheckoutDatabaseAdapter,
  type CreateAppointmentInput,
  type SetClientFixedValueInput,
  type UpdateAppointmentValueInput,
  type UpdateStatusInput,
} from "./checkout.ts";
import {
  performAddTransaction,
  performRegisterRevenue,
  type AddTransactionInput,
  type FinancasDatabaseAdapter,
  type RegisterRevenueInput,
} from "./financas.ts";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_UNITS,
  performCreateInventoryItem,
  performListInventoryItems,
  performRegisterInventoryEntry,
  performRegisterInventoryExit,
  performUpdateInventoryItem,
  type CreateInventoryItemInput,
  type EstoqueDatabaseAdapter,
  type InventoryMovementInput,
  type ListInventoryInput,
  type UpdateInventoryItemInput,
} from "./estoque.ts";
import {
  buildClientsSummary,
  buildCoursesAndMentorshipSummary,
  buildDailyBriefing,
  buildFinancialSummary,
  buildInventoryAlerts,
  buildScheduleOverview,
  buildStrategySummary,
  type StudioDataset,
} from "./reports.ts";
import { performGetInactiveClients, performGetProjectsToContinue, performUpsertClientJourney, type CrmDb, type UpsertJourneyInput } from "./crm.ts";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export const WRITE_TOOLS = new Set([
  "create_appointment",
  "update_appointment_status",
  "update_appointment_value",
  "set_client_fixed_value",
  "checkout_appointment",
]);

export const CRM_WRITE_TOOLS = new Set(["upsert_client_journey"]);

export const FINANCE_WRITE_TOOLS = new Set(["add_transaction", "register_revenue"]);

export const INVENTORY_WRITE_TOOLS = new Set([
  "create_inventory_item",
  "register_inventory_entry",
  "register_inventory_exit",
  "update_inventory_item",
]);

function requiredScopeForTool(toolName: string): string | null {
  if (FINANCE_WRITE_TOOLS.has(toolName)) return "write:financas";
  if (CRM_WRITE_TOOLS.has(toolName)) return "write:crm";
  if (INVENTORY_WRITE_TOOLS.has(toolName)) return "write:estoque";
  if (WRITE_TOOLS.has(toolName)) return "write:agenda_checkout";
  return null;
}

function hasRequiredScope(toolName: string, scopes: string[]): boolean {
  const required = requiredScopeForTool(toolName);
  if (!required) return true;
  if (scopes.includes(required)) return true;
  // Compatibilidade: a chave atual do assistente tem write:agenda_checkout;
  // write:estoque é o escopo dedicado e pode ser adicionado na tela de tokens.
  if ((required === "write:estoque" || required === "write:crm") && scopes.includes("write:agenda_checkout")) {
    return true;
  }
  return false;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "get_daily_briefing",
    description:
      "Retorna o relatório executivo completo do estúdio Noxus Luizart para hoje e amanhã (clientes novos, primeiro nome dos agendados, entradas/saídas do dia e mês, cancelamentos, estoque, cursos, mentorias e metas), sem nenhum dado sensível.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data de referência opcional no formato YYYY-MM-DD (padrão: hoje em Brasília).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_schedule_overview",
    description:
      "Lista agendamentos de hoje, amanhã e próximos dias com APENAS o primeiro nome dos clientes, horários, tipo de sessão, resumo mensal e análise de cancelamentos.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data inicial opcional (YYYY-MM-DD).",
        },
        days: {
          type: "number",
          description: "Janela de dias futuros entre 1 e 14 (padrão: 7).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_appointment_checkout_preview",
    description:
      "Lista os agendamentos de uma data (com appointment_id, primeiro nome, valor total, sinal, restante a pagar, saldo de permuta e se já teve baixa) e os produtos vendáveis disponíveis em estoque para preparar uma confirmação ou baixa.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data dos agendamentos no formato YYYY-MM-DD (padrão: hoje em Brasília).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "update_appointment_status",
    description:
      "Confirma presença, marca para remarcar, reagenda data/horário (validando conflitos e bloqueios) ou cancela um agendamento pelo appointment_id. Use get_appointment_checkout_preview antes para obter o appointment_id.",
    inputSchema: {
      type: "object",
      properties: {
        appointment_id: {
          type: "string",
          description: "UUID do agendamento retornado por get_appointment_checkout_preview.",
        },
        action: {
          type: "string",
          enum: ["confirm", "reschedule", "mark_to_reschedule", "cancel"],
          description: "Ação desejada no agendamento.",
        },
        new_date: {
          type: "string",
          description: "Nova data YYYY-MM-DD (obrigatório quando action='reschedule').",
        },
        new_start_time: {
          type: "string",
          description: "Novo horário inicial HH:MM (obrigatório quando action='reschedule').",
        },
        new_end_time: {
          type: "string",
          description: "Novo horário final HH:MM opcional (mantém duração atual se omitido).",
        },
        confirm_on_reschedule: {
          type: "boolean",
          description: "Se true, já marca como Confirmado após reagendar.",
        },
        cancelled_by: {
          type: "string",
          enum: ["cliente", "estudio"],
          description: "Quem cancelou (obrigatório quando action='cancel').",
        },
        cancellation_reason: {
          type: "string",
          description: `Motivo do cancelamento. Cliente: ${CLIENT_CANCELLATION_REASONS.join(", ")}. Estúdio: ${STUDIO_CANCELLATION_REASONS.join(", ")}.`,
        },
        cancellation_notes: {
          type: "string",
          description: "Observação do cancelamento (obrigatória quando o motivo for 'Outro').",
        },
      },
      required: ["appointment_id", "action"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "checkout_appointment",
    description:
      "Realiza a baixa completa de uma sessão: atualiza o agendamento, lança no financeiro (com método de pagamento e link HTTPS do comprovante no Google Drive), abate saldo de permuta se aplicável e dá baixa nos produtos adicionais vendidos no estoque. Bloqueia baixa duplicada em sessões já concluídas.",
    inputSchema: {
      type: "object",
      properties: {
        appointment_id: {
          type: "string",
          description: "UUID do agendamento retornado por get_appointment_checkout_preview.",
        },
        checkout_status: {
          type: "string",
          enum: [...VALID_CHECKOUT_STATUSES],
          description: "Resultado da sessão na baixa.",
        },
        received_value: {
          type: "number",
          description: "Valor restante acertado na sessão (ou abatido na permuta). Padrão: saldo restante do agendamento.",
        },
        payment_method: {
          type: "string",
          enum: [...VALID_PAYMENT_METHODS],
          description: "Forma de pagamento quando checkout_status='Recebido' (padrão: Pix).",
        },
        drive_link: {
          type: "string",
          description: "URL HTTPS do comprovante no Google Drive vinculada ao financeiro e à baixa do agendamento.",
        },
        barter_description: {
          type: "string",
          description: "Descrição do serviço da permuta quando checkout_status='Permuta'.",
        },
        card_gross_amount: {
          type: "number",
          description: "Cartão de crédito: valor bruto passado na maquininha (ex.: 155.75). Cria recebível com taxa = bruto - líquido.",
        },
        card_net_amount: {
          type: "number",
          description: "Cartão de crédito: líquido que cai na conta (padrão = received_value; use menor em pagamento dividido Pix+cartão).",
        },
        card_installments: {
          type: "number",
          description: "Cartão de crédito: número de parcelas (padrão 1, previsto a cada 30 dias).",
        },
        card_expected_date: {
          type: "string",
          description: "Cartão de crédito: data prevista da primeira queda YYYY-MM-DD (padrão D+30).",
        },
        products: {
          type: "array",
          description: "Produtos adicionais utilizados/vendidos na sessão para baixar do estoque.",
          items: {
            type: "object",
            properties: {
              item_id: { type: "string", description: "UUID do item no estoque." },
              product_name: { type: "string", description: "Nome do produto vendável (alternativa ao item_id)." },
              quantity: { type: "number", description: "Quantidade vendida (> 0)." },
            },
            required: ["quantity"],
            additionalProperties: false,
          },
        },
        cancelled_by: {
          type: "string",
          enum: ["cliente", "estudio"],
          description: "Quem cancelou (obrigatório quando checkout_status='Cancelado').",
        },
        cancellation_reason: {
          type: "string",
          description: "Motivo do cancelamento (obrigatório quando checkout_status='Cancelado').",
        },
        cancellation_notes: {
          type: "string",
          description: "Observação (obrigatória quando cancellation_reason='Outro').",
        },
      },
      required: ["appointment_id", "checkout_status"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "create_appointment",
    description:
      "Cria um novo agendamento (tatuagem ou mentoria) para um cliente já cadastrado, validando conflitos de horário e bloqueios de agenda. Informe client_name ou client_id (se houver mais de um cliente com o mesmo nome, use o client_id). Não cria lançamento financeiro: o valor fica como a receber (ou 0 para permuta, quando o cliente já tem permuta no cadastro). Se total_value não for informado e o cliente tiver valor fixo por sessão no perfil, o valor fixo é usado como total.",
    inputSchema: {
      type: "object",
      properties: {
        client_name: {
          type: "string",
          description: "Nome do cliente (obrigatório, salvo se client_id for informado).",
        },
        client_id: {
          type: "string",
          description: "UUID do cliente (use quando houver mais de um cliente com o mesmo nome).",
        },
        date: {
          type: "string",
          description: "Data da sessão no formato YYYY-MM-DD (obrigatório).",
        },
        start_time: {
          type: "string",
          description: "Horário de início no formato HH:MM (obrigatório).",
        },
        end_time: {
          type: "string",
          description: "Horário de término no formato HH:MM (opcional; padrão: início + 150 minutos).",
        },
        type: {
          type: "string",
          enum: [...VALID_APPOINTMENT_TYPES],
          description: "Tipo da sessão (padrão: Tatuagem).",
        },
        total_value: {
          type: "number",
          description: "Valor total da sessão em R$ (padrão: valor fixo do cliente, se houver; senão 0). Para permuta, use 0.",
        },
        deposit: {
          type: "number",
          description: "Sinal já recebido em R$ (padrão: 0; não pode ser maior que o valor total).",
        },
      },
      required: ["date", "start_time"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "update_appointment_value",
    description:
      "Corrige o valor total (e opcionalmente o sinal) de um agendamento ainda sem baixa, pelo appointment_id. Use get_appointment_checkout_preview antes para obter o appointment_id. Bloqueia sessões já concluídas/baixadas para não corromper o lançamento financeiro. Para zerar uma sessão sem recebimento que tem sinal registrado, informe também deposit: 0. Não cria nem altera lançamento financeiro.",
    inputSchema: {
      type: "object",
      properties: {
        appointment_id: {
          type: "string",
          description: "UUID do agendamento retornado por get_appointment_checkout_preview.",
        },
        total_value: {
          type: "number",
          description: "Novo valor total da sessão em R$ (obrigatório, maior ou igual a 0; use 0 para sessão sem recebimento).",
        },
        deposit: {
          type: "number",
          description: "Novo sinal em R$ (opcional; padrão: manter o sinal atual; não pode ser maior que o valor total).",
        },
      },
      required: ["appointment_id", "total_value"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "set_client_fixed_value",
    description:
      "Define o valor fixo por sessão no perfil de um cliente de sessões (ex.: 'ajusta esse cliente para valor fixo de 235'), ou limpa com fixed_value: null. Não altera agendamentos já criados; novos agendamentos sem total_value passam a usar o valor fixo. Para corrigir uma sessão específica, use update_appointment_value.",
    inputSchema: {
      type: "object",
      properties: {
        client_name: {
          type: "string",
          description: "Nome do cliente (obrigatório, salvo se client_id for informado).",
        },
        client_id: {
          type: "string",
          description: "UUID do cliente (use quando houver mais de um cliente com o mesmo nome).",
        },
        fixed_value: {
          type: ["number", "null"],
          description: "Valor fixo por sessão em R$ (maior ou igual a 0), ou null para limpar o valor fixo.",
        },
      },
      required: ["fixed_value"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "add_transaction",
    description:
      "Lança uma despesa ou entrada no app Financeiro (Sistema-financeiro-2026): 'gastei 50 no mercado'. Carteira padrão: Pessoal; categoria padrão: Outros do tipo. Cada chamada cria uma transação — não é idempotente.",
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["expense", "income"],
          description: "Tipo do lançamento: expense (despesa, padrão) ou income (entrada).",
        },
        amount: {
          type: "number",
          description: "Valor em R$ maior que zero (obrigatório).",
        },
        date: {
          type: "string",
          description: "Data no formato YYYY-MM-DD (padrão: hoje em Brasília).",
        },
        description: {
          type: "string",
          description: "Descrição do lançamento (opcional, máx. 100 caracteres).",
        },
        wallet_name: {
          type: "string",
          description:
            "Nome da carteira (Estúdio, Investimento, Pessoal ou Transporte; padrão: Pessoal).",
        },
        category_name: {
          type: "string",
          description: "Nome da categoria do tipo do lançamento (padrão: Outros).",
        },
      },
      required: ["amount"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "register_revenue",
    description:
      "Registra um faturamento no app Financeiro e distribui automaticamente pelas regras do app: cria o faturamento, lança uma entrada por carteira e repassa os valores para as caixinhas com percentual maior que zero. Retorna o detalhamento por carteira e por caixinha, e o resto não distribuído (se houver). Cada chamada cria faturamento e transações — não é idempotente.",
    inputSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "Valor total do faturamento em R$ maior que zero (obrigatório).",
        },
        date: {
          type: "string",
          description: "Data no formato YYYY-MM-DD (padrão: hoje em Brasília).",
        },
        description: {
          type: "string",
          description: "Descrição do faturamento (opcional, máx. 100 caracteres).",
        },
      },
      required: ["amount"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "get_financial_summary",
    description:
      "Retorna entradas, saídas, lucro líquido de hoje, do mês e do ano, receitas por categoria e valores a receber na agenda.",
    inputSchema: {
      type: "object",
      properties: {
        month: {
          type: "string",
          description: "Mês opcional no formato YYYY-MM.",
        },
        year: {
          type: "number",
          description: "Ano opcional (ex.: 2026).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_clients_summary",
    description:
      "Retorna apenas contagens de clientes (total, novos hoje, novos no mês, fila de espera, alunos, permutas e funil por status), sem expor dados pessoais.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Data de referência opcional (YYYY-MM-DD).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_clients_pricing",
    description:
      "Métrica de precificação: lista os clientes com valor fixo por sessão (apenas primeiro nome e valor), ordenados por valor, com a contagem de clientes por valor/faixa. Sem dados pessoais.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_clients_credit",
    description:
      "Saldo de crédito antecipado por cliente (apenas primeiro nome e saldo): valor que o cliente já pagou e ainda pode abater em sessões futuras, com o total geral. Sem dados pessoais.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_inventory_alerts",
    description:
      "Retorna alertas de estoque baixo, itens vencidos ou vencendo nos próximos 30 dias e valor total em estoque.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_inventory_items",
    description:
      "Lista os itens do estoque com saldo atual, unidade, estoque mínimo, custo, valor em estoque e alerta de estoque baixo. Use antes de dar entrada ou baixa para obter o item_id.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Busca por parte do nome do material." },
        category: {
          type: "string",
          enum: [...INVENTORY_CATEGORIES],
          description: "Filtrar por categoria.",
        },
        low_stock_only: {
          type: "boolean",
          description: "Se true, retorna só itens no mínimo ou abaixo dele.",
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "create_inventory_item",
    description:
      "Cadastra um material novo no estoque (nome, categoria, unidade, quantidade inicial, estoque mínimo e custo). A quantidade inicial já entra como movimentação de entrada no histórico. Se o item já existir, use register_inventory_entry.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome do material (obrigatório)." },
        category: { type: "string", enum: [...INVENTORY_CATEGORIES], description: "Categoria (padrão: Equipamentos & Outros)." },
        unit: { type: "string", enum: [...INVENTORY_UNITS], description: "Unidade: un, cx, pct, ml, frasco, par ou rolo (padrão: un)." },
        quantity: { type: "number", description: "Quantidade inicial em estoque (padrão: 0)." },
        min_quantity: { type: "number", description: "Estoque mínimo para alerta de reposição (padrão: 0)." },
        unit_cost: { type: "number", description: "Custo unitário em R$ (padrão: 0)." },
        supplier: { type: "string", description: "Fornecedor (opcional)." },
        notes: { type: "string", description: "Observações (opcional)." },
        reason: { type: "string", description: "Motivo da entrada inicial (padrão: Saldo inicial)." },
      },
      required: ["name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "register_inventory_entry",
    description:
      "Registra entrada (compra/reposição) de um item que já existe no estoque, atualizando o saldo e o histórico de movimentações. Informe item_id (preferencial) ou item_name exato.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: { type: "string", description: "UUID do item retornado por get_inventory_items." },
        item_name: { type: "string", description: "Nome do material (alternativa ao item_id)." },
        quantity: { type: "number", description: "Quantidade que entrou, maior que zero (obrigatório)." },
        unit_cost: { type: "number", description: "Novo custo unitário em R$ (opcional)." },
        reason: { type: "string", description: "Motivo/origem da entrada, ex.: compra na Questa (opcional)." },
      },
      required: ["quantity"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "register_inventory_exit",
    description:
      "Dá baixa (saída/uso) em um item do estoque, atualizando o saldo e o histórico. Bloqueia saída maior que o saldo atual. Informe item_id (preferencial) ou item_name exato, quantidade e motivo.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: { type: "string", description: "UUID do item retornado por get_inventory_items." },
        item_name: { type: "string", description: "Nome do material (alternativa ao item_id)." },
        quantity: { type: "number", description: "Quantidade que saiu, maior que zero (obrigatório)." },
        reason: { type: "string", description: "Motivo da baixa, ex.: uso em sessão (opcional)." },
      },
      required: ["quantity"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "update_inventory_item",
    description:
      "Edita o cadastro de um item do estoque (nome, categoria, unidade, estoque mínimo, custo, fornecedor, observações). Não altera o saldo: para entrada use register_inventory_entry e para baixa register_inventory_exit.",
    inputSchema: {
      type: "object",
      properties: {
        item_id: { type: "string", description: "UUID do item retornado por get_inventory_items." },
        item_name: { type: "string", description: "Nome atual do material (alternativa ao item_id)." },
        name: { type: "string", description: "Novo nome." },
        category: { type: "string", enum: [...INVENTORY_CATEGORIES], description: "Nova categoria." },
        unit: { type: "string", enum: [...INVENTORY_UNITS], description: "Nova unidade." },
        min_quantity: { type: "number", description: "Novo estoque mínimo." },
        unit_cost: { type: "number", description: "Novo custo unitário em R$." },
        supplier: { type: "string", description: "Fornecedor." },
        notes: { type: "string", description: "Observações." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "upsert_client_journey",
    description:
      "CRM/playbook sem financeiro: cria ou atualiza cliente + jornada documentando orçamento/projeto (fase 1 dados, fase 2 ideia/local/tamanho/estilo, estimativa de sessões mín–máx, status incl. Pausado). Use no fluxo em que o Gabriel manda print/orçamento e o Muse pergunta e documenta.",
    inputSchema: {
      type: "object",
      properties: {
        client_name: { type: "string", description: "Nome do cliente (obrigatório)." },
        phone: { type: "string" }, instagram: { type: "string" },
        status: { type: "string", enum: ["Orçamento", "Onboarding", "Sessão Agendada", "Projeto em Andamento", "Pausado", "Pós-Tatuagem", "Concluído"] },
        project_summary: { type: "string" }, tattoo_idea: { type: "string" },
        tattoo_location: { type: "string" }, tattoo_size: { type: "string" }, tattoo_style: { type: "string" },
        project_type: { type: "string", enum: ["unica", "multipla"] },
        estimated_hours: { type: "number" }, sessions_min: { type: "number" }, sessions_max: { type: "number" },
        notes: { type: "string" },
      },
      required: ["client_name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "get_projects_to_continue",
    description:
      "Lista projetos ativos sem próxima sessão marcada (concluídas vs estimativa mín–máx, dias desde a última) para o Gabriel trabalhar a venda da continuação.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_inactive_clients",
    description:
      "Lista clientes inativos há pelo menos X dias desde a última sessão concluída, sem próxima sessão marcada (mais inativos primeiro), para reativar — ex.: chamar pra um café no estúdio. Alunos de mentoria e quem nunca concluiu sessão ficam fora. days padrão 100 (use 30/60/100).",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Dias mínimos desde a última sessão concluída (padrão 100)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_card_receivables",
    description:
      "Lista recebíveis de cartão de crédito (bruto, taxa, líquido, data prevista, status), com baixa automática dos vencidos. A baixa não cria entrada financeira nova — a receita já entrou na venda.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "get_courses_and_mentorship_summary",
    description:
      "Retorna resumo de cursos, turmas futuras, alunos, produção de conteúdo, mentorados ativos, tarefas pendentes e próximas reuniões (apenas primeiro nome).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_strategy_summary",
    description:
      "Retorna progresso das metas mensal e anual do QG Estratégico, projetos ativos e próximos bloqueios de agenda.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface McpHandleResult {
  status: number;
  body: unknown;
  action: string;
  sessionId?: string;
}

export interface McpExecutionContext {
  scopes: string[];
  loadDataset: () => Promise<StudioDataset>;
  loadCheckoutPreview: (date?: string) => Promise<ReturnType<typeof buildAppointmentCheckoutPreview>>;
  checkoutDb: CheckoutDatabaseAdapter;
  financasDb: FinancasDatabaseAdapter;
  estoqueDb: EstoqueDatabaseAdapter;
  crmDb: CrmDb;
}

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"];

function jsonRpcError(id: string | number | null | undefined, code: number, message: string) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  };
}

async function executeTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: McpExecutionContext
): Promise<unknown> {
  const dateArg = typeof args.date === "string" ? args.date : undefined;
  const daysArg = typeof args.days === "number" ? args.days : undefined;
  const monthArg = typeof args.month === "string" ? args.month : undefined;
  const yearArg = typeof args.year === "number" ? args.year : undefined;

  switch (toolName) {
    case "get_daily_briefing":
      return buildDailyBriefing(await ctx.loadDataset(), { date: dateArg });
    case "get_schedule_overview":
      return buildScheduleOverview(await ctx.loadDataset(), { date: dateArg, days: daysArg });
    case "get_appointment_checkout_preview":
      return ctx.loadCheckoutPreview(dateArg);
    case "create_appointment":
      return performCreateAppointment(
        ctx.checkoutDb,
        args as unknown as CreateAppointmentInput
      );
    case "update_appointment_status":
      return performUpdateAppointmentStatus(
        ctx.checkoutDb,
        args as unknown as UpdateStatusInput
      );
    case "update_appointment_value":
      return performUpdateAppointmentValue(
        ctx.checkoutDb,
        args as unknown as UpdateAppointmentValueInput
      );
    case "set_client_fixed_value":
      return performSetClientFixedValue(
        ctx.checkoutDb,
        args as unknown as SetClientFixedValueInput
      );
    case "get_clients_pricing":
      return performGetClientsPricing(ctx.checkoutDb);
    case "get_clients_credit":
      return performGetClientsCredit(ctx.checkoutDb);
    case "checkout_appointment":
      return performCheckoutAppointment(
        ctx.checkoutDb,
        args as unknown as CheckoutAppointmentInput
      );
    case "add_transaction":
      return performAddTransaction(
        ctx.financasDb,
        args as unknown as AddTransactionInput
      );
    case "register_revenue":
      return performRegisterRevenue(
        ctx.financasDb,
        args as unknown as RegisterRevenueInput
      );
    case "get_financial_summary":
      return buildFinancialSummary(await ctx.loadDataset(), {
        month: monthArg,
        year: yearArg,
        date: dateArg,
      });
    case "get_clients_summary":
      return buildClientsSummary(await ctx.loadDataset(), { date: dateArg });
    case "get_inventory_alerts":
      return buildInventoryAlerts(await ctx.loadDataset(), { date: dateArg });
    case "get_inventory_items":
      return performListInventoryItems(ctx.estoqueDb, args as unknown as ListInventoryInput);
    case "create_inventory_item":
      return performCreateInventoryItem(ctx.estoqueDb, args as unknown as CreateInventoryItemInput);
    case "register_inventory_entry":
      return performRegisterInventoryEntry(ctx.estoqueDb, args as unknown as InventoryMovementInput);
    case "register_inventory_exit":
      return performRegisterInventoryExit(ctx.estoqueDb, args as unknown as InventoryMovementInput);
    case "update_inventory_item":
      return performUpdateInventoryItem(ctx.estoqueDb, args as unknown as UpdateInventoryItemInput);
    case "upsert_client_journey":
      return performUpsertClientJourney(ctx.crmDb, args as unknown as UpsertJourneyInput);
    case "get_projects_to_continue":
      return performGetProjectsToContinue(ctx.crmDb);
    case "get_card_receivables":
      return performGetCardReceivables(ctx.checkoutDb);
    case "get_inactive_clients":
      return performGetInactiveClients(ctx.crmDb, args as { days?: number });
    case "get_courses_and_mentorship_summary":
      return buildCoursesAndMentorshipSummary(await ctx.loadDataset(), { date: dateArg });
    case "get_strategy_summary":
      return buildStrategySummary(await ctx.loadDataset(), { date: dateArg });
    default:
      return null;
  }
}

export async function handleMcpJsonRpc(
  payload: unknown,
  ctxOrLoader: McpExecutionContext | (() => Promise<StudioDataset>)
): Promise<McpHandleResult> {
  const ctx: McpExecutionContext =
    typeof ctxOrLoader === "function"
      ? {
          scopes: ["read:reports"],
          loadDataset: ctxOrLoader,
          loadCheckoutPreview: async (date?: string) => {
            const ds = await ctxOrLoader();
            return buildAppointmentCheckoutPreview({
              date,
              clients: ds.clients,
              appointments: ds.appointments,
              inventoryItems: ds.inventoryItems,
              now: ds.generatedAt,
            });
          },
          checkoutDb: {
            getAppointmentById: async () => null,
            getClientById: async () => null,
            findClientsByName: async () => [],
            getAppointmentsByDate: async () => [],
            getAgendaBlocksByDate: async () => [],
            getInventoryItems: async () => [],
            hasFinalSessionFinancialForAppointment: async () => false,
            updateAppointment: async () => {},
            insertAppointment: async () => null,
            updateMentorshipMeetingByAppointment: async () => {},
            insertFinancialTransaction: async () => null,
            updateClientBarter: async () => {},
            updateClientFixedValue: async () => {},
            listClientsWithFixedValue: async () => [],
            listAvailableClientCredits: async () => [],
            updateInventoryQuantity: async () => {},
            insertInventoryMovement: async () => {},
          },
          estoqueDb: {
            listInventoryItems: async () => [],
            createInventoryItem: async () => ({}),
            registerInventoryMovement: async () => ({}),
            updateInventoryItem: async () => ({}),
          },
          crmDb: { from: () => { throw new Error("CRM indisponível neste contexto."); } },
          financasDb: {
            getFinanceWallets: async () => [],
            getFinanceCategories: async () => [],
            getFinanceDistributions: async () => [],
            getFinanceBoxes: async () => [],
            insertFinanceTransaction: async () => null,
            insertBilling: async () => null,
            insertBoxTransaction: async () => null,
          },
        }
      : ctxOrLoader;

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      status: 400,
      action: "mcp:invalid_request",
      body: jsonRpcError(null, -32600, "Invalid JSON-RPC request object"),
    };
  }

  const req = payload as JsonRpcRequest;
  const method = req.method;
  const hasId = req.id !== undefined && req.id !== null;

  if (req.jsonrpc !== "2.0" || typeof method !== "string") {
    return {
      status: 400,
      action: "mcp:invalid_request",
      body: jsonRpcError(req.id, -32600, "Invalid JSON-RPC 2.0 envelope"),
    };
  }

  if (method === "notifications/initialized" || (!hasId && method.startsWith("notifications/"))) {
    return {
      status: 202,
      action: `mcp:${method}`,
      body: null,
    };
  }

  if (method === "initialize") {
    const requestedVersion =
      typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "";
    const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
      ? requestedVersion
      : SUPPORTED_PROTOCOL_VERSIONS[0];

    return {
      status: 200,
      action: "mcp:initialize",
      sessionId: crypto.randomUUID(),
      body: {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          protocolVersion: negotiatedVersion,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: "noxus-luizart-reports",
            version: "1.6.0",
          },
          instructions:
            "Conector do estúdio Noxus Luizart. Use get_daily_briefing para relatórios e get_appointment_checkout_preview antes de update_appointment_status ou checkout_appointment. Apresente apenas o primeiro nome dos clientes conforme retornado pela API.",
        },
      },
    };
  }

  if (method === "ping") {
    return {
      status: 200,
      action: "mcp:ping",
      body: { jsonrpc: "2.0", id: req.id, result: {} },
    };
  }

  if (method === "tools/list") {
    return {
      status: 200,
      action: "mcp:tools/list",
      body: {
        jsonrpc: "2.0",
        id: req.id,
        result: { tools: MCP_TOOLS },
      },
    };
  }

  if (method === "resources/list") {
    return {
      status: 200,
      action: "mcp:resources/list",
      body: { jsonrpc: "2.0", id: req.id, result: { resources: [] } },
    };
  }

  if (method === "prompts/list") {
    return {
      status: 200,
      action: "mcp:prompts/list",
      body: { jsonrpc: "2.0", id: req.id, result: { prompts: [] } },
    };
  }

  if (method === "tools/call") {
    const toolName = typeof req.params?.name === "string" ? req.params.name : "";
    const toolArgs =
      req.params?.arguments && typeof req.params.arguments === "object"
        ? (req.params.arguments as Record<string, unknown>)
        : {};

    const knownTool = MCP_TOOLS.find((t) => t.name === toolName);
    if (!knownTool) {
      return {
        status: 200,
        action: `mcp:tools/call:unknown:${toolName}`,
        body: jsonRpcError(req.id, -32602, `Unknown tool: ${toolName}`),
      };
    }

    const requiredScope = requiredScopeForTool(toolName);
    if (requiredScope && !hasRequiredScope(toolName, ctx.scopes)) {
      return {
        status: 200,
        action: `mcp:tools/call:forbidden:${toolName}`,
        body: jsonRpcError(
          req.id,
          -32003,
          `Permissão insuficiente: esta chave não possui o escopo ${requiredScope}.`
        ),
      };
    }

    try {
      const toolPayload = await executeTool(toolName, toolArgs, ctx);
      return {
        status: 200,
        action: `mcp:tools/call:${toolName}`,
        body: {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(toolPayload, null, 2),
              },
            ],
            structuredContent: toolPayload,
            isError: false,
          },
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao executar ferramenta";
      return {
        status: 200,
        action: `mcp:tools/call:error:${toolName}`,
        body: {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({ ok: false, error: msg }),
              },
            ],
            structuredContent: { ok: false, error: msg },
            isError: true,
          },
        },
      };
    }
  }

  return {
    status: 200,
    action: `mcp:unknown_method:${method}`,
    body: jsonRpcError(req.id, -32601, `Method not found: ${method}`),
  };
}
