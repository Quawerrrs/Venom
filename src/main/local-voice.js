const { execFile } = require("node:child_process");
const { existsSync, statSync } = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "../../.voice");
const whisper = ["whisper", "whisper/Release", "whisper/bin"].map(
  (directory) => path.join(root, directory, "whisper-cli.exe")
).find(existsSync);
const whisperModel = path.join(root, "whisper-model.bin");
const piper = path.join(root, "piper", "piper.exe");
const piperModel = path.join(root, "fr_FR-tom-medium.onnx");
const supertonicRoot = path.join(root, "supertonic");

function hasSupertonic() {
  const supportFiles = ["helper.js", "node_modules/onnxruntime-node/package.json",
    "assets/voice_styles/M1.json", "assets/onnx/tts.json", "assets/onnx/unicode_indexer.json"];
  const models = {
    "duration_predictor.onnx": 3700147,
    "text_encoder.onnx": 36416150,
    "vector_estimator.onnx": 256534781,
    "vocoder.onnx": 101424195
  };
  return supportFiles.every((file) => existsSync(path.join(supertonicRoot, file))) &&
    Object.entries(models).every(([file, bytes]) =>
      statSync(path.join(supertonicRoot, "assets", "onnx", file), { throwIfNoEntry: false })?.size === bytes);
}

function checkVoiceInstallation() {
  if (!whisper || !existsSync(whisperModel) || !existsSync(piper) ||
      statSync(piperModel, { throwIfNoEntry: false })?.size !== 63511038 || !existsSync(piperModel + ".json")) {
    throw new Error("Les moteurs vocaux locaux ne sont pas installés dans le dossier .voice.");
  }
}

function run(executable, args, { input, signal, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, args, { signal, env, timeout: 25000, windowsHide: true }, (error) => {
      if (error) reject(new Error("Le moteur vocal local n’a pas pu terminer.", { cause: error }));
      else resolve();
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function usingTempFiles(action) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "venom-voice-"));
  const wav = path.join(directory, "voice.wav");
  const prefix = path.join(directory, "transcript");
  try {
    return await action(wav, prefix);
  } finally {
    await Promise.all([wav, prefix + ".txt"].map((file) => fs.unlink(file).catch(() => {})));
    await fs.rmdir(directory).catch(() => {});
  }
}

async function transcribeVoice(audio, signal) {
  checkVoiceInstallation();
  if (!(audio instanceof Uint8Array) || audio.byteLength < 44 || audio.byteLength > 600000) {
    throw new Error("La durée du message vocal est invalide.");
  }
  const bytes = Buffer.from(audio);
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Le format audio est invalide.");
  }
  return usingTempFiles(async (wav, prefix) => {
    await fs.writeFile(wav, bytes, { signal });
    await run(whisper, ["-m", whisperModel, "-f", wav, "-l", "fr", "-t", "6", "-nt", "--prompt",
      "Venom, fais-moi le point. Faisons le point. Ouvre la mission. Passe en mode Travail. Passe en mode Bureau. Morceau suivant.", "-otxt", "-of", prefix], { signal });
    const text = await fs.readFile(prefix + ".txt", { encoding: "utf8", signal });
    return text.replace(/\[[^\]]*\]|\([^)]*\)/g, "").trim().slice(0, 4000);
  });
}

function readingExcerpt(text) {
  const cleaned = text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "").replace(/[*#_`>]/g, "")
    .replace(/\s+/g, " ").trim();
  if (cleaned.length <= 420) return cleaned;
  const boundary = cleaned.slice(0, 420).lastIndexOf(" ");
  return cleaned.slice(0, boundary > 0 ? boundary : 420) + ". La suite est affichée dans le chat.";
}

async function readAssistantVoice(wav, signal) {
  const audio = await fs.readFile(wav, { signal });
  if (audio.length < 36 || audio.toString("ascii", 0, 4) !== "RIFF" ||
      audio.toString("ascii", 8, 12) !== "WAVE") return audio.toString("base64");

  // Lower the pitch slightly on either local engine, with the matching PCM byte rate.
  for (let offset = 12; offset + 8 <= audio.length;) {
    const size = audio.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (data + size > audio.length) break;
    if (audio.toString("ascii", offset, offset + 4) === "fmt " && size >= 16) {
      if (audio.readUInt16LE(data) !== 1) break;
      const sampleRate = Math.round(audio.readUInt32LE(data + 4) * .96 * .97);
      audio.writeUInt32LE(sampleRate, data + 4);
      audio.writeUInt32LE(sampleRate * audio.readUInt16LE(data + 12), data + 8);
      break;
    }
    offset = data + size + size % 2;
  }
  return audio.toString("base64");
}

async function speakVoice(text, signal) {
  checkVoiceInstallation();
  const excerpt = readingExcerpt(typeof text === "string" ? text : "");
  if (!excerpt) return null;
  return usingTempFiles(async (wav) => {
    if (hasSupertonic()) {
      try {
        await run(process.execPath, [path.join(__dirname, "supertonic-speak.mjs"), supertonicRoot, wav], {
          input: excerpt, signal, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }
        });
        return await readAssistantVoice(wav, signal);
      } catch {
        signal?.throwIfAborted();
      }
    }
    await run(piper, [
      "--model", piperModel,
      "--espeak_data", path.join(root, "piper", "espeak-ng-data"),
      "--length_scale", "1.03", "--sentence_silence", "0.24",
      "--output_file", wav, "--json-input"
    ], { input: JSON.stringify({ text: excerpt }) + "\n", signal });
    return readAssistantVoice(wav, signal);
  });
}

module.exports = { checkVoiceInstallation, transcribeVoice, speakVoice };
