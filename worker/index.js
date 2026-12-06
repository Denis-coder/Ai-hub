const MODELS = {
  "@cf/google/gemma-4-26b-a4b-it": "Gemma 4",
  "@cf/qwen/qwen3.8-27b": "Qwen 3.8",
  "@cf/zai-org/glm-4.7-flash": "GLM 4.7 Flash",
  "@cf/openai/gpt-oss-20b": "GPT OSS 20B",
  "@cf/openai/gpt-oss-120b": "GPT OSS 120B",
  "@cf/meta/llama-4-scout-17b-16e-instruct": "Llama 4 Scout",
  "@cf/mistralai/mistral-small-3.1-24b-instruct": "Mistral Small 3.1",
  "@cf/ibm-granite/granite-4.0-h-micro": "IBM Granite 4 Micro"
};

const MAX_BODY = 600_000;
const MAX_MESSAGES = 40;
const MAX_CONTENT = 55_000;

function corsHeaders(origin, env) {
  const allowedOrigin = env.APP_ORIGIN || "";
  const headers = { "Vary": "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400" };
  if (origin && allowedOrigin && origin === allowedOrigin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") {
      if (!env.APP_ORIGIN || origin !== env.APP_ORIGIN) return new Response(null, { status: 403, headers: cors });
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "POST") return json({ error: "Используйте POST." }, 405, cors);
    if (!env.APP_ORIGIN || origin !== env.APP_ORIGIN) return json({ error: "Этот источник не разрешён." }, 403, cors);
    if (!env.APP_TOKEN) return json({ error: "На Worker не настроен APP_TOKEN." }, 500, cors);
    const auth = request.headers.get("Authorization") || "";
    if (auth !== `Bearer ${env.APP_TOKEN}`) return json({ error: "Неверный токен доступа Worker." }, 401, cors);
    if ((Number(request.headers.get("Content-Length") || 0)) > MAX_BODY) return json({ error: "Запрос слишком большой." }, 413, cors);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Некорректный JSON." }, 400, cors); }
    const { model, messages, temperature = 0.6, max_tokens = 4096 } = body || {};
    if (!Object.hasOwn(MODELS, model)) return json({ error: "Эта модель не разрешена в конфигурации Worker." }, 400, cors);
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) return json({ error: `Допустимо от 1 до ${MAX_MESSAGES} сообщений.` }, 400, cors);
    const safeMessages = [];
    for (const item of messages) {
      if (!item || !["system", "user", "assistant"].includes(item.role) || typeof item.content !== "string" || item.content.length > MAX_CONTENT) {
        return json({ error: "Некорректное сообщение или превышена его длина." }, 400, cors);
      }
      safeMessages.push({ role: item.role, content: item.content });
    }
    try {
      const tokenLimit = Math.max(256, Math.min(4096, Number(max_tokens) || 4096));
      const result = await env.AI.run(model, {
        messages: safeMessages,
        temperature: Math.max(0, Math.min(1.5, Number(temperature) || 0.6)),
        max_tokens: tokenLimit
      });
      const answer = result?.response ?? result?.output_text ?? result?.choices?.[0]?.message?.content ?? (typeof result === "string" ? result : "");
      if (!answer) return json({ error: "Модель вернула пустой или неизвестный формат ответа." }, 502, cors);
      const finishReason = result?.finish_reason ?? result?.choices?.[0]?.finish_reason ?? result?.stop_reason ?? null;
      const completionTokens = result?.usage?.completion_tokens ?? result?.usage?.output_tokens ?? null;
      const truncated = ["length", "max_tokens", "max_output_tokens", "token_limit"].includes(String(finishReason || "").toLowerCase()) || (typeof completionTokens === "number" && completionTokens >= tokenLimit - 2);
      return json({ answer: String(answer), model, modelName: MODELS[model], finishReason, usage: result?.usage ?? null, truncated }, 200, cors);
    } catch (error) {
      return json({ error: "Ошибка при обращении к Workers AI.", details: String(error?.message || error).slice(0, 500) }, 502, cors);
    }
  }
};
