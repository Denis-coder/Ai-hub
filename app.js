// Вставьте URL развернутого Cloudflare Worker:
const WORKER_URL = "https://ai-hub-api.vnddksv.workers.dev/";
const $ = (id) => document.getElementById(id);
const KEYS = { chats: "aihub_chats_v1", token: "aihub_token_v1", system: "aihub_system_v1", theme: "aihub_theme_v1", model: "aihub_model_v1" };
const MODELS = [
  ["@cf/google/gemma-4-26b-a4b-it", "Gemma 4"],
  ["@cf/qwen/qwen3.8-27b", "Qwen 3.8"],
  ["@cf/zai-org/glm-4.7-flash", "GLM 4.7 Flash"],
  ["@cf/openai/gpt-oss-20b", "GPT OSS 20B"],
  ["@cf/openai/gpt-oss-120b", "GPT OSS 120B"],
  ["@cf/meta/llama-4-scout-17b-16e-instruct", "Llama 4 Scout"],
  ["@cf/mistralai/mistral-small-3.1-24b-instruct", "Mistral Small 3.1"],
  ["@cf/ibm-granite/granite-4.0-h-micro", "IBM Granite 4 Micro"]
];

const TEXT_EXTS = new Set(["txt","md","js","ts","tsx","jsx","py","json","css","html","htm","csv","log","xml","yaml","yml","toml","ini","sh","bash","sql","r","go","rs","java","c","cpp","h","hpp","php","rb","swift","kt","scala","vue","svelte"]);
const MAX_FILE_BYTES = 80_000;      // один файл
const MAX_TOTAL_ATTACH = 100_000;   // все вложения в одном сообщении

let chats = load(KEYS.chats, []);
let activeId = chats[0]?.id || null;
let busy = false;
/** @type {{id:string, name:string, size:number, text?:string, isImage?:boolean}[]} */
let pendingFiles = [];

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function saveChats() { localStorage.setItem(KEYS.chats, JSON.stringify(chats)); }
function makeId() { return `${Date.now()}-${Math.random().toString(36).slice(2,8)}`; }
function activeChat() { return chats.find(c => c.id === activeId); }
function toast(message) { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); }
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

function renderText(s) {
  // Минимальное безопасное форматирование: экранирование HTML и блоки кода/переносы.
  return escapeHTML(s)
    .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").hidden = true;
}

function openSidebar() {
  $("sidebar").classList.add("open");
  $("sidebarOverlay").hidden = false;
}

function renderChats() {
  $("chatList").innerHTML = chats.slice().sort((a,b)=>b.updated-a.updated).map(c =>
    `<div class="chat-item ${c.id===activeId?"active":""}" data-id="${c.id}"><span>${escapeHTML(c.title)}</span><button data-delete="${c.id}" title="Удалить чат">×</button></div>`
  ).join("");
}

function renderMessages() {
  const chat=activeChat(), welcome=$("welcome"), list=$("messages");
  welcome.hidden=!!(chat && chat.messages.length);
  list.innerHTML="";
  if (!chat) return;
  for (const m of chat.messages) {
    const node=document.createElement("article");
    node.className=`message ${m.role}`;
    const filesHtml = (m.files && m.files.length)
      ? `<div class="msg-files">${m.files.map(f => `<span class="msg-file-chip">${escapeHTML(f)}</span>`).join("")}</div>`
      : "";
    node.innerHTML=`<div class="avatar">${m.role==="user"?"◉":"✳"}</div><div class="bubble"><div class="message-meta">${m.role==="user"?"Вы":escapeHTML(m.modelName||"AI Hub")}</div>${filesHtml}<div class="bubble-body">${renderText(m.content)}</div>${m.role==="assistant"?'<div class="message-actions"><button class="copy-answer">Копировать</button></div>':""}</div>`;
    node.querySelector(".copy-answer")?.addEventListener("click",()=>navigator.clipboard?.writeText(m.content).then(()=>toast("Ответ скопирован")).catch(()=>toast("Не удалось скопировать")));
    list.append(node);
  }
  $("conversation").scrollTop=$("conversation").scrollHeight;
}

function newChat() {
  const chat={id:makeId(),title:"Новый чат",updated:Date.now(),messages:[]};
  chats.unshift(chat);activeId=chat.id;saveChats();renderAll();$("prompt").focus();closeSidebar();
}

