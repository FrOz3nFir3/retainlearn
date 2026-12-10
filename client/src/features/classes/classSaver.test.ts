// Saving a class's answers: in numbered batches, in order, the last one never empty and sent at once, retried after a
// network error, sent at once when the page is hidden (those in line too), and where the class stands between answers. Each test is a rule written as an
// example.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SaveAnswersBody, SavedAnswers } from "@retainlearn/core";
import { ClassSaver, Refused, newClassKey } from "./classSaver.ts";

const saved = (over: Partial<SavedAnswers> = {}): SavedAnswers => ({ saved: true, flashcards: {}, questions: {}, earned: 0, xp: 1, ...over });
const answer = (i: number) => ({ kind: "question" as const, itemId: `${i}`.padStart(24, "0"), correct: true, ms: 1000 });
const sitting = { classKey: "quiz:1:abc", mode: "quiz" as const, timeZone: "Asia/Kolkata" };

function recorder(fail: (body: SaveAnswersBody, call: number) => Error | null = () => null) {
  const sent: { body: SaveAnswersBody; keepalive: boolean }[] = [];
  let calls = 0;
  const send = async (body: SaveAnswersBody, keepalive: boolean) => {
    const error = fail(body, calls++);
    if (error) throw error;
    sent.push({ body, keepalive });
    return saved();
  };
  return { sent, send };
}

test("answers go in numbered batches of five, and the last one given is still waiting, so the finished batch is never empty", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  for (let i = 1; i <= 11; i++) saver.record(answer(i));
  const last = await saver.finish();
  assert.ok(last?.saved);
  await saver.leave();
  assert.deepEqual(
    sent.map(({ body, keepalive }) => [body.seq, body.answers.length, body.finished, keepalive]).toSorted(),
    [
      [1, 5, false, false],
      [2, 5, false, false],
      [3, 1, true, true], // with keepalive: the page closing just after doesn't stop it
    ],
  );
  assert.ok(sent.every(({ body }) => body.classKey === sitting.classKey && body.mode === "quiz"));
});

test("the finished batch goes at once, not behind a batch still on its way", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const sent: number[] = [];
  const saver = new ClassSaver(
    async (body) => {
      if (body.seq === 1) await held; // the network is slow, or the batch is waiting to be tried again
      sent.push(body.seq);
      return saved();
    },
    sitting,
    { wait: async () => {} },
  );
  for (let i = 1; i <= 7; i++) saver.record(answer(i));
  const last = await saver.finish();
  assert.ok(last?.saved, "answered while batch 1 is still on its way");
  assert.deepEqual(sent, [2]);
  release();
  await saver.leave();
  assert.deepEqual(sent.toSorted(), [1, 2]);
});

test("a class ending with no answers saves nothing", async () => {
  const { sent, send } = recorder();
  assert.equal(await new ClassSaver(send, sitting).finish(), null);
  assert.equal(sent.length, 0);
});

test("a batch that fails for the network is sent again with the same number; one the server turns away isn't", async () => {
  const { sent, send } = recorder((_body, call) => (call === 0 ? new TypeError("Failed to fetch") : null));
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  saver.record(answer(1));
  saver.record(answer(2));
  await saver.finish();
  assert.deepEqual(sent.map(({ body }) => body.seq), [1], "retried as batch 1, not renumbered");

  const refused = recorder(() => new Refused("400"));
  const failures: unknown[] = [];
  const strict = new ClassSaver(refused.send, sitting, { wait: async () => {} });
  strict.onFailed = (e) => failures.push(e);
  strict.record(answer(1));
  await assert.rejects(strict.finish(), Refused);
  assert.equal(failures.length, 1);
});

test("when the page is hidden, what's waiting goes at once with keepalive, and numbering carries on", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  for (let i = 1; i <= 4; i++) saver.record(answer(i), { ids: [], index: i });
  saver.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent.map(({ body, keepalive }) => [body.seq, body.answers.length, keepalive, body.resume?.index]), [[1, 4, true, 4]]);
  saver.record(answer(5), { ids: [], index: 5 });
  await saver.finish();
  assert.deepEqual([sent.at(-1)?.body.seq, sent.at(-1)?.body.answers.length, sent.at(-1)?.body.finished], [2, 1, true]);
});

