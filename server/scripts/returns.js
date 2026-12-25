// Who comes back: how many accounts studied, came back the next day, a week and a month after their first day, the
// days a week people study, and Duolingo's "current users" who come back. Read-only. What each measure means:
// services/returns.ts.
//
//   npm run returns
//
// It reads the database in MONGO_URI: .env.local locally, or production's when run in Dokploy or over NetBird. It
// counts up to yesterday (UTC), the last whole day.
import { dayAfter, dayKey } from "@retainlearn/core";
import { initMongoDB, mongoDisconnect } from "#services/mongo.js";
import { readReturns } from "#services/returns.ts";

const share = ({ counted, returned }) => (counted ? `${returned} of ${counted} (${Math.round((100 * returned) / counted)}%)` : "nobody to count yet");

await initMongoDB();
try {
  const lastDay = dayAfter(dayKey(new Date()), -1);
  const r = await readReturns(lastDay);
  console.log(`Up to ${lastDay}.`);
  console.log(`Accounts: ${r.accounts}. Studied on at least one day: ${r.studied}. Came back on another day: ${r.cameBack}.`);
  console.log(`Studied the day after their first day (day 1): ${share(r.day1)}`);
  console.log(`Studied 7 days after it (day 7): ${share(r.day7)}`);
  console.log(`Studied 30 days after it (day 30): ${share(r.day30)}`);
  console.log("Days studied a week, by the people who studied that week (the newest week first):");
  for (const week of r.weeks) {
    console.log(`  ${week.from} to ${week.to}: ${week.active ? `${week.active} studied, ${(week.days / week.active).toFixed(1)} days each` : "nobody studied"}`);
  }
  console.log(`Current users who came back the next day (the last 28 days): ${share(r.current)}`);
} finally {
  await mongoDisconnect();
}
