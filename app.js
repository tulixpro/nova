const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const messagesElement = document.querySelector("#messages");
const welcome = document.querySelector("#welcome");
const sendButton = document.querySelector("#send-button");
const historyElement = document.querySelector("#chat-history");
const statusElement = document.querySelector("#connection-status");
const statusLabel = document.querySelector("#status-label");
const toast = document.querySelector("#toast");
const sidebar = document.querySelector("#sidebar");
const scrim = document.querySelector("#mobile-scrim");
const historySearch = document.querySelector("#history-search");
const exportButton = document.querySelector("#export-chat");
const appShell = document.querySelector("#app-shell");
const authScreen = document.querySelector("#auth-screen");
const authForm = document.querySelector("#auth-form");
const authError = document.querySelector("#auth-error");
const authTitle = document.querySelector("#auth-title");
const authDescription = document.querySelector("#auth-description");
const authSubmit = document.querySelector("#auth-submit");
const authToggle = document.querySelector("#auth-toggle");
const authSwitch = document.querySelector("#auth-switch");
const authUsername = document.querySelector("#auth-username");
const authUsernameHint = document.querySelector("#auth-username-hint");
const authPassword = document.querySelector("#auth-password");
const recoveryDialog = document.querySelector("#recovery-dialog");
const recoveryCodeElement = document.querySelector("#recovery-code");
const setupNotice = document.querySelector("#setup-notice");
const startupScreen = document.querySelector("#startup-screen");
const modelPicker = document.querySelector("#model-picker");
const settingsDialog = document.querySelector("#settings-dialog");
const preferencesForm = document.querySelector("#preferences-form");
const trainingQuestionsInput = document.querySelector("#training-questions");
const trainingAnswerInput = document.querySelector("#training-answer");
const trainingList = document.querySelector("#training-list");
const trainingCount = document.querySelector("#training-count");
const trainingSaveButton = document.querySelector("#training-save");
const trainingCancelEditButton = document.querySelector("#training-cancel-edit");
const maintenanceScreen = document.querySelector("#maintenance-screen");
const maintenanceMessage = document.querySelector("#maintenance-message");
const adminDashboard = document.querySelector("#admin-dashboard");
const adminUsers = document.querySelector("#admin-users");

let conversations = [];
let activeId = null;
let busy = false;
let toastTimer;
let currentUser = null;
let modelOptions = [];
let authMode = "login";
let storageKey = "";
let maintenanceState = { enabled: false, message: "" };
let personalTraining = [];
let editingTrainingId = null;
const API_BASE_URL = `${window.location.origin}/api`;
const SESSION_TOKEN_KEY = "nova-remote-session";
let sessionToken = null;
const launchWithNewChat = new URLSearchParams(window.location.search).get("new") === "1";
const MAX_PERSONAL_EXAMPLES = 50;
const MAX_TRAINING_QUESTIONS = 8;
const MAX_TRAINING_QUESTION_LENGTH = 200;
const MAX_TRAINING_ANSWER_LENGTH = 2000;
const PERSONAL_TRAINING_STOP_WORDS = new Set([
  "aber", "auch", "auf", "aus", "bei", "bitte", "das", "dass", "dem", "den", "der", "des",
  "die", "du", "ein", "eine", "einer", "eines", "er", "es", "fur", "ich", "im", "in", "ist",
  "kann", "kannst", "mit", "mir", "mochte", "mochtest", "nach", "und", "oder", "was", "wer",
  "wie", "wir", "zu",
]);
const DEFAULT_RESPONSE_PREFERENCES = {
  detail: "balanced",
  tone: "professional",
};
let responsePreferences = { ...DEFAULT_RESPONSE_PREFERENCES };

try {
  sessionToken = localStorage.getItem(SESSION_TOKEN_KEY) || null;
} catch {
  sessionToken = null;
}

async function fetchWithTimeout(url, timeoutMs = 8000, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function apiFetch(path, options = {}) {
  const { timeoutMs = 8000, ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers || {});
  if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);
  return fetchWithTimeout(`${API_BASE_URL}${path}`, timeoutMs, {
    ...requestOptions,
    headers,
  });
}

async function loadRemoteModels() {
  const response = await apiFetch("/preferences");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "KI-Modelle konnten nicht geladen werden.");
  setModels((result.models || []).map((id) => ({
    id,
    name: id === "openai/gpt-oss-20b" ? "Nova 1.0" : id,
    detail: "NOVA CORE · Groq",
  })));
}

function clearSessionToken() {
  sessionToken = null;
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    showToast("Die Sitzung konnte im Browser nicht vollständig entfernt werden.");
  }
}

async function solveAuthChallenge() {
  const response = await apiFetch("/auth/challenge");
  const challenge = await response.json();
  if (!response.ok || typeof challenge.token !== "string" ||
      typeof challenge.nonce !== "string" ||
      !Number.isInteger(challenge.difficulty) ||
      challenge.difficulty < 0 || challenge.difficulty > 5) {
    throw new Error(challenge.error || "Die Sicherheitsprüfung konnte nicht gestartet werden.");
  }

  const prefix = "0".repeat(challenge.difficulty);
  const encoder = new TextEncoder();
  for (let solution = 0; solution < 1_000_000; solution += 1) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`${challenge.nonce}:${solution}`)
    );
    const hex = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    if (hex.startsWith(prefix)) {
      return { challengeToken: challenge.token, challengeSolution: String(solution) };
    }
    if (solution % 256 === 255) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Die Sicherheitsprüfung konnte nicht abgeschlossen werden. Bitte erneut versuchen.");
}

