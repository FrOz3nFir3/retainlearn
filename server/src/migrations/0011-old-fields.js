// The old app's fields go, now that what they held lives in its own collections and nothing reads them:
// - each account's `studying[]`, copied into `progress` by 0004 and 0005 (an entry for a study set deleted since was
//   left out by design);
// - each study set's `logs[]`, copied into `study_set_history` by 0008 and 0009 (same _id);
// - each study set's `reviewQueue[]`, copied into `study_set_suggestions` by 0008 and 0009 (same _id).
// Before anything goes, every entry is checked for its copy; if one is missing, nothing is removed and the run fails,
// to copy it first. Running it again changes nothing.
export const id = "0011-old-fields";
export const description = "the old users.studying and study_sets.logs and reviewQueue removed, once each entry is found in its new collection";

// The last migration to copy each kind of entry.
const COPIES = ["0005-copy-progress-again", "0009-editing-again"];
const list = (value) => (Array.isArray(value) ? value : []);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The study sets' old entries with no copy: logs not in the history, queue items not in the suggestions.
async function uncopiedInSets(db, sets) {
  const logIds = sets.flatMap((set) => list(set.logs).map((entry) => entry._id));
  const queueIds = sets.flatMap((set) => list(set.reviewQueue).map((item) => item._id));
  const [history, suggestions] = await Promise.all([
    logIds.length ? db.collection("study_set_history").countDocuments({ _id: { $in: logIds } }) : 0,
    queueIds.length ? db.collection("study_set_suggestions").countDocuments({ _id: { $in: queueIds } }) : 0,
  ]);
  return { logs: logIds.length, queue: queueIds.length, missingLogs: logIds.length - history, missingQueue: queueIds.length - suggestions };
}

// The accounts' old entries: how many, how many are for a set deleted since, and how many have no progress copy.
async function uncopiedInAccounts(db, accounts) {
  const entries = accounts.flatMap((account) => list(account.studying).map((entry) => ({ userId: account._id, setId: entry?.cardId })));
  const setIds = [...new Map(entries.filter((e) => e.setId).map((e) => [String(e.setId), e.setId])).values()];
  const [sets, copies] = await Promise.all([
    db.collection("study_sets").find({ _id: { $in: setIds } }, { projection: { _id: 1 } }).toArray(),
    db.collection("progress").find({ userId: { $in: accounts.map((a) => a._id) } }, { projection: { userId: 1, setId: 1 } }).toArray(),
  ]);
  const live = new Set(sets.map((set) => String(set._id)));
  const copied = new Set(copies.map((p) => `${p.userId}:${p.setId}`));
  const forLiveSets = entries.filter((e) => e.setId && live.has(String(e.setId)));
  return { entries: entries.length, gone: entries.length - forLiveSets.length, missing: forLiveSets.filter((e) => !copied.has(`${e.userId}:${e.setId}`)).length };
}

export async function up(db, ctx) {
  const { dryRun, log, fail } = ctx;
  const oldInSets = { $or: [{ logs: { $exists: true } }, { reviewQueue: { $exists: true } }] };
  const sets = await db.collection("study_sets").find(oldInSets, { projection: { "logs._id": 1, "reviewQueue._id": 1 } }).toArray();
  const accounts = await db.collection("users").find({ studying: { $exists: true } }, { projection: { "studying.cardId": 1 } }).toArray();
  if (!sets.length && !accounts.length) return log("no old fields left");

  const inSets = await uncopiedInSets(db, sets);
  const inAccounts = await uncopiedInAccounts(db, accounts);
  if (inSets.missingLogs || inSets.missingQueue || inAccounts.missing) {
    const missing =
      `${inSets.missingLogs} of the sets' logs (study_set_history), ${inSets.missingQueue} of their review queues (study_set_suggestions), ` +
      `${inAccounts.missing} of the accounts' studying (progress)`;
    // A dry run before the copies' own migrations have run (a database that's behind) can't see their copies yet.
    const copiesRan = (await db.collection("migrations").countDocuments({ _id: { $in: COPIES } })) === COPIES.length;
    if (!dryRun || copiesRan) return fail(`old entries without their copy: ${missing}. Nothing was removed; copy them first.`);
    log(`not copied yet: ${missing}; ${COPIES.join(" and ")} copy them first (if any is still missing then, this stops and removes nothing)`);
  }

  const setsPlan = (n) =>
    `the logs and review queues of ${plural(n, "set")} (${plural(inSets.logs, "log entry", "log entries")}, all in study_set_history; ${plural(inSets.queue, "queue item")}, all in study_set_suggestions)`;
  const accountsPlan = (n) =>
    `the studying lists of ${plural(n, "account")} (${plural(inAccounts.entries, "entry", "entries")}: ${inAccounts.entries - inAccounts.gone} in progress, ${inAccounts.gone} for sets deleted since)`;
  if (dryRun) {
    if (sets.length) log(`study_sets: will remove ${setsPlan(sets.length)}`);
    if (accounts.length) log(`users: will remove ${accountsPlan(accounts.length)}`);
    return;
  }
  if (sets.length) {
    const { modifiedCount } = await db.collection("study_sets").updateMany(oldInSets, { $unset: { logs: "", reviewQueue: "" } });
    log(`study_sets: removed ${setsPlan(modifiedCount)}`);
  }
  if (accounts.length) {
    const { modifiedCount } = await db.collection("users").updateMany({ studying: { $exists: true } }, { $unset: { studying: "" } });
    log(`users: removed ${accountsPlan(modifiedCount)}`);
  }
}
