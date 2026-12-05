import path from "node:path";
import { pathToFileURL } from "node:url";

const [root, output] = process.argv.slice(2);
const { loadTextToSpeech, loadVoiceStyle, writeWavFile } = await import(
  pathToFileURL(path.join(root, "helper.js")).href
);
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const text = Buffer.concat(chunks).toString("utf8");
const tts = await loadTextToSpeech(path.join(root, "assets", "onnx"));
const voice = loadVoiceStyle([path.join(root, "assets", "voice_styles", "M1.json")]);
const { wav, duration } = await tts.call(text, "fr", voice, 8, 1.00, 0.24);
writeWavFile(output, wav.slice(0, Math.ceil(duration[0] * tts.sampleRate)), tts.sampleRate);