function loadResponsePreferences(userId) {
  let saved = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(`nova-preferences-${userId}`) || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed;
  } catch {
    saved = {};
  }
  responsePreferences = {
    detail: ["concise", "balanced", "detailed"].includes(saved.detail)
      ? saved.detail
      : DEFAULT_RESPONSE_PREFERENCES.detail,
    tone: ["professional", "friendly"].includes(saved.tone)
      ? saved.tone
      : DEFAULT_RESPONSE_PREFERENCES.tone,
  };
}

function syncPreferenceForm() {
  document.querySelector("#response-detail").value = responsePreferences.detail;
  document.querySelector("#response-tone").value = responsePreferences.tone;
}

function normalizeTrainingQuestion(question) {
  return question.toLocaleLowerCase("de")
    .replace(/ä/g, "a")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function getTrainingWords(question) {
  return new Set(
    normalizeTrainingQuestion(question)
      .split(" ")
      .filter((word) => word.length > 1 && !PERSONAL_TRAINING_STOP_WORDS.has(word))
  );
}

function loadPersonalTraining(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(`nova-training-${userId}`) || "[]");
    if (!Array.isArray(saved)) throw new Error("ungültiges Format");
    const valid = saved.filter((example) =>
      example &&
      typeof example.id === "string" &&
      Array.isArray(example.questions) &&
      example.questions.length > 0 &&
      example.questions.length <= MAX_TRAINING_QUESTIONS &&
      example.questions.every((question) =>
        typeof question === "string" &&
        question.trim().length > 0 &&
        question.trim().length <= MAX_TRAINING_QUESTION_LENGTH
      ) &&
      typeof example.answer === "string" &&
      example.answer.trim().length > 0 &&
      example.answer.length <= MAX_TRAINING_ANSWER_LENGTH
    ).slice(0, MAX_PERSONAL_EXAMPLES);
    if (valid.length !== saved.length) showToast("Ungültige oder zu viele Trainingsbeispiele wurden übersprungen.");
    return valid;
  } catch {
    showToast("Deine Trainingsbeispiele konnten nicht gelesen werden.");
    return [];
  }
}

function savePersonalTraining(nextExamples) {
  if (!currentUser) return false;
  try {
    localStorage.setItem(`nova-training-${currentUser.id}`, JSON.stringify(nextExamples));
    personalTraining = nextExamples;
    renderPersonalTraining();
    return true;
  } catch {
    showToast("Die Trainingsbeispiele konnten im Browser nicht gespeichert werden.");
    return false;
  }
}

function resetTrainingEditor() {
  editingTrainingId = null;
  trainingQuestionsInput.value = "";
  trainingAnswerInput.value = "";
  trainingSaveButton.innerHTML = "Beispiel speichern <span>→</span>";
  trainingCancelEditButton.hidden = true;
}

function renderPersonalTraining() {
  trainingCount.textContent = `${personalTraining.length} / ${MAX_PERSONAL_EXAMPLES}`;
  trainingList.replaceChildren();
  if (personalTraining.length === 0) {
    const empty = document.createElement("p");
    empty.className = "training-empty";
    empty.textContent = "Noch keine eigenen Beispiele gespeichert.";
    trainingList.append(empty);
    return;
  }
  for (const example of personalTraining) {
    const item = document.createElement("article");
    item.className = "training-item";
    const title = document.createElement("strong");
    title.className = "training-item-title";
    title.textContent = example.questions[0];
    item.append(title);
    if (example.questions.length > 1) {
      const variants = document.createElement("span");
      variants.className = "training-item-variants";
      variants.textContent = `${example.questions.length - 1} alternative ${example.questions.length === 2 ? "Frage" : "Fragen"}`;
      item.append(variants);
    }
    const answer = document.createElement("span");
    answer.className = "training-item-answer";
    answer.textContent = example.answer.length > 140 ? `${example.answer.slice(0, 140)}…` : example.answer;
    item.append(answer);

    const actions = document.createElement("div");
    actions.className = "training-item-actions";
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.textContent = "Bearbeiten";
    editButton.addEventListener("click", () => {
      editingTrainingId = example.id;
      trainingQuestionsInput.value = example.questions.join("\n");
      trainingAnswerInput.value = example.answer;
      trainingSaveButton.innerHTML = "Änderungen speichern <span>→</span>";
      trainingCancelEditButton.hidden = false;
      trainingQuestionsInput.focus();
    });
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Löschen";
    deleteButton.addEventListener("click", () => {
      if (!window.confirm(`Trainingsbeispiel „${example.questions[0]}“ löschen?`)) return;
      const nextExamples = personalTraining.filter((itemToKeep) => itemToKeep.id !== example.id);
      if (savePersonalTraining(nextExamples)) {
        if (editingTrainingId === example.id) resetTrainingEditor();
        showToast("Trainingsbeispiel gelöscht.");
      }
    });
    actions.append(editButton, deleteButton);
    item.append(actions);
    trainingList.append(item);
  }
}

function findPersonalAnswer(question) {
  const normalizedQuery = normalizeTrainingQuestion(question);
  if (!normalizedQuery) return null;
  const exactMatches = personalTraining.filter((example) =>
    example.questions.some((savedQuestion) => normalizeTrainingQuestion(savedQuestion) === normalizedQuery)
  );
  if (exactMatches.length > 0) {
    return exactMatches.every((example) => example.answer === exactMatches[0].answer)
      ? exactMatches[0].answer
      : null;
  }

  const queryWords = getTrainingWords(question);
  if (queryWords.size < 2) return null;
  let bestExample = null;
  let bestScore = 0;
  let ambiguous = false;
  for (const example of personalTraining) {
    for (const savedQuestion of example.questions) {
      const savedWords = getTrainingWords(savedQuestion);
      if (savedWords.size < 2) continue;
      const overlap = [...queryWords].filter((word) => savedWords.has(word)).length;
      const unionSize = queryWords.size + savedWords.size - overlap;
      const containment = overlap / Math.min(queryWords.size, savedWords.size);
      const score = Math.max(overlap / unionSize, containment * 0.8);
      if (score > bestScore + 0.001) {
        bestExample = example;
        bestScore = score;
        ambiguous = false;
      } else if (Math.abs(score - bestScore) <= 0.001 && bestExample && bestExample.answer !== example.answer) {
        ambiguous = true;
      }
    }
  }
  return bestScore >= 0.78 && !ambiguous ? bestExample.answer : null;
}

