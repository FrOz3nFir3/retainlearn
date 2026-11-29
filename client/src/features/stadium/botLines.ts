// What a bot says at a moment of a match (the prototype's botLine), and the quick emotes you can send: a few fixed
// reactions, so nothing to moderate (PLAN 5.5, 5.11). Looks only: they're drawn with Math.random, never with the
// match's seed, so they can't change what the bot does.
export type BotMoment = "blocked" | "hitBy" | "hits" | "youBlock" | "wins" | "loses" | "reply";
const LINES: Record<BotMoment, readonly string[]> = {
  blocked: ["Too easy!", "Got it 😎", "Nice try", "I know this one"],
  hitBy: ["Ouch!", "Good one 👏", "Hmm…", "Didn't see that coming"],
  hits: ["Gotcha!", "😏", "That one's tricky", "Point to me"],
  youBlock: ["Nice stop", "Hmm 🤔", "You know your stuff"],
  wins: ["GG 🤝", "Good game!", "Rematch?"],
  loses: ["GG, well played 👏", "You got me!", "Next time…"],
  reply: ["😄", "👍", "Ha!", "🤝"],
};

// A bot says something about half the time, and always at the end.
export function botLine(moment: BotMoment, random: () => number = Math.random): string | null {
  const list = LINES[moment];
  if (moment !== "wins" && moment !== "loses" && random() < 0.45) return null;
  return list[Math.floor(random() * list.length)] ?? null;
}

export const EMOTES = ["👏 Nice one", "😮 Wow", "😅 Oops", "🤔 Hmm", "🤝 GG"] as const;
export const EMOTE_COOL_DOWN_MS = 3000;
