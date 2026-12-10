// Saving a class's answers as you go (PLAN 14.10): a few at a time, so leaving halfway loses almost nothing, and the
// class carries on from another device. Plain TypeScript with the sending passed in, so its rules are tested without
// a browser or a server (classSaver.test.ts). useClassSaver.ts connects it to the API and to the page being hidden.
// - Answers go in batches of BATCH, each numbered (seq) within the class's sitting (classKey), one request at a time,
//   in order. A batch that fails for the network or the server is sent again after a pause: the server saves a
//   numbered batch once, so sending it twice is safe. A batch the server turns away (4xx) isn't retried.
// - A class finishes with its last answer: finish(), called as that answer is given, sends it, with whatever else is
//   waiting, as the last batch, marked finished (the API won't finish a class on a batch with no answer). It goes at
//   once, not behind a batch still on its way, and with keepalive, so the page closing just after doesn't stop it. So
//   leaving before the results loses nothing: the streak, the timetable and the subject are counted already.
// - Each batch says where the class stands (resume) as it's made. Between answers that can move on its own (a
//   flashcard's recall points, marked one by one): it goes with the next batch, or in a batch of no answers when the
//   class is left with no answer waiting.
// - When the page is hidden (another tab, the phone locked, the tab closed), what's waiting is sent at once, without
//   waiting for an earlier batch still on its way (the server takes batches in any order), with keepalive so the
//   browser finishes the request even if the page goes. So is every batch still in line (waiting its turn, on its way
//   without keepalive, or waiting to be tried again), which the page going would stop. Leaving the class for another
//   page in the app sends what's waiting the same way (the page stays, so those in line carry on).
import type { SaveAnswersBody, SavedAnswers } from "@retainlearn/core";

export type GivenAnswer = SaveAnswersBody["answers"][number];
type Resume = NonNullable<SaveAnswersBody["resume"]>;
export type Send = (batch: SaveAnswersBody, keepalive: boolean) => Promise<SavedAnswers>;
// An error the send turns away for good (a 4xx), as opposed to one worth trying again.
export class Refused extends Error {}

export const BATCH = 5;
const RETRY_AFTER_MS = [1_000, 3_000, 10_000];

// afterSeq: a class left halfway and carried on keeps its sitting's key, and its batches number on from the last one
// saved (progress.classInProgress.seq), since the server saves each number once.
type Options = { batch?: number; retryAfterMs?: readonly number[]; wait?: (ms: number) => Promise<void>; afterSeq?: number };

export class ClassSaver {
  private pending: GivenAnswer[] = [];
  private seq = 0;
  private resume: Resume | undefined;
  private moved = false; // where the class stands has changed since the last batch said
  private chain: Promise<unknown> = Promise.resolve();
  private readonly inLine = new Set<SaveAnswersBody>(); // the batches in line not yet answered
  private readonly loose = new Set<Promise<unknown>>(); // the batches sent out of line not yet answered
  private readonly send: Send;
  private readonly sitting: Pick<SaveAnswersBody, "classKey" | "mode" | "timeZone">;
  private readonly batch: number;
  private readonly retryAfterMs: readonly number[];
  private readonly wait: (ms: number) => Promise<void>;
  // Called with each batch the server saved, for showing XP as it comes, and with each failure given up on.
  onSaved: (result: SavedAnswers) => void = () => {};
  onFailed: (error: unknown) => void = () => {};

  constructor(send: Send, sitting: Pick<SaveAnswersBody, "classKey" | "mode" | "timeZone">, options: Options = {}) {
    this.send = send;
    this.sitting = sitting;
    this.batch = options.batch ?? BATCH;
    this.seq = options.afterSeq ?? 0;
    this.retryAfterMs = options.retryAfterMs ?? RETRY_AFTER_MS;
    this.wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  // An answer given. resume: where the class now stands, so it can carry on elsewhere. A batch goes once more than
  // BATCH answers wait, and takes BATCH, so the answer just given is always still waiting for finish().
  record(answer: GivenAnswer, resume?: Resume): void {
    this.pending.push(answer);
    if (resume) this.standAt(resume);
    if (this.pending.length > this.batch) this.queue(this.batchOf(this.take(this.batch), false));
  }

  // Where the class stands now, between answers (the recall points marked so far on the flashcard it's on): it goes
  // with the next batch, or on its own if the class is left first.
  standAt(resume: Resume): void {
    this.resume = resume;
    this.moved = true;
  }

  // The class is over, with the answer just given: everything waiting goes, marked finished, at once and with
  // keepalive (the page may close right after). Resolves with the server's reply to that last batch (the streak, the
  // timetable), or null when there was nothing to save.
  finish(): Promise<SavedAnswers | null> {
    this.moved = false; // where a finished class stands is no longer kept
    if (!this.pending.length) return this.chain.then(() => null);
    return this.sendLoose(this.batchOf(this.take(this.pending.length), true));
  }

  // The page is being hidden: every batch still in line goes again, out of line and with keepalive (one already on its
  // way may well arrive twice: the server saves each number once), then what's waiting, and where the class stands.
  flushNow(): void {
    for (const body of this.inLine) void this.sendLoose(body).catch(() => {});
    this.inLine.clear(); // taken over: one not yet sent in line won't be
    this.sendWaiting();
  }

  // You've left the class halfway, for another page in the app: what's waiting goes now, as when the page is hidden (no
  // finished batch will follow). Resolves once every batch sent so far has been answered (or given up on), so the page
  // you're on can read your progress with them in it.
  leave(): Promise<void> {
    this.sendWaiting();
    return Promise.all([this.chain, ...this.loose]).then(() => undefined);
  }

  // What's waiting, and where the class stands if that moved, out of line.
  private sendWaiting(): void {
    if (this.pending.length || this.moved) void this.sendLoose(this.batchOf(this.take(this.pending.length), false)).catch(() => {});
  }

  private take(n: number): GivenAnswer[] {
    return this.pending.splice(0, n);
  }

  // The next batch, numbered, saying where the class stands now.
  private batchOf(answers: GivenAnswer[], finished: boolean): SaveAnswersBody {
    this.moved = false;
    return { ...this.sitting, seq: ++this.seq, answers, finished, ...(this.resume ? { resume: this.resume } : {}) };
  }

  // In line: sent once those before it are answered, unless the page being hidden has taken it over meanwhile.
  private queue(body: SaveAnswersBody): void {
    this.inLine.add(body);
    const run = this.chain.then(() => (this.inLine.has(body) ? this.deliver(body, false) : null)).finally(() => this.inLine.delete(body));
    this.chain = run.catch(() => {});
  }

  // Out of line, with keepalive, and kept track of until answered.
  private sendLoose(body: SaveAnswersBody): Promise<SavedAnswers> {
    const sent = this.deliver(body, true);
    const tracked: Promise<unknown> = sent.catch(() => {}).finally(() => this.loose.delete(tracked));
    this.loose.add(tracked);
    return sent;
  }

  private async deliver(body: SaveAnswersBody, keepalive: boolean): Promise<SavedAnswers> {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.send(body, keepalive);
        this.onSaved(result);
        return result;
      } catch (error) {
        const pause = this.retryAfterMs[attempt];
        if (error instanceof Refused || pause === undefined) {
          this.onFailed(error);
          throw error;
        }
        await this.wait(pause);
      }
    }
  }
}

// A new sitting's key: the kind of class, its round, and when it started, so it's unique to this sitting.
export const newClassKey = (mode: string, round: number | string, now = Date.now()): string => `${mode}:${round}:${now.toString(36)}`;
