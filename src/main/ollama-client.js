const http = require("http");
const https = require("https");

function prepareChatRequest(urlString, headers, body) {
  const url = new URL(urlString);
  const isLoopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname.toLowerCase());
  const isOllamaQwen3 = url.protocol === "http:"
    && isLoopback
    && url.port === "11434"
    && /^qwen3(?::|$)/i.test(String(body.model || ""))
    && typeof body.think === "boolean";

  if (!isOllamaQwen3) {
    return { url, headers, body, nativeOllama: false };
  }

  url.pathname = "/api/chat";
  url.search = "";
  url.hash = "";
  const ollamaBody = { ...body };
  delete ollamaBody.tool_choice;
  const toolNames = new Map();
  ollamaBody.messages = body.messages?.map((message) => {
    if (message.role === "tool") {
      const { tool_call_id, ...tool } = message;
      return { ...tool, tool_name: toolNames.get(tool_call_id) };
    }
    if (!message.tool_calls) return message;
    return {
      ...message,
      tool_calls: message.tool_calls.map(({ id, function: call }) => {
        toolNames.set(id, call.name);
        return { function: { name: call.name, arguments: typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.arguments } };
      })
    };
  });
  return { url, headers, body: ollamaBody, nativeOllama: true };
}

function normalizeChatResponse(data, nativeOllama) {
  if (!nativeOllama || !data?.message) return data;
  const message = {
    ...data.message,
    ...(Array.isArray(data.message.tool_calls)
      ? {
        tool_calls: data.message.tool_calls.map((toolCall, index) => ({
          id: "ollama-" + index,
          type: "function",
          ...toolCall
        }))
      }
      : {})
  };
  return { choices: [{ message }] };
}

function createStreamReader(nativeOllama, onText) {
  let remaining = "";
  let ended = false;
  const message = { role: "assistant", content: "", tool_calls: [] };

  function readLine(line) {
    const value = line.trim();
    if (!value || (!nativeOllama && !value.startsWith("data:"))) return;
    const json = nativeOllama ? value : value.slice(5).trim();
    if (json === "[DONE]") {
      ended = true;
      return;
    }
    const event = JSON.parse(json);
    if (event.error) throw new Error(event.error.message || String(event.error));
    if (nativeOllama && event.done) ended = true;
    const delta = nativeOllama ? event.message : event.choices?.[0]?.delta;
    if (!delta) return;
    if (delta.content) {
      message.content += delta.content;
      onText(delta.content);
    }
    for (const [position, call] of (delta.tool_calls || []).entries()) {
      const index = call.index ?? (nativeOllama ? message.tool_calls.length : position);
      const target = message.tool_calls[index] ??= {
        type: "function",
        function: { name: "", arguments: "" }
      };
      if (call.id || nativeOllama) target.id = call.id || "ollama-" + index;
      target.function.name += call.function?.name || "";
      const args = call.function?.arguments;
      if (typeof args === "string") target.function.arguments += args;
      else if (args) target.function.arguments = args;
    }
  }

  return {
    push(chunk) {
      const lines = (remaining + chunk).split("\n");
      remaining = lines.pop();
      lines.forEach(readLine);
    },
    finish() {
      readLine(remaining);
      if (!ended) throw new Error("Le flux de réponse IA s’est interrompu.");
      return { choices: [{ message }] };
    }
  };
}

function postJson(urlString, headers, body, { signal, onText } = {}) {
  return new Promise((resolve, reject) => {
    const prepared = prepareChatRequest(urlString, headers, body);
    const transport = prepared.url.protocol === "http:" ? http : https;
    const request = transport.request(prepared.url, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...prepared.headers }
    }, (response) => {
      let data = "";
      response.setEncoding("utf8");
      const contentType = response.headers["content-type"] || "";
      const streaming = response.statusCode >= 200 && response.statusCode < 300 && onText &&
        /event-stream|ndjson/i.test(contentType);
      const stream = streaming && createStreamReader(prepared.nativeOllama, onText);
      response.on("error", reject);
      response.on("data", (chunk) => {
        if (!stream) {
          data += chunk;
          return;
        }
        try {
          stream.push(chunk);
        } catch (error) {
          request.destroy(error);
          reject(error);
        }
      });
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`Erreur IA ${response.statusCode}: ${data}`));
          return;
        }
        try {
          resolve(stream ? stream.finish() : normalizeChatResponse(JSON.parse(data), prepared.nativeOllama));
        } catch {
          reject(new Error("La réponse IA n'est pas du JSON valide."));
        }
      });
    });
    request.on("error", reject);
    request.end(JSON.stringify(prepared.body));
  });
}

module.exports = {
  normalizeChatResponse,
  postJson,
  prepareChatRequest
};