function loadConversations(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(saved)) {
      showToast("Der gespeicherte Chatverlauf hat ein ungültiges Format.");
      return [];
    }
    const valid = saved.filter((item) =>
      item &&
      typeof item.id === "string" &&
      typeof item.title === "string" &&
      Array.isArray(item.messages) &&
      item.messages.every((message) =>
        message &&
        ["user", "assistant"].includes(message.role) &&
        typeof message.content === "string"
      )
    );
    if (valid.length !== saved.length) showToast("Einige gespeicherte Chats waren ungültig und wurden übersprungen.");
    return valid;
  } catch {
    showToast("Der gespeicherte Chatverlauf konnte nicht gelesen werden.");
    return [];
  }
}

function applyMaintenanceView() {
  if (!currentUser || currentUser.isAdmin) return;
  if (maintenanceState.enabled) {
    maintenanceMessage.textContent = maintenanceState.message;
    maintenanceScreen.hidden = false;
    authScreen.hidden = true;
    appShell.hidden = true;
    adminDashboard.hidden = true;
    return;
  }
  if (!maintenanceScreen.hidden) {
    maintenanceScreen.hidden = true;
    authScreen.hidden = true;
    appShell.hidden = false;
  }
}

function saveConversations() {
  if (!storageKey) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(conversations.slice(0, 30)));
  } catch {
    showToast("Der Chatverlauf konnte nicht gespeichert werden.");
  }
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatMessage(text) {
  let tokenPrefix = "\u0000NOVA_CODE_BLOCK_";
  while (text.includes(tokenPrefix)) tokenPrefix = `\u0000${tokenPrefix}`;
  const escaped = escapeHtml(text);
  const codeBlocks = [];
  let formatted = escaped.replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_, language, code) => {
    const token = `${tokenPrefix}${codeBlocks.length}\u0000`;
    codeBlocks.push(`<pre><code>${code.trim()}</code></pre>`);
    return token;
  });
  formatted = formatted.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  formatted = formatted.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  formatted = formatted
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
  for (let index = 0; index < codeBlocks.length; index += 1) {
    formatted = formatted.replace(`${tokenPrefix}${index}\u0000`, codeBlocks[index]);
  }
  return formatted;
}

function createConversation() {
  const conversation = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: "Neuer Chat",
    modelId: modelPicker.value || "nova-local",
    messages: [],
    updatedAt: Date.now(),
  };
  conversations.unshift(conversation);
  activeId = conversation.id;
  saveConversations();
  render();
}

function renderHistory() {
  historyElement.replaceChildren();
  const query = historySearch.value.trim().toLocaleLowerCase("de");
  const visibleConversations = conversations.filter((conversation) =>
    !query ||
    conversation.title.toLocaleLowerCase("de").includes(query) ||
    conversation.messages.some((message) => message.content.toLocaleLowerCase("de").includes(query))
  );
  if (visibleConversations.length === 0) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = query ? "Keine passenden Chats." : "Noch keine Chats.";
    historyElement.append(empty);
  }
  for (const conversation of visibleConversations) {
    const row = document.createElement("div");
    row.className = "history-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = `history-item${conversation.id === activeId ? " active" : ""}`;
    button.title = conversation.title;
    button.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.2a6.8 6.8 0 1 0 6.8 6.8M10 3.2v4.3h4.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.6 3.4v3.2h-3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const title = document.createElement("span");
    title.textContent = conversation.title;
    button.append(title);
    button.addEventListener("click", () => {
      activeId = conversation.id;
      if (conversation.modelId && modelOptions.some((model) => model.id === conversation.modelId)) {
        modelPicker.value = conversation.modelId;
      }
      closeSidebar();
      render();
    });
    const renameButton = document.createElement("button");
    renameButton.type = "button";
    renameButton.className = "history-rename";
    renameButton.setAttribute("aria-label", `Chat umbenennen: ${conversation.title}`);
    renameButton.title = "Chat umbenennen";
    renameButton.textContent = "✎";
    renameButton.disabled = busy;
    renameButton.addEventListener("click", (event) => {
      event.stopPropagation();
      const requestedTitle = window.prompt("Neuer Chatname (maximal 60 Zeichen):", conversation.title);
      if (requestedTitle === null) return;
      const nextTitle = requestedTitle.trim();
      if (!nextTitle || nextTitle.length > 60) {
        showToast("Der Chatname muss 1 bis 60 Zeichen lang sein.");
        return;
      }
      conversation.title = nextTitle;
      saveConversations();
      render();
      showToast("Chat umbenannt.");
    });
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "history-delete";
    deleteButton.setAttribute("aria-label", `Chat löschen: ${conversation.title}`);
    deleteButton.title = "Chat löschen";
    deleteButton.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.5 6h11m-9.5 0 .6 10h7.8L15 6m-7-2h4l.7 2H7.3L8 4Zm1 5v4m2-4v4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    deleteButton.disabled = busy;
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!window.confirm(`„${conversation.title}“ wirklich löschen?`)) return;
      conversations = conversations.filter((item) => item.id !== conversation.id);
      if (activeId === conversation.id) {
        activeId = conversations[0]?.id || null;
        historySearch.value = "";
      }
      saveConversations();
      render();
      showToast("Chat gelöscht.");
    });
    row.append(button, renameButton, deleteButton);
    historyElement.append(row);
  }
}