function renderAll(){renderChats();renderMessages();}
function titleFrom(s){return s.trim().replace(/\s+/g," ").slice(0,42)||"Новый чат";}

function renderAttachList() {
  const list = $("attachList");
  if (!pendingFiles.length) {
    list.hidden = true;
    list.innerHTML = "";
    return;
  }
  list.hidden = false;
  list.innerHTML = pendingFiles.map(f =>
    `<span class="attach-chip" data-id="${f.id}">
      ${f.isImage ? "🖼" : "📄"} ${escapeHTML(f.name)}
      <button type="button" data-remove="${f.id}" title="Убрать">×</button>
    </span>`
  ).join("");
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsText(file);
  });
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  let total = pendingFiles.reduce((s, f) => s + (f.size || 0), 0);

  for (const file of files) {
    if (pendingFiles.length >= 8) {
      toast("Максимум 8 файлов за раз");
      break;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast(`Файл «${file.name}» слишком большой (макс. ~80 КБ)`);
      continue;
    }
    if (total + file.size > MAX_TOTAL_ATTACH) {
      toast("Слишком много данных во вложениях");
      break;
    }

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const isImage = file.type.startsWith("image/");
    const isText = TEXT_EXTS.has(ext) || file.type.startsWith("text/");

    let text = "";
    if (isText) {
      try {
        text = await readFileAsText(file);
        if (text.length > MAX_FILE_BYTES) {
          toast(`Текст в «${file.name}» слишком длинный`);
          continue;
        }
      } catch {
        toast(`Не удалось прочитать «${file.name}»`);
        continue;
      }
    } else if (isImage) {
      text = `[Изображение: ${file.name}, ${Math.round(file.size/1024)} КБ — модель не видит картинку, опиши её текстом при необходимости]`;
    } else {
      toast(`Тип «${file.name}» не поддерживается. Прикрепи текстовый файл или код.`);
      continue;
    }

    pendingFiles.push({
      id: makeId(),
      name: file.name,
      size: file.size,
      text,
      isImage
    });
    total += file.size;
  }
  renderAttachList();
}

function buildMessageWithAttachments(userText) {
  const parts = [];
  if (userText.trim()) parts.push(userText.trim());
  for (const f of pendingFiles) {
    if (f.isImage) {
      parts.push(f.text);
    } else {
      parts.push(`\n\n--- Файл: ${f.name} ---\n\`\`\`\n${f.text}\n\`\`\``);
    }
  }
  return parts.join("").trim();
}

async function sendMessage(text) {
  if (busy) return;
  const prompt = buildMessageWithAttachments(text);
  if (!prompt) return;

  if (!activeChat()) newChat();
  const chat = activeChat();
  const fileNames = pendingFiles.map(f => f.name);

  chat.messages.push({ role: "user", content: prompt, files: fileNames.length ? fileNames : undefined });
  if (chat.messages.filter(m => m.role === "user").length === 1) chat.title = titleFrom(text || fileNames[0] || "Файл");
  chat.updated = Date.now();
  saveChats();
  renderAll();

  $("prompt").value = "";
  $("prompt").style.height = "auto";
  pendingFiles = [];
  renderAttachList();
  $("sendBtn").disabled = true;
  busy = true;

  const model = $("modelSelect").value;
  const system = localStorage.getItem(KEYS.system) || "Отвечай по-русски, если пользователь не попросил иначе. Будь полезным, точным и честным.";
  // Берём последние сообщения, но учитываем длину — длинные вложения съедают контекст
  const recent = chat.messages.slice(-24).map(m => ({ role: m.role, content: m.content }));
  const messages = [{ role: "system", content: system }, ...recent];

  const pending = {
    role: "assistant",
    content: "Думаю…",
    modelName: MODELS.find(m => m[0] === model)?.[1] || "ИИ"
  };
  chat.messages.push(pending);
  renderAll();

  try {
    const token = localStorage.getItem(KEYS.token) || "";
    if (!token) throw new Error("Сначала добавь токен Worker в настройках (⚙).");
    if (WORKER_URL.includes("YOUR-WORKER")) throw new Error("Сначала укажи URL Cloudflare Worker в файле app.js.");

    // max_tokens увеличен — раньше 1600 часто обрезало длинные ответы Gemma/Qwen
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.6,
        max_tokens: 4096
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error + (data.details ? `: ${data.details}` : "") || `Ошибка HTTP ${response.status}`);
    pending.content = data.answer || "Модель вернула пустой ответ.";
    pending.modelName = data.modelName || pending.modelName;
  } catch (e) {
    pending.content = `Не удалось получить ответ.\n\n${e.message || e}`;
    pending.error = true;
  }

  chat.updated = Date.now();
  saveChats();
  busy = false;
  $("sendBtn").disabled = false;
  renderAll();
}

