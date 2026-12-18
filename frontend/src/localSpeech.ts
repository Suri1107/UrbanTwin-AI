import { workspaceRequest } from "./workspaceRequest";

export async function localCommand(
  signal: AbortSignal,
  status: (text: string) => void,
) {
  const context = new AudioContext({ sampleRate: 16000 });
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  const release = () => {
    stream?.getTracks().forEach((t) => t.stop());
    if (node) {
      node.port.onmessage = null;
      node.disconnect();
      node.port.close();
      node = undefined;
    }
    if (context.state !== "closed") void context.close();
  };
  signal.addEventListener("abort", release, { once: true });
  const rate = 16000;
  const pcm = new Int16Array(rate * 7);
  let offset = 0,
    lastLoud = 0,
    loudSamples = 0;
  try {
    status("Opening microphone…");
    const running = context.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    signal.throwIfAborted();
    await running;
    await context.audioWorklet.addModule("/voice-capture.js");
    signal.throwIfAborted();
    node = new AudioWorkletNode(context, "voice-capture");
    const source = context.createMediaStreamSource(stream);
    const capture = node;
    status("Listening locally… Say Open weather or Help.");
    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        if (!offset) reject(new Error("audio-capture"));
        else resolve();
      };
      const timer = setTimeout(finish, 7400);
      signal.addEventListener("abort", finish, { once: true });
      capture.port.onmessage = ({ data }: { data: Float32Array }) => {
        if (finished) return;
        let energy = 0;
        for (const sample of data) {
          if (offset >= pcm.length) break;
          pcm[offset++] = Math.max(
            -32768,
            Math.min(32767, Math.round(sample * 32767)),
          );
          energy += sample * sample;
        }
        if (Math.sqrt(energy / data.length) > 0.009) {
          lastLoud = offset;
          loudSamples += data.length;
        }
        if (
          offset >= pcm.length ||
          (loudSamples > rate * 0.12 && offset - lastLoud > rate * 0.85)
        )
          finish();
      };
      source.connect(capture).connect(context.destination);
    });
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
  if (loudSamples < rate * 0.06) throw Error("no-speech");
  status("Recognising on this laptop…");
  const body = new Int16Array(Math.min(rate * 8, offset + rate));
  body.set(pcm.subarray(0, offset));
  const res = await workspaceRequest("users/voice", {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(13000)]),
    headers: { "Content-Type": "application/octet-stream" },
    body: body.buffer,
  });
  if (!res.ok) throw Error("local-service");
  const { command } = await res.json();
  if (!command) throw Error("unclear");
  return String(command);
}
