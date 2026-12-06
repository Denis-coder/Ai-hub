// AI Hub — frontend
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
let selectedFiles = [];
const MAX_FILE_TEXT = 12000;
const MAX_TOTAL_FILE_TEXT = 48000;

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function saveChats() { localStorage.setItem(KEYS.chats, JSON.stringify(chats)); }
function makeId() { return `${Date.now()}-${Math.random().toString(36).slice(2,8)}`; }
function activeChat() { return chats.find(c => c.id === activeId); }
function toast(message) { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),3000); }
function escapeHTML(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function renderText(s) {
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
    const files = Array.isArray(m.files) && m.files.length ? `<div class="message-files">${m.files.map(f=>`<span class="message-file">📎 ${escapeHTML(f)}</span>`).join("")}</div>` : "";
    node.innerHTML=`<div class="avatar">${m.role==="user"?"◉":"✳"}</div><div class="bubble"><div class="message-meta">${m.role==="user"?"Вы":escapeHTML(m.modelName||"AI Hub")}</div><div>${renderText(m.content)}</div>${files}${m.role==="assistant"?'<div class="message-actions"><button class="copy-answer">Копировать</button></div>':""}</div>`;
    node.querySelector(".copy-answer")?.addEventListener("click",()=>navigator.clipboard?.writeText(m.content).then(()=>toast("Ответ скопирован")).catch(()=>toast("Не удалось скопировать")));
    list.append(node);
  }
  $("conversation").scrollTop=$("conversation").scrollHeight;
}
function setSidebar(open) {
  $("sidebar").classList.toggle("open",open);
  $("sidebarBackdrop").classList.toggle("visible",open);
  document.body.classList.toggle("sidebar-open",open);
}
function newChat() {
  const chat={id:makeId(),title:"Новый чат",updated:Date.now(),messages:[]};
  chats.unshift(chat);activeId=chat.id;saveChats();renderAll();$("prompt").focus();setSidebar(false);
}
function renderAll(){renderChats();renderMessages();}
function titleFrom(s){return s.trim().replace(/\s+/g," ").slice(0,42)||"Новый чат";}

function renderSelectedFiles() {
  $("attachmentList").innerHTML = selectedFiles.map((file,i)=>`<div class="attachment-chip"><span title="${escapeHTML(file.name)}">📎 ${escapeHTML(file.name)}</span><button type="button" data-remove-file="${i}" aria-label="Убрать файл">×</button></div>`).join("");
}
$("attachmentList").addEventListener("click",e=>{
  const btn=e.target.closest("[data-remove-file]"); if(!btn)return;
  selectedFiles.splice(Number(btn.dataset.removeFile),1); renderSelectedFiles();
});
$("attachBtn").addEventListener("click",()=>$("fileInput").click());
$("fileInput").addEventListener("change",e=>{
  const incoming=Array.from(e.target.files||[]);
  for(const file of incoming){
    if(selectedFiles.length>=5){toast("Можно прикрепить не более 5 файлов за раз.");break;}
    if(file.size>12*1024*1024){toast(`${file.name}: файл больше 12 МБ, пропущен.`);continue;}
    if(!selectedFiles.some(x=>x.name===file.name&&x.size===file.size))selectedFiles.push(file);
  }
  e.target.value="";renderSelectedFiles();
});

async function readFileAsText(file) { return await file.text(); }
async function extractPdf(file) {
  if(!window.pdfjsLib) throw new Error("Не загрузился модуль чтения PDF. Проверь подключение к интернету и попробуй ещё раз.");
  pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const data=new Uint8Array(await file.arrayBuffer());
  const pdf=await pdfjsLib.getDocument({data}).promise;
  const parts=[];
  for(let pageNo=1;pageNo<=Math.min(pdf.numPages,40);pageNo++){
    const page=await pdf.getPage(pageNo); const content=await page.getTextContent();
    parts.push(`\n[Страница ${pageNo}]\n`+content.items.map(x=>x.str).join(" "));
  }
  if(pdf.numPages>40)parts.push(`\n[Остальные страницы не включены: всего ${pdf.numPages}]`);
  return parts.join("\n");
}
async function extractDocx(file) {
  if(!window.mammoth) throw new Error("Не загрузился модуль чтения DOCX.");
  const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
  return result.value;
}
async function extractXlsx(file) {
  if(!window.XLSX) throw new Error("Не загрузился модуль чтения Excel.");
  const wb=XLSX.read(await file.arrayBuffer(),{type:"array"});
  return wb.SheetNames.map(name=>`\n[Лист: ${name}]\n`+XLSX.utils.sheet_to_csv(wb.Sheets[name])).join("\n");
}
async function extractImage(file) {
  if(!window.Tesseract) throw new Error("Не загрузился модуль распознавания текста на изображении.");
  toast(`Распознаю текст на изображении: ${file.name}`);
  const result=await Tesseract.recognize(file,"rus+eng");
  return result.data.text;
}
async function extractAttachment(file) {
  const ext=file.name.split(".").pop().toLowerCase();
  if(["txt","md","csv","json","xml","html","log","yaml","yml","js","css","py"].includes(ext))return readFileAsText(file);
  if(ext==="pdf")return extractPdf(file);
  if(ext==="docx")return extractDocx(file);
  if(ext==="xlsx")return extractXlsx(file);
  if(["png","jpg","jpeg","webp"].includes(ext))return extractImage(file);
  throw new Error(`Формат .${ext} пока не поддерживается.`);
}
async function prepareAttachments(files) {
  const chunks=[]; let remaining=MAX_TOTAL_FILE_TEXT;
  for(const file of files){
    const raw=await extractAttachment(file);
    const text=String(raw||"").trim();
    if(!text)throw new Error(`В файле «${file.name}» не удалось найти текст.`);
    const clipped=text.slice(0,Math.min(MAX_FILE_TEXT,remaining));
    if(!clipped)throw new Error("Слишком много текста во вложениях. Убери часть файлов.");
    chunks.push(`\n\n===== ФАЙЛ: ${file.name} =====\n${clipped}`);
    remaining-=clipped.length;
  }
  return chunks.join("");
}

