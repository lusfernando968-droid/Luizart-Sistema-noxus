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

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"];

function jsonRpcError(id: string | number | null | undefined, code: number, message: string) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  };
}

function executeTool(
  toolName: string,
  args: Record<string, unknown>,
  dataset: StudioDataset
): unknown {
  const dateArg = typeof args.date === "string" ? args.date : undefined;
  const daysArg = typeof args.days === "number" ? args.days : undefined;
  const monthArg = typeof args.month === "string" ? args.month : undefined;
  const yearArg = typeof args.year === "number" ? args.year : undefined;

  switch (toolName) {
    case "get_daily_briefing":
      return buildDailyBriefing(dataset, { date: dateArg });
    case "get_schedule_overview":
      return buildScheduleOverview(dataset, { date: dateArg, days: daysArg });
    case "get_financial_summary":
      return buildFinancialSummary(dataset, { month: monthArg, year: yearArg, date: dateArg });
    case "get_clients_summary":
      return buildClientsSummary(dataset, { date: dateArg });
    case "get_inventory_alerts":
      return buildInventoryAlerts(dataset, { date: dateArg });
    case "get_courses_and_mentorship_summary":
      return buildCoursesAndMentorshipSummary(dataset, { date: dateArg });
    case "get_strategy_summary":
      return buildStrategySummary(dataset, { date: dateArg });
    default:
      return null;
  }
}

export async function handleMcpJsonRpc(
  payload: unknown,
  loadDataset: () => Promise<StudioDataset>
): Promise<McpHandleResult> {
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
            version: "1.0.0",
          },
          instructions:
            "Conector somente leitura do estúdio Noxus Luizart. Use get_daily_briefing para o resumo completo diário ou as ferramentas específicas por módulo. Apresente apenas o primeiro nome dos clientes conforme retornado pela API.",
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
        body: jsonRpcError(req.id, -32602, `Unknown read-only tool: ${toolName}`),
      };
    }

    const dataset = await loadDataset();
    const reportPayload = executeTool(toolName, toolArgs, dataset);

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
              text: JSON.stringify(reportPayload, null, 2),
            },
          ],
          structuredContent: reportPayload,
          isError: false,
        },
      },
    };
  }

  return {
    status: 200,
    action: `mcp:unknown_method:${method}`,
    body: jsonRpcError(req.id, -32601, `Method not found: ${method}`),
  };
}
