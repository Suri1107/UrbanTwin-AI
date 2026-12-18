import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: () => void;
  onend: () => void;
};
type Browser = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
const aliases: Record<string, string> = {
  weather: "environment",
  traffic: "traffic",
  metro: "metro",
  map: "map",
  planner: "planner",
  "trip planner": "planner",
  emergency: "emergency",
  saved: "saved",
  language: "language",
  home: "overview",
  मौसम: "environment",
  ಹವಾಮಾನ: "environment",
};
export function Voice({ tabs }: { tabs: { id: string; name: string }[] }) {
  const [status, note] = useState(""),
    [listening, listen] = useState(false);
  const active = useRef<Recognition | null>(null);
  const browser = window as Browser,
    Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  function speak(text: string) {
    note(text);
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang =
      ({ hi: "hi-IN", kn: "kn-IN" } as Record<string, string>)[
        document.documentElement.lang
      ] ?? "en-IN";
    speechSynthesis.speak(u);
  }
  function command(raw: string) {
    const text = raw
      .toLowerCase()
      .replace(/[.?!।]+$/, "")
      .replace(/^(open|show|go to) /, "")
      .trim();
    const id =
      aliases[text] ?? tabs.find((t) => t.name.toLowerCase() === text)?.id;
    if (id) {
      location.assign("/workspace?view=" + id);
      return;
    }
    if (/\bto\b/.test(text) && document.querySelector(".plan-grid")) {
      window.dispatchEvent(new CustomEvent("travel-plan", { detail: text }));
      speak("Checking the stations. Say read page for the comparison.");
      return;
    }
    if (["read", "read page", "पढ़ो", "ಓದಿ"].includes(text)) {
      const content =
        document.querySelector<HTMLElement>(
          ".trip-step,.plan-results,.weather-metrics",
        ) ?? document.querySelector<HTMLElement>(".command-main");
      speak(content?.innerText.slice(0, 1200) ?? "No content yet");
      return;
    }
    if (text === "help") {
      speak(
        "Say open followed by a tab name. " +
          tabs.map((t) => t.name).join(", ") +
          ". Say read page, next, back, or start directions.",
      );
      return;
    }
    const selectors: Record<string, string> = {
      "start directions": ".begin-trip",
      next: ".trip-step + .trip-options button:last-child",
      back: ".trip-step + .trip-options button:first-child",
      "speak directions":
        ".last-mile button[aria-pressed=false]:nth-of-type(2)",
    };
    const control =
      selectors[text] &&
      document.querySelector<HTMLButtonElement>(selectors[text]);
    if (control && !control.disabled) {
      control.click();
      return;
    }
    speak("Command unavailable. Say help to hear the options.");
  }
  function toggle() {
    if (active.current) {
      active.current.abort();
      active.current = null;
      listen(false);
      note("Stopped");
      return;
    }
    if (!Engine) {
      speak("Voice input unavailable. Use keyboard controls or read page.");
      return;
    }
    window.speechSynthesis?.cancel();
    const rec = new Engine();
    rec.lang = document.documentElement.lang + "-IN";
    active.current = rec;
    listen(true);
    note("Listening…");
    rec.onresult = (e) => {
      if (active.current === rec) {
        note("Command received");
        command(e.results[0][0].transcript);
      }
    };
    rec.onerror = () => {
      if (active.current === rec)
        note("Microphone or recognition unavailable. Check permissions.");
    };
    rec.onend = () => {
      if (active.current === rec) {
        active.current = null;
        listen(false);
        note((s) => (s === "Listening…" ? "No speech detected." : s));
      }
    };
    try {
      rec.start();
    } catch {
      rec.onerror();
      rec.onend();
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.altKey && e.shiftKey && e.code === "KeyV") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "Escape") {
        window.speechSynthesis?.cancel();
        active.current?.abort();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
      window.speechSynthesis?.cancel();
    },
    [],
  );
  return (
    <div className="voice-tools">
      <button
        aria-keyshortcuts="Alt+Shift+V"
        aria-describedby="voice-help"
        onClick={toggle}
      >
        <Mic size={16} />
        {listening ? "Stop listening" : "Voice assistant"}
      </button>
      <button onClick={() => command("read page")}>Read page</button>
      <button
        onClick={() => {
          window.speechSynthesis?.cancel();
          note("");
        }}
      >
        Stop reading
      </button>
      <small id="voice-help">
        Alt + Shift + V · Say “Help”, “Open weather” or a tab name. Your browser
        may send speech to its recognition service.
      </small>
      <span role="status" className="voice-status">
        {status.slice(0, 90)}
      </span>
    </div>
  );
}
