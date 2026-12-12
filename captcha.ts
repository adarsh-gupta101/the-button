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
// A saved pass (shared by this browser's tabs) with a few minutes left.
export function savedPass() {
  const pass = localStorage.getItem(storageKey) ?? "";
  return Number(pass.split(".")[0]) > Date.now() + 300000 ? pass : "";
}

let running: Promise<string> | null = null;
// Runs the challenge in `box` and returns a pass. One at a time.
// `interactive` is told when Cloudflare shows its checkbox.
export function getPass(
  siteKey: string,
  id: string,
  box: HTMLElement,
  interactive: (shown: boolean) => void = () => {},
) {
  return (running ??= (async () => {
    try {
      const turnstile = await load();
      const token = await new Promise<string>((done, fail) => {
        let widget = "";
        let waiting = false;
        const finish = (error?: Error, value?: string) => {
          clearTimeout(timer);
          interactive(false);
          setTimeout(() => widget && turnstile.remove(widget), 0);
          if (error) fail(error);
          else done(value!);
        };
        // Give up if the check stalls, unless the person is busy with the
        // checkbox, which gets longer.
        const limit = (ms: number) =>
          setTimeout(
            () =>
              waiting
                ? (timer = limit(45000))
                : finish(Error("The human check is taking too long. Press again.")),
            ms,
          );
        let timer = limit(15000);
        widget = turnstile.render(box, {
          sitekey: siteKey,
          appearance: "interaction-only",
          // Fail at once rather than retrying quietly; the next press tries again.
          retry: "never",
          callback: (value: string) => finish(undefined, value),
          // Cloudflare's code says why (110200: this domain isn't on the widget).
          "error-callback": (code: string) => {
            console.warn("Turnstile error " + code);
            finish(
              Error(
                "Couldn't confirm you're human (error " +
                  code +
                  "). Press again.",
              ),
            );
            return true;
          },
          "unsupported-callback": () =>
            finish(Error("This browser can't run the human check.")),
          "before-interactive-callback": () => {
            waiting = true;
            interactive(true);
          },
          "after-interactive-callback": () => {
            waiting = false;
            interactive(false);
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
      localStorage.setItem(storageKey, data.pass);
      return data.pass;
    } finally {
      running = null;
    }
  })());
}

export function forgetPass() {
  localStorage.removeItem(storageKey);
}
