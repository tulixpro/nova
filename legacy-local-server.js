const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { train } = require("./local-model");
const {
  USERNAME_PATTERN,
  LEGACY_EMAIL_PATTERN,
  accountUsername,
  findUserByLogin,
  isConfiguredAdmin,
} = require("./auth-utils");
const trainingExamples = require("./training-data");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const MAX_BODY_BYTES = 512 * 1024;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function readEnvFile() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.prototype.hasOwnProperty.call(process.env, match[1])) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

readEnvFile();

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("PORT muss eine ganze Zahl zwischen 1 und 65535 sein.");
}
const SECURE_COOKIES = process.env.NODE_ENV === "production";
const ADMIN_USERNAME = (process.env.NOVA_ADMIN_USERNAME || "").trim().toLowerCase();
const LEGACY_ADMIN_EMAIL = (process.env.NOVA_ADMIN_EMAIL || "").trim().toLowerCase();
const LOCAL_MODEL_ID = "nova-local";
const localModel = train(trainingExamples);
const models = [{
  id: LOCAL_MODEL_ID,
  name: "Nova Local",
  detail: `Eigenes Modell · ${localModel.trainingExamples} Code-Themen`,
}];

const sessions = new Map();
const limits = new Map();
const inFlight = new Set();
const RATE_WINDOW_MS = 60 * 1000;
const AUTH_LIMIT = { count: 8, window: 15 * 60 * 1000 };
const CHAT_LIMIT = { count: 12, window: RATE_WINDOW_MS };
const PREMIUM_CHAT_LIMIT = { count: 40, window: RATE_WINDOW_MS };
const authAttempts = new Map();
function validateChatPreferences(preferences) {
  if (preferences === undefined) return true;
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) return false;
  return ["concise", "balanced", "detailed"].includes(preferences.detail) &&
    ["professional", "friendly"].includes(preferences.tone);
}

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadUsers() {
  if (!fs.existsSync(USERS_FILE)) return [];
  const parsed = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("data/users.json hat ein ungültiges Format.");
  return parsed;
}

let users = loadUsers();

