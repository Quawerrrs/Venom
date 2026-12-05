const assert = require("node:assert/strict");
const test = require("node:test");
const {
  normalizeChatResponse,
  postJson,
  prepareChatRequest
} = require("../src/main/ollama-client");

test("routes local Qwen3 thinking requests through Ollama's native API", () => {
  const headers = { Authorization: "Bearer local-key" };
  const body = {
    model: "qwen3:8b",
    messages: [{ role: "user", content: "Hi" }],
    think: false,
    stream: false,
    tool_choice: "auto",
    tools: []
  };

  const prepared = prepareChatRequest(
    "http://localhost:11434/v1/chat/completions",
    headers,
    body
  );

  assert.equal(prepared.url.pathname, "/api/chat");
  assert.deepEqual(prepared.headers, headers);
  assert.equal(prepared.body.think, false);
  assert.equal(Object.hasOwn(prepared.body, "tool_choice"), false);
  assert.equal(prepared.nativeOllama, true);
});

test("normalizes Ollama chat responses to the shape consumed by the chat service", () => {
  const message = {
    role: "assistant",
    content: "",
    tool_calls: [{ id: "call_1", function: { name: "search_web", arguments: { query: "test" } } }]
  };

  const normalized = normalizeChatResponse({ message }, true);
  assert.equal(normalized.choices[0].message.tool_calls[0].type, "function");
  assert.deepEqual(normalized.choices[0].message.tool_calls[0].function, message.tool_calls[0].function);
});

test("leaves non-Qwen3 requests on their configured OpenAI-compatible endpoint", () => {
  const body = { model: "llama3.2", messages: [], stream: false };
  const prepared = prepareChatRequest(
    "http://localhost:11434/v1/chat/completions",
    {},
    body
  );

  assert.equal(prepared.url.pathname, "/v1/chat/completions");
  assert.equal(prepared.body, body);
  assert.equal(prepared.nativeOllama, false);
});

for (const native of [false, true]) {
  test(`reassembles fragmented ${native ? "Ollama" : "SSE"} streams`, async (t) => {
    const { EventEmitter } = require("node:events");
    const http = require("node:http");
    const chunks = [];
    const call = { function: { name: "search_web", arguments: { query: "test" } } };
    const encode = (event) => native ? JSON.stringify(event) + "\n" : "data: " + JSON.stringify(event) + "\n\n";
    const text = native ? { message: { content: "Bonjour" } } : { choices: [{ delta: { content: "Bonjour" } }] };
    const tools = native
      ? [encode({ message: { tool_calls: [call] } })]
      : [
          encode({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "search_web", arguments: '{"query":' } }] } }] }),
          encode({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"test"}' } }] } }] })
        ];
    const wire = encode(text) + tools.join("") + (native ? encode({ done: true }) : "data: [DONE]\n\n");
    t.mock.method(http, "request", (_url, _options, callback) => {
      const request = new EventEmitter();
      request.destroy = (error) => request.emit("error", error);
      request.end = () => {
        const response = new EventEmitter();
        response.statusCode = 200;
        response.headers = { "content-type": native ? "application/x-ndjson" : "text/event-stream" };
        response.setEncoding = () => {};
        callback(response);
        response.emit("data", wire.slice(0, 21));
        response.emit("data", wire.slice(21));
        response.emit("end");
      };
      return request;
    });
    const body = native ? { model: "qwen3:8b", think: false, messages: [] } : { model: "other" };
    const { choices: [{ message }] } = await postJson(
      "http://localhost:11434/v1/chat/completions", {}, { ...body, stream: true },
      { onText: (chunk) => chunks.push(chunk) }
    );
    assert.deepEqual(chunks, ["Bonjour"]);
    assert.equal(message.content, "Bonjour");
    assert.equal(message.tool_calls[0].function.name, "search_web");
    const args = message.tool_calls[0].function.arguments;
    assert.deepEqual(typeof args === "string" ? JSON.parse(args) : args, { query: "test" });
  });
}
