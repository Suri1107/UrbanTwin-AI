import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { localCommand } from "./localSpeech";
type Recognition = {
  lang: string;
  processLocally?: boolean;
  start: () => void;
  abort: () => void;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type EngineType = {
  new (): Recognition;
  available?: (options: {
    langs: string[];
    processLocally: boolean;
  }) => Promise<string>;
};
type Browser = Window & {
  SpeechRecognition?: EngineType;
  webkitSpeechRecognition?: EngineType;
};
const blocked =
  "Microphone access blocked. Open the site controls beside the address, allow Microphone for this site, then retry.";
const errors: Record<string, string> = {
  "local-service":
    "Windows recognition did not respond. Retry or switch to browser speech.",
  unclear:
    "Sorry, I couldn't match that command. Try Open weather, Open planner or Help.",
  "not-allowed": blocked,
  NotAllowedError: blocked,
  SecurityError: blocked,
  "audio-capture":
    "No microphone audio. Check your input device, mute switch and Windows microphone permissions.",
  NotFoundError: "No microphone detected. Connect or select an input device.",
  NotReadableError:
    "Microphone unavailable. Close other recording apps and retry.",
  "no-speech":
    "No speech detected. Check mute and speak after Listening appears.",
  "language-not-supported":
    "This speech service does not support the selected language. Try English or use dictation below.",
  "service-not-allowed":
    "The browser blocked its speech service. Try a different browser or use dictation below.",
  network:
    "The speech service could not connect. Check your connection or use dictation below.",
  unsupported:
    "Speech recognition is unavailable in this browser. Use dictation below.",
  insecure:
    "Microphone access needs HTTPS or localhost. Open the local site at http://127.0.0.1:5173/ on this computer.",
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
function stationKey(name: string) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  switch (key) {
    case "gyanabharathi":
    case "gnanabharathi":
    case "janabharathi":
    case "jnanabharati":
      return "jnanabharathi";
    case "chalaghatta":
    case "challagatta":
      return "challaghatta";
    case "whitefield":
      return "whitefieldkadugodi";
    case "nayandahalli":
      return "pantharapalyanayandahalli";
    case "bommasandra":
      return "deltaelectronicsbommasandra";
    case "sgpalya":
      return "sgpalyatavarekere";
    default:
      return key;
  }
}
export function Voice({
  tabs,
  changeLanguage,
}: {
  tabs: { id: string; name: string; english: string }[];
  changeLanguage: (language: "en" | "kn" | "hi") => Promise<boolean>;
}) {
  const [status, note] = useState(""),
    [listening, listen] = useState(false);
  const active = useRef<Recognition | null>(null);
  const recording = useRef<AbortController | null>(null);
  const [installed, ready] = useState(false),
    [useWindows, selectWindows] = useState(false);
  useEffect(() => {
    if (
      !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) ||
      !window.AudioWorkletNode
    )
      return;
    const c = new AbortController();
    fetch("/api/v1/users/voice", { signal: c.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => {
        if (v?.available && !c.signal.aborted) {
          ready(true);
          selectWindows(true);
        }
      })
      .catch(() => undefined);
    return () => c.abort();
  }, []);
  const [failure, fail] = useState(""),
    [input, setInput] = useState(""),
    [checking, check] = useState(false),
    [mic, micStatus] = useState(""),
    [local, setLocal] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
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
      .replace(/[,.!?।]/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/^open a i /, "open ai ")
      .replace(/co[- ]pilot$/, "copilot")
      .replace(/[.?!।]+$/, "")
      .replace(/^(open|show|go to) /, "")
      .trim();
    const id =
      (Object.hasOwn(aliases, text) ? aliases[text] : undefined) ??
      tabs.find(
        (t) =>
          t.name.toLowerCase() === text || t.english.toLowerCase() === text,
      )?.id;
    if (id) {
      location.assign("/workspace?view=" + id);
      return;
    }
    const language =
      /^(?:change (?:the )?language to|switch to) (kannada|hindi|english)$/.exec(
        text,
      )?.[1];
    if (language) {
      const code =
        language === "kannada" ? "kn" : language === "hindi" ? "hi" : "en";
      void changeLanguage(code).then((ok) =>
        speak(
          ok
            ? "Language changed to " + language
            : "Could not save the language. Please try again.",
        ),
      );
      return;
    }
    const station = /^(from|to) station(?: (.+))?$/.exec(text);
    if (station) {
      const [, side, requested] = station;
      const field = document.querySelector<HTMLSelectElement>(
        '[data-voice-station="' + side + '"]',
      );
      if (!field)
        return speak(
          "Open Namma Metro or AI trip planner and wait for stations to load.",
        );
      field.focus();
      if (!requested || /^choose (a )?station$/.test(requested))
        return speak("Say " + side + " station followed by its name.");
      const option = Array.from(field.options).find(
        (o) => o.value && stationKey(o.text) === stationKey(requested),
      );
      if (!option)
        return speak("Station not found. Please repeat the station name.");
      const other = document.querySelector<HTMLSelectElement>(
        '[data-voice-station]:not([data-voice-station="' + side + '"])',
      );
      if (option.disabled || option.value === other?.value)
        return speak("Choose two different stations.");
      field.value = option.value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      return speak(side + " station set to " + option.text);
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
          ". Say change the language to Kannada, Hindi or English. In Namma Metro or AI trip planner, say From station Jnanabharathi, then To station Challaghatta. Say read page, next, back, or start directions.",
      );
      return;
    }
    const selectors: Record<string, string> = {
      "start directions": ".start-gps, .begin-trip",
      next: ".trip-step + .trip-options button:last-child",
      back: ".trip-step + .trip-options button:first-child",
      "speak directions":
        ".last-mile button[aria-pressed=false]:nth-of-type(2)",
    };
    const control =
      Object.hasOwn(selectors, text) &&
      document.querySelector<HTMLButtonElement>(selectors[text]);
    if (control && !control.disabled) {
      control.click();
      return;
    }
    speak("Command unavailable. Say help to hear the options.");
  }
  function stop() {
    generation.current++;
    recording.current?.abort();
    recording.current = null;
    const rec = active.current;
    active.current = null;
    rec?.abort();
    listen(false);
    note("Stopped");
  }
  async function problem(code: string, language = "") {
    const attempt = ++generation.current;
    const msg =
      errors[code] ??
      "Speech recognition could not start. Check the microphone or use dictation below.";
    fail(msg);
    note("");
    setLocal("");
    if (
      !language ||
      !Engine?.available ||
      !["network", "service-not-allowed", "language-not-supported"].includes(
        code,
      )
    )
      return;
    for (const lang of language === "en-IN" ? ["en-IN", "en-US"] : [language]) {
      try {
        if (
          (await Engine.available({ langs: [lang], processLocally: true })) ===
          "available"
        ) {
          if (attempt === generation.current) setLocal(lang);
          return;
        }
      } catch {
        return;
      }
    }
  }
  async function testMic() {
    check(true);
    micStatus("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        micStatus("Microphone testing is unavailable in this browser.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ready = stream
        .getAudioTracks()
        .some((track) => track.readyState === "live");
      stream.getTracks().forEach((track) => track.stop());
      micStatus(
        ready
          ? "Browser microphone access works. The test has stopped. If recognition still fails, try dictation."
          : errors["audio-capture"],
      );
    } catch (e) {
      micStatus(errors[(e as Error).name] ?? errors["audio-capture"]);
    } finally {
      check(false);
    }
  }
  function toggle(offline = "") {
    if (checking) return;
    if (active.current || recording.current) {
      stop();
      return;
    }
    generation.current++;
    fail("");
    setLocal("");
    micStatus("");
    if (!window.isSecureContext) {
      void problem("insecure");
      return;
    }
    if (useWindows && !offline) {
      const c = new AbortController();
      recording.current = c;
      listen(true);
      window.speechSynthesis?.cancel();
      localCommand(c.signal, note)
        .then((text) => {
          if (!c.signal.aborted) {
            note("Heard " + text);
            command(text);
          }
        })
        .catch((e) => {
          if (!c.signal.aborted)
            void problem(errors[e.name] ? e.name : e.message);
        })
        .finally(() => {
          if (recording.current === c) {
            recording.current = null;
            listen(false);
          }
        });
      return;
    }
    if (!Engine) {
      void problem("unsupported");
      return;
    }
    window.speechSynthesis?.cancel();
    let rec: Recognition;
    try {
      rec = new Engine();
      if (offline) {
        if (!("processLocally" in rec)) {
          void problem("unsupported");
          return;
        }
        rec.processLocally = true;
      }
      rec.lang = offline || document.documentElement.lang + "-IN";
    } catch (e) {
      void problem((e as Error).name);
      return;
    }
    active.current = rec;
    listen(true);
    note("Listening…");
    rec.onresult = (e) => {
      if (active.current === rec) {
        note("Command received");
        command(e.results[0][0].transcript);
      }
    };
    rec.onerror = (event) => {
      if (active.current !== rec) return;
      active.current = null;
      listen(false);
      if (event.error === "aborted") {
        note("Stopped");
        return;
      }
      void problem(event.error, offline ? "" : rec.lang);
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
    } catch (e) {
      rec.onerror({ error: (e as Error).name });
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
        if (active.current || recording.current) stop();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(
    () => () => {
      generation.current++;
      recording.current?.abort();
      recording.current = null;
      const rec = active.current;
      active.current = null;
      rec?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  return (
    <div className="voice-tools">
      <button
        aria-keyshortcuts="Alt+Shift+V"
        aria-describedby="voice-help"
        onClick={() => toggle()}
        disabled={checking}
      >
        <Mic size={16} />
        {listening ? "Stop listening" : "Voice assistant"}
      </button>
      {installed && (
        <select
          aria-label="Speech engine"
          value={useWindows ? "windows" : "browser"}
          disabled={listening || checking}
          onChange={(e) => {
            selectWindows(e.target.value === "windows");
            fail("");
            note("");
            setLocal("");
          }}
        >
          <option value="windows">Windows offline · English</option>
          <option value="browser">Browser speech</option>
        </select>
      )}
      <button onClick={() => command("read page")}>Read page</button>
      <button onClick={() => field.current?.focus()}>Dictate or type</button>
      <button
        onClick={() => {
          window.speechSynthesis?.cancel();
          note("");
        }}
      >
        Stop reading
      </button>
      <small id="voice-help">
        Alt + Shift + V · One command per press. Say “Help”, “Open weather” or
        “Change the language to Kannada”.{" "}
        {["metro", "planner"].includes(
          new URLSearchParams(location.search).get("view") ?? "",
        ) &&
          "Try “From station Jnanabharathi” then “To station Challaghatta”. "}
        {useWindows
          ? "Up to seven seconds of audio are processed on this laptop. For free-form trips, use dictation or browser speech."
          : "Your browser may send speech to its recognition service."}
      </small>
      <span role="status" className="voice-status">
        {status.slice(0, 90)}
      </span>
      {failure && (
        <div className="voice-recovery">
          <p role="alert">{failure}</p>
          {local && (
            <button onClick={() => toggle(local)}>
              Try on-device speech ({local})
            </button>
          )}
          <button disabled={checking} onClick={testMic}>
            {checking ? "Checking…" : "Check microphone"}
          </button>
          <small role="status">
            {mic || "Checks access briefly without saving audio."}
          </small>
        </div>
      )}
      <form
        className="voice-command"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return;
          if (active.current || recording.current) stop();
          fail("");
          command(input.trim());
          setInput("");
        }}
      >
        <input
          ref={field}
          aria-label="Voice command"
          aria-describedby="dictation-hint"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Open weather"
          maxLength={240}
        />
        <button disabled={!input.trim()}>Run command</button>
        <small id="dictation-hint">
          Windows dictation · Select the field, press Win + H, speak, then press
          Enter.
        </small>
      </form>
    </div>
  );
}
