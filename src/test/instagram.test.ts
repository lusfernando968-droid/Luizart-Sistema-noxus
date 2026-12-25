import { describe, expect, it } from "vitest";
import {
  buildMetrics,
  buildTrends,
  followerGrowthPct,
  mergeDailySeries,
  monthLabel,
  adsTrendPct,
  fillMonthlySeries,
  parseAdAccounts,
  parseAdsCampaign,
  parseAdsEntity,
  parseAdsInsights,
  parseAdsInsightsById,
  parseAdsSeries,
  sortAdAccounts,
  parseTimeSeriesInsights,
  percentChange,
  reconstructFollowers,
  shiftDateKey,
  isPlausibleInstagramToken,
  labelViewsByFormat,
  mergeDiscoveredIgAccounts,
  parseBreakdown,
  parseDebugTokenIgIds,
  parseDiscoveredIgAccounts,
  parseFollowsAndUnfollows,
  parseMediaItem,
  parseProfile,
  parseSystemUserId,
  parseSystemUserIgAccounts,
  parseTotalValueInsights,
  performDisconnect,
  periodRange,
  pickIgAccount,
  sortTopMedia,
} from "../../supabase/functions/instagram-insights/instagram.ts";

// Fixtures sintéticas no formato da Instagram API com login unificado
// (graph.facebook.com).
// NÃO são dados reais da @luizzz.art.
const profileFixture = {
  id: "17841400000000000",
  username: "conta.exemplo",
  name: "Conta Exemplo",
  profile_picture_url: "https://example.com/pic.jpg",
  followers_count: 1234,
  follows_count: 321,
  media_count: 42,
};

const totalsFixture = {
  data: [
    { name: "views", period: "day", total_value: { value: 10000 } },
    { name: "reach", period: "day", total_value: { value: 4000 } },
    { name: "total_interactions", period: "day", total_value: { value: 500 } },
    { name: "profile_links_taps", period: "day", total_value: { value: 25 } },
  ],
};

const followsFixture = {
  data: [
    {
      name: "follows_and_unfollows",
      total_value: {
        value: 130,
        breakdowns: [
          {
            dimension_keys: ["follow_type"],
            results: [
              { dimension_values: ["FOLLOWER"], value: 80 },
              { dimension_values: ["NON_FOLLOWER"], value: 50 },
            ],
          },
        ],
      },
    },
  ],
};

const viewsByFormatFixture = {
  data: [
    {
      name: "views",
      total_value: {
        value: 10000,
        breakdowns: [
          {
            dimension_keys: ["media_product_type"],
            results: [
              { dimension_values: ["STORY"], value: 7000 },
              { dimension_values: ["FEED"], value: 2500 },
              { dimension_values: ["REELS"], value: 500 },
            ],
          },
        ],
      },
    },
  ],
};

describe("instagram profile parsing", () => {
  it("parses a valid profile", () => {
    const profile = parseProfile(profileFixture);
    expect(profile?.username).toBe("conta.exemplo");
    expect(profile?.followersCount).toBe(1234);
    expect(profile?.mediaCount).toBe(42);
  });

  it("rejects payloads without id or username", () => {
    expect(parseProfile(null)).toBeNull();
    expect(parseProfile({ username: "x" })).toBeNull();
    expect(parseProfile({ id: "1" })).toBeNull();
  });

  it("keeps missing counts as null instead of zero", () => {
    const profile = parseProfile({ id: "1", username: "x" });
    expect(profile?.followersCount).toBeNull();
  });
});

