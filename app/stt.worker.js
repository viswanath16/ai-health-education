// On-device speech-to-text: Whisper runs in this worker so the page stays responsive while it thinks.
import { pipeline } from "@huggingface/transformers";

let asr; // the model is downloaded once (~77 MB), then served from the browser cache

self.onmessage = async ({ data: audio }) => {
  try {
    asr ??= pipeline("automatic-speech-recognition", "onnx-community/whisper-base.en", {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p) => p.status === "progress_total" && self.postMessage({ progress: Math.round(p.progress) }),
    });
    const { text } = await (await asr)(audio);
    self.postMessage({ text: text.trim() });
  } catch (e) {
    asr = undefined; // let the next tap retry the download
    self.postMessage({ error: String(e?.message || e) });
  }
};
