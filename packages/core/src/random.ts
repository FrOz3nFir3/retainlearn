// A list in a random order, every order as likely (Fisher-Yates). random: Math.random, or a seeded source where the
// same order must come again (a test, say). A match's deal has its own (match.ts), which its replays depend on.
export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
