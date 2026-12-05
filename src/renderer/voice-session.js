(() => {
  const api = window.launchAI;
  const toggle = document.getElementById("voice-toggle");
  const status = document.getElementById("voice-status");
  let session;

  function setPhase(current, phase) {
    if (session !== current) return;
    current.phase = phase;
    updateAssistantPresence();
  }

  function stopAudio(current) {
    current.playback?.();
  }

  function closeSession(message = "Micro coupé.") {
    const current = session;
    session = null;
    if (current) {
      stopAudio(current);
      current.stream?.getTracks().forEach((track) => track.stop());
      current.processor?.disconnect();
      current.source?.disconnect();
      current.context?.close().catch(() => {});
      api.stopLocalVoice().catch(() => {});
    }
    toggle.textContent = "Mode vocal";
    toggle.setAttribute("aria-pressed", "false");
    status.textContent = message;
    updateAssistantPresence();
  }

  async function encodeWav(samples, inputRate) {
    const length = Math.ceil(samples.length * 16000 / inputRate);
    const resampler = new OfflineAudioContext(1, length, 16000);
    const clip = resampler.createBuffer(1, samples.length, inputRate);
    clip.copyToChannel(samples, 0);
    const source = resampler.createBufferSource();
    source.buffer = clip;
    source.connect(resampler.destination);
    source.start();
    const pcm = (await resampler.startRendering()).getChannelData(0);
    const bytes = new Uint8Array(44 + pcm.length * 2);
    const view = new DataView(bytes.buffer);
    for (const [offset, text] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]]) {
      bytes.set(new TextEncoder().encode(text), offset);
    }
    view.setUint32(4, bytes.length - 8, true);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    view.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
    }
    return bytes;
  }

  async function sendUtterance(current, frames) {
    setPhase(current, "transcribing");
    try {
      const samples = new Float32Array(frames.reduce((size, frame) => size + frame.length, 0));
      let offset = 0;
      for (const frame of frames) {
        samples.set(frame, offset);
        offset += frame.length;
      }
      const wav = await encodeWav(samples, current.context.sampleRate);
      if (session !== current) return;
      const text = await api.transcribeLocalVoice(wav);
      if (session !== current) return;
      setPhase(current, "listening");
      if (text && /[\p{L}\p{N}]/u.test(text)) {
        chatInput.value = text;
        chatForm.requestSubmit();
      }
    } catch (error) {
      if (session === current) {
        status.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        setPhase(current, "listening");
      }
    }
  }

  function capture(current, event) {
    if (session !== current || pendingRequest || !["listening", "speaking"].includes(current.phase)) {
      current.preRoll = [];
      current.onset = 0;
      current.frames = null;
      return;
    }
    const input = event.inputBuffer.getChannelData(0);
    let sum = 0;
    for (const value of input) sum += value * value;
    const threshold = current.phase === "speaking" ? 0.045 : current.frames ? 0.008 : 0.012;
    const rms = Math.sqrt(sum / input.length);
    current.level = Math.min(1, rms * 9);
    const loud = rms >= threshold;
    const frame = Float32Array.from(input);
    const seconds = input.length / current.context.sampleRate;

    if (!current.frames) {
      current.preRoll.push(frame);
      while ((current.preRoll.length - 1) * seconds >= 0.52) current.preRoll.shift();
      current.onset = loud ? current.onset + seconds : 0;
      if (current.onset >= (current.phase === "speaking" ? 0.16 : 0.075)) {
        if (current.phase === "speaking") stopAudio(current);
        setPhase(current, "listening");
        current.frames = current.preRoll;
        current.preRoll = [];
        current.elapsed = current.frames.length * seconds;
        current.silence = 0;
      }
      return;
    }
    current.frames.push(frame);
    current.elapsed += seconds;
    current.silence = loud ? 0 : current.silence + seconds;
    if (current.silence >= 0.8 || current.elapsed >= 15) {
      const frames = current.frames;
      current.frames = null;
      current.onset = 0;
      if (current.elapsed - current.silence >= 0.26) sendUtterance(current, frames);
    }
  }

  function openSession() {
    if (session) return session.ready;
    const current = { phase: "starting", preRoll: [], onset: 0 };
    session = current;
    toggle.textContent = "Couper le micro";
    toggle.setAttribute("aria-pressed", "true");
    status.textContent = "Ouverture du micro…";
    updateAssistantPresence();
    current.ready = initializeSession(current);
    return current.ready;
  }

  async function initializeSession(current) {
    try {
      await api.checkLocalVoice();
      if (session !== current) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false
      });
      if (session !== current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      current.stream = stream;
      stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => {
        if (session === current) closeSession("Micro déconnecté.");
      }));
      current.context = new AudioContext();
      current.source = current.context.createMediaStreamSource(stream);
      current.processor = current.context.createScriptProcessor(4096, 1, 1);
      current.processor.onaudioprocess = (event) => capture(current, event);
      current.source.connect(current.processor);
      current.processor.connect(current.context.destination);
      await current.context.resume();
      if (session === current) {
        status.textContent = "Micro actif · Ctrl + Maj + Espace pour le couper";
        setPhase(current, "listening");
        return current;
      }
    } catch (error) {
      if (session === current) {
        const message = error.name === "NotAllowedError" ? "Autorise le microphone dans Windows."
          : error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        closeSession(message);
      }
    }
  }

  async function speak(current, text) {
    if (!current || current !== session) return;
    setPhase(current, "preparing");
    try {
      const result = await api.speakLocalVoice(text);
      if (current !== session) return;
      if (!result) {
        setPhase(current, "listening");
        return;
      }
      const bytes = Uint8Array.from(atob(result), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      const audio = new Audio(url);
      const stop = () => {
        if (current.playback !== stop) return;
        current.playback = null;
        audio.pause();
        URL.revokeObjectURL(url);
        setPhase(current, "listening");
      };
      current.playback = stop;
      audio.addEventListener("ended", stop, { once: true });
      audio.addEventListener("error", stop, { once: true });
      setPhase(current, "speaking");
      await audio.play();
    } catch (error) {
      if (current !== session) return;
      stopAudio(current);
      status.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      setPhase(current, "listening");
    }
  }

  function toggleSession() {
    if (session) closeSession();
    else openSession();
  }

  window.venomVoice = {
    openSession,
    session: () => session,
    pausePlayback: () => { if (session) stopAudio(session); },
    speak,
    label: () => ({
      starting: "Ouverture du micro",
      listening: "Je t’écoute",
      transcribing: "Transcription",
      preparing: "Préparation de la voix",
      speaking: "Venom parle"
    })[session?.phase]
  };
  toggle.addEventListener("click", toggleSession);
  window.addEventListener("keydown", (event) => {
    if (!event.repeat && event.ctrlKey && event.shiftKey && event.code === "Space") {
      event.preventDefault();
      if (!session) document.querySelector('[data-view="chat"]').click();
      toggleSession();
    }
  });
  document.querySelectorAll(".nav-button:not([data-view=chat])").forEach((button) => {
    button.addEventListener("click", () => { if (session) closeSession(); });
  });
  window.addEventListener("pagehide", () => { if (session) closeSession(); });
})();
