import assert from "node:assert/strict";
import { test } from "node:test";
import "./todo.js";

const { Todo } = globalThis;
const milk = { id: "1", text: "Buy milk", done: false };
const bins = { id: "2", text: "Take out bins", done: true };

test("add trims the text and keeps the old list unchanged", () => {
  const before = [milk];
  const { tasks, error } = Todo.add(before, "  Call   the  bank ", "3");
  assert.equal(error, "");
  assert.deepEqual(tasks[1], { id: "3", text: "Call the bank", done: false });
  assert.equal(before.length, 1);
});

test("add refuses empty, too long and duplicate open tasks", () => {
  assert.match(Todo.add([], "   ", "1").error, /Write something/);
  assert.match(Todo.add([], "x".repeat(121), "1").error, /120/);
  assert.match(Todo.add([milk], "buy MILK", "3").error, /already/);
});

test("a finished task can be added again", () => {
  assert.equal(Todo.add([bins], "Take out bins", "3").tasks.length, 2);
});

test("toggle and remove touch only the given task", () => {
  assert.deepEqual(Todo.toggle([milk, bins], "1"), [{ ...milk, done: true }, bins]);
  assert.deepEqual(Todo.remove([milk, bins], "1"), [bins]);
  assert.deepEqual(Todo.remove([milk], "unknown"), [milk]);
});

test("filter", () => {
  assert.deepEqual(Todo.filter([milk, bins], "open"), [milk]);
  assert.deepEqual(Todo.filter([milk, bins], "done"), [bins]);
  assert.deepEqual(Todo.filter([milk, bins], "all"), [milk, bins]);
});

test("summary", () => {
  assert.equal(Todo.summary([]), "Nothing here yet.");
  assert.equal(Todo.summary([milk, bins]), "1 of 2 still open");
  assert.equal(Todo.summary([bins]), "All done.");
});

test("parse survives missing and broken data", () => {
  assert.deepEqual(Todo.parse(null), []);
  assert.deepEqual(Todo.parse("{oops"), []);
  assert.deepEqual(Todo.parse('{"a":1}'), []);
  assert.deepEqual(Todo.parse(JSON.stringify([milk, null, { id: 5 }])), [milk]);
});
