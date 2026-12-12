// Sponsor logos, taken from the sponsor's own website and served from our
// domain so visitors never contact the sponsor's site or a third party.
const maxBytes = 200_000;
const week = 7 * 86400;
const types = /^image\/(png|jpeg|gif|webp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)\b/;

// Finds icon links in the page's HTML, best first.
async function iconLinks(site: URL) {
  const found: { href: string; score: number }[] = [];
  try {
    const page = await fetch(site.origin + "/", {
      headers: { "User-Agent": "TheButtonLogoBot/1.0", Accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
    });
    if (page.ok && (page.headers.get("content-type") ?? "").includes("html")) {
      await new HTMLRewriter()
        .on("link[rel][href]", {
          element(link) {
            const rel = (link.getAttribute("rel") ?? "").toLowerCase();
            const href = link.getAttribute("href");
            if (!href || !/(^|\s)(icon|apple-touch-icon)(\s|$)/.test(rel)) return;
            const size = Number(/(\d+)x\d+/.exec(link.getAttribute("sizes") ?? "")?.[1]);
            const score = rel.includes("apple-touch-icon")
              ? 180
              : size || (href.endsWith(".svg") ? 128 : 32);
            try {
              found.push({ href: new URL(href, page.url).href, score });
            } catch {}
          },
        })
        .transform(page)
        .arrayBuffer();
    }
  } catch {}
  found.sort((a, b) => b.score - a.score);
  return [...found.map((f) => f.href), site.origin + "/favicon.ico"];
}

async function download(href: string) {
  if (!/^https?:/.test(href)) return null;
  try {
    const r = await fetch(href, {
      headers: { "User-Agent": "TheButtonLogoBot/1.0", Accept: "image/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
    });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !types.test(type)) return null;
    const body = await r.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > maxBytes) return null;
    return { body, type: type.split(";")[0] };
  } catch {
    return null;
  }
}

// Returns the logo for a sponsor URL, cached for a week (misses for a day).
export async function logo(siteUrl: string) {
  const site = new URL(siteUrl);
  const key = new Request("https://logo-cache.internal/" + site.host);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  let found: { body: ArrayBuffer; type: string } | null = null;
  for (const href of (await iconLinks(site)).slice(0, 4)) {
    found = await download(href);
    if (found) break;
  }
  const headers = {
    // Third-party images, SVG included, can't run anything on our domain.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff",
  };
  const response = found
    ? new Response(found.body, {
        headers: {
          ...headers,
          "Content-Type": found.type,
          "Cache-Control": "public, max-age=" + week,
        },
      })
    : new Response(null, {
        status: 404,
        headers: { ...headers, "Cache-Control": "public, max-age=86400" },
      });
  try {
    await cache.put(key, response.clone());
  } catch {}
  return response;
}
