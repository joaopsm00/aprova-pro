import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionsIn, splitMentions, typingMention } from "./mentions";

const ms = [
  { user_id: "1", email: "ana@x.com", name: "Ana" },
  { user_id: "2", email: "ap@x.com", name: "Ana Paula" },
  { user_id: "3", email: "bia.souza@x.com", name: null },
];

test("acha quem foi marcado", () => {
  assert.deepEqual(mentionsIn("oi @Ana Paula, veja", ms), ["2"]);
  assert.deepEqual(mentionsIn("@ana e @bia.souza", ms).sort(), ["1", "3"]);
  assert.deepEqual(mentionsIn("email ana@x.com sem menção", ms), []);
  assert.deepEqual(mentionsIn("@Anabela", ms), []);
});

test("destaca as menções", () => {
  assert.deepEqual(splitMentions("oi @Ana!", ms), [{ text: "oi ", mention: false }, { text: "@Ana", mention: true }, { text: "!", mention: false }]);
});

test("detecta @ sendo digitado", () => {
  assert.deepEqual(typingMention("olá @an", 7), { start: 4, query: "an" });
  assert.equal(typingMention("ana@x", 5), null);
  assert.deepEqual(typingMention("@", 1), { start: 0, query: "" });
});
