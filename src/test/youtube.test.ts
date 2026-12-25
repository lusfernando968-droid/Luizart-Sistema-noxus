import { describe, expect, it } from "vitest";
import {
  buildAuthUrl,
  googleErrorSummary,
  normalizeCredential,
  validateCredentialShapes,
  parseAnalyticsSeries,
  parseChannel,
  parseCount,
  parseUploadVideoIds,
  parseVideos,
  seriesTotals,
  shiftDateKey,
  youtubePeriodOf,
} from "../../supabase/functions/youtube-insights/youtube.ts";

// Fixtures sintéticas no formato das APIs do YouTube (Data v3/Analytics).
// NÃO são dados reais do canal @Luizzzart.
const channelFixture = {
  items: [
    {
      id: "UCexemplo123",
      snippet: {
        title: "Luiz Art Tattoo",
        customUrl: "@Luizzzart",
        thumbnails: { medium: { url: "https://example.com/canal.jpg" } },
      },
      statistics: {
        subscriberCount: "1234",
        viewCount: "567890",
        videoCount: "42",
        hiddenSubscriberCount: false,
      },
      contentDetails: { relatedPlaylists: { uploads: "UUexemplo123" } },
    },
  ],
};

describe("buildAuthUrl", () => {
  it("monta o consentimento offline com redirect e escopos de leitura", () => {
    const url = new URL(buildAuthUrl("123.apps.googleusercontent.com", "estado-1"));
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth"
    );
    expect(url.searchParams.get("client_id")).toBe(
      "123.apps.googleusercontent.com"
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://luizart-sistema-noxus.vercel.app/marketing/youtube"
    );
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("estado-1");
    expect(url.searchParams.get("scope")).toContain("youtube.readonly");
    expect(url.searchParams.get("scope")).toContain("yt-analytics.readonly");
  });
});

describe("parseChannel", () => {
  it("extrai canal, inscritos, views, vídeos e playlist de uploads", () => {
    expect(parseChannel(channelFixture)).toEqual({
      channelId: "UCexemplo123",
      title: "Luiz Art Tattoo",
      handle: "@Luizzzart",
      thumbnailUrl: "https://example.com/canal.jpg",
      subscribers: 1234,
      totalViews: 567890,
      videoCount: 42,
      uploadsPlaylistId: "UUexemplo123",
    });
  });

  it("conta sem canal volta null e inscritos ocultos voltam null", () => {
    expect(parseChannel({ items: [] })).toBeNull();
    expect(parseChannel(null)).toBeNull();
    const hidden = structuredClone(channelFixture);
    hidden.items[0].statistics.hiddenSubscriberCount = true;
    expect(parseChannel(hidden)?.subscribers).toBeNull();
  });
});

describe("parseUploadVideoIds + parseVideos", () => {
  it("mantém a ordem dos uploads e junta estatísticas", () => {
    const ids = parseUploadVideoIds({
      items: [
        { contentDetails: { videoId: "v2" } },
        { contentDetails: { videoId: "v1" } },
        { contentDetails: { videoId: "v2" } },
        { contentDetails: {} },
      ],
    });
    expect(ids).toEqual(["v2", "v1"]);
    const videos = parseVideos(
      {
        items: [
          {
            id: "v1",
            snippet: { title: "Antigo", publishedAt: "2026-12-01T12:00:00Z" },
            statistics: { viewCount: "100", likeCount: "9", commentCount: "2" },
          },
          {
            id: "v2",
            snippet: { title: "Novo", publishedAt: "2026-12-20T12:00:00Z" },
            statistics: { viewCount: "250" },
          },
        ],
      },
      ids
    );
    expect(videos.map((video) => video.videoId)).toEqual(["v2", "v1"]);
    expect(videos[0]).toMatchObject({
      title: "Novo",
      views: 250,
      likes: null,
      url: "https://www.youtube.com/watch?v=v2",
    });
  });
});

describe("parseAnalyticsSeries", () => {
  it("preenche dias sem dado com zero e acumula o saldo de inscritos", () => {
    const series = parseAnalyticsSeries(
      {
        rows: [
          ["2026-12-23", 100, 5, 1],
          ["2026-12-25", 50, 2, 3],
        ],
      },
      "2026-12-25",
      3
    );
    expect(series).toEqual([
      {
        date: "2026-12-23",
        views: 100,
        subscribersGained: 5,
        subscribersLost: 1,
        subscribersNet: 4,
        subscribersCumulative: 4,
      },
      {
        date: "2026-12-24",
        views: 0,
        subscribersGained: 0,
        subscribersLost: 0,
        subscribersNet: 0,
        subscribersCumulative: 4,
      },
      {
        date: "2026-12-25",
        views: 50,
        subscribersGained: 2,
        subscribersLost: 3,
        subscribersNet: -1,
        subscribersCumulative: 3,
      },
    ]);
    expect(seriesTotals(series)).toEqual({
      views: 150,
      subscribersGained: 7,
      subscribersLost: 4,
      subscribersNet: 3,
    });
  });

  it("sem linhas devolve série zerada do tamanho do período", () => {
    const series = parseAnalyticsSeries(null, "2026-12-25", 7);
    expect(series).toHaveLength(7);
    expect(series[0].date).toBe("2026-12-19");
    expect(series.every((point) => point.views === 0)).toBe(true);
  });
});

describe("helpers", () => {
  it("parseCount aceita string numérica e rejeita lixo", () => {
    expect(parseCount("123")).toBe(123);
    expect(parseCount(45)).toBe(45);
    expect(parseCount("")).toBeNull();
    expect(parseCount(undefined)).toBeNull();
  });

  it("youtubePeriodOf cai para 30d em valor desconhecido", () => {
    expect(youtubePeriodOf("7d")).toBe("7d");
    expect(youtubePeriodOf("90d")).toBe("90d");
    expect(youtubePeriodOf("12m")).toBe("30d");
    expect(youtubePeriodOf(undefined)).toBe("30d");
  });

  it("shiftDateKey atravessa virada de mês", () => {
    expect(shiftDateKey("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("googleErrorSummary resume sem vazar corpo inteiro", () => {
    expect(
      googleErrorSummary(
        { error: { status: "PERMISSION_DENIED", message: "API key not valid" } },
        403
      )
    ).toBe("PERMISSION_DENIED · API key not valid");
    expect(googleErrorSummary(null, 500)).toBe("HTTP 500");
  });
});

describe("credenciais coladas (401 invalid_client)", () => {
  const clientId = "123456789-abc.apps.googleusercontent.com";

  it("googleErrorSummary mostra o erro OAuth real, não só HTTP 401", () => {
    expect(
      googleErrorSummary(
        { error: "invalid_client", error_description: "The OAuth client was not found." },
        401
      )
    ).toBe("invalid_client · The OAuth client was not found. (HTTP 401)");
  });

  it("rejeita ID do cliente colado no campo do segredo", () => {
    expect(validateCredentialShapes(clientId, clientId, "AIzaExemplo")).toContain(
      "igual ao ID do cliente"
    );
    expect(validateCredentialShapes(clientId, "segredo-errado", "AIzaExemplo")).toContain(
      "GOCSPX-"
    );
    expect(
      validateCredentialShapes(clientId, "GOCSPX-exemplo", "AIzaExemplo")
    ).toBeNull();
  });

  it("normalizeCredential tira espaços e quebras da cópia manual", () => {
    expect(normalizeCredential(" GOCSPX-abc\n def ")).toBe("GOCSPX-abcdef");
  });
});
