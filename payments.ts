// Dodo Payments: https://docs.dodopayments.com
export type PayEnv = {
  // "live" charges real cards. Anything else uses Dodo's test mode.
  DODO_MODE?: string;
  DODO_API_KEY?: string;
  DODO_WEBHOOK_SECRET?: string;
  DODO_SPONSOR_PRODUCT?: string;
  DODO_SAVE_PRODUCT?: string;
};
export function paymentsReady(env: PayEnv) {
  return Boolean(
    env.DODO_API_KEY &&
      env.DODO_WEBHOOK_SECRET &&
      env.DODO_SPONSOR_PRODUCT &&
      env.DODO_SAVE_PRODUCT,
  );
}
export async function dodo(
  env: PayEnv,
  method: string,
  path: string,
  body?: unknown,
) {
  const base =
    env.DODO_MODE === "live"
      ? "https://live.dodopayments.com"
      : "https://test.dodopayments.com";
  const r = await fetch(base + path, {
    method,
    headers: {
      Authorization: "Bearer " + env.DODO_API_KEY,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok)
    throw Error("Dodo " + method + " " + path + " returned " + r.status);
  return r.json() as Promise<Record<string, any>>;
}
// Constant-time string comparison.
export function same(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
// Standard Webhooks signature: HMAC-SHA256 over "{id}.{timestamp}.{body}",
// keyed with the base64 part of the whsec_ secret.
export async function verifyWebhook(
  secret: string,
  headers: Headers,
  body: string,
  now = Date.now(),
) {
  const id = headers.get("webhook-id");
  const stamp = headers.get("webhook-timestamp");
  const signatures = headers.get("webhook-signature");
  if (!id || !stamp || !signatures || !/^\d+$/.test(stamp)) return false;
  if (Math.abs(now / 1000 - Number(stamp)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) =>
      c.charCodeAt(0),
    ),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(id + "." + stamp + "." + body),
    ),
  );
  const expected = btoa(String.fromCharCode(...mac));
  return signatures.split(" ").some((part) => {
    const [version, signature] = part.split(",");
    return version === "v1" && !!signature && same(signature, expected);
  });
}