function saveUsers() {
  const temporaryFile = `${USERS_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(temporaryFile, USERS_FILE);
}

function loadSettings() {
  const defaults = {
    maintenanceEnabled: false,
    maintenanceMessage: "Nova ist kurz wegen Wartungsarbeiten nicht verfügbar. Bitte versuche es später erneut.",
  };
  if (!fs.existsSync(SETTINGS_FILE)) return defaults;
  const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
    throw new Error("data/settings.json hat ein ungültiges Format.");
  }
  return {
    maintenanceEnabled: saved.maintenanceEnabled === true,
    maintenanceMessage:
      typeof saved.maintenanceMessage === "string" && saved.maintenanceMessage.trim()
        ? saved.maintenanceMessage.slice(0, 500)
        : defaults.maintenanceMessage,
  };
}

function saveSettings(nextSettings) {
  const temporaryFile = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(nextSettings, null, 2), { mode: 0o600 });
  fs.renameSync(temporaryFile, SETTINGS_FILE);
}

let settings = loadSettings();
if (ADMIN_USERNAME || LEGACY_ADMIN_EMAIL) {
  const configuredAdmin = users.find(
    (user) => isConfiguredAdmin(user, ADMIN_USERNAME, LEGACY_ADMIN_EMAIL)
  );
  if (configuredAdmin && !configuredAdmin.isAdmin) {
    configuredAdmin.isAdmin = true;
    saveUsers();
  }
}

function publicUser(user) {
  return {
    id: user.id,
    username: accountUsername(user),
    isAdmin: user.isAdmin === true,
    isPremium: user.isPremium === true,
    isBanned: user.isBanned === true,
    createdAt: user.createdAt,
  };
}

function sendJson(response, status, data, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders,
  });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let rejected = false;
    request.on("data", (chunk) => {
      if (rejected) return;
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        rejected = true;
        reject(Object.assign(new Error("Die Anfrage ist zu groß."), { status: 413 }));
      }
    });
    request.on("end", () => {
      if (rejected) return;
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Ungültige JSON-Anfrage."), { status: 400 }));
      }
    });
    request.on("error", (error) => {
      if (!rejected) reject(error);
    });
  });
}

function parseCookies(header = "") {
  return Object.fromEntries(
    header.split(";").map((part) => {
      const separator = part.indexOf("=");
      if (separator < 0) return ["", ""];
      const value = part.slice(separator + 1).trim();
      try {
        return [part.slice(0, separator).trim(), decodeURIComponent(value)];
      } catch {
        return [part.slice(0, separator).trim(), ""];
      }
    }).filter(([key]) => key)
  );
}

function currentSession(request) {
  const token = parseCookies(request.headers.cookie).nova_session;
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { token, session };
}

function requireSession(request, response) {
  const current = currentSession(request);
  if (!current) {
    sendJson(response, 401, { error: "Bitte melde dich zuerst an." });
    return null;
  }
  const user = users.find((item) => item.id === current.session.userId);
  if (!user) {
    sendJson(response, 401, { error: "Dein Konto wurde nicht gefunden. Bitte melde dich erneut an." });
    return null;
  }
  if (user.isBanned === true) {
    sendJson(response, 403, { error: "Dieses Konto wurde gesperrt. Wende dich an den Nova-Administrator." });
    return null;
  }
  return { ...current, user };
}

function requireAdmin(request, response) {
  const current = requireSession(request, response);
  if (!current) return null;
  if (current.user.isAdmin !== true) {
    sendJson(response, 403, { error: "Nur Administratoren dürfen diese Einstellung ändern." });
    return null;
  }
  return current;
}

function originIsAllowed(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(request.headers.host || "").toLowerCase();
  } catch {
    return false;
  }
}

function consumeLimit(map, key, policy) {
  const now = Date.now();
  const bucket = (map.get(key) || []).filter((timestamp) => now - timestamp < policy.window);
  if (bucket.length >= policy.count) {
    map.set(key, bucket);
    return Math.max(1, Math.ceil((policy.window - (now - bucket[0])) / 1000));
  }
  bucket.push(now);
  map.set(key, bucket);
  return 0;
}

function passwordDigest(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function makeSessionCookie(token, maxAge) {
  const secure = SECURE_COOKIES ? "; Secure" : "";
  return `nova_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function makeSession(user, response) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
  response.setHeader(
    "Set-Cookie",
    makeSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000))
  );
}