function renderMessages() {
  const conversation = conversations.find((item) => item.id === activeId);
  const messages = conversation ? conversation.messages : [];
  const hasMessages = messages.length > 0;
  welcome.hidden = hasMessages;
  messagesElement.classList.toggle("visible", hasMessages);
  messagesElement.replaceChildren();

  messages.forEach((message, index) => {
    const canRetry = message.role === "user" && message.failed === true && index === messages.length - 1;
    const trainingQuestion = message.canTrain
      ? messages.slice(0, index).reverse().find((item) => item.role === "user")?.content || ""
      : "";
    messagesElement.append(makeMessage(
      message.role,
      message.content,
      canRetry,
      message.canTrain === true,
      trainingQuestion
    ));
  });
  if (busy) {
    const typing = makeMessage("assistant", "");
    typing.querySelector(".message-text").innerHTML =
      '<div class="typing-dots" aria-label="Nova schreibt"><span></span><span></span><span></span></div>';
    typing.dataset.typing = "true";
    messagesElement.append(typing);
  }
  requestAnimationFrame(() => {
    const conversationView = document.querySelector("#conversation");
    conversationView.scrollTop = conversationView.scrollHeight;
  });
}

function makeMessage(role, content, canRetry = false, canTrain = false, trainingQuestion = "") {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user" : "assistant"}`;
  const avatar = document.createElement("div");
  avatar.className = `avatar ${role === "user" ? "user-avatar" : "assistant-avatar"}`;
  avatar.textContent = role === "user" ? "F" : "✦";
  avatar.setAttribute("aria-hidden", "true");
  const body = document.createElement("div");
  body.className = "message-content";
  const name = document.createElement("div");
  name.className = "message-name";
  name.textContent = role === "user" ? "Du" : "Nova";
  const text = document.createElement("div");
  text.className = "message-text";
  text.innerHTML = formatMessage(content);
  body.append(name, text);
  if (role === "user" && canRetry) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.className = "retry-message-button";
    retryButton.textContent = "Erneut versuchen";
    retryButton.disabled = busy;
    retryButton.addEventListener("click", () => sendMessage(content, true));
    actions.append(retryButton);
    body.append(actions);
  }
  if (role === "assistant" && content) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "copy-message-button";
    copyButton.textContent = "Kopieren";
    copyButton.setAttribute("aria-label", "Nova-Antwort kopieren");
    copyButton.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
          throw new Error("Kopieren ist in diesem Browser nicht verfügbar.");
        }
        await navigator.clipboard.writeText(content);
        showToast("Antwort kopiert.");
      } catch {
        showToast("Kopieren ist nicht verfügbar. Öffne Nova über HTTPS oder localhost.");
      }
    });
    actions.append(copyButton);
    if (canTrain) {
      const trainButton = document.createElement("button");
      trainButton.type = "button";
      trainButton.className = "train-answer-button";
      trainButton.textContent = "Nova beibringen";
      trainButton.addEventListener("click", () => {
        resetTrainingEditor();
        renderPersonalTraining();
        const oneLineQuestion = trainingQuestion.replace(/\s+/g, " ").trim();
        if (oneLineQuestion.length <= MAX_TRAINING_QUESTION_LENGTH) {
          trainingQuestionsInput.value = oneLineQuestion;
          trainingAnswerInput.focus();
        } else {
          showToast(`Die Frage ist zu lang. Kürze sie auf höchstens ${MAX_TRAINING_QUESTION_LENGTH} Zeichen.`);
          trainingQuestionsInput.focus();
        }
        settingsDialog.showModal();
      });
      actions.append(trainButton);
    }
    body.append(actions);
  }
  article.append(avatar, body);
  return article;
}

function render() {
  renderHistory();
  renderMessages();
  const conversation = conversations.find((item) => item.id === activeId);
  exportButton.disabled = busy || !conversation || conversation.messages.length === 0;
}

