// Cloudflare Turnstile human check. A browser solves the (usually invisible)
// challenge once, and gets a signed pass for its visitor ID that the game
// server accepts for presses for the next day. With no keys set, the
// check is off.

export type HumanEnv = {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
};

export const passHours = 24;

export function humanReady(env: HumanEnv) {
  return !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
}

const encoder = new TextEncoder();

async function sign(secret: string, id: string, expires: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode("button-pass:" + secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(id + ":" + expires),
  );
  return btoa(String.fromCharCode(...new Uint8Array(mac)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export async function issuePass(secret: string, id: string, now: number) {
  const expires = now + passHours * 3600000;
  return expires + "." + (await sign(secret, id, expires));
}

// Returns when the pass expires, or 0 if it is forged, for another visitor or
// out of date.
export async function checkPass(
  secret: string,
  id: string,
  pass: string,
  now: number,
) {
  const match = /^(\d{13})\.([\w-]{43})$/.exec(pass);
  if (!match) return 0;
  const expires = Number(match[1]);
  // The server that issued the pass may have a slightly different clock.
  if (expires <= now || expires > now + passHours * 3600000 + 300000) return 0;
  const expected = await sign(secret, id, expires);
  let diff = 0;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ match[2].charCodeAt(i);
  return diff === 0 ? expires : 0;
}

export async function siteverify(secret: string, token: string, ip: string) {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip !== "unknown") form.append("remoteip", ip);
  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form },
    );
    const result = (await res.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    if (!result.success)
      console.log(
        "Turnstile refused: " + (result["error-codes"] ?? []).join(","),
      );
    return !!result.success;
  } catch (error) {
    console.error("Turnstile check failed: " + String(error));
    return false;
  }
}