async function handleAuth(request, response, pathname) {
  const ip = request.socket.remoteAddress || "unknown";
  const retryAfter = consumeLimit(authAttempts, ip, AUTH_LIMIT);
  if (retryAfter) {
    sendJson(response, 429, { error: "Zu viele Versuche. Bitte warte kurz und versuche es erneut." }, { "Retry-After": String(retryAfter) });
    return;
  }

  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message });
    return;
  }

  if (!payload || typeof payload.username !== "string" || typeof payload.password !== "string") {
    sendJson(response, 400, { error: "Bitte gib Benutzernamen und Passwort ein." });
    return;
  }
  const username = payload.username.trim().toLowerCase();
  const password = payload.password;
  const legacyEmailLogin = pathname === "/api/auth/login" && LEGACY_EMAIL_PATTERN.test(username);
  if (
    username.length > 254 ||
    (!USERNAME_PATTERN.test(username) && !legacyEmailLogin)
  ) {
    sendJson(response, 400, { error: "Der Benutzername muss 3 bis 24 Zeichen haben und mit einem Buchstaben oder einer Zahl beginnen." });
    return;
  }
  if (password.length < 1 || password.length > 128) {
    sendJson(response, 400, { error: "Das Passwort muss höchstens 128 Zeichen lang sein." });
    return;
  }

  if (pathname === "/api/auth/register") {
    if (!USERNAME_PATTERN.test(username)) {
      sendJson(response, 400, { error: "Benutzernamen dürfen 3 bis 24 Zeichen lang sein und Buchstaben, Zahlen, Punkt, Bindestrich oder Unterstrich enthalten." });
      return;
    }
    if (settings.maintenanceEnabled) {
      sendJson(response, 503, { error: "Wartungsmodus ist aktiv. Neue Konten sind vorübergehend deaktiviert." });
      return;
    }
    if (password.length < 10 || password.length > 128) {
      sendJson(response, 400, { error: "Dein Passwort muss 10 bis 128 Zeichen lang sein." });
      return;
    }
    if (users.some((user) => accountUsername(user) === username)) {
      sendJson(response, 409, { error: "Dieser Benutzername ist bereits vergeben." });
      return;
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const user = {
      id: crypto.randomUUID(),
      username,
      salt,
      passwordHash: passwordDigest(password, salt),
      createdAt: new Date().toISOString(),
      isAdmin: isConfiguredAdmin({ username }, ADMIN_USERNAME, LEGACY_ADMIN_EMAIL),
      isPremium: false,
      isBanned: false,
    };
    users.push(user);
    try {
      saveUsers();
    } catch (error) {
      users.pop();
      console.error("Could not save Nova account:", error.message);
      sendJson(response, 500, { error: "Das Konto konnte nicht gespeichert werden. Prüfe Schreibrechte im Projektordner." });
      return;
    }
    makeSession(user, response);
    sendJson(response, 201, { user: publicUser(user) });
    return;
  }

  const user = findUserByLogin(users, username);
  const candidate = passwordDigest(password, user ? user.salt : "nova-invalid-login-salt");
  const expected = user ? user.passwordHash : "0".repeat(128);
  const valid = crypto.timingSafeEqual(Buffer.from(candidate, "hex"), Buffer.from(expected, "hex"));
  if (!user || !valid) {
    sendJson(response, 401, { error: "Benutzername oder Passwort ist falsch." });
    return;
  }
  if (user.isBanned === true) {
    sendJson(response, 403, { error: "Dieses Konto wurde gesperrt. Wende dich an den Nova-Administrator." });
    return;
  }
  makeSession(user, response);
  sendJson(response, 200, { user: publicUser(user) });
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 40) return false;
  let totalLength = 0;
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const previousMessage = messages[index - 1];
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      (index === 0 && message.role !== "user") ||
      (previousMessage && message.role === "assistant" && previousMessage.role === "assistant") ||
      typeof message.content !== "string" ||
      !message.content.trim() ||
      message.content.length > 8000
    ) {
      return false;
    }
    totalLength += message.content.length;
  }
  return totalLength <= 32000 && messages[messages.length - 1].role === "user";
}

async function handleChat(request, response) {
  const current = requireSession(request, response);
  if (!current) return;
  const user = current.user;
  if (settings.maintenanceEnabled && user.isAdmin !== true) {
    sendJson(response, 503, { error: settings.maintenanceMessage });
    return;
  }
  if (inFlight.has(user.id)) {
    sendJson(response, 429, { error: "Nova beantwortet gerade noch deine vorherige Nachricht." });
    return;
  }
  const retryAfter = consumeLimit(
    limits,
    user.id,
    user.isPremium === true ? PREMIUM_CHAT_LIMIT : CHAT_LIMIT
  );
  if (retryAfter) {
    sendJson(response, 429, { error: "Kurz durchatmen: Du sendest gerade sehr viele Nachrichten. Bitte warte einen Moment." }, { "Retry-After": String(retryAfter) });
    return;
  }

  inFlight.add(user.id);
  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    inFlight.delete(user.id);
    sendJson(response, error.status || 400, { error: error.message });
    return;
  }
  if (!payload || payload.modelId !== LOCAL_MODEL_ID) {
    inFlight.delete(user.id);
    sendJson(response, 400, { error: "Das lokale Nova-Modell ist nicht verfügbar." });
    return;
  }
  if (!validateMessages(payload.messages)) {
    inFlight.delete(user.id);
    sendJson(response, 400, { error: "Der Chatverlauf ist ungültig oder zu lang. Starte bitte einen neuen Chat." });
    return;
  }
  if (!validateChatPreferences(payload.preferences)) {
    inFlight.delete(user.id);
    sendJson(response, 400, { error: "Die Antwort-Einstellungen sind ungültig. Bitte lade die Seite neu." });
    return;
  }

  try {
    const question = payload.messages[payload.messages.length - 1].content;
    const result = localModel.answer(question, payload.preferences);
    sendJson(response, 200, {
      answer: result.answer,
      model: LOCAL_MODEL_ID,
      confidence: result.confidence,
      topic: result.topic,
      canTrain: result.canTrain === true,
    });
  } catch (error) {
    console.error("Nova local model failed:", error.message);
    sendJson(response, 500, { error: "Das lokale Nova-Modell konnte nicht antworten." });
  } finally {
    inFlight.delete(user.id);
  }
}

