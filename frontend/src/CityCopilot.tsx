import { useEffect, useState } from "react";
import { bengaluruTime } from "./bengaluruTime";

type Turn = {
  id: number;
  question: string;
  answer: {
    text: string;
    source: string | null;
    url: string | null;
    data_time: string | null;
  };
};
type History = { questions: string[]; turns: Turn[] };
type Api = <T>(
  path: string,
  method?: string,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;

export function CityCopilot({ api }: { api: Api }) {
  const [history, setHistory] = useState<History | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    api<History>("copilot", "GET", undefined, c.signal)
      .then((h) => {
        if (!c.signal.aborted) setHistory(h);
      })
      .catch(() => {
        if (!c.signal.aborted) setError("Could not open your conversation.");
      });
    return () => c.abort();
  }, [api, attempt]);
  async function ask(q: string) {
    if (!q.trim() || busy) return;
    setError("");
    setBusy(true);
    try {
      const turn = await api<Turn>("copilot", "POST", { question: q.trim() });
      setHistory((h) => h && { ...h, turns: [...h.turns, turn].slice(-50) });
      setQuestion("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the answer.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="traffic-card">
      <h2>Ask about Bengaluru</h2>
      <p>
        Rule-based answers from the saved city study. Your latest 50 exchanges
        appear here.
      </p>
      {error && (
        <p role="alert">
          {error}{" "}
          {!history && (
            <button
              onClick={() => {
                setError("");
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </p>
      )}
      {!history && !error && <p role="status">Loading your conversation…</p>}
      {history && (
        <>
          <div className="forecast-alerts">
            {history.questions.map((q) => (
              <button
                type="button"
                key={q}
                disabled={busy}
                onClick={() => void ask(q)}
              >
                {q}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
          >
            <label className="scope-control">
              Your question
              <input
                value={question}
                maxLength={500}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </label>
            <button disabled={busy || !question.trim()}>
              {busy ? "Reading study data…" : "Ask"}
            </button>
          </form>
          <div aria-live="polite">
            {[...history.turns].reverse().map((t) => (
              <article key={t.id} className="city-inspector">
                <div>
                  <strong>{t.question}</strong>
                  <p>{t.answer.text}</p>
                  {t.answer.data_time && (
                    <small>
                      Study timestamp · {bengaluruTime(t.answer.data_time)}{" "}
                    </small>
                  )}
                  {t.answer.url && (
                    <a href={t.answer.url}>{t.answer.source} ↗</a>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
