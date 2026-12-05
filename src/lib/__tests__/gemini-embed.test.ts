import { afterEach, describe, expect, it, vi } from "vitest";
import { embedTexts } from "@/lib/gemini-embed";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("gemini embed", () => {
  it("키가 없으면 부르지 않고 null", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await embedTexts(["글"], "RETRIEVAL_QUERY")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("50개씩 나눠 보내고 길이 1 로 맞춘 벡터를 순서대로 돌려준다", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const fetchMock = vi.fn(async (_url: string, init: { body: string; headers: Record<string, string> }) => {
      const n = JSON.parse(init.body).requests.length;
      return { ok: true, json: async () => ({ embeddings: Array.from({ length: n }, () => ({ values: [3, 4] })) }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const out = await embedTexts(Array.from({ length: 51 }, (_, i) => `조각 ${i}`), "RETRIEVAL_DOCUMENT");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].headers["x-goog-api-key"]).toBe("test-key");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).requests[0]).toMatchObject({ taskType: "RETRIEVAL_DOCUMENT", outputDimensionality: 768 });
    expect(out).toHaveLength(51);
    expect([...out![0]].map((x) => Number(x.toFixed(2)))).toEqual([0.6, 0.8]);
  });

  it("실패하면 던진다 (부르는 쪽이 낱말 검색으로 돌아간다)", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, json: async () => ({}) })));
    await expect(embedTexts(["글"], "RETRIEVAL_QUERY")).rejects.toThrow("embedding 400");
  });
});