// --- UI events ---
$("newChat").addEventListener("click", newChat);
$("sendBtn").addEventListener("click", () => sendMessage($("prompt").value));
$("prompt").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage($("prompt").value);
  }
});
$("prompt").addEventListener("input", e => {
  e.target.style.height = "auto";
  e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
});

$("chatList").addEventListener("click", e => {
  const del = e.target.closest("[data-delete]");
  if (del) {
    e.stopPropagation();
    chats = chats.filter(c => c.id !== del.dataset.delete);
    if (activeId === del.dataset.delete) activeId = chats[0]?.id || null;
    saveChats();
    renderAll();
    return;
  }
  const item = e.target.closest("[data-id]");
  if (item) {
    activeId = item.dataset.id;
    renderAll();
    closeSidebar();
  }
});

document.querySelectorAll("[data-prompt]").forEach(b =>
  b.addEventListener("click", () => sendMessage(b.dataset.prompt))
);

function openSettings() {
  $("workerToken").value = localStorage.getItem(KEYS.token) || "";
  $("systemPrompt").value = localStorage.getItem(KEYS.system) || "";
  $("themeSelect").value = localStorage.getItem(KEYS.theme) || "system";
  $("settingsModal").hidden = false;
}
$("settingsBtn").addEventListener("click", openSettings);
$("topSettings").addEventListener("click", openSettings);
$("closeSettings").addEventListener("click", () => $("settingsModal").hidden = true);
$("settingsModal").addEventListener("click", e => {
  if (e.target === $("settingsModal")) $("settingsModal").hidden = true;
});
$("saveSettings").addEventListener("click", () => {
  localStorage.setItem(KEYS.token, $("workerToken").value.trim());
  localStorage.setItem(KEYS.system, $("systemPrompt").value.trim());
  localStorage.setItem(KEYS.theme, $("themeSelect").value);
  applyTheme();
  $("settingsModal").hidden = true;
  toast("Настройки сохранены");
});
$("clearHistory").addEventListener("click", () => {
  if (confirm("Удалить все чаты на этом устройстве?")) {
    chats = [];
    activeId = null;
    saveChats();
    renderAll();
    toast("История удалена");
  }
});

$("modelSelect").value = localStorage.getItem(KEYS.model) || MODELS[0][0];
$("modelSelect").addEventListener("change", () => localStorage.setItem(KEYS.model, $("modelSelect").value));

function applyTheme() {
  const choice = localStorage.getItem(KEYS.theme) || "system";
  if (choice === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = choice;
}

// Sidebar: открытие / закрытие по клику вне
$("menuBtn").addEventListener("click", () => {
  if ($("sidebar").classList.contains("open")) closeSidebar();
  else openSidebar();
});
$("sidebarOverlay").addEventListener("click", closeSidebar);

// Attachments
$("attachBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", e => {
  addFiles(e.target.files);
  e.target.value = "";
});
$("attachList").addEventListener("click", e => {
  const btn = e.target.closest("[data-remove]");
  if (!btn) return;
  pendingFiles = pendingFiles.filter(f => f.id !== btn.dataset.remove);
  renderAttachList();
});

// Drag & drop на composer
const composer = document.querySelector(".composer");
composer.addEventListener("dragover", e => {
  e.preventDefault();
  composer.classList.add("drag-over");
});
composer.addEventListener("dragleave", () => composer.classList.remove("drag-over"));
composer.addEventListener("drop", e => {
  e.preventDefault();
  composer.classList.remove("drag-over");
  if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
});

window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
applyTheme();
renderAll();
