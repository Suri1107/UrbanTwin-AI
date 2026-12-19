import { useState, useEffect } from "react";
import { MetroFeed } from "./MetroFeed";
import { stationName } from "./metro";
import { nearby, type Station, type Directory } from "./stationPlaces";
import { workspaceRequest } from "./workspaceRequest";
import { Phone, Star, MapPin } from "lucide-react";
import "./travel.css";

type Lang = "en" | "kn" | "hi";
type Prefs = { language: Lang; saved: { start: string; end: string }[] };
const titles: Record<string, [string, string]> = {
  planner: ["ಪ್ರಯಾಣ ಯೋಜನೆ", "यात्रा योजना"],
  overview: ["ಅವಲೋಕನ", "अवलोकन"],
  map: ["ನಗರ ನಕ್ಷೆ", "शहर का नक्शा"],
  metro: ["ನಮ್ಮ ಮೆಟ್ರೋ", "नम्मा मेट्रो"],
  "metro-guide": ["ಮೆಟ್ರೋ ಮಾರ್ಗದರ್ಶಿ", "मेट्रो गाइड"],
  traffic: ["ಸಂಚಾರ", "यातायात"],
  environment: ["ಪರಿಸರ", "पर्यावरण"],
  settings: ["ಆದ್ಯತೆಗಳು", "सेटिंग्स"],
  copilot: ["ನಗರ ಸಹಾಯಕ", "शहर सहायक"],
  emergency: ["ತುರ್ತು ಸಹಾಯ", "आपातकालीन सहायता"],
  language: ["ಭಾಷೆ", "भाषा"],
  saved: ["ಉಳಿಸಿದ ಸ್ಥಳಗಳು", "सहेजी गई जगहें"],
  sensors: ["ಸಂವೇದಕಗಳು", "सेंसर"],
  reports: ["ವರದಿಗಳು", "रिपोर्ट"],
  simulations: ["ಅನುಕರಣೆ", "सिमुलेशन"],
  pipeline: ["ದತ್ತಾಂಶ", "डेटा"],
  predictions: ["ಮುನ್ಸೂಚನೆ", "पूर्वानुमान"],
};
export function useTraveller(enabled: boolean) {
  const [prefs, set] = useState<Prefs>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const lang = prefs?.language ?? "en";
  function t(en: string, kn: string, hi: string) {
    return { en, kn, hi }[lang];
  }
  function label(id: string, en: string) {
    const pair = titles[id];
    return pair ? t(en, ...pair) : en;
  }
  useEffect(() => {
    if (!enabled) return;
    const c = new AbortController();
    workspaceRequest("users/travel", { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => {
        if (!c.signal.aborted)
          fail("Could not load travel settings. Reload to retry.");
      });
    return () => c.abort();
  }, [enabled]);
  useEffect(() => {
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [lang]);
  async function update(change: Partial<Prefs>) {
    if (!prefs || busy) return false;
    wait(true);
    fail("");
    try {
      const r = await workspaceRequest("users/travel", {
        method: "PUT",
        body: JSON.stringify({ ...prefs, ...change }),
      });
      if (!r.ok) throw Error();
      set(await r.json());
      return true;
    } catch {
      fail("Unable to save. Check your connection or remove an entry.");
      return false;
    } finally {
      wait(false);
    }
  }
  return { prefs, busy, error, t, label, update };
}
type State = ReturnType<typeof useTraveller>;
export function Traveller({ view, state }: { view: string; state: State }) {
  const { t, prefs, busy, update, error } = state;
  return (
    <div className="journey">
      {error && <p role="alert">{error}</p>}
      {view === "language" ? (
        <section>
          <h2>{t("Choose your language", "ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ", "भाषा चुनें")}</h2>
          <p>
            {t(
              "Applies to navigation and the three travel tools. Other panels remain in English.",
              "ಮೆನು ಮತ್ತು ಮೂರು ಪ್ರಯಾಣ ಸಾಧನಗಳಿಗೆ ಅನ್ವಯಿಸುತ್ತದೆ. ಇತರ ಪುಟಗಳು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿವೆ.",
              "मेन्यू और तीन यात्रा सुविधाओं पर लागू। बाकी पैनल अंग्रेज़ी में हैं।",
            )}
          </p>
          {(["en", "kn", "hi"] as const).map((language, i) => (
            <button
              lang={language}
              key={language}
              disabled={busy || !prefs}
              aria-pressed={prefs?.language === language}
              onClick={() => update({ language })}
            >
              {["English", "ಕನ್ನಡ", "हिन्दी"][i]}
            </button>
          ))}
        </section>
      ) : (
        <>
          {view === "emergency" && (
            <section>
              <h2>{t("Emergency calls", "ತುರ್ತು ಕರೆಗಳು", "आपातकालीन कॉल")}</h2>
              <div className="calls">
                {[
                  [
                    "112",
                    t("All emergencies", "ಎಲ್ಲಾ ತುರ್ತು ಸೇವೆಗಳು", "सभी आपात सेवाएँ"),
                  ],
                  ["101", t("Fire", "ಅಗ್ನಿಶಾಮಕ", "अग्निशमन")],
                  ["102", t("Ambulance", "ಆಂಬುಲೆನ್ಸ್", "एम्बुलेंस")],
                  ["1098", t("Child helpline", "ಮಕ್ಕಳ ಸಹಾಯವಾಣಿ", "बाल हेल्पलाइन")],
                ].map(([n, name]) => (
                  <a key={n} href={"tel:" + n}>
                    <Phone size={18} />
                    <strong>{n}</strong>
                    {name}
                  </a>
                ))}
              </div>
              <small>
                <a href="https://www.mha.gov.in/sites/default/files/2023-02/SheRakshaSpecialE_07022023.pdf#page=23">
                  Ministry of Home Affairs ↗
                </a>{" "}
                ·{" "}
                <a href="https://bengaluruurban.nic.in/en/helpline/">
                  Bengaluru Urban ↗
                </a>
              </small>
            </section>
          )}
          <MetroFeed>
            {(network) => (
              <Stops
                state={state}
                emergency={view === "emergency"}
                stations={network.stations}
              />
            )}
          </MetroFeed>
        </>
      )}
    </div>
  );
}
function Stops({
  stations,
  state,
  emergency,
}: {
  stations: Station[];
  state: State;
  emergency: boolean;
}) {
  const { t, prefs, busy, update } = state;
  const [start, from] = useState(""),
    [end, to] = useState(""),
    [dir, set] = useState<Directory | null>();
  useEffect(() => {
    if (emergency)
      fetch("/api/v1/city/tiles/venues")
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then(set)
        .catch(() => set(null));
  }, [emergency]);
  const stop = stations.find((s) => s.id === start);
  const name = (id: string) => {
    const s = stations.find((s) => s.id === id);
    return s ? stationName(s) : id;
  };
  const options = [...stations]
    .sort((a, b) => stationName(a).localeCompare(stationName(b)))
    .map((s) => (
      <option key={s.id} value={s.id}>
        {stationName(s)}
      </option>
    ));
  const saved = prefs?.saved ?? [];
  return (
    <section>
      <h2>
        {emergency
          ? t("Near a metro station", "ಮೆಟ್ರೋ ನಿಲ್ದಾಣದ ಬಳಿ", "मेट्रो स्टेशन के पास")
          : t(
              "Metro destinations & regular trips",
              "ಮೆಟ್ರೋ ಸ್ಥಳಗಳು ಮತ್ತು ಪ್ರಯಾಣಗಳು",
              "मेट्रो स्थान और नियमित यात्राएँ",
            )}
      </h2>
      <label>
        {t("Metro station", "ಮೆಟ್ರೋ ನಿಲ್ದಾಣ", "मेट्रो स्टेशन")}
        <select value={start} onChange={(e) => from(e.target.value)}>
          <option value="">
            {t("Choose station", "ನಿಲ್ದಾಣ ಆಯ್ಕೆಮಾಡಿ", "स्टेशन चुनें")}
          </option>
          {options}
        </select>
      </label>
      {emergency ? (
        <>
          <p>
            {t(
              "Straight-line distances from the station. Map listings may be incomplete. Emergency care and opening hours are unverified.",
              "ನಿಲ್ದಾಣದಿಂದ ನೇರ ದೂರ. ಪಟ್ಟಿ ಅಪೂರ್ಣವಾಗಿರಬಹುದು. ತುರ್ತು ಸೇವೆ ಮತ್ತು ಸಮಯ ಪರಿಶೀಲಿಸಿಲ್ಲ.",
              "स्टेशन से सीधी दूरी। सूची अधूरी हो सकती है। आपात सेवा और समय की पुष्टि नहीं हुई है।",
            )}
          </p>
          {dir === null && <p role="alert">Directory unavailable</p>}
          {stop &&
            dir &&
            (["hospital", "police"] as const).map((kind) => {
              const rows = nearby(dir.entries, stop, kind).slice(0, 3);
              return (
                <div key={kind}>
                  <h3>
                    {kind === "hospital"
                      ? t("Hospitals", "ಆಸ್ಪತ್ರೆಗಳು", "अस्पताल")
                      : t("Police stations", "ಪೊಲೀಸ್ ಠಾಣೆಗಳು", "पुलिस स्टेशन")}
                  </h3>
                  {!rows.length &&
                    t(
                      "No listings within 8 km",
                      "8 ಕಿಮೀ ಒಳಗೆ ಮಾಹಿತಿ ಇಲ್ಲ",
                      "8 किमी में कोई सूची नहीं",
                    )}
                  {rows.map(({ place, metres }, i) => (
                    <a
                      className="journey-row"
                      key={i}
                      href={
                        "/workspace?view=metro-guide#" +
                        new URLSearchParams({
                          stop: stop.id,
                          point: place.point.join(","),
                          kind: place.kind,
                        })
                      }
                    >
                      <MapPin size={16} />
                      {place.name}
                      <b>
                        {Math.round(metres)} m ·{" "}
                        {t("Directions", "ದಿಕ್ಕುಗಳು", "दिशाएँ")} ↗
                      </b>
                    </a>
                  ))}
                </div>
              );
            })}
        </>
      ) : (
        <>
          <label>
            {t("Destination (optional)", "ಗಮ್ಯಸ್ಥಾನ (ಐಚ್ಛಿಕ)", "गंतव्य (वैकल्पिक)")}
            <select value={end} onChange={(e) => to(e.target.value)}>
              <option value="">
                {t("Save station only", "ನಿಲ್ದಾಣ ಮಾತ್ರ", "केवल स्टेशन")}
              </option>
              {options}
            </select>
          </label>
          <button
            disabled={
              !stop ||
              busy ||
              !prefs ||
              start === end ||
              saved.some((s) => s.start === start && s.end === end)
            }
            onClick={() => update({ saved: [{ start, end }, ...saved] })}
          >
            <Star size={16} /> {t("Save favourite", "ಉಳಿಸಿ", "सहेजें")}
          </button>
          {saved.map((s, i) => (
            <div className="journey-row" key={i}>
              <a
                href={
                  "/workspace?" +
                  new URLSearchParams({
                    view: "metro",
                    from: s.end ? s.start : "",
                    to: s.end || s.start,
                  })
                }
              >
                {name(s.start)}
                {s.end && " → " + name(s.end)} ↗
              </a>
              {s.end && (
                <a
                  href={
                    "/workspace?" +
                    new URLSearchParams({
                      view: "alerts",
                      from: s.start,
                      to: s.end,
                    })
                  }
                >
                  Watch route
                </a>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  update({ saved: saved.filter((_, j) => i !== j) })
                }
              >
                {t("Remove", "ತೆಗೆದುಹಾಕಿ", "हटाएँ")}
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