function exportCurrentConversation() {
  const conversation = conversations.find((item) => item.id === activeId);
  if (!conversation || conversation.messages.length === 0) return;
  const title = conversation.title.replace(/[\r\n]+/g, " ").trim();
  const messages = conversation.messages.map((message) =>
    `### ${message.role === "user" ? "Du" : "Nova"}\n\n${message.content}`
  );
  const content = [`# ${title}`, "", `Modell: ${conversation.modelId}`, "", ...messages].join("\n\n");
  const filename = title
    .replace(/[\\/:*?"<>|]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60) || "nova-chat";
  try {
    const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Chat wurde exportiert.");
  } catch {
    showToast("Der Chat konnte nicht exportiert werden.");
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 4200);
}

function closeSidebar() {
  sidebar.classList.remove("open");
  scrim.classList.remove("visible");
}

async function checkStatus() {
  try {
    const response = await apiFetch("/status");
    const status = await response.json();
    if (!response.ok) throw new Error(status.error || "Serverstatus konnte nicht geladen werden.");
    const online = status.online === true && status.guardEmergencyMode !== true;
    setupNotice.hidden = online;
    statusElement.classList.toggle("connected", online);
    statusElement.classList.toggle("offline", !online);
    statusLabel.textContent = status.guardEmergencyMode
      ? "Server im Notfallmodus"
      : online ? "NOVA 1.0 verbunden" : "Server nicht verfügbar";
    statusElement.title = status.guardEmergencyMode
      ? status.notice || "Der Server befindet sich im Notfallmodus."
      : online ? "Nova 1.0 ist mit dem KI-Server verbunden." : "Der entfernte Server ist momentan nicht verfügbar.";
    try {
      const maintenanceResponse = await apiFetch("/maintenance");
      const maintenance = await maintenanceResponse.json();
      if (maintenanceResponse.ok && typeof maintenance.enabled === "boolean") {
        maintenanceState = maintenance;
        applyMaintenanceView();
      }
    } catch (error) {
      console.error("Wartungsstatus konnte nicht geladen werden:", error);
    }
    return status;
  } catch {
    statusElement.classList.add("offline");
    statusLabel.textContent = "Server nicht erreichbar";
    statusElement.title = "Der NOVA-1.0-Server ist nicht erreichbar.";
    setupNotice.hidden = false;
    return null;
  }
}

function setModels(models) {
  modelOptions = models;
  const previous = modelPicker.value;
  modelPicker.replaceChildren();
  for (const model of models) {
    const option = document.createElement("option");
    option.value = model.id;
    option.textContent = `${model.name} · ${model.detail}`;
    modelPicker.append(option);
  }
  let savedModel = "";
  if (currentUser) {
    try {
      savedModel = localStorage.getItem(`nova-model-${currentUser.id}`) || "";
    } catch {
      savedModel = "";
    }
  }
  const defaultModel = models[0]?.id || "";
  modelPicker.value = [savedModel, previous, defaultModel]
    .find((candidate) => models.some((model) => model.id === candidate)) || "";
}

function showAuthError(message) {
  authError.textContent = message;
  authError.hidden = !message;
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  authTitle.textContent = registering ? "Erstelle dein Konto." : "Schön, dass du da bist.";
  authDescription.textContent = registering
    ? "Wähle einen Benutzernamen und ein Passwort. Eine E-Mail-Adresse brauchst du nicht."
    : "Melde dich an und mach dort weiter, wo deine Ideen dich hinführen.";
  authSubmit.innerHTML = registering ? 'Konto erstellen <span>→</span>' : 'Anmelden <span>→</span>';
  authUsername.setAttribute("minlength", "3");
  authUsername.setAttribute("maxlength", "20");
  authUsername.setAttribute("pattern", "[A-Za-z0-9_]{3,20}");
  authUsername.placeholder = registering ? "z. B. nova_held" : "Dein Benutzername";
  authUsernameHint.hidden = !registering;
  authPassword.autocomplete = registering ? "new-password" : "current-password";
  authPassword.setAttribute("minlength", registering ? "10" : "1");
  authSwitch.innerHTML = registering ? "Schon ein Konto? " : "Noch kein Konto? ";
  authSwitch.append(authToggle);
  authToggle.textContent = registering ? "Anmelden" : "Konto erstellen";
  showAuthError("");
}

function enterApp(user) {
  currentUser = user;
  storageKey = `nova-conversations-${user.id}`;
  personalTraining = loadPersonalTraining(user.id);
  resetTrainingEditor();
  loadResponsePreferences(user.id);
  conversations = loadConversations(storageKey);
  activeId = launchWithNewChat ? null : conversations[0]?.id || null;
  const activeConversation = conversations.find((item) => item.id === activeId);
  if (activeConversation?.modelId && modelOptions.some((model) => model.id === activeConversation.modelId)) {
    modelPicker.value = activeConversation.modelId;
  }
  const firstLetter = user.username.slice(0, 1).toUpperCase();
  document.querySelector(".user-avatar").textContent = firstLetter;
  document.querySelector("#profile-name").textContent = user.username;
  document.querySelector("#profile-email").textContent = "NOVA-Konto";
  document.querySelector("#premium-badge").hidden = true;
  document.querySelector("#admin-open").hidden = true;
  authScreen.hidden = true;
  maintenanceScreen.hidden = true;
  appShell.hidden = false;
  applyMaintenanceView();
  render();
  input.focus();
}

async function checkSession() {
  if (!sessionToken) return;
  try {
    const response = await apiFetch("/me");
    if (!response.ok) {
      if (response.status === 403) {
        const result = await response.json();
        showAuthError(result.error || "Dieses Konto hat keinen Zugriff.");
      }
      if (response.status === 401) clearSessionToken();
      return;
    }
    const result = await response.json();
    if (!result.user || typeof result.user.username !== "string") {
      throw new Error("Der Server hat ein ungültiges Benutzerkonto geliefert.");
    }
    currentUser = result.user;
    await loadRemoteModels();
    enterApp({ ...result.user, isAdmin: result.user.role === "admin" });
  } catch (error) {
    currentUser = null;
    showAuthError(error.message || "Der NOVA-1.0-Server ist nicht erreichbar.");
  }
}

async function loadAdminDashboard() {
  try {
    const [settingsResponse, usersResponse, statusResponse] = await Promise.all([
      fetch("/api/admin/settings"),
      fetch("/api/admin/users"),
      fetch("/api/status"),
    ]);
    const settingsResult = await settingsResponse.json();
    const usersResult = await usersResponse.json();
    const status = await statusResponse.json();
    if (!settingsResponse.ok) throw new Error(settingsResult.error || "Admin-Einstellungen konnten nicht geladen werden.");
    if (!usersResponse.ok) throw new Error(usersResult.error || "Nutzerliste konnte nicht geladen werden.");
    if (!statusResponse.ok) throw new Error(status.error || "Serverstatus konnte nicht geladen werden.");

    document.querySelector("#maintenance-enabled").checked = settingsResult.maintenanceEnabled;
    document.querySelector("#maintenance-text").value = settingsResult.maintenanceMessage;
    document.querySelector("#admin-user-count").textContent = settingsResult.counts.users;
    document.querySelector("#admin-premium-count").textContent = settingsResult.counts.premium;
    document.querySelector("#admin-banned-count").textContent = settingsResult.counts.banned;
    document.querySelector("#admin-model-state").textContent = status.localModelReady
      ? `${status.trainingExamples} Themen`
      : "Nicht bereit";

    adminUsers.replaceChildren();
    for (const user of usersResult.users) {
      adminUsers.append(makeAdminUserRow(user));
    }
    adminDashboard.hidden = false;
  } catch (error) {
    showToast(error.message || "Das Admin-Dashboard konnte nicht geladen werden.");
  }
}

function makeAdminUserRow(user) {
  const row = document.createElement("tr");
  row.dataset.userId = user.id;
  row.dataset.premium = String(user.isPremium);
  row.dataset.banned = String(user.isBanned);

  const accountCell = document.createElement("td");
  const username = document.createElement("span");
  username.className = "admin-user-name";
  username.textContent = user.username;
  const created = document.createElement("span");
  created.className = "admin-user-date";
  const createdDate = new Date(user.createdAt);
  created.textContent = Number.isNaN(createdDate.getTime()) ? "Datum unbekannt" : createdDate.toLocaleDateString("de-DE");
  accountCell.append(username, created);

  const stateCell = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `admin-user-state${user.isBanned ? " banned" : user.isPremium ? " premium" : ""}`;
  badge.textContent = user.isAdmin ? "Admin" : user.isBanned ? "Gesperrt" : user.isPremium ? "Premium" : "Standard";
  stateCell.append(badge);

  const actionCell = document.createElement("td");
  if (user.isAdmin || user.id === currentUser?.id) {
    const protectedLabel = document.createElement("span");
    protectedLabel.className = "admin-user-date";
    protectedLabel.textContent = "Geschützt";
    actionCell.append(protectedLabel);
  } else {
    const actions = document.createElement("div");
    actions.className = "admin-user-actions";
    actions.append(
      makeUserAction(user, "premium", user.isPremium ? "Premium aus" : "Premium geben"),
      makeUserAction(user, "ban", user.isBanned ? "Entsperren" : "Bannen")
    );
    actionCell.append(actions);
  }
  row.append(accountCell, stateCell, actionCell);
  return row;
}

function makeUserAction(user, action, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `user-action${action === "ban" ? " ban-action" : ""}`;
  button.dataset.adminAction = action;
  button.textContent = label;
  button.setAttribute("aria-label", `${label}: ${user.username}`);
  return button;
}

function getRequestMessages(messages) {
  const recent = [];
  let totalLength = 0;
  const modelMessages = messages.filter((message) => message.personalTraining !== true);
  for (let index = modelMessages.length - 1; index >= 0 && recent.length < 40; index -= 1) {
    const message = modelMessages[index];
    const content = message.content.slice(0, 8000);
    if (totalLength + content.length > 32000) break;
    recent.push({ role: message.role, content });
    totalLength += content.length;
  }
  recent.reverse();
  if (recent[0]?.role === "assistant") recent.shift();
  return recent;
}

async function sendMessage(text, retry = false) {
  const message = text.trim();
  if (!message || busy || !currentUser) return;
  if (!activeId || !conversations.some((item) => item.id === activeId)) {
    createConversation();
  }
  const conversation = conversations.find((item) => item.id === activeId);
  conversation.modelId = modelPicker.value || conversation.modelId || "nova-local";
  let submittedMessage;
  if (retry) {
    submittedMessage = conversation.messages[conversation.messages.length - 1];
    if (
      !submittedMessage ||
      submittedMessage.role !== "user" ||
      submittedMessage.failed !== true ||
      submittedMessage.content !== message
    ) {
      return;
    }
  } else {
    submittedMessage = { role: "user", content: message };
    conversation.messages.push(submittedMessage);
    if (conversation.messages.filter((item) => item.role === "user").length === 1) {
      conversation.title = message.length > 34 ? `${message.slice(0, 34).trim()}…` : message;
    }
  }
  conversation.updatedAt = Date.now();
  saveConversations();
  input.value = "";
  resizeInput();
  busy = true;
  sendButton.disabled = true;
  render();

  try {
    const personalAnswer = findPersonalAnswer(message);
    if (personalAnswer !== null) {
      submittedMessage.personalTraining = true;
      conversation.messages.push({ role: "assistant", content: personalAnswer, personalTraining: true });
      delete submittedMessage.failed;
      conversation.updatedAt = Date.now();
      saveConversations();
      return;
    }

    const requestHistory = getRequestMessages(conversation.messages.slice(0, -1));
    const response = await apiFetch("/core/chat", {
      method: "POST",
      timeoutMs: 75_000,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        history: requestHistory,
        model: conversation.modelId,
        mode: "general",
        answerMode: responsePreferences.detail === "concise"
          ? "short"
          : responsePreferences.detail,
      }),
    });
    const result = await response.json();
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Nova hat eine ungültige Serverantwort geliefert.");
    }
    if (response.status === 401) {
      currentUser = null;
      clearSessionToken();
      appShell.hidden = true;
      authScreen.hidden = false;
      showAuthError("Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.");
      return;
    }
    if (response.status === 403) {
      currentUser = null;
      clearSessionToken();
      appShell.hidden = true;
      adminDashboard.hidden = true;
      authScreen.hidden = false;
      showAuthError(result.error || "Dieses Konto hat keinen Zugriff mehr.");
      return;
    }
    if (!response.ok) throw new Error(result.error || "Nova konnte gerade nicht antworten.");
    if (typeof result.answer !== "string" || !result.answer.trim()) {
      throw new Error("Nova hat eine leere oder ungültige Antwort geliefert.");
    }
    conversation.messages.push({
      role: "assistant",
      content: result.answer,
      canTrain: result.canTrain === true,
    });
    delete submittedMessage.failed;
    conversation.updatedAt = Date.now();
    saveConversations();
  } catch (error) {
    submittedMessage.failed = true;
    saveConversations();
    showToast(error.message || "Es gab ein Problem. Bitte versuche es erneut.");
  } finally {
    busy = false;
    sendButton.disabled = false;
    render();
    checkStatus();
    input.focus();
  }
}

