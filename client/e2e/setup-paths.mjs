// Paths for the checks, once after a fresh seed: Ada makes "JavaScript fundamentals" (the whole Fundamentals set, then
// one of its flashcards picked), "Cells first" (Biology) and a private path, through the API as the editor would.
// Prints their ids as JSON.
// Needs: a fresh seed; the API.
// Run from client/: node e2e/setup-paths.mjs
import { apiAs } from "./lib.mjs";

const JS = "000000000000000000000b01";
const BIO = "000000000000000000000b02";
const CONST_CARD = "000000000000000000000c01";

const ada = await apiAs("ada_author");
const make = async (body) => {
  const res = await ada("/paths", { method: "POST", body: JSON.stringify(body) });
  const out = await res.json();
  if (res.status !== 201) throw new Error(`Making "${body.title}" failed (${res.status}): ${out.error}`);
  return out._id;
};
const ids = {
  js: await make({
    title: "JavaScript fundamentals",
    category: "Programming",
    description: "From var, let and const to the event loop.",
    visibility: "public",
    exam: true,
    steps: [
      { id: "s1", setId: JS, flashcardIds: null, title: "" },
      { id: "s2", setId: JS, flashcardIds: [CONST_CARD], title: "const, up close" },
    ],
  }),
  cells: await make({ title: "Cells first", category: "Biology", description: "", visibility: "public", exam: false, steps: [{ id: "s1", setId: BIO, flashcardIds: null, title: "" }] }),
  notes: await make({ title: "My JavaScript notes", category: "Programming", description: "", visibility: "private", exam: false, steps: [{ id: "s1", setId: JS, flashcardIds: null, title: "" }] }),
};
console.log(JSON.stringify(ids));
