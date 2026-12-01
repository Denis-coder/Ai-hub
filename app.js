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
let chats = load(KEYS.chats, []);
let activeId = chats[0]?.id || null;
let busy = false;

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function saveChats() { localStorage.setItem(KEYS.chats, JSON.stringify(chats)); }
function makeId() { return `${Date.now()}-${Math.random().toString(36).slice(2,8)}`; }
function activeChat() { return chats.find(c => c.id === activeId); }
function toast(message) { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); }
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function renderText(s) {
  // Минимальное безопасное форматирование: экранирование HTML и блоки кода/переносы.
  return escapeHTML(s).replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>").replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\n/g,"<br>");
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
    node.innerHTML=`<div class="avatar">${m.role==="user"?"◉":"✳"}</div><div class="bubble"><div class="message-meta">${m.role==="user"?"Вы":escapeHTML(m.modelName||"AI Hub")}</div><div>${renderText(m.content)}</div>${m.role==="assistant"?'<div class="message-actions"><button class="copy-answer">Копировать</button></div>':""}</div>`;
    node.querySelector(".copy-answer")?.addEventListener("click",()=>navigator.clipboard?.writeText(m.content).then(()=>toast("Ответ скопирован")).catch(()=>toast("Не удалось скопировать")));
    list.append(node);
  }
  $("conversation").scrollTop=$("conversation").scrollHeight;
}
function newChat() {
  const chat={id:makeId(),title:"Новый чат",updated:Date.now(),messages:[]};
  chats.unshift(chat);activeId=chat.id;saveChats();renderAll();$("prompt").focus();$("sidebar").classList.remove("open");
}
function renderAll(){renderChats();renderMessages();}
function titleFrom(s){return s.trim().replace(/\s+/g," ").slice(0,42)||"Новый чат";}
async function sendMessage(text) {
  if (busy) return;
  const prompt=text.trim(); if(!prompt)return;
  if(!activeChat())newChat();
  const chat=activeChat();
  chat.messages.push({role:"user",content:prompt});
  if(chat.messages.filter(m=>m.role==="user").length===1)chat.title=titleFrom(prompt);
  chat.updated=Date.now();saveChats();renderAll();$("prompt").value="";$("sendBtn").disabled=true;busy=true;
  const model=$("modelSelect").value;
  const system=localStorage.getItem(KEYS.system)||"Отвечай по-русски, если пользователь не попросил иначе. Будь полезным, точным и честным.";
  const messages=[{role:"system",content:system},...chat.messages.slice(-30).map(m=>({role:m.role,content:m.content}))];
  const pending={role:"assistant",content:"Думаю…",modelName:MODELS.find(m=>m[0]===model)?.[1]||"ИИ"};
  chat.messages.push(pending);renderAll();
  try{
    const token=localStorage.getItem(KEYS.token)||"";
    if(!token)throw new Error("Сначала добавь токен Worker в настройках (⚙).");
    if(WORKER_URL.includes("YOUR-WORKER"))throw new Error("Сначала укажи URL Cloudflare Worker в файле app.js.");
    const response=await fetch(WORKER_URL,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},body:JSON.stringify({model,messages,temperature:0.6,max_tokens:1600})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error+(data.details?`: ${data.details}`:"")||`Ошибка HTTP ${response.status}`);
    pending.content=data.answer||"Модель вернула пустой ответ.";
    pending.modelName=data.modelName||pending.modelName;
  }catch(e){pending.content=`Не удалось получить ответ.\n\n${e.message||e}`;pending.error=true;}
  chat.updated=Date.now();saveChats();busy=false;$("sendBtn").disabled=false;renderAll();
}
$("newChat").addEventListener("click",newChat);
$("sendBtn").addEventListener("click",()=>sendMessage($("prompt").value));
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage($("prompt").value);}});
$("prompt").addEventListener("input",e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,160)+"px";});
$("chatList").addEventListener("click",e=>{
  const del=e.target.closest("[data-delete]");if(del){e.stopPropagation();chats=chats.filter(c=>c.id!==del.dataset.delete);if(activeId===del.dataset.delete)activeId=chats[0]?.id||null;saveChats();renderAll();return;}
  const item=e.target.closest("[data-id]");if(item){activeId=item.dataset.id;renderAll();$("sidebar").classList.remove("open");}
});
document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>sendMessage(b.dataset.prompt)));
function openSettings(){
  $("workerToken").value=localStorage.getItem(KEYS.token)||"";
  $("systemPrompt").value=localStorage.getItem(KEYS.system)||"";
  $("themeSelect").value=localStorage.getItem(KEYS.theme)||"system";
  $("settingsModal").hidden=false;
}
$("settingsBtn").addEventListener("click",openSettings);$("topSettings").addEventListener("click",openSettings);
$("closeSettings").addEventListener("click",()=>$("settingsModal").hidden=true);
$("settingsModal").addEventListener("click",e=>{if(e.target===$("settingsModal"))$("settingsModal").hidden=true;});
$("saveSettings").addEventListener("click",()=>{
  localStorage.setItem(KEYS.token,$("workerToken").value.trim());
  localStorage.setItem(KEYS.system,$("systemPrompt").value.trim());
  localStorage.setItem(KEYS.theme,$("themeSelect").value);
  applyTheme();$("settingsModal").hidden=true;toast("Настройки сохранены");
});
$("clearHistory").addEventListener("click",()=>{
  if(confirm("Удалить все чаты на этом устройстве?")){chats=[];activeId=null;saveChats();renderAll();toast("История удалена");}
});
$("modelSelect").value=localStorage.getItem(KEYS.model)||MODELS[0][0];
$("modelSelect").addEventListener("change",()=>localStorage.setItem(KEYS.model,$("modelSelect").value));
function applyTheme(){
  const choice=localStorage.getItem(KEYS.theme)||"system";
  if(choice==="system")document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme=choice;
}
$("menuBtn").addEventListener("click",()=>$("sidebar").classList.toggle("open"));
window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change",applyTheme);
if("serviceWorker" in navigator && location.protocol!=="file:")window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
applyTheme();renderAll();