function serveStatic(response, pathname) {
  const fileName = pathname === "/" ? "index.html" : path.basename(pathname);
  if (!Object.prototype.hasOwnProperty.call(MIME_TYPES, path.extname(fileName))) {
    response.writeHead(404);
    response.end("Nicht gefunden");
    return;
  }
  fs.readFile(path.join(PUBLIC_DIR, fileName), (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Nicht gefunden");
      return;
    }
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(fileName)],
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    response.end(content);
  });
}

async function handleAdminSettings(request, response) {
  const current = requireAdmin(request, response);
  if (!current) return;

  if (request.method === "GET") {
    sendJson(response, 200, {
      maintenanceEnabled: settings.maintenanceEnabled,
      maintenanceMessage: settings.maintenanceMessage,
      counts: {
        users: users.length,
        premium: users.filter((user) => user.isPremium === true).length,
        banned: users.filter((user) => user.isBanned === true).length,
      },
    });
    return;
  }
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "Methode nicht erlaubt." });
    return;
  }

  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message });
    return;
  }
  if (
    !payload ||
    typeof payload.maintenanceEnabled !== "boolean" ||
    typeof payload.maintenanceMessage !== "string" ||
    payload.maintenanceMessage.trim().length < 3 ||
    payload.maintenanceMessage.length > 500
  ) {
    sendJson(response, 400, { error: "Prüfe den Wartungstext." });
    return;
  }
  const nextSettings = {
    maintenanceEnabled: payload.maintenanceEnabled,
    maintenanceMessage: payload.maintenanceMessage.trim(),
  };
  try {
    saveSettings(nextSettings);
  } catch (error) {
    console.error("Could not save Nova settings:", error.message);
    sendJson(response, 500, { error: "Die Einstellungen konnten nicht gespeichert werden. Prüfe Schreibrechte." });
    return;
  }
  settings = nextSettings;
  sendJson(response, 200, { success: true, settings: nextSettings });
}

async function handleAdminUsers(request, response, pathname) {
  const current = requireAdmin(request, response);
  if (!current) return;

  if (request.method === "GET" && pathname === "/api/admin/users") {
    sendJson(response, 200, {
      users: users
        .slice()
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
        .map(publicUser),
    });
    return;
  }
  const match = pathname.match(/^\/api\/admin\/users\/([a-f0-9-]+)$/i);
  if (request.method !== "POST" || !match) {
    sendJson(response, 404, { error: "Admin-Endpunkt nicht gefunden." });
    return;
  }
  const user = users.find((item) => item.id === match[1]);
  if (!user) {
    sendJson(response, 404, { error: "Dieses Konto wurde nicht gefunden." });
    return;
  }
  if (user.isAdmin === true || user.id === current.user.id) {
    sendJson(response, 403, { error: "Administratorkonten können hier nicht gesperrt oder verändert werden." });
    return;
  }

  let payload;
  try {
    payload = await readJson(request);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.message });
    return;
  }
  if (!payload || typeof payload.isBanned !== "boolean" || typeof payload.isPremium !== "boolean") {
    sendJson(response, 400, { error: "Ungültige Kontoeinstellungen." });
    return;
  }

  const previous = { isBanned: user.isBanned, isPremium: user.isPremium };
  user.isBanned = payload.isBanned;
  user.isPremium = payload.isPremium;
  try {
    saveUsers();
  } catch (error) {
    Object.assign(user, previous);
    console.error("Could not update Nova account:", error.message);
    sendJson(response, 500, { error: "Das Konto konnte nicht aktualisiert werden." });
    return;
  }
  sendJson(response, 200, { user: publicUser(user) });
}

