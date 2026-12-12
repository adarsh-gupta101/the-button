export const day = 86400000;
// Each press adds this much time. The clock never holds more than `day`.
export const bonus = 10000;
// Each browser can press once per cooldown, so one person can only offset
// their own share of the drain.
export const cooldown = 10000;
// Time on the clock when the game launches.
export const start = day;
export const emojis = ["😱", "🙏", "🦸", "👏", "🔥"];
export const pageSize = 80;
export function extend(deadline: number, now: number) {
  return Math.min(now + day, deadline + bonus);
}
export type Press = {
  sequence: number;
  stamp: number;
  // Time since the previous press.
  duration: number;
  player: string;
  country: string;
  // Time left on the clock just before this press.
  remaining: number;
};
export type Breaking = Press & { counts: number[] };
export type Snapshot = {
  launch: number;
  now: number;
  started: number;
  longest: number;
  deadline: number;
  lowest: number;
  watching: number;
  clicks: number;
  player: string | null;
  country: string;
  top: { country: string; resets: number }[];
  history: number[];
  minute: number;
  recent: Press[];
  hall: Press[];
  personal: {
    name: string;
    presses: number;
    closest: number | null;
    country: string;
  };
  breaking: Breaking | null;
  sponsors: Sponsor[];
  // Whether Dodo Payments is configured.
  shop: boolean;
};

// Paid promotions. Amounts are in US cents.
export const minPrice = 500;
export const maxPrice = 100000;
export const hourPrice = 500;
export const maxSaveHours = 3;
export const promoDays = 7;
export type Kind = "sponsor" | "save";
export type Sponsor = {
  id: string;
  kind: Kind;
  title: string;
  url: string;
  description: string;
  amount: number;
  // Milliseconds a paid save added to the clock.
  added: number;
  expires: number;
};
export type OrderInput = Pick<
  Sponsor,
  "kind" | "title" | "url" | "description" | "amount"
> & {
  // Optional Dodo discount code. It lowers the price paid; rank and bought
  // hours still use the amount chosen.
  code: string;
};
export function saveHours(amount: number) {
  return Math.min(maxSaveHours, Math.floor(amount / hourPrice));
}
export function dollars(cents: number) {
  return "$" + (cents / 100).toFixed(cents % 100 ? 2 : 0);
}
const clean = (value: unknown) =>
  typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
    : "";
// Returns the cleaned order, or a message saying what is wrong.
export function checkOrder(input: unknown): OrderInput | string {
  const raw = (input ?? {}) as Record<string, unknown>;
  const kind = raw.kind;
  if (kind !== "sponsor" && kind !== "save") return "Choose what to buy.";
  const title = clean(raw.title);
  const description = clean(raw.description);
  const url = clean(raw.url);
  const amount = Number(raw.amount);
  const code = clean(raw.code).toUpperCase();
  if (!title || title.length > 60) return "Title must be 1 to 60 characters.";
  if (description.length > 140)
    return "Description must be 140 characters or fewer.";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "Enter a full link starting with https://";
  }
  if (!["http:", "https:"].includes(parsed.protocol) || url.length > 200)
    return "Enter a full link starting with https://";
  // Whole dollars from $5 up.
  if (
    !Number.isInteger(amount) ||
    amount % 100 !== 0 ||
    amount < minPrice ||
    amount > maxPrice
  )
    return (
      "Amount must be a whole-dollar amount from " +
      dollars(minPrice) +
      " to " +
      dollars(maxPrice) +
      "."
    );
  if (code && !/^[A-Z0-9_-]{3,40}$/.test(code))
    return "That discount code doesn't look right.";
  return { kind, title, url: parsed.href, description, amount, code };
}
export function clock(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
// Projects the clock forward at the recent press rate, ignoring the 24-hour cap.
// The clock drains 1 s per second and each press adds bonus/1000 s.
export function forecast(remaining: number, presses: number, window: number) {
  if (remaining <= 0) return "Zero reached";
  const drain = 1 - (presses * bonus) / window;
  if (drain <= 0) return "Holding steady";
  return clock(Math.ceil(remaining / drain / 1000));
}
export function alias(id: string) {
  const adjectives =
    "Cosmic Tiny Sneaky Spicy Sleepy Rogue Neon Lucky Mystic Turbo Salty Wild Chill Shy Swift Lazy Bold Mighty Dizzy Fuzzy Happy Quiet Arctic Electric Golden Pixel Silly Brave Sunny Angry Bouncy Clever".split(
      " ",
    );
  const animals =
    "Panda Tiger Otter Fox Duck Koala Llama Goose Shark Gecko Falcon Moose Crow Whale Sloth Ant Owl Rabbit Yak Wolf Lynx Cat Dog Kiwi Badger Cobra Raven Ape Seal Squid Turtle Orca".split(
      " ",
    );
  const pick = (i: number) => parseInt(id.slice(i, i + 2), 16);
  return adjectives[pick(0) % 32] + " " + animals[pick(2) % 32];
}