test("where the class stands between answers goes with the next batch, or on its own when it's left with no answer waiting", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  const ids = [answer(1).itemId, answer(2).itemId];
  saver.standAt({ ids, index: 0, marks: [{ key: "Hoisting", knew: true }] });
  await saver.leave();
  assert.deepEqual(sent.map(({ body }) => [body.seq, body.answers.length, body.finished, body.resume?.marks]), [[1, 0, false, [{ key: "Hoisting", knew: true }]]]);
  await saver.leave();
  assert.equal(sent.length, 1, "nothing new to say, so nothing more is sent");

  saver.record(answer(1), { ids, index: 1 });
  saver.standAt({ ids, index: 1, marks: [{ key: "Closures", knew: false }] });
  saver.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([sent.at(-1)?.body.answers.length, sent.at(-1)?.body.resume?.marks], [1, [{ key: "Closures", knew: false }]], "with the answer waiting");
});

test("a finished class doesn't send where it stood as it's left", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  saver.standAt({ ids: [answer(1).itemId], index: 0, marks: [{ key: "Hoisting", knew: true }] });
  saver.record(answer(1), { ids: [answer(1).itemId], index: 1 });
  await saver.finish();
  await saver.leave();
  assert.deepEqual(sent.map(({ body }) => [body.answers.length, body.finished]), [[1, true]]);
});

test("a class carried on numbers its batches on from the last one saved, so none is taken for one sent before", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {}, afterSeq: 3 });
  saver.record(answer(1));
  await saver.finish();
  assert.deepEqual(sent.map(({ body }) => body.seq), [4]);
});

test("a sitting's key says the kind of class and its round, and is new each time", () => {
  assert.equal(newClassKey("review", 2, 1_700_000_000_000), "review:2:loyw3v28");
  assert.notEqual(newClassKey("quiz", 1, 1), newClassKey("quiz", 1, 2));
});

test("leaving halfway sends everything waiting, unfinished, and resolves once it's saved", async () => {
  const { sent, send } = recorder();
  const saver = new ClassSaver(send, sitting, { wait: async () => {} });
  for (let i = 1; i <= 8; i++) saver.record(answer(i)); // a batch of five on its way, three waiting
  await saver.leave();
  // The three go at once, out of line (the server takes batches in any order), so they may take the first number.
  assert.deepEqual(
    sent.map(({ body, keepalive }) => [body.answers.length, body.finished, keepalive]).toSorted(),
    [
      [3, false, true],
      [5, false, false],
    ],
  );
  assert.deepEqual(sent.map(({ body }) => body.seq).toSorted(), [1, 2], "each batch its own number");
  await saver.leave();
  assert.equal(sent.length, 2, "leaving again sends nothing more");
});

test("leaving waits for a batch sent when the page was hidden, as well as those in line", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const sent: number[] = [];
  const saver = new ClassSaver(
    async (body) => {
      if (body.seq === 1) await held;
      sent.push(body.seq);
      return saved();
    },
    sitting,
    { wait: async () => {} },
  );
  for (let i = 1; i <= 3; i++) saver.record(answer(i));
  saver.flushNow(); // they go at once, and wait on the server
  saver.record(answer(4));
  let left = false;
  const leaving = saver.leave().then(() => (left = true));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(left, false, "not before the hidden page's batch is answered");
  release();
  await leaving;
  assert.deepEqual(sent.toSorted(), [1, 2]);
});

test("when the page is hidden, a batch still on its way in line goes again with keepalive, as the page going would stop it", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const sent: [number, boolean][] = [];
  let calls = 0;
  const saver = new ClassSaver(
    async (body, keepalive) => {
      if (calls++ === 0) await held; // batch 1, in line without keepalive, waits on the network
      sent.push([body.seq, keepalive]);
      return saved();
    },
    sitting,
    { wait: async () => {} },
  );
  for (let i = 1; i <= 6; i++) saver.record(answer(i));
  await new Promise((resolve) => setTimeout(resolve, 0)); // batch 1 is on its way
  saver.flushNow();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent.toSorted(), [
    [1, true],
    [2, true],
  ]);
  release();
  await saver.leave();
  assert.deepEqual(sent.filter(([seq]) => seq === 1).toSorted(), [
    [1, false],
    [1, true],
  ], "sent twice: the server saves it once");
});