function resizeInput() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(input.value);
});

input.addEventListener("input", resizeInput);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

document.querySelector("#new-chat").addEventListener("click", () => {
  historySearch.value = "";
  activeId = null;
  render();
  closeSidebar();
  input.focus();
});

historySearch.addEventListener("input", renderHistory);
exportButton.addEventListener("click", exportCurrentConversation);

document.querySelector("#suggestions").addEventListener("click", (event) => {
  const button = event.target.closest("[data-prompt]");
  if (button) sendMessage(button.dataset.prompt);
});

document.querySelector("#theme-button").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  try {
    localStorage.setItem("nova-dark-mode", document.body.classList.contains("dark") ? "true" : "false");
  } catch {
    showToast("Die Darstellungseinstellung konnte nicht gespeichert werden.");
  }
});

document.querySelector("#settings-open").addEventListener("click", () => {
  syncPreferenceForm();
  renderPersonalTraining();
  settingsDialog.showModal();
});
document.querySelector("#settings-close").addEventListener("click", () => settingsDialog.close());
document.querySelector("#settings-cancel").addEventListener("click", () => settingsDialog.close());
settingsDialog.addEventListener("click", (event) => {
  if (event.target === settingsDialog) settingsDialog.close();
});
preferencesForm.addEventListener("submit", (event) => {
  event.preventDefault();
  responsePreferences = {
    detail: document.querySelector("#response-detail").value,
    tone: document.querySelector("#response-tone").value,
  };
  let saved = true;
  try {
    localStorage.setItem(`nova-preferences-${currentUser.id}`, JSON.stringify(responsePreferences));
  } catch {
    saved = false;
  }
  settingsDialog.close();
  showToast(saved
    ? "Antwort-Einstellungen gespeichert."
    : "Einstellungen gelten bis zum Schließen der Seite, konnten aber nicht lokal gespeichert werden.");
});

