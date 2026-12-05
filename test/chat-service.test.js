const assert = require("node:assert/strict");
const test = require("node:test");
const {
  registerChatHandler,
  requestsDeepReasoning,
  requestsLatestFiveInboxMessages,
  requestsSavedCommandList
} = require("../src/main/chat-service");

function createChatHandler(overrides = {}, handlers = new Map()) {
  const dependencies = {
    ipcMain: {
      handle(name, callback) {
        handlers.set(name, callback);
      }
    },
    getSettings: () => ({
      providerUrl: "http://localhost:11434/v1/chat/completions",
      model: "test-model"
    }),
    getCommands: () => [],
    isLocalProvider: (url) => url.startsWith("http://localhost"),
    getGmailStatus: () => ({ connected: false }),
    searchGmail: async () => ({ messages: [] }),
    searchWeb: async () => ({ query: "", results: [] }),
    runWorkspace: async () => {},
    postJson: async () => ({ choices: [{ message: { content: "Réponse test." } }] }),
    ...overrides
  };

  registerChatHandler(dependencies);
  assert.equal(typeof handlers.get("chat:send"), "function");
  return handlers.get("chat:send");
}

test("detects unfiltered requests for the latest five inbox messages", () => {
  assert.equal(
    requestsLatestFiveInboxMessages([{ role: "user", content: "Résume mes cinq derniers e-mails." }]),
    true
  );
  assert.equal(
    requestsLatestFiveInboxMessages([{ role: "user", content: "Show my 5 latest emails." }]),
    true
  );
  assert.equal(
    requestsLatestFiveInboxMessages([
      { role: "user", content: "Résume mes 5 derniers mails." },
      { role: "user", content: "Cherche un sujet particulier." }
    ]),
    false
  );
  assert.equal(
    requestsLatestFiveInboxMessages([{ role: "user", content: "Mes 5 derniers mails after:2024/01/01" }]),
    false
  );
});

test("enables deep reasoning only for explicitly complex requests", () => {
  assert.equal(requestsDeepReasoning("Salut, peux-tu résumer ceci ?"), false);
  assert.equal(requestsDeepReasoning("Analyse ce sujet en détail, étape par étape."), true);
  assert.equal(requestsDeepReasoning("x".repeat(1200)), true);
});

test("detects requests to list saved commands without treating launch requests as lists", () => {
  assert.equal(
    requestsSavedCommandList([{ role: "user", content: "Quelles commandes ai-je enregistrées ?" }]),
    true
  );
  assert.equal(
    requestsSavedCommandList([{ role: "user", content: "Lance la commande Travail." }]),
    false
  );
});

test("lists each saved command and its applications without calling the model", async () => {
  let modelCalled = false;
  const handler = createChatHandler({
    getCommands: () => [{
      id: "work",
      name: "Travail",
      windows: [
        { name: "Visual Studio Code", path: "C:\\Apps\\Code.exe" },
        { name: "Google Chrome", path: "C:\\Apps\\Chrome.exe" },
        { name: "Google Chrome", path: "C:\\Apps\\Chrome.exe" }
      ]
    }],
    postJson: async () => {
      modelCalled = true;
      throw new Error("Le modèle ne devrait pas être appelé.");
    }
  });

  const response = await handler(null, {
    messages: [{ role: "user", content: "Quelles commandes j'ai enregistrées ?" }]
  });

  assert.match(response, /\*\*Travail\*\*/);
  assert.match(response, /Visual Studio Code/);
  assert.match(response, /Google Chrome \(2 fenêtres\)/);
  assert.equal(response.includes("C:\\Apps"), false);
  assert.equal(modelCalled, false);
});

test("explains when no saved commands exist", async () => {
  const handler = createChatHandler({
    postJson: async () => {
      throw new Error("Le modèle ne devrait pas être appelé.");
    }
  });

  const response = await handler(null, {
    messages: [{ role: "user", content: "Montre mes commandes enregistrées." }]
  });

  assert.match(response, /aucune commande enregistrée/);
});

test("sets Qwen3 thinking mode from the current user request", async () => {
  const requests = [];
  const handler = createChatHandler({
    getSettings: () => ({
      providerUrl: "http://localhost:11434/v1/chat/completions",
      model: "qwen3:8b"
    }),
    postJson: async (_url, _headers, request) => {
      requests.push(request);
      return { choices: [{ message: { content: "Réponse test." } }] };
    }
  });

  await handler(null, { messages: [{ role: "user", content: "Combien font 2 + 2 ?" }] });
  await handler(null, { messages: [{ role: "user", content: "Analyse ce problème en détail." }] });

  assert.equal(requests[0].think, false);
  assert.equal(requests[1].think, true);
});