const server = http.createServer(async (request, response) => {
  let pathname;
  try {
    pathname = new URL(request.url, `http://${request.headers.host || HOST}`).pathname;
  } catch {
    sendJson(response, 400, { error: "Ungültige Adresse." });
    return;
  }

  if (pathname.startsWith("/api/") && !originIsAllowed(request)) {
    sendJson(response, 403, { error: "Anfrage von einer anderen Website blockiert." });
    return;
  }
  if (request.method === "GET" && pathname === "/healthz") {
    sendJson(response, 200, { status: "ok", localModelReady: true });
    return;
  }
  if (request.method === "GET" && pathname === "/api/status") {
    sendJson(response, 200, {
      localModelReady: true,
      trainingExamples: localModel.trainingExamples,
      models: models.map(({ id, name, detail }) => ({ id, name, detail })),
      maintenance: {
        enabled: settings.maintenanceEnabled,
        message: settings.maintenanceMessage,
      },
    });
    return;
  }
  if (request.method === "GET" && pathname === "/api/auth/me") {
    const current = requireSession(request, response);
    if (!current) return;
    sendJson(response, 200, { user: publicUser(current.user), models: models.map(({ id, name, detail }) => ({ id, name, detail })) });
    return;
  }
  if (request.method === "POST" && ["/api/auth/login", "/api/auth/register"].includes(pathname)) {
    await handleAuth(request, response, pathname);
    return;
  }
  if (request.method === "POST" && pathname === "/api/auth/logout") {
    const current = currentSession(request);
    if (current) sessions.delete(current.token);
    response.setHeader("Set-Cookie", makeSessionCookie("", 0));
    sendJson(response, 200, { success: true });
    return;
  }
  if (request.method === "POST" && pathname === "/api/chat") {
    await handleChat(request, response);
    return;
  }
  if (pathname === "/api/admin/settings") {
    await handleAdminSettings(request, response);
    return;
  }
  if (pathname === "/api/admin/users" || pathname.startsWith("/api/admin/users/")) {
    await handleAdminUsers(request, response, pathname);
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API-Endpunkt nicht gefunden." });
    return;
  }
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Methode nicht erlaubt." });
    return;
  }
  serveStatic(response, pathname);
});

function shutdown(signal) {
  console.log(`${signal} empfangen; Nova wird heruntergefahren.`);
  const forceTimer = setTimeout(() => {
    console.error("Nova konnte nicht rechtzeitig herunterfahren.");
    process.exit(1);
  }, 10000);
  forceTimer.unref();
  server.close((error) => {
    clearTimeout(forceTimer);
    if (error) {
      console.error("Fehler beim Herunterfahren von Nova:", error.message);
      process.exitCode = 1;
      return;
    }
    console.log("Nova wurde sauber heruntergefahren.");
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
server.on("error", (error) => {
  console.error("Nova konnte den Server nicht starten:", error.message);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const listeningPort = address && typeof address === "object" ? address.port : PORT;
  if (HOST === "0.0.0.0" || HOST === "::") {
    console.log(`Nova lauscht auf allen Netzwerkschnittstellen (Port ${listeningPort}).`);
  } else {
    const urlHost = HOST.includes(":") ? `[${HOST}]` : HOST;
    console.log(`Nova läuft auf http://${urlHost}:${listeningPort}`);
  }
  console.log(`Nova Local trainiert: ${localModel.trainingExamples} Beispiele, ${localModel.trainedQuestions} Fragen.`);
});
