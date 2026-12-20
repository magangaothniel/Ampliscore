import "server-only";

const api = "https://ca-ampliscore-api.delightfulmoss-f563e496.centralus.azurecontainerapps.io";

export async function azureFeature(feature: "predict" | "moderate" | "search", authorization: string, body: object) {
  const key = process.env.AMPLISCORE_INTERNAL_KEY;
  if (!key) return null;
  try {
    const response = await fetch(api + "/v1/" + feature, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { Authorization: authorization, "Content-Type": "application/json", "x-ampliscore-key": key },
      body: JSON.stringify(body), signal: AbortSignal.timeout(feature === "predict" ? 40000 : 6500),
    });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}