test("does not add Qwen3 thinking controls for other providers or models", async () => {
  let modelRequest;
  const handler = createChatHandler({
    getSettings: () => ({
      providerUrl: "https://api.example.test/v1/chat/completions",
      model: "qwen3:8b"
    }),
    isLocalProvider: () => false,
    postJson: async (_url, _headers, request) => {
      modelRequest = request;
      return { choices: [{ message: { content: "Réponse test." } }] };
    }
  });

  await handler(null, { messages: [{ role: "user", content: "Combien font 2 + 2 ?" }] });

  assert.equal(Object.hasOwn(modelRequest, "think"), false);
});

test("rejects malformed chat payloads before contacting the model", async () => {
  const handler = createChatHandler({
    postJson: async () => {
      throw new Error("Le modèle ne devrait pas être appelé.");
    }
  });

  await assert.rejects(
    handler(null, { messages: "not-an-array" }),
    /conversation envoyée au modèle est invalide/
  );
});

test("does not ask the model to invent latest emails when Gmail is unavailable", async () => {
  let modelCalled = false;
  const handler = createChatHandler({
    postJson: async () => {
      modelCalled = true;
      throw new Error("Le modèle ne devrait pas être appelé.");
    }
  });

  const response = await handler(null, {
    messages: [{ role: "user", content: "Fais-moi un résumé de mes 5 derniers e-mails." }]
  });

  assert.match(response, /Gmail n’est pas connecté/);
  assert.equal(modelCalled, false);
});

test("does not send Gmail data to a remote model", async () => {
  let modelCalled = false;
  const handler = createChatHandler({
    getSettings: () => ({
      providerUrl: "https://api.example.test/v1/chat/completions",
      model: "remote-model"
    }),
    getGmailStatus: () => ({ connected: true }),
    postJson: async () => {
      modelCalled = true;
      throw new Error("Le modèle ne devrait pas être appelé.");
    }
  });

  const response = await handler(null, {
    messages: [{ role: "user", content: "Montre mes 5 derniers mails reçus." }]
  });

  assert.match(response, /fournisseur IA local/);
  assert.equal(modelCalled, false);
});

test("passes prefetched Gmail messages to the local model as conversation context", async () => {
  const emails = Array.from({ length: 5 }, (_, index) => ({
    id: `mail-${index + 1}`,
    from: `Expéditeur ${index + 1}`,
    date: `Date ${index + 1}`,
    subject: `Sujet ${index + 1}`,
    excerpt: `Contenu ${index + 1}`
  }));
  const gmailQueries = [];
  let modelRequest;
  const brief = emails.map((_email, index) => `Résumé court du mail ${index + 1}.`);
  const summary = JSON.stringify(brief);
  const handler = createChatHandler({
    getGmailStatus: () => ({ connected: true }),
    searchGmail: async (query) => {
      gmailQueries.push(query);
      return { messages: emails };
    },
    postJson: async (_url, _headers, request) => {
      modelRequest = request;
      return { choices: [{ message: { content: summary } }] };
    }
  });

  const response = await handler(null, {
    messages: [
      { role: "user", content: "Résume mes 5 derniers e-mails." },
      { role: "assistant", content: "Résumé inventé d'une offre d'emploi." },
      { role: "user", content: "Montre les 5 derniers mails reçus." }
    ]
  });

  assert.equal(response, brief.map((text, index) => `${index + 1}. ${text}`).join("\n"));
  assert.deepEqual(gmailQueries, [""]);
  const gmailContext = modelRequest.messages.find((message) => (
    message.role === "user" && message.content.includes("DONNÉES GMAIL RÉCUPÉRÉES")
  ));
  assert.ok(gmailContext);
  emails.forEach((email) => assert.ok(gmailContext.content.includes(email.id)));
  assert.equal(
    modelRequest.messages.some((message) => message.role === "assistant" && message.content?.includes("Résumé inventé")),
    false
  );
});

