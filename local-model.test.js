const test = require("node:test");
const assert = require("node:assert/strict");
const { train } = require("../local-model");
const examples = require("../training-data");

const model = train(examples);

test("retrieves an answer for a trained coding question", () => {
  const result = model.answer("Wie filtere ich eine Liste in JavaScript?");

  assert.equal(result.topic, "javascript-filter");
  assert.match(result.answer, /```js/);
});

test("classifies every authored training question", () => {
  for (const example of examples) {
    for (const question of example.questions) {
      assert.equal(model.answer(question).topic, example.id, question);
    }
  }
});

test("understands common aliases and asks for context when a query is vague", () => {
  assert.equal(model.answer("JS Array filtern").topic, "javascript-filter");
  assert.equal(model.answer("Python List Comprehension Beispiel").topic, "python-list-comprehension");
  assert.equal(model.answer("Wie filtere ich eine Liste in Python?").topic, "python-list-comprehension");
  assert.equal(model.answer("Wie filtere ich eine Liste?").topic, null);
  assert.equal(model.answer("Wie erstelle ich eine Funktion?").topic, null);
  assert.equal(model.answer("Python").topic, null);
  assert.match(model.answer("Python").answer, /Programmiersprache/);
  assert.equal(model.answer("Python").confidence, 0);
  assert.equal(model.answer("Python").canTrain, false);
  assert.equal(model.answer("Wie filtere ich eine Liste?").canTrain, false);
  assert.equal(model.answer("Python nonsense").topic, null);
});

test("does not invent an answer for an unknown question", () => {
  const result = model.answer("Wie wird morgen das Wetter in Berlin?");

  assert.equal(result.topic, null);
  assert.equal(result.canTrain, true);
  assert.match(result.answer, /kein passendes Beispiel im Grundmodell/);
});

test("applies concise and friendly answer preferences", () => {
  const result = model.answer("JavaScript Array filter Beispiel", {
    detail: "concise",
    tone: "friendly",
  });

  assert.match(result.answer, /^Gern!/);
  assert.doesNotMatch(result.answer, /```/);
});
