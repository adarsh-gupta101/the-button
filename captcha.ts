// Browser side of the Cloudflare Turnstile human check. Solves the challenge
// (invisible for most people) and trades the token for a pass from the server.

type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widget: string) => void;
  remove: (widget: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;
function load() {
  return (loading ??= new Promise((done, fail) => {
    if (window.turnstile) return done(window.turnstile);
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () =>
      window.turnstile ? done(window.turnstile) : fail(Error("No Turnstile"));
    script.onerror = () => {
      loading = null;
      fail(Error("Turnstile didn't load"));
    };
    document.head.append(script);
  }));
}

const storageKey = "button-pass";
// A pass saved this session that still has a few minutes left.
export function savedPass() {
  const pass = sessionStorage.getItem(storageKey) ?? "";
  return Number(pass.split(".")[0]) > Date.now() + 300000 ? pass : "";
}

let running: Promise<string> | null = null;
// Runs the challenge in `box` and returns a pass. One at a time.
export function getPass(siteKey: string, id: string, box: HTMLElement) {
  return (running ??= (async () => {
    try {
      const turnstile = await load();
      const token = await new Promise<string>((done, fail) => {
        const widget = turnstile.render(box, {
          sitekey: siteKey,
          appearance: "interaction-only",
          callback: (value: string) => {
            done(value);
            setTimeout(() => turnstile.remove(widget), 0);
          },
          "error-callback": () => {
            fail(Error("Challenge failed"));
            setTimeout(() => turnstile.remove(widget), 0);
            return true;
          },
          "expired-callback": () => turnstile.reset(widget),
        });
      });
      const res = await fetch("/api/human", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, id }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pass?: string;
        error?: string;
      };
      if (!res.ok || !data.pass)
        throw Error(data.error ?? "Couldn't confirm you're human.");
      sessionStorage.setItem(storageKey, data.pass);
      return data.pass;
    } finally {
      running = null;
    }
  })());
}

export function forgetPass() {
  sessionStorage.removeItem(storageKey);
}