test("falls back to subjects only when the model omits messages", async () => {
  const emails = Array.from({ length: 5 }, (_, index) => ({
    from: `Expéditeur ${index + 1}`,
    date: `Date ${index + 1}`,
    subject: `Sujet ${index + 1}`,
    excerpt: `Extrait réel ${index + 1}`
  }));
  const handler = createChatHandler({
    getGmailStatus: () => ({ connected: true }),
    searchGmail: async () => ({ messages: emails }),
    postJson: async () => ({
      choices: [{ message: { content: "Je ne peux pas consulter tes e-mails." } }]
    })
  });

  const response = await handler(null, {
    messages: [{ role: "user", content: "Résume mes 5 derniers e-mails." }]
  });

  assert.match(response, /objets des mails/);
  emails.forEach((email) => {
    assert.ok(response.includes(email.subject));
    assert.ok(!response.includes(email.excerpt));
  });
});

test("asks for the full name when a launch request matches several saved commands", async () => {
  const commands = ["Travail matin", "Travail soir"].map((name, index) => ({
    id: String(index),
    name,
    windows: [{ name: "Éditeur" }]
  }));
  const handler = createChatHandler({
    getCommands: () => commands,
    postJson: () => assert.fail("Ambiguous launches should be resolved before contacting the model"),
    runWorkspace: () => assert.fail("An ambiguous request must not launch a workspace")
  });
  const reply = await handler(null, { messages: [{ role: "user", content: "Lance ma commande Travail" }] });
  assert.match(reply, /Travail matin/);
  assert.match(reply, /Travail soir/);
});

test("launches the explicitly named Travail command from the Travaille transcription", async () => {
  const windows = [{ name: "Éditeur" }];
  const handler = createChatHandler({
    getCommands: () => [{ id: "work", name: "Travail", windows }],
    runWorkspace: async (actual) => {
      assert.equal(actual, windows);
      return [{ name: "Éditeur", success: true }];
    },
    postJson: () => assert.fail("An explicit saved command should not need AI interpretation")
  });
  const reply = await handler(null, {
    voice: true, messages: [{ role: "user", content: "Lance la commande Travaille." }]
  });
  assert.match(reply, /Commande « Travail »/);
  assert.match(reply, /Éditeur ouvert/);
});

test("passes each window result back to the model after a partial launch", async () => {
  const windows = [{ name: "Éditeur" }, { name: "Navigateur" }];
  const report = [
    { name: "Éditeur", success: true },
    { name: "Navigateur", success: false, error: "Écran déconnecté" }
  ];
  let requests = 0;
  const handler = createChatHandler({
    getCommands: () => [{ id: "work", name: "Travail", windows }],
    runWorkspace: async (actual) => {
      assert.deepEqual(actual, windows);
      return report;
    },
    postJson: async (_url, _headers, request) => {
      if (++requests === 1) {
        return { choices: [{ message: { tool_calls: [{
          id: "call",
          type: "function",
          function: { name: "launch_saved_command", arguments: '{"commandId":"work"}' }
        }] } }] };
      }
      assert.deepEqual(JSON.parse(request.messages.at(-1).content).windows, report);
      return { choices: [{ message: { content: "L’écran du navigateur est déconnecté." } }] };
    }
  });
  assert.match(await handler(null, {
    messages: [{ role: "user", content: "Lance Travail" }]
  }), /navigateur/);
});