describe("instagram insights parsing", () => {
  it("reads total_value metrics by name", () => {
    const totals = parseTotalValueInsights(totalsFixture);
    expect(totals.views).toBe(10000);
    expect(totals.profile_links_taps).toBe(25);
    expect(totals.likes).toBeUndefined();
  });

  it("builds metrics and marks missing ones unavailable", () => {
    const { metrics, unavailable } = buildMetrics(
      parseTotalValueInsights(totalsFixture),
      followsFixture
    );
    expect(metrics.views).toBe(10000);
    expect(metrics.follows).toBe(80);
    expect(metrics.unfollows).toBe(50);
    expect(metrics.netFollowers).toBe(30);
    expect(metrics.likes).toBeNull();
    expect(unavailable).toContain("likes");
    expect(unavailable).not.toContain("views");
  });

  it("parses follows/unfollows breakdown and net", () => {
    expect(parseFollowsAndUnfollows(followsFixture)).toEqual({
      follows: 80,
      unfollows: 50,
      netFollowers: 30,
    });
    expect(parseFollowsAndUnfollows(null)).toEqual({
      follows: null,
      unfollows: null,
      netFollowers: null,
    });
  });

  it("parses and labels views by format, sorted desc", () => {
    const rows = labelViewsByFormat(parseBreakdown(viewsByFormatFixture, "views"));
    expect(rows).toEqual([
      { label: "Stories", value: 7000 },
      { label: "Posts", value: 2500 },
      { label: "Reels", value: 500 },
    ]);
  });

  it("parses media with insights overriding like/comment counts", () => {
    const item = parseMediaItem(
      {
        id: "media-1",
        caption: "legenda de teste",
        media_type: "IMAGE",
        media_product_type: "FEED",
        permalink: "https://www.instagram.com/p/exemplo/",
        timestamp: "2026-12-01T12:00:00+0000",
        like_count: 10,
        comments_count: 2,
      },
      { views: 999, likes: 12, saved: 3 }
    );
    expect(item?.views).toBe(999);
    expect(item?.likes).toBe(12);
    expect(item?.comments).toBe(2);
    expect(item?.saves).toBe(3);
    expect(item?.shares).toBeNull();
  });

  it("sorts top media by views then likes, nulls last", () => {
    const sorted = sortTopMedia([
      parseMediaItem({ id: "a", like_count: 100 }, {})!,
      parseMediaItem({ id: "b" }, { views: 50, likes: 1 })!,
      parseMediaItem({ id: "c" }, { views: 50, likes: 9 })!,
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["c", "b", "a"]);
  });
});

describe("descoberta da conta IG ligada ao SUAT", () => {
  const accountsFixture = {
    data: [
      { id: "page-1", name: "Página Exemplo", instagram_business_account: { id: "ig-1", username: "outra.conta" } },
      { id: "page-2", name: "Sem IG" },
    ],
  };
  const businessesFixture = {
    data: [
      {
        id: "biz-1",
        name: "Portfólio Exemplo",
        owned_instagram_accounts: { data: [{ id: "ig-2", username: "luizzz.art" }, { id: "ig-1", username: "outra.conta" }] },
        client_instagram_accounts: { data: [] },
      },
    ],
  };

  it("coleta de páginas e business, deduplicando", () => {
    const accounts = parseDiscoveredIgAccounts(accountsFixture, businessesFixture);
    expect(accounts.map((a) => a.igUserId).sort()).toEqual(["ig-1", "ig-2"]);
    expect(accounts.find((a) => a.igUserId === "ig-1")?.pageId).toBe("page-1");
  });

  it("prefere a @luizzz.art e aceita vazio", () => {
    const accounts = parseDiscoveredIgAccounts(accountsFixture, businessesFixture);
    expect(pickIgAccount(accounts)?.igUserId).toBe("ig-2");
    expect(pickIgAccount([])).toBeNull();
    expect(parseDiscoveredIgAccounts(null, null)).toEqual([]);
  });

  it("extrai IDs IG dos granular_scopes do debug_token", () => {
    const debugFixture = {
      data: {
        is_valid: true,
        granular_scopes: [
          { scope: "instagram_basic", target_ids: ["ig-2", "ig-9"] },
          { scope: "instagram_manage_comments", target_ids: ["ig-2"] },
          { scope: "ads_read", target_ids: ["act_123"] },
          { scope: "instagram_content_publish" },
        ],
      },
    };
    expect(parseDebugTokenIgIds(debugFixture).sort()).toEqual(["ig-2", "ig-9"]);
    expect(parseDebugTokenIgIds(null)).toEqual([]);
    expect(parseDebugTokenIgIds({ data: {} })).toEqual([]);
  });

  it("extrai o ID do usuário do sistema de /me", () => {
    expect(parseSystemUserId({ id: "61598150484894", name: "Noxus Luizart" })).toBe(
      "61598150484894"
    );
    expect(parseSystemUserId({ id: 123 })).toBe("123");
    expect(parseSystemUserId(null)).toBeNull();
    expect(parseSystemUserId({})).toBeNull();
  });

  it("extrai contas IG das edges do usuário do sistema", () => {
    const assignedFixture = {
      data: [
        {
          id: "17841400000000000",
          username: "luizzz.art",
          name: "Luiz Art",
          profile_picture_url: "https://example.com/pic.jpg",
          followers_count: 5669,
          media_count: 181,
        },
        { id: "17841400000000000", username: "luizzz.art" },
        { username: "sem.id" },
      ],
    };
    const found = parseSystemUserIgAccounts(assignedFixture);
    expect(found).toEqual([
      {
        igUserId: "17841400000000000",
        username: "luizzz.art",
        pageId: null,
        pageName: null,
      },
    ]);
    expect(parseSystemUserIgAccounts({ data: [] })).toEqual([]);
    expect(parseSystemUserIgAccounts(null)).toEqual([]);
    expect(parseSystemUserIgAccounts({})).toEqual([]);
  });

  it("mescla descobertas de vários caminhos sem duplicar", () => {
    const merged = mergeDiscoveredIgAccounts([
      [{ igUserId: "ig-2", username: null, pageId: null, pageName: null }],
      [
        { igUserId: "ig-2", username: "luizzz.art", pageId: null, pageName: null },
        { igUserId: "ig-1", username: "outra.conta", pageId: "page-1", pageName: null },
      ],
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((a) => a.igUserId === "ig-2")?.username).toBe("luizzz.art");
  });

  it("validates plausible tokens", () => {
    expect(isPlausibleInstagramToken("EAA" + "x".repeat(60))).toBe(true);
    expect(isPlausibleInstagramToken("curto")).toBe(false);
    expect(isPlausibleInstagramToken("tem espaco " + "x".repeat(60))).toBe(false);
    expect(isPlausibleInstagramToken(null)).toBe(false);
  });
});

describe("instagram period helpers", () => {
  it("builds a 30-day range ending today (America/Sao_Paulo)", () => {
    const range = periodRange(new Date("2026-12-15T15:00:00Z"), 30);
    expect(range.until).toBe("2026-12-15");
    expect(range.since).toBe("2026-11-16");
  });
});

describe("performDisconnect", () => {
  const existing = { id: "conn-1", username: "conta.exemplo" };
  const fakeDb = (errors: Record<string, string | null>, calls: string[]) => ({
    from(table: string) {
      return {
        delete() {
          return {
            eq(column: string, value: unknown) {
              calls.push(`${table}:${column}=${String(value)}`);
              const message = errors[table];
              return Promise.resolve({
                error: message ? { message } : null,
              });
            },
          };
        },
      };
    },
  });

  it("apaga conexão e snapshots e confirma que sumiu", async () => {
    const calls: string[] = [];
    await performDisconnect(fakeDb({}, calls), existing, async () => null);
    expect(calls).toEqual([
      "instagram_connection:id=conn-1",
      "instagram_snapshots:username=conta.exemplo",
    ]);
  });

  it("lança erro visível quando o delete da conexão falha", async () => {
    const calls: string[] = [];
    await expect(
      performDisconnect(
        fakeDb({ instagram_connection: "permission denied" }, calls),
        existing,
        async () => existing
      )
    ).rejects.toThrow(/Não consegui apagar a conexão/);
    expect(calls).toHaveLength(1);
  });

  it("lança erro se a conexão continuar no banco após o delete", async () => {
    await expect(
      performDisconnect(fakeDb({}, []), existing, async () => existing)
    ).rejects.toThrow(/continua no banco/);
  });

  it("sem conexão existente é no-op", async () => {
    const calls: string[] = [];
    await performDisconnect(fakeDb({}, calls), null, async () => null);
    expect(calls).toEqual([]);
  });
});

describe("crescimento / tendência", () => {
  it("parseia time_series datando pelo dia medido (end_time - 1d)", () => {
    const raw = {
      data: [
        {
          name: "reach",
          values: [
            { value: 733, end_time: "2026-11-25T08:00:00+0000" },
            { value: 125, end_time: "2026-11-26T08:00:00+0000" },
          ],
        },
      ],
    };
    expect(parseTimeSeriesInsights(raw).reach).toEqual([
      { date: "2026-11-24", value: 733 },
      { date: "2026-11-25", value: 125 },
    ]);
  });

  it("mescla séries parciais por dia sem apagar nulls", () => {
    const merged = mergeDailySeries([
      [{ date: "2026-12-01", reach: 100 }],
      [{ date: "2026-12-01", views: 500, reach: null }],
      [{ date: "2026-12-02", views: 600 }],
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ date: "2026-12-01", reach: 100, views: 500 });
    expect(merged[1].reach).toBeNull();
  });

  it("reconstrói seguidores a partir do total atual e dos deltas", () => {
    const points = mergeDailySeries([
      [
        { date: "2026-12-01", followerDelta: 10 },
        { date: "2026-12-02", followerDelta: -3 },
        { date: "2026-12-03", followerDelta: 5 },
      ],
    ]);
    const rebuilt = reconstructFollowers(points, 1000);
    expect(rebuilt.map((p) => p.followers)).toEqual([998, 995, 1000]);
  });

  it("percentChange e taxa de seguidores sem inventar base", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(null, 100)).toBeNull();
    expect(followerGrowthPct(1100, 100)).toBeCloseTo(10);
    expect(followerGrowthPct(1000, null)).toBeNull();
  });

  it("buildTrends compara 30d vs 30d anteriores", () => {
    const { metrics } = buildMetrics(
      { views: 12000, reach: 4000, total_interactions: 600 },
      followsFixture
    );
    const trends = buildTrends(
      metrics,
      { views: 10000, reach: 5000, total_interactions: 600 },
      10
    );
    expect(trends.find((t) => t.key === "views")?.changePct).toBe(20);
    expect(trends.find((t) => t.key === "reach")?.changePct).toBe(-20);
    expect(trends.find((t) => t.key === "interactions")?.changePct).toBe(0);
    expect(trends.find((t) => t.key === "followers")?.current).toBe(30);
  });

  it("monthLabel e shiftDateKey", () => {
    expect(monthLabel("2026-12-24")).toBe("dez/26");
    expect(shiftDateKey("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftDateKey("2026-12-24", 30)).toBe("2027-01-23");
  });
});

describe("meta ads parsing", () => {
  it("parseia contas de anúncio (amount_spent em centavos)", () => {
    const accounts = parseAdAccounts({
      data: [
        {
          id: "act_123",
          name: "Conta Exemplo",
          account_status: 1,
          currency: "BRL",
          amount_spent: "12345",
        },
      ],
    });
    expect(accounts).toEqual([
      {
        id: "act_123",
        name: "Conta Exemplo",
        accountStatus: 1,
        currency: "BRL",
        amountSpent: 123.45,
      },
    ]);
    expect(parseAdAccounts({ data: [] })).toEqual([]);
    expect(parseAdAccounts(null)).toEqual([]);
  });

  it("parseia insights e campanha, null sem dado", () => {
    const insights = {
      data: [
        { spend: "250.50", impressions: "10000", reach: "8000", clicks: "120", ctr: "1.2", cpc: "2.09" },
      ],
    };
    expect(parseAdsInsights(insights)).toMatchObject({
      spend: 250.5,
      impressions: 10000,
      clicks: 120,
    });
    // data:[] = conta sem veiculação: zero real, não Indisponível
    expect(parseAdsInsights({ data: [] })).toEqual({
      spend: 0, impressions: 0, reach: 0, clicks: 0, ctr: 0, cpc: 0,
    });
    expect(parseAdsInsights(null).spend).toBeNull();
    const campaign = parseAdsCampaign(
      { id: "c1", name: "Campanha", effective_status: "ACTIVE", objective: "OUTCOME_TRAFFIC" },
      insights
    );
    expect(campaign).toMatchObject({ name: "Campanha", status: "ACTIVE", spend: 250.5 });
    expect(parseAdsCampaign({ name: "sem id" })).toBeNull();
  });
});

describe("meta ads drill-down e analíticos", () => {
  it("ordena contas com gasto primeiro (antiga antes da nova zerada)", () => {
    const accounts = sortAdAccounts(
      parseAdAccounts({
        data: [
          { id: "act_nova", name: "Luiz Art Ads", amount_spent: "0" },
          { id: "act_antiga", name: "Luiz Art Ads — antiga", amount_spent: "250000" },
        ],
      })
    );
    expect(accounts.map((a) => a.id)).toEqual(["act_antiga", "act_nova"]);
  });

  it("parseia entidade com orçamento em centavos e métricas por id", () => {
    const byId = parseAdsInsightsById(
      {
        data: [
          {
            campaign_id: "c1",
            spend: "83.49",
            impressions: "10816",
            reach: "9457",
            clicks: "487",
            ctr: "4.5",
            cpc: "0.17",
          },
        ],
      },
      "campaign_id"
    );
    const entity = parseAdsEntity(
      {
        id: "c1",
        name: "Saga do Coringa",
        effective_status: "PAUSED",
        objective: "OUTCOME_TRAFFIC",
        daily_budget: "2000",
        start_time: "2026-07-18T11:42:27-0300",
      },
      byId.get("c1")
    );
    expect(entity).toMatchObject({
      name: "Saga do Coringa",
      status: "PAUSED",
      dailyBudget: 20,
      spend: 83.49,
      impressions: 10816,
      ctr: 4.5,
    });
    expect(parseAdsEntity({ name: "sem id" })).toBeNull();
    expect(parseAdsInsightsById(null, "ad_id").size).toBe(0);
  });

  it("parseia série mensal e preenche meses sem veiculação", () => {
    const series = fillMonthlySeries(
      parseAdsSeries(
        {
          data: [
            { date_start: "2026-03-01", spend: "10", impressions: "100", reach: "90", clicks: "5" },
            { date_start: "2026-01-01", spend: "30", impressions: "300", reach: "250", clicks: "9" },
          ],
        },
        "month"
      )
    );
    expect(series.map((p) => p.label)).toEqual(["jan/26", "fev/26", "mar/26"]);
    expect(series[1].spend).toBe(0);
    expect(series[0].spend).toBe(30);
  });

  it("tendência vs período anterior, null sem base de comparação", () => {
    expect(adsTrendPct(150, 100)).toBe(50);
    expect(adsTrendPct(50, 100)).toBe(-50);
    expect(adsTrendPct(10, 0)).toBeNull();
    expect(adsTrendPct(null, 100)).toBeNull();
    expect(adsTrendPct(10, null)).toBeNull();
  });
});
