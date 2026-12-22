const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,23}$/;
const LEGACY_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function accountUsername(user) {
  if (!user || typeof user !== "object") return "";
  if (typeof user.username === "string" && user.username.trim()) {
    return user.username.trim().toLowerCase();
  }
  if (typeof user.email === "string") {
    return user.email.split("@", 1)[0].trim().toLowerCase();
  }
  return "";
}

function findUserByLogin(users, identifier) {
  const normalized = String(identifier).trim().toLowerCase();
  const usernameMatches = users.filter((user) => accountUsername(user) === normalized);
  if (usernameMatches.length === 1) return usernameMatches[0];
  if (usernameMatches.length > 1) return null;
  const legacyEmailMatches = users.filter(
    (user) => user && typeof user.email === "string" && user.email.trim().toLowerCase() === normalized
  );
  return legacyEmailMatches.length === 1 ? legacyEmailMatches[0] : null;
}

function isConfiguredAdmin(user, configuredUsername, legacyAdminEmail) {
  if (!user || typeof user !== "object") return false;
  const username = accountUsername(user);
  const legacyEmail = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  const normalizedAdminUsername = String(configuredUsername || "").trim().toLowerCase();
  const normalizedLegacyEmail = String(legacyAdminEmail || "").trim().toLowerCase();
  return Boolean(
    (normalizedAdminUsername && username === normalizedAdminUsername) ||
    (normalizedLegacyEmail && (
      legacyEmail === normalizedLegacyEmail ||
      username === normalizedLegacyEmail.split("@", 1)[0]
    ))
  );
}

module.exports = {
  USERNAME_PATTERN,
  LEGACY_EMAIL_PATTERN,
  accountUsername,
  findUserByLogin,
  isConfiguredAdmin,
};
