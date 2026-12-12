export const day = 86400000;
// Each press adds this much time. The clock never holds more than `day`.
export const bonus = 10000;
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
};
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
