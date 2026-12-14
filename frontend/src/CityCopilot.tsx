import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Database, Reply, Send, X } from "lucide-react";
import { bengaluruTime } from "./bengaluruTime";
import "./copilot.css";

type Turn = {
  id: number;
  question: string;
  answer: {
    tool: string | null;
    context?: { hour?: number; download?: number; sites?: string[] };
    in_reply_to?: string;
    text: string;
    source: string | null;
    url: string | null;
    data_time: string | null;
  };
};
type History = { questions: string[]; turns: Turn[] };
const followUps: Record<string, string[]> = {
  simulation: [
    "Compare with the baseline",
    "What about 09:00?",
    "How many trips were diverted?",
  ],
  traffic: ["What about 08:00?", "What about 18:00?"],
  weather: [
    "What about Kengeri?",
    "And Whitefield?",
    "What was the humidity?",
    "Show precipitation",
  ],
  air: ["What about Kengeri?", "Show PM2.5", "Show US AQI"],
};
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
  const [replyId, replyTo] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latestArticle = useRef<HTMLElement>(null);
  const revealAnswer = useRef(false);
  const selected = history?.turns.find((t) => t.id === replyId);
  const evidence = selected?.answer;
  useEffect(() => {
    if (revealAnswer.current) {
      latestArticle.current?.scrollIntoView({ block: "nearest" });
      revealAnswer.current = false;
    }
  }, [history]);
  useEffect(() => {
    const c = new AbortController();
    api<History>("copilot", "GET", undefined, c.signal)
      .then((h) => {
        if (!c.signal.aborted) {
          setHistory(h);
          const latest = h.turns.at(-1);
          replyTo(latest?.answer.url ? latest.id : null);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError("Could not open your conversation.");
      });
    return () => c.abort();
  }, [api, attempt]);
  async function ask(q: string, reply = replyId) {
    if (!q.trim() || busy) return;
    setError("");
    setBusy(true);
    try {
      const turn = await api<Turn>("copilot", "POST", {
        question: q.trim(),
        reply_to: reply,
      });
      revealAnswer.current = true;
      setHistory((h) => h && { ...h, turns: [...h.turns, turn].slice(-50) });
      if (turn.answer.url || !reply) replyTo(turn.answer.url ? turn.id : null);
      setQuestion("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the answer.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="traffic-card copilot">
      <header>
        <h2>Ask about Bengaluru</h2>
        <span>
          <Database size={15} aria-hidden="true" /> Offline study
        </span>
      </header>
      <p>
        Explore saved data with rule-based questions. Each result links to its
        evidence.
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
          <details className="copilot-topics" open={!selected}>
            <summary>Explore study questions</summary>
            <div className="forecast-alerts">
              {history.questions.map((q) => (
                <button
                  type="button"
                  key={q}
                  disabled={busy}
                  onClick={() => void ask(q, null)}
                >
                  {q}
                </button>
              ))}
            </div>
          </details>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
          >
            {selected && evidence && (
              <div className="reply-context">
                <div>
                  <small>
                    Following up · {evidence.source}
                    {evidence.context?.download &&
                      " · Download #" + evidence.context.download}
                  </small>
                  <strong>{selected.question}</strong>
                  {evidence.context?.sites?.length === 1 && (
                    <small>{evidence.context.sites[0]} · </small>
                  )}
                  {evidence.data_time && (
                    <small>{bengaluruTime(evidence.data_time)}</small>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    replyTo(null);
                    setError("");
                    input.current?.focus();
                  }}
                >
                  <X size={15} aria-hidden="true" /> New question
                </button>
              </div>
            )}
            <div className="copilot-entry">
              <label>
                Your question
                <input
                  ref={input}
                  disabled={busy}
                  placeholder={
                    selected
                      ? "Ask about this result…"
                      : "Try a question above or type your own…"
                  }
                  value={question}
                  maxLength={500}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </label>
              <button disabled={busy || !question.trim()}>
                <Send size={16} aria-hidden="true" />
                {busy ? "Reading study data…" : "Ask"}
              </button>
            </div>
            {evidence?.tool && (
              <div
                className="forecast-alerts"
                aria-label="Suggested follow-ups"
              >
                {[
                  ...(evidence.context ? (followUps[evidence.tool] ?? []) : []),
                  "How was this calculated?",
                ]
                  .filter((q) => q !== selected?.question)
                  .map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={busy}
                      onClick={() => void ask(q)}
                    >
                      {q}
                    </button>
                  ))}
              </div>
            )}
          </form>
          {history.turns.length > 0 && (
            <h3>
              Recent answers <small>Latest 50 · Newest first</small>
            </h3>
          )}
          <div aria-live="polite">
            {[...history.turns].reverse().map((t, i) => (
              <article
                key={t.id}
                ref={i === 0 ? latestArticle : undefined}
                className="city-inspector"
              >
                <div>
                  {t.answer.in_reply_to && (
                    <small>In reply to “{t.answer.in_reply_to}”</small>
                  )}
                  <strong>{t.question}</strong>
                  <p>{t.answer.text}</p>
                  {t.answer.data_time && (
                    <small>
                      Study timestamp · {bengaluruTime(t.answer.data_time)}{" "}
                    </small>
                  )}
                  {t.answer.url && (
                    <a href={t.answer.url} target="_blank" rel="noreferrer">
                      {t.answer.source}{" "}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
                {t.answer.url && (
                  <button
                    type="button"
                    aria-label={"Reply to " + t.question}
                    aria-pressed={selected?.id === t.id}
                    disabled={busy}
                    onClick={() => {
                      replyTo(t.id);
                      setError("");
                      input.current?.focus();
                      input.current?.scrollIntoView({ block: "center" });
                    }}
                  >
                    <Reply size={16} aria-hidden="true" /> Reply
                  </button>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
