// The bots you play in the stadium (PLAN 5.5): three levels, each met with a name, a team colour and a temperament,
// always labelled as a bot. How a bot plays: which of its cards it sends, whether it answers yours, which wrong answer
// it picks, and how long it takes. Every draw comes from a sequence seeded by the match, so the server can replay a
// match exactly as the browser played it (match.ts). Ported from the prototype's game/battle.js.
import type { MatchCard, MatchState } from "./match.ts";

export const BOT_LEVELS = ["rookie", "scholar", "master"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export type BotStyle = "cautious" | "balanced" | "tricky";

// skill: its chance of knowing a middling card; levels and costs: the range its own cards come in.
export const BOTS: Record<BotLevel, { name: string; skill: number; style: BotStyle; levels: readonly [number, number]; costs: readonly [number, number]; blurb: string }> = {
  rookie: { name: "Rookie", skill: 0.5, style: "cautious", levels: [1, 2], costs: [1, 2], blurb: "Plays cheap, safe cards. Knows the basics." },
  scholar: { name: "Scholar", skill: 0.68, style: "balanced", levels: [2, 3], costs: [1, 3], blurb: "Mixes pokes with big hits. Reads carefully." },
  master: { name: "Master", skill: 0.84, style: "tricky", levels: [3, 5], costs: [2, 4], blurb: "Hits hard, and aims at questions you've missed before." },
};

// The level a bot is unlocked from: beating the one before it (a ladder per topic). The Rookie is always open.
export const unlockedBy = (level: BotLevel): BotLevel | null => BOT_LEVELS[BOT_LEVELS.indexOf(level) - 1] ?? null;
export const isUnlocked = (level: BotLevel, beaten: readonly string[]): boolean => {
  const before = unlockedBy(level);
  return !before || beaten.includes(before);
};

// How fast a bot answers and how careful it is: a careful one is slower and slips less.
export const TEMPERAMENTS = {
  quick: { pace: 0.75, edge: -0.04, blurb: "Answers fast, and slips more often." },
  steady: { pace: 1, edge: 0, blurb: "Answers at a steady pace." },
  careful: { pace: 1.3, edge: 0.04, blurb: "Takes its time, and rarely slips." },
} as const;
export type Temperament = keyof typeof TEMPERAMENTS;
const TEMPERAMENT_KINDS = Object.keys(TEMPERAMENTS) as Temperament[];

export const BOT_NAMES = [
  "Juno", "Kit", "Milo", "Bea", "Rory", "Pax", "Iris", "Theo", "Zara", "Ezra", "Lumi", "Odin", "Nova", "Pip", "Sol",
  "Remy", "Ada", "Tariq", "Mina", "Kai", "Leo", "Noor", "Suki", "Femi", "Ines", "Arlo", "Yuki", "Omar", "Lila", "Niko",
] as const;
// Team colours: clearly different from each other and from your indigo.
export const BOT_COLORS = ["#E5484D", "#F97316", "#16A34A", "#0EA5A4", "#DB2777"] as const;
// A path's final exam always has the same examiner, who plays as a Master (steady).
export const EXAMINER = { name: "Professor Quill", color: "#9B6BDF" } as const;

// A repeatable sequence of numbers in [0, 1) from a string: FNV-1a to seed it, mulberry32 to run it. The same string
// gives the same sequence in every browser and on the server.
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A seed for the bots the stadium shows: letters and digits, as the match's address carries it.
export const BotSeed = /^[a-z0-9]{1,16}$/;
export const newSeed = (random: () => number = Math.random): string => Math.floor(random() * 2 ** 31).toString(36);

export type Bot = { level: BotLevel; name: string; color: string; temperament: Temperament; examiner: boolean };

// The three bots a visit to the stadium shows, one a level, from one seed: no name or colour twice. The match meets the
// same one, since the seed travels with it.
export function meetBots(seed: string): Record<BotLevel, Bot> {
  const random = seeded(`${seed}|bots`);
  const names: string[] = [...BOT_NAMES];
  const colors: string[] = [...BOT_COLORS];
  // Taken out of the list, so the next bot can't draw it too. Each list holds more than three.
  const draw = (list: string[]): string => list.splice(Math.floor(random() * list.length), 1)[0] ?? "";
  const meet = (level: BotLevel): Bot => ({
    level,
    name: draw(names),
    color: draw(colors),
    temperament: TEMPERAMENT_KINDS[Math.floor(random() * TEMPERAMENT_KINDS.length)] ?? "steady",
    examiner: false,
  });
  return { rookie: meet("rookie"), scholar: meet("scholar"), master: meet("master") };
}

export const examinerBot = (): Bot => ({ level: "master", ...EXAMINER, temperament: "steady", examiner: true });

// A bot's answer to a card: right with a chance from its skill, its temperament and the card's cost; when wrong it picks
// one of the card's wrong answers (by their order in the question, so a replay picks the same), and now and then runs
// out of time instead. share: how much of the question's time it took, quick when it knows and slow when it doesn't.
export type BotAnswer = { correct: boolean; picked: "answer" | number | null; timedOut: boolean; share: number };

export function botAnswer(bot: Bot, card: Pick<MatchCard, "cost" | "options">, random: () => number): BotAnswer {
  const { skill } = BOTS[bot.level];
  const { edge, pace } = TEMPERAMENTS[bot.temperament];
  const chance = Math.min(0.96, Math.max(0.08, skill + edge - (card.cost - 2.5) * 0.12));
  const correct = random() < chance;
  const timedOut = !correct && (card.options === 0 || random() < 0.08);
  const picked = correct ? "answer" : timedOut ? null : Math.floor(random() * card.options);
  const share = (correct ? 0.18 + random() * 0.3 : 0.4 + random() * 0.45) * pace;
  return { correct, picked, timedOut, share };
}

// How long a bot visibly takes, in ms: its share of the question's seconds, between 4 and 18 seconds so it feels human
// without dragging. Running out of time takes the longest.
export const botThinkMs = (answer: BotAnswer, seconds: number): number =>
  answer.timedOut ? Math.min(seconds, 20) * 1000 : Math.min(18_000, Math.max(4000, seconds * answer.share * 1000));

// Which card a bot sends on its turn, of the ones it can afford (null: none, so it passes). A cautious bot sends its
// cheapest, a tricky one most often aims at a question you've missed before (else its strongest), a balanced one any.
export function botChoice(bot: Bot, state: MatchState, yourMisses: ReadonlySet<string>, random: () => number): MatchCard | null {
  const affordable = state.bot.hand.filter((c) => c.cost <= state.bot.energy);
  if (!affordable.length) return null;
  const style = BOTS[bot.level].style;
  if (style === "cautious") return affordable.toSorted((a, b) => a.cost - b.cost)[0] ?? null;
  if (style === "tricky") {
    const aimed = affordable.filter((c) => yourMisses.has(c.id));
    if (aimed.length && random() < 0.7) return aimed[0] ?? null;
    return affordable.toSorted((a, b) => b.power - a.power)[0] ?? null;
  }
  return affordable[Math.floor(random() * affordable.length)] ?? null;
}