async function callWorker(model,messages,token) {
  const response=await fetch(WORKER_URL,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},body:JSON.stringify({model,messages,temperature:0.6,max_tokens:4096})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error((data.error||`Ошибка HTTP ${response.status}`)+(data.details?`: ${data.details}`:""));
  return data;
}
async function sendMessage(text) {
  if (busy) return;
  const prompt=text.trim();
  if(!prompt&&!selectedFiles.length)return;
  busy=true; $("sendBtn").disabled=true; $("attachBtn").disabled=true;
  let attachmentText=""; const filesToSend=selectedFiles.slice();
  try {
    if(filesToSend.length) attachmentText=await prepareAttachments(filesToSend);
  } catch(e) { toast(e.message||String(e)); busy=false; $("sendBtn").disabled=false; $("attachBtn").disabled=false; return; }
  if(!activeChat())newChat();
  const chat=activeChat();
  const visiblePrompt=prompt||"Проанализируй прикреплённые файлы.";
  const fullContext=attachmentText?`${visiblePrompt}\n\nСодержимое прикреплённых файлов:${attachmentText}`:visiblePrompt;
  chat.messages.push({role:"user",content:visiblePrompt,context:fullContext,files:filesToSend.map(f=>f.name)});
  if(chat.messages.filter(m=>m.role==="user").length===1)chat.title=titleFrom(visiblePrompt);
  chat.updated=Date.now();saveChats();renderAll();$("prompt").value="";$("prompt").style.height="auto";selectedFiles=[];renderSelectedFiles();
  const model=$("modelSelect").value;
  const system=localStorage.getItem(KEYS.system)||"Отвечай по-русски, если пользователь не попросил иначе. Будь полезным, точным и честным. Если анализируешь вложения, опирайся на их содержимое и отмечай, если данных не хватает.";
  const baseMessages=[{role:"system",content:system},...chat.messages.filter(m=>m!==undefined).slice(-30).map(m=>({role:m.role,content:m.context||m.content}))];
  const pending={role:"assistant",content:"Думаю…",modelName:MODELS.find(m=>m[0]===model)?.[1]||"ИИ"};
  chat.messages.push(pending);renderAll();
  try{
    const token=localStorage.getItem(KEYS.token)||"";
    if(!token)throw new Error("Сначала добавь токен Worker в настройках (⚙).");
    let data=await callWorker(model,baseMessages,token);
    let answer=String(data.answer||"");
    // Продолжаем только когда Worker явно сообщил, что генерация упёрлась в лимит.
    let stillTruncated=!!data.truncated;
    for(let n=0;n<2 && stillTruncated && answer;n++){
      const continuation=[...baseMessages,{role:"assistant",content:answer},{role:"user",content:"Продолжи ответ строго с того места, где остановился. Не повторяй уже написанное и закончи мысль полностью."}];
      try {
        data=await callWorker(model,continuation,token);
        const next=String(data.answer||"");
        if(!next)break;
        answer+=`\n\n${next}`;
        stillTruncated=!!data.truncated;
      } catch(continuationError) {
        answer+=`\n\n[Не удалось автоматически получить продолжение: ${continuationError.message||continuationError}]`;
        stillTruncated=false;
      }
    }
    pending.content=answer||"Модель вернула пустой ответ.";
    if(stillTruncated)pending.content+="\n\n[Ответ достиг лимита генерации и может быть неполным. Попроси продолжить.]";
    pending.modelName=data.modelName||pending.modelName;
  }catch(e){pending.content=`Не удалось получить ответ.\n\n${e.message||e}`;pending.error=true;}
  chat.updated=Date.now();saveChats();busy=false;$("sendBtn").disabled=false;$("attachBtn").disabled=false;renderAll();
}

$("newChat").addEventListener("click",newChat);
$("sendBtn").addEventListener("click",()=>sendMessage($("prompt").value));
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage($("prompt").value);}});
$("prompt").addEventListener("input",e=>{e.target.style.height="auto";e.target.style.height=Math.min(e.target.scrollHeight,160)+"px";});
$("chatList").addEventListener("click",e=>{
  const del=e.target.closest("[data-delete]");if(del){e.stopPropagation();chats=chats.filter(c=>c.id!==del.dataset.delete);if(activeId===del.dataset.delete)activeId=chats[0]?.id||null;saveChats();renderAll();return;}
  const item=e.target.closest("[data-id]");if(item){activeId=item.dataset.id;renderAll();setSidebar(false);}
});
$("sidebarBackdrop").addEventListener("click",()=>setSidebar(false));
document.addEventListener("keydown",e=>{if(e.key==="Escape")setSidebar(false);});
document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>sendMessage(b.dataset.prompt)));
function openSettings(){
  $("workerToken").value=localStorage.getItem(KEYS.token)||"";
  $("systemPrompt").value=localStorage.getItem(KEYS.system)||"";
  $("themeSelect").value=localStorage.getItem(KEYS.theme)||"system";
  $("settingsModal").hidden=false;setSidebar(false);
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
$("menuBtn").addEventListener("click",()=>setSidebar(!$("sidebar").classList.contains("open")));
function applyTheme(){
  const choice=localStorage.getItem(KEYS.theme)||"system";
  if(choice==="system")document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme=choice;
}
window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change",applyTheme);
if("serviceWorker" in navigator && location.protocol!=="file:")window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
applyTheme();renderAll();
