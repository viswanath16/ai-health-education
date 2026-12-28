"use client";
import { useState, useRef, useEffect } from "react";
import Markdown from "react-markdown";

const SUGGESTIONS = [
  "How much sleep do I need?",
  "Explain photosynthesis simply",
  "What are signs of dehydration?",
  "How do I study more effectively?",
];

const Mic = ({ s = 22 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
  </svg>
);
const Stop = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
const Send = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
const Spark = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z" />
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
    if (!text || busy) return;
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
    if (speak && reply) speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
  }

  function toggleMic() {
    if (listening) return recRef.current?.stop();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert("Voice input isn't supported in this browser. Try Chrome, Edge or Safari.");
    const rec = new SR();
    rec.lang = "en-US";
    rec.onresult = (e) => send(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    speechSynthesis.cancel();
    rec.start();
    setListening(true);
  }

  return (
    <main className="app">
      <header className="top">
        <div className="brand">
          <span className="logo"><Spark /></span> Arogya Vidya Vani
        </div>
        <button className="toggle" aria-pressed={speak} onClick={() => setSpeak(!speak)}>
          Read aloud <span className="switch" />
        </button>
      </header>

      <div className="feed" aria-live="polite">
        {!messages.length ? (
          <div className="hero">
            <button className="bigmic" onClick={toggleMic} aria-label="Start voice input"><Mic s={36} /></button>
            <h1>What would you like<br />to learn today?</h1>
            <p>Tap the mic and ask anything about health or education. Or pick a question below.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`row ${m.role === "user" ? "user" : "bot"}`}>
              {m.role !== "user" && <span className="avatar"><Spark /></span>}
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
          placeholder={listening ? "Listening…" : "Ask a health or education question"} />
        <button className="icon send" disabled={busy || !input.trim()} aria-label="Send"><Send /></button>
      </form>
      <p className="note">
        General information only, not medical advice.{located && " Using your location to find nearby services."}
        <br />Developed by Raghuveer and Girish
      </p>
    </main>
  );
}