test("stops a model request from the initiating renderer", async () => {
  const { EventEmitter } = require("node:events");
  const handlers = new Map();
  const updates = [];
  const sender = Object.assign(new EventEmitter(), {
    id: 1,
    isDestroyed: () => false,
    send: (channel, update) => updates.push([channel, update])
  });
  const handler = createChatHandler({
    postJson: async (_url, _headers, request, { signal }) => {
      assert.equal(request.stream, false);
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
  }, handlers);
  const event = { sender };
  const pending = handler(event, {
    messages: [{ role: "user", content: "Bonjour" }],
    requestId: "test-request"
  });
  assert.deepEqual(updates, []);
  handlers.get("chat:stop")(event, "test-request");
  await assert.rejects(pending, { name: "AbortError" });
});

test("delivers the complete reply without emitting intermediate text", async () => {
  const { EventEmitter } = require("node:events");
  const sender = Object.assign(new EventEmitter(), {
    id: 1,
    isDestroyed: () => false,
    send: () => assert.fail("Text should arrive only in the final reply")
  });
  const reply = "Bonjour. Voici la réponse complète.";
  const handler = createChatHandler({
    postJson: async (_url, _headers, request, options) => {
      assert.equal(request.stream, false);
      assert.equal(options.onText, undefined);
      return { choices: [{ message: { content: reply } }] };
    }
  });
  assert.equal(await handler({ sender }, {
    messages: [{ role: "user", content: "Bonjour" }],
    requestId: "full-reply"
  }), reply);
});

test("launches a named mission without contacting the language model", async () => {
  const handler = createChatHandler({
    getMissions: () => [{ id: "atelier", name: "Atelier" }],
    runMission: async (id) => {
      assert.equal(id, "atelier");
      return [{ name: "Dossier du projet", success: true }];
    },
    postJson: () => assert.fail("A named mission is resolved locally")
  });
  assert.match(await handler(null, {
    messages: [{ role: "user", content: "Lance la mission Atelier." }]
  }), /Dossier du projet ouvert/);
});

test("recognizes the dictated briefing phrase in both workspaces", async () => {
  let mode = "travail";
  const handler = createChatHandler({
    getSettings: () => ({ mode, providerUrl: "http://localhost:11434" }),
    getWorkBriefing: async () => ({ mailCount: 3 }),
    postJson: () => assert.fail("A briefing request should be handled locally")
  });
  const payload = { voice: true, messages: [{ role: "user", content: "fait moi le point" }] };
  assert.match(await handler(null, payload), /3 nouveau/);
  mode = "bureau";
  assert.match(await handler(null, payload), /Passe en mode Travail/);
});

test("routes Spotify requests straight to media controls without consulting Gmail", async () => {
  const handler = createChatHandler({
    controlMedia: async (action) => {
      assert.equal(action, "next");
      return "Morceau suivant.";
    },
    getGmailStatus: () => assert.fail("Music must not use Gmail"),
    postJson: () => assert.fail("Music uses a local action")
  });
  assert.equal(await handler(null, {
    messages: [{ role: "user", content: "Change ma musique sur Spotify." }]
  }), "Morceau suivant.");
});

test("links a spoken planning addition to its named mission", async () => {
  const handler = createChatHandler({
    getMissions: () => [{ id: "elysium", name: "Elysium" }],
    savePlanning: (entry) => {
      assert.equal(entry.missionId, "elysium");
      assert.equal(entry.start, "14:00");
    },
    postJson: () => assert.fail("An explicit planning edit uses the local planner")
  });
  assert.match(await handler(null, {
    voice: true, messages: [{ role: "user", content: "Planifie Elysium demain à 14 h." }]
  }), /ajouté/);
});

test("opens the mission linked to today's planning from an unnamed voice command", async () => {
  const today = new Date();
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  const handler = createChatHandler({
    getMissions: () => [{ id: "atelier", name: "Atelier" }],
    getPlanning: () => [{ date, missionId: "atelier" }],
    runMission: async (id) => {
      assert.equal(id, "atelier");
      return [{ name: "Dossier", success: true }];
    },
    postJson: () => assert.fail("The scheduled mission is resolved locally")
  });
  assert.match(await handler(null, {
    voice: true, messages: [{ role: "user", content: "Venom, ouvre la mission s’il te plaît." }]
  }), /Dossier ouvert/);
});

test("uses a saved GitHub repository as project context without exposing any tools", async () => {
  const handler = createChatHandler({
    getMissions: () => [{ id: "m", githubUrl: "https://github.com/test/project" }],
    readRepository: async (repository) => {
      assert.equal(repository.repo, "project");
      return { readme: "A calendar project." };
    },
    postJson: async (_url, _headers, request) => {
      assert.equal(request.tools, undefined);
      assert.match(request.messages[1].content, /A calendar project/);
      assert.equal(request.messages.at(-1).content, "Que fait le projet ?");
      return { choices: [{ message: { content: "C’est un calendrier." } }] };
    }
  });
  assert.equal(await handler(null, {
    missionId: "m",
    messages: [{ role: "user", content: "Que fait le projet ?" }]
  }), "C’est un calendrier.");
});

test("links a question naming Bot Elysium to its mission without a selected project", async () => {
  const handler = createChatHandler({
    getMissions: () => [{ id: "elysium", name: "Bot Elysium", githubUrl: "https://github.com/test/elysium" }],
    readRepository: async ({ repo }) => {
      assert.equal(repo, "elysium");
      return { readme: "Discord project." };
    },
    postJson: async (_url, _headers, request) => {
      assert.equal(request.messages.length, 3);
      assert.match(request.messages[1].content, /Discord project/);
      return { choices: [{ message: { content: "Le README décrit un bot Discord." } }] };
    }
  });
  assert.match(await handler(null, {
    messages: [
      { role: "user", content: "Autre sujet." },
      { role: "user", content: "Que peux-tu me dire sur ma mission « Bot Elysium » ?" }
    ]
  }), /bot Discord/);
});

test("keeps voice conversations on the local model", async () => {
  const handler = createChatHandler({
    getSettings: () => ({ providerUrl: "https://example.com/v1/chat/completions" }),
    postJson: () => assert.fail("Voice conversation must stay local")
  });
  await assert.rejects(handler(null, {
    voice: true,
    messages: [{ role: "user", content: "Bonjour" }]
  }), /Ollama local/);
});

test("switches mode by chat and uses the new style for the next answer", async () => {
  let mode = "travail";
  const handler = createChatHandler({
    getSettings: () => ({ mode, providerUrl: "http://localhost:11434", model: "test-model" }),
    setMode: (next) => { mode = next; },
    postJson: async (_url, _headers, request) => {
      assert.match(request.messages[0].content, /ton détendu/);
      return { choices: [{ message: { content: "Bonjour." } }] };
    }
  });
  assert.match(await handler(null, {
    messages: [{ role: "user", content: "Peux-tu passer en mode Bureau ?" }]
  }), /Mode Bureau activé/);
  assert.equal(mode, "bureau");
  assert.equal(await handler(null, { messages: [{ role: "user", content: "Bonjour" }] }), "Bonjour.");
});

test("understands spoken mode commands addressed to Venom", async () => {
  const spoken = [
    ["Venom, passe en mode bureau s’il te plaît.", "bureau"],
    ["Tu peux passer en mode de travail ?", "travail"],
    ["Salut Venom, mets-toi en mode bureau.", "bureau"],
    ["Change le mode en mode travail, merci.", "travail"],
    ["Passez en mode Bureau.", "bureau"],
    ["Passes en mode Bureau.", "bureau"],
    ["Passe en mode Travail.", "travail"],
    ["Alors Venom, est-ce que tu peux passer en mode Bureau ?", "bureau"],
    ["Passe-nous en mode Travail, merci.", "travail"],
    ["Venom, debout !", "travail"],
    ["Repasse en mode Bureau.", "bureau"]
  ];
  const changes = [];
  const handler = createChatHandler({
    setMode: (mode) => changes.push(mode),
    postJson: () => assert.fail("Known voice commands should not need AI interpretation")
  });
  for (const [content, mode] of spoken) {
    await handler(null, { voice: true, messages: [{ role: "user", content }] });
    assert.equal(changes.at(-1), mode);
  }
  assert.equal(changes.length, spoken.length);
});

test("applies a spoken mode change locally with a remote chat provider configured", async () => {
  let savedMode = "bureau";
  const handler = createChatHandler({
    getSettings: () => ({ mode: savedMode, providerUrl: "https://example.com/v1/chat/completions" }),
    setMode: (mode) => { savedMode = mode; },
    postJson: () => assert.fail("Mode changes do not need a model")
  });
  const response = await handler(null, {
    voice: true,
    messages: [{ role: "user", content: "Passe en mode Travail." }]
  });
  assert.equal(savedMode, "travail");
  assert.match(response, /Mode Travail activé/);
});

test("retries an overly long Gmail summary and displays only the short rewrite", async () => {
  let calls = 0;
  let reads = 0;
  const handler = createChatHandler({
    getGmailStatus: () => ({ connected: true }),
    searchGmail: async () => {
      reads++;
      return { messages: [{ subject: "Invitation", excerpt: "Envoi de la newsletter." }] };
    },
    postJson: async (_url, _headers, request) => {
      calls++;
      if (calls === 2) assert.match(request.messages.at(-1).content, /145 caractères/);
      const content = JSON.stringify([calls === 1 ? "Long extrait ".repeat(30) : "Le client propose une démo vendredi."]);
      return { choices: [{ message: { content } }] };
    }
  });
  const result = await handler(null, { messages: [{ role: "user", content: "Résume mes cinq derniers mails." }] });
  assert.equal(result, "1. Le client propose une démo vendredi.");
  assert.equal(calls, 2);
  assert.equal(reads, 1);
});

test("accepts a short numbered Gmail list even if the model skips JSON", async () => {
  const handler = createChatHandler({
    getGmailStatus: () => ({ connected: true }),
    searchGmail: async () => ({ messages: [{ subject: "Invitation" }, { subject: "Newsletter" }] }),
    postJson: async () => ({
      choices: [{ message: { content: "1. Le client confirme vendredi.\n2. LinkedIn suggère une nouvelle relation." } }]
    })
  });
  const result = await handler(null, { messages: [{ role: "user", content: "Résume mes cinq derniers mails." }] });
  assert.equal(result, "1. Le client confirme vendredi.\n2. LinkedIn suggère une nouvelle relation.");
});
