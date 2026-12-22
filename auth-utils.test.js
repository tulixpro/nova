const test = require("node:test");
const assert = require("node:assert/strict");
const {
  USERNAME_PATTERN,
  accountUsername,
  findUserByLogin,
  isConfiguredAdmin,
} = require("../auth-utils");

test("validates new usernames and derives names for legacy email accounts", () => {
  assert.equal(USERNAME_PATTERN.test("nova_user-1"), true);
  assert.equal(USERNAME_PATTERN.test("ab"), false);
  assert.equal(USERNAME_PATTERN.test("bad name"), false);
  assert.equal(accountUsername({ username: "Nova_User" }), "nova_user");
  assert.equal(accountUsername({ email: "Felix@example.test" }), "felix");
});

test("finds legacy accounts by username or old email without guessing duplicate names", () => {
  const first = { id: "1", email: "felix@one.test" };
  const second = { id: "2", email: "felix@two.test" };
  const users = [first, second, { id: "3", username: "nova_user" }];

  assert.equal(findUserByLogin(users, "nova_user").id, "3");
  assert.equal(findUserByLogin(users, "felix"), null);
  assert.equal(findUserByLogin(users, "felix@one.test").id, "1");
});

test("supports username-based and legacy admin configuration", () => {
  assert.equal(isConfiguredAdmin({ username: "nova_admin" }, "NOVA_ADMIN", ""), true);
  assert.equal(isConfiguredAdmin({ username: "felix" }, "", "felix@example.test"), true);
  assert.equal(isConfiguredAdmin({ email: "felix@example.test" }, "", "felix@example.test"), true);
  assert.equal(isConfiguredAdmin({ username: "ordinary_user" }, "nova_admin", ""), false);
});
