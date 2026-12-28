"use client";
import { useState, useRef, useEffect } from "react";
import Markdown from "react-markdown";

const TOPICS = [
  { cls: "health", title: "Arogya", deva: "आरोग्य", sub: "Health & wellbeing", items: [
    "How much sleep do I need?",
    "What are signs of dehydration?",
    "Find the nearest hospital",
    "Is there a dentist near me?",
  ]},
  { cls: "edu", title: "Vidya", deva: "विद्या", sub: "Learning & education", items: [
    "Explain photosynthesis simply",
    "How do I study more effectively?",
    "Which colleges are near me?",
    "Tips to prepare for exams",
  ]},
];

const Mic = ({ s = 22 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
  </svg>
);
const Stop = ({ s = 18 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
const Send = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
const Lotus = ({ s = 22 }) => (
  <svg width={s} height={s} viewBox="0 0 100 100" fill="currentColor" aria-hidden>
    {[-64, -32, 0, 32, 64].map((r) => (
      <path key={r} transform={`rotate(${r} 50 86)`} opacity={r === 0 ? 1 : 0.8}
        d="M50 86C38 66 40 40 50 18C60 40 62 66 50 86Z" />
    ))}
    <path d="M14 88Q50 98 86 88" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
  </svg>
);

export default function Home() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const recRef = useRef(null);
  const endRef = useRef(null);
  const locRef = useRef(undefined); // undefined = not asked yet, null = denied
  const [located, setLocated] = useState(false);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const getLocation = () =>
    locRef.current !== undefined
      ? Promise.resolve(locRef.current)
      : new Promise((resolve) => {
          if (!navigator.geolocation) return resolve((locRef.current = null));
          navigator.geolocation.getCurrentPosition(
            (p) => {
              // rounded to ~100 m before leaving the browser
              locRef.current = { lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) };
              setLocated(true);
              resolve(locRef.current);
            },
            () => resolve((locRef.current = null)),
            { timeout: 8000, maximumAge: 600000 }
          );
        });

  async function send(text) {
    text = text.trim();
    if (!text) return;
    if (busy) return setQueued(text); // asked while still answering: send it next, don't drop it
    const history = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    let reply = "";
    const location = await getLocation();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, location }),
      });
      if (res.status === 429) {
        reply = "You're asking quickly. Please wait a minute and try again.";
        setMessages([...history, { role: "assistant", content: reply }]);
        setBusy(false);
        return;
      }
      if (!res.ok) throw new Error();
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply += dec.decode(value, { stream: true });
        setMessages([...history, { role: "assistant", content: reply }]);
      }
    } catch {
      reply = "Sorry, something went wrong. Please try again.";
      setMessages([...history, { role: "assistant", content: reply }]);
    }
    setBusy(false);
    // never talk over an open mic: on phones that silences it
    if (speak && reply && !recRef.current) speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
  }

  const [queued, setQueued] = useState("");
  useEffect(() => {
    if (busy || !queued) return;
    setQueued("");
    send(queued);
  }, [busy, queued]);

  const sendRef = useRef(send);
  sendRef.current = send; // recorder callbacks outlive renders; always call the latest send
  const [micErr, setMicErr] = useState("");

  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState(null); // model download %, first use only
  const workerRef = useRef(null);

  async function transcribeOnDevice(blob) {
    // Whisper wants 16 kHz mono samples; the browser decodes and resamples in one step
    const ctx = new AudioContext({ sampleRate: 16000 });
    const audio = (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    ctx.close();
    const w = (workerRef.current ??= new Worker(new URL("./stt.worker.js", import.meta.url), { type: "module" }));
    return new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => {
        if ("progress" in data) return setProgress(data.progress);
        data.error ? reject(new Error(data.error)) : resolve(data.text);
      };
      w.onerror = (e) => reject(new Error(e.message));
      w.postMessage(audio, [audio.buffer]);
    });
  }

  // Record with MediaRecorder and transcribe on the device: iPhone's built-in speech recognition stops hearing after 1-2 questions.
  async function toggleMic() {
    if (listening) return stopMic();
    if (transcribing || recRef.current) return; // recRef is set while the mic permission prompt is open: ignore extra taps
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return alert("Voice input isn't supported in this browser.");
    setMicErr("");
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    recRef.current = "starting";
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      recRef.current = null;
      return setMicErr("Microphone blocked. Allow mic access for this site and try again.");
    }
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); // release the mic every time, or iOS keeps it half-open
      clearTimeout(rec.cap);
      recRef.current = null;
      setListening(false);
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/mp4" });
      if (blob.size < 1000) return setMicErr("Didn't hear anything, tap the mic and try again.");
      setTranscribing(true);
      try {
        const text = await transcribeOnDevice(blob);
        if (text) sendRef.current(text);
        else setMicErr("Didn't hear anything, tap the mic and try again.");
      } catch (e) {
        console.error("transcribe", e);
        setMicErr("Couldn't understand the audio. Please try again.");
      }
      setTranscribing(false);
      setProgress(null);
    };
    recRef.current = rec;
    rec.start();
    rec.cap = setTimeout(stopMic, 30000); // the server caps uploads; 30 s is plenty for one question
    setListening(true);
  }

  function stopMic() {
    if (recRef.current?.state === "recording") recRef.current.stop();
  }

  return (
    <>
    <div className="band" />
    <main className="app">
      <header className="top">
        <div className="brand">
          <span className="logo"><Lotus s={26} /></span>
          <div>
            <div className="name">Arogya Vidya Vani</div>
            <div className="deva">आरोग्य · विद्या · वाणी</div>
          </div>
        </div>
        <button className="toggle" aria-pressed={speak} onClick={() => setSpeak(!speak)} aria-label="Read answers aloud">
          <span className="lbl">Read aloud</span> <span className="switch" />
        </button>
      </header>

      <div className="feed" aria-live="polite">
        {!messages.length ? (
          <div className="hero">
            <span className="eyebrow">Health · Education · Voice</span>
            <h1>Speak your question.<br /><em>Learn. Be well.</em></h1>
            <p>Ask about your health or your studies, and find doctors, hospitals and schools near you.</p>
            <div className="micwrap">
              <button className={`bigmic ${listening ? "on" : ""}`} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Start voice input"}>{listening ? <Stop s={38} /> : <Mic s={38} />}</button>
            </div>
            <span className="hint">{listening ? "Listening… tap to stop" : "Tap the mic, speak, then tap stop"}</span>
            <div className="topics">
              {TOPICS.map((t) => (
                <section key={t.title} className={`topic ${t.cls}`}>
                  <h2>{t.title}<small>{t.deva}</small></h2>
                  <p>{t.sub}</p>
                  {t.items.map((q) => (
                    <button key={q} className="chip" onClick={() => send(q)}>{q}</button>
                  ))}
                </section>
              ))}
            </div>
            <div className="credit">
              <span>Developed by</span>
              <strong>Raghuveer</strong><i>&amp;</i><strong>Gireesh</strong>
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`row ${m.role === "user" ? "user" : "bot"}`}>
              {m.role !== "user" && <span className="avatar"><Lotus /></span>}
              <div className="bubble">
                {m.role === "user" ? m.content : m.content ? <Markdown components={{ a: (p) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>{m.content}</Markdown> : <span className="dots"><i /><i /><i /></span>}
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <button type="button" className={`icon mic ${listening ? "on" : ""}`} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Start voice input"}>
          {listening ? <Stop /> : <Mic />}
        </button>
        <input value={input} onChange={(e) => setInput(e.target.value)} aria-label="Your question"
          placeholder={listening ? "Listening… tap stop when done" : transcribing ? (progress != null && progress < 100 ? `Downloading voice model (first time only)… ${progress}%` : "Transcribing…") : micErr || "Ask a health or education question"} />
        <button className="icon send" disabled={busy || !input.trim()} aria-label="Send"><Send /></button>
      </form>
      <p className="note">
        General information only, not medical advice.{located && " Using your location to find nearby services."}
        <br />Developed by <b>Raghuveer</b> and <b>Gireesh</b>
      </p>
    </main>
    </>
  );
}