trainingSaveButton.addEventListener("click", () => {
  const questions = [...new Set(
    trainingQuestionsInput.value
      .split(/\r?\n/)
      .map((question) => question.trim())
      .filter(Boolean)
  )];
  const answer = trainingAnswerInput.value.trim();
  if (questions.length === 0 || questions.length > MAX_TRAINING_QUESTIONS) {
    showToast(`Gib mindestens eine und höchstens ${MAX_TRAINING_QUESTIONS} Fragen ein.`);
    trainingQuestionsInput.focus();
    return;
  }
  if (questions.some((question) => question.length > MAX_TRAINING_QUESTION_LENGTH)) {
    showToast(`Jede Frage darf höchstens ${MAX_TRAINING_QUESTION_LENGTH} Zeichen lang sein.`);
    trainingQuestionsInput.focus();
    return;
  }
  if (!answer || answer.length > MAX_TRAINING_ANSWER_LENGTH) {
    showToast(`Gib eine Antwort mit höchstens ${MAX_TRAINING_ANSWER_LENGTH} Zeichen ein.`);
    trainingAnswerInput.focus();
    return;
  }
  const normalizedQuestions = new Set(questions.map(normalizeTrainingQuestion));
  const duplicate = personalTraining.some((example) =>
    example.id !== editingTrainingId &&
    example.questions.some((question) => normalizedQuestions.has(normalizeTrainingQuestion(question)))
  );
  if (duplicate) {
    showToast("Eine dieser Fragen ist bereits trainiert. Bearbeite stattdessen das vorhandene Beispiel.");
    trainingQuestionsInput.focus();
    return;
  }
  if (!editingTrainingId && personalTraining.length >= MAX_PERSONAL_EXAMPLES) {
    showToast(`Du kannst höchstens ${MAX_PERSONAL_EXAMPLES} Beispiele speichern.`);
    return;
  }

  const nextExample = {
    id: editingTrainingId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    questions,
    answer,
  };
  const nextExamples = editingTrainingId
    ? personalTraining.map((example) => example.id === editingTrainingId ? nextExample : example)
    : [nextExample, ...personalTraining];
  const wasEditing = Boolean(editingTrainingId);
  if (savePersonalTraining(nextExamples)) {
    resetTrainingEditor();
    showToast(wasEditing ? "Trainingsbeispiel aktualisiert." : "Nova hat das Beispiel gelernt.");
  }
});

trainingCancelEditButton.addEventListener("click", resetTrainingEditor);

document.querySelector("#menu-button").addEventListener("click", () => {
  sidebar.classList.add("open");
  scrim.classList.add("visible");
});
scrim.addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    document.querySelector("#new-chat").click();
  }
});

authToggle.addEventListener("click", () => setAuthMode(authMode === "login" ? "register" : "login"));
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = authSubmit;
  submitButton.disabled = true;
  authToggle.disabled = true;
  showAuthError("");
  try {
    const requestMode = authMode;
    const challenge = await solveAuthChallenge();
    const endpoint = requestMode === "register" ? "/register" : "/login";
    const response = await apiFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: authUsername.value.trim().toLowerCase(),
        password: authPassword.value,
        ...challenge,
        website: "",
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Anmeldung nicht möglich.");
    if (typeof result.token !== "string" || !result.user) {
      throw new Error("Der Server hat keine gültige Sitzung zurückgegeben.");
    }
    sessionToken = result.token;
    try {
      localStorage.setItem(SESSION_TOKEN_KEY, sessionToken);
    } catch {
      showToast("Die Sitzung kann nach dem Schließen des Browsers nicht gespeichert bleiben.");
    }
    if (requestMode === "register" && typeof result.recoveryCode === "string") {
      recoveryCodeElement.textContent = result.recoveryCode;
    }
    authPassword.value = "";
    const registered = requestMode === "register" && typeof result.recoveryCode === "string";
    try {
      await loadRemoteModels();
    } catch (error) {
      console.error("NOVA-1.0-Modellliste konnte nicht geladen werden:", error);
      showToast(error.message || "KI-Modellliste konnte nicht geladen werden.");
    }
    enterApp({ ...result.user, isAdmin: result.user.role === "admin" });
    if (registered) recoveryDialog.showModal();
    await checkStatus();
  } catch (error) {
    showAuthError(error.message || "Der NOVA-1.0-Server ist nicht erreichbar.");
  } finally {
    submitButton.disabled = false;
    authToggle.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    clearSessionToken();
    currentUser = null;
    conversations = [];
    personalTraining = [];
    activeId = null;
    storageKey = "";
    historySearch.value = "";
    appShell.hidden = true;
    authScreen.hidden = false;
    maintenanceScreen.hidden = true;
    adminDashboard.hidden = true;
    setAuthMode("login");
  } finally {
    input.value = "";
  }
});

