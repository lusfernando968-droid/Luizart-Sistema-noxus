import { describe, expect, it } from "vitest";
import {
  buildGoogleAdsAuthUrl,
  campaignsQuery,
  flattenSearchStream,
  googleAdsErrorHint,
  googleAdsErrorSummary,
  googleAdsPeriodOf,
  normalizeCustomerId,
  parseAccount,
  parseDailySeries,
  parseMonthlySeries,
  parseEntities,
  periodWindows,
  sumMetrics,
  validateCustomerId,
} from "../../supabase/functions/google-ads/googleAds.ts";

// Fixtures sintéticas no formato REST da Google Ads API v26
// (searchStream = array de lotes). NÃO são dados reais da conta.
const campaignsFixture = [
  {
    results: [
      {
        campaign: {
          id: "111",
          name: "Mentoria YouTube",
          status: "ENABLED",
          advertisingChannelType: "VIDEO",
        },
        metrics: {
          impressions: "1000",
          clicks: "50",
          costMicros: "123450000",
          conversions: 2.5,
          ctr: 0.05,
          averageCpc: "2469000",
        },
      },
      {
        campaign: {
          id: "222",
          name: "Tatuagem Botucatu",
          status: "PAUSED",
          advertisingChannelType: "SEARCH",
        },
        metrics: {
          impressions: "200",
          clicks: "10",
          costMicros: "30000000",
          conversions: 1,
          ctr: 0.05,
          averageCpc: "3000000",
        },
      },
    ],
  },
];

describe("googleAds helpers", () => {
  it("normaliza e valida customer ID", () => {
    expect(normalizeCustomerId("123-456-7890")).toBe("1234567890");
    expect(validateCustomerId("1234567890")).toBeNull();
    expect(validateCustomerId("123")).toContain("10 números");
  });

  it("monta URL OAuth com redirect e escopo adwords", () => {
    const url = new URL(buildGoogleAdsAuthUrl("abc.apps.googleusercontent.com", "s1"));
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://luizart-sistema-noxus.vercel.app/marketing/google-ads"
    );
    expect(url.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/adwords"
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
  });

  it("período padrão é 30d", () => {
    expect(googleAdsPeriodOf("7d")).toBe("7d");
    expect(googleAdsPeriodOf("qualquer")).toBe("30d");
  });

  it("janelas de período e anterior têm mesmo tamanho", () => {
    const windows = periodWindows("7d", new Date("2026-12-25T15:00:00Z"));
    expect(windows.end).toBe("2026-12-25");
    expect(windows.start).toBe("2026-12-19");
    expect(windows.prevEnd).toBe("2026-12-18");
    expect(windows.prevStart).toBe("2026-12-12");
  });

  it("query de campanhas filtra período e removidas", () => {
    const query = campaignsQuery("2026-12-01", "2026-12-25");
    expect(query).toContain("FROM campaign");
    expect(query).toContain("BETWEEN '2026-12-01' AND '2026-12-25'");
    expect(query).toContain("campaign.status != 'REMOVED'");
  });

  it("achata lotes do searchStream e parseia campanhas/métricas", () => {
    expect(flattenSearchStream(campaignsFixture)).toHaveLength(2);
    const campaigns = parseEntities(campaignsFixture, "campaign");
    expect(campaigns[0].name).toBe("Mentoria YouTube");
    expect(campaigns[0].cost).toBeCloseTo(123.45);
    expect(campaigns[0].averageCpc).toBeCloseTo(2.469);
    const totals = sumMetrics(campaigns);
    expect(totals.impressions).toBe(1200);
    expect(totals.clicks).toBe(60);
    expect(totals.cost).toBeCloseTo(153.45);
    expect(totals.ctr).toBeCloseTo(0.05);
  });

  it("parseia conta e série diária com zeros preenchidos", () => {
    const account = parseAccount([
      {
        results: [
          {
            customer: {
              id: "1234567890",
              descriptiveName: "Luiz Art",
              currencyCode: "BRL",
              timeZone: "America/Sao_Paulo",
            },
          },
        ],
      },
    ]);
    expect(account?.name).toBe("Luiz Art");
    const series = parseDailySeries(
      [
        {
          results: [
            {
              segments: { date: "2026-12-24" },
              metrics: { impressions: "10", clicks: "1", costMicros: "5000000" },
            },
            {
              segments: { date: "2026-12-24" },
              metrics: { impressions: "5", clicks: "1", costMicros: "1000000" },
            },
          ],
        },
      ],
      "2026-12-23",
      "2026-12-25"
    );
    expect(series).toHaveLength(3);
    expect(series[0].cost).toBe(0);
    expect(series[1].impressions).toBe(15);
    expect(series[1].cost).toBeCloseTo(6);
  });

  it("extrai erro interno do Google Ads e dá dica de acesso", () => {
    const summary = googleAdsErrorSummary(
      {
        error: {
          code: 403,
          message: "The caller does not have permission",
          status: "PERMISSION_DENIED",
          details: [
            {
              errors: [
                { message: "The developer token is not approved for production." },
              ],
            },
          ],
        },
      },
      403
    );
    expect(summary).toContain("developer token is not approved");
    expect(googleAdsErrorHint(summary)).toContain("Explorer");
    expect(
      googleAdsErrorSummary(
        { error: "redirect_uri_mismatch", error_description: "Bad redirect" },
        400
      )
    ).toContain("redirect_uri_mismatch");
  });
});

describe("período total do Google Ads", () => {
  it("janela total desde 2000, sem anterior; série mensal soma por mês", () => {
    expect(googleAdsPeriodOf("total")).toBe("total");
    const windows = periodWindows("total", new Date("2026-12-25T15:00:00Z"));
    expect(windows.start).toBe("2000-01-01");
    expect(windows.end).toBe("2026-12-25");
    const raw = [
      {
        results: [
          { segments: { date: "2025-06-10" }, metrics: { impressions: "100", clicks: "5", costMicros: "10000000" } },
          { segments: { date: "2025-06-20" }, metrics: { impressions: "50", clicks: "5", costMicros: "5000000" } },
          { segments: { date: "2026-01-03" }, metrics: { impressions: "10", clicks: "1", costMicros: "1000000" } },
        ],
      },
    ];
    const monthly = parseMonthlySeries(raw);
    expect(monthly.map((m) => m.date)).toEqual(["2025-06-01", "2026-01-01"]);
    expect(monthly[0].cost).toBe(15);
    expect(monthly[0].impressions).toBe(150);
  });
});