document.querySelector("#recovery-close").addEventListener("click", () => recoveryDialog.close());
document.querySelector("#recovery-copy").addEventListener("click", async () => {
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      throw new Error("Zwischenablage ist nicht verfügbar.");
    }
    await navigator.clipboard.writeText(recoveryCodeElement.textContent);
    showToast("Wiederherstellungscode kopiert. Speichere ihn sicher ab.");
  } catch {
    showToast("Kopieren nicht verfügbar. Bitte den Code manuell sicher notieren.");
  }
});

document.querySelector("#admin-open").addEventListener("click", loadAdminDashboard);
document.querySelector("#admin-close").addEventListener("click", () => {
  adminDashboard.hidden = true;
});
document.querySelector("#admin-refresh").addEventListener("click", loadAdminDashboard);
document.querySelector("#maintenance-recheck").addEventListener("click", async () => {
  await checkStatus();
});

document.querySelector("#admin-settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const saveButton = document.querySelector("#admin-save");
  saveButton.disabled = true;
  try {
    const response = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        maintenanceEnabled: document.querySelector("#maintenance-enabled").checked,
        maintenanceMessage: document.querySelector("#maintenance-text").value,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Einstellungen konnten nicht gespeichert werden.");
    await checkStatus();
    await loadAdminDashboard();
    showToast("Nova-Einstellungen gespeichert.");
  } catch (error) {
    showToast(error.message || "Einstellungen konnten nicht gespeichert werden.");
  } finally {
    saveButton.disabled = false;
  }
});

adminUsers.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-admin-action]");
  if (!button) return;
  const row = button.closest("tr");
  if (!row) return;
  const action = button.dataset.adminAction;
  const isPremium = action === "premium" ? row.dataset.premium !== "true" : row.dataset.premium === "true";
  const isBanned = action === "ban" ? row.dataset.banned !== "true" : row.dataset.banned === "true";
  button.disabled = true;
  try {
    const response = await fetch(`/api/admin/users/${encodeURIComponent(row.dataset.userId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPremium, isBanned }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Konto konnte nicht aktualisiert werden.");
    await loadAdminDashboard();
    showToast(action === "premium" ? "Premium-Status aktualisiert." : "Kontostatus aktualisiert.");
  } catch (error) {
    showToast(error.message || "Konto konnte nicht aktualisiert werden.");
  } finally {
    button.disabled = false;
  }
});

modelPicker.addEventListener("change", () => {
  if (currentUser) {
    try {
      localStorage.setItem(`nova-model-${currentUser.id}`, modelPicker.value);
    } catch {
      showToast("Das ausgewählte Modell konnte nicht gespeichert werden.");
    }
  }
  const conversation = conversations.find((item) => item.id === activeId);
  if (conversation) {
    conversation.modelId = modelPicker.value;
    saveConversations();
  }
});

try {
  if (localStorage.getItem("nova-dark-mode") === "true") document.body.classList.add("dark");
} catch {
  // The app remains usable when browser storage is disabled.
}

// Subtle pointer light and card perspective effects.
if (window.matchMedia("(pointer: fine)").matches) {
  document.querySelectorAll(".suggestion-card, .admin-stat, .admin-card").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const rect = card.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width - 0.5) * 5;
      const y = ((event.clientY - rect.top) / rect.height - 0.5) * -5;
      card.style.transform = `perspective(800px) rotateX(${y}deg) rotateY(${x}deg) translateY(-2px)`;
    });
    card.addEventListener("pointerleave", () => {
      card.style.transform = "";
    });
  });
}

let deferredAppInstall = null;
const installAppButton = document.querySelector("#install-app");

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredAppInstall = event;
  installAppButton.hidden = false;
});

installAppButton?.addEventListener("click", async () => {
  if (!deferredAppInstall) {
    showToast("Öffne das Browsermenü und wähle „Nova installieren“.");
    return;
  }
  deferredAppInstall.prompt();
  await deferredAppInstall.userChoice;
  deferredAppInstall = null;
  installAppButton.hidden = true;
});

window.addEventListener("appinstalled", () => {
  deferredAppInstall = null;
  installAppButton.hidden = true;
  showToast("Nova wurde als App installiert.");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      showToast("Der Offline-Modus konnte nicht aktiviert werden.");
    });
  });
}

if (launchWithNewChat) {
  history.replaceState({}, "", window.location.pathname);
  activeId = null;
}

setAuthMode("login");
async function initializeApp() {
  try {
    await checkStatus();
    await checkSession();
  } finally {
    startupScreen.classList.add("is-exiting");
    startupScreen.setAttribute("aria-busy", "false");
    const visibleScreen = currentUser ? appShell : authScreen;
    visibleScreen.classList.add(currentUser ? "app-enter" : "auth-enter");
    setTimeout(() => {
      startupScreen.hidden = true;
      visibleScreen.classList.remove("app-enter", "auth-enter");
    }, 780);
  }
}
initializeApp();
setInterval(checkStatus, 30000);
