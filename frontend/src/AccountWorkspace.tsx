import { lazy, Suspense, useState, useEffect, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  UserRound,
  UserPlus,
  ShieldCheck,
} from "lucide-react";
import { sessionExpired } from "./workspaceRequest";
import {
  type Profile,
  ApiError,
  api,
  message,
  LoadingPanel,
  LoadError,
} from "./workspaceApi";
import { CityStudy } from "./CityStudy";
import "./motion.css";
import "./workspaceCursors.css";

const PrivateView = lazy(() => import("./PrivateView"));

const choices = [
  ["signup", "Create an Account", UserPlus],
  ["user", "Sign in as User", UserRound],
  ["admin", "Sign in as Admin", ShieldCheck],
] as const;
type Mode = (typeof choices)[number][0];

function AuthForm({ onLogin }: { onLogin: (user: Profile) => void }) {
  const [mode, setMode] = useState<Mode>();
  const signup = mode === "signup";
  const admin = mode === "admin";
  const title = choices.find(([id]) => id === mode)?.[1];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (
      signup &&
      new TextEncoder().encode(String(values.password)).length > 72
    ) {
      setError("Choose a password within 72 UTF-8 bytes.");
      return;
    }
    if (!mode || busy) return;
    const phone = String(values.mobile || "");
    const consent = values.sms === "on";
    delete values.mobile;
    delete values.sms;
    if (phone && !consent) {
      setError("Opt in to save your phone number or leave it blank.");
      return;
    }
    const action = signup ? "signup" : "signin";
    setError("");
    setBusy(true);
    try {
      const profile = await api<Profile>(
        "auth/" + action + (admin ? "?admin=true" : ""),
        "POST",
        values,
      );
      if (phone && consent) {
        try {
          await api("users/contact", "PUT", {
            phone: "+91" + phone.replace(/^\+91/, ""),
            consent: true,
          });
        } catch {
          window.history.replaceState(
            null,
            "",
            "/workspace?view=alerts&contactFailed=1",
          );
        }
      }
      const destination = admin ? "/admin" : "/workspace";
      // Keep a bookmarked tab only when it belongs to the selected dashboard.
      if (location.pathname.replace(/\/$/, "") !== destination) {
        window.history.replaceState(null, "", destination);
      }
      onLogin(profile);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="account-welcome">
      <div className="account-entry">
        <div className="eyebrow">
          <span /> Bengaluru · UrbanTwin AI
        </div>
        {!mode ? (
          <>
            <h1>Welcome</h1>
            <div className="signin-actions">
              {choices.map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  className={id === "signup" ? "primary" : undefined}
                  onClick={() => setMode(id)}
                >
                  <Icon size={20} aria-hidden />
                  {label}
                  <ArrowRight size={17} aria-hidden />
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h1>{title}</h1>
            <form onSubmit={submit} key={mode}>
              {signup && (
                <label>
                  Display name
                  <input
                    autoFocus
                    name="display_name"
                    autoComplete="nickname"
                    maxLength={60}
                    required
                  />
                </label>
              )}
              <label>
                Email
                <input
                  autoFocus={!signup}
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  minLength={signup ? 12 : undefined}
                  required
                />
              </label>
              {signup && (
                <small>Use at least 12 characters, up to 72 UTF-8 bytes.</small>
              )}
              {!admin && (
                <details className="phone-opt">
                  <summary>Mobile alerts (optional)</summary>
                  <label>
                    Indian mobile number
                    <input
                      name="mobile"
                      type="tel"
                      autoComplete="tel"
                      pattern="([+]91)?[6-9][0-9]{9}"
                      placeholder="10 digits"
                    />
                  </label>
                  <label>
                    <input
                      style={{ width: "auto" }}
                      type="checkbox"
                      name="sms"
                    />{" "}
                    Save my number for route alerts by SMS.
                  </label>
                  <small>
                    SMS is not connected. Remove your number in Smart
                    notifications.
                  </small>
                </details>
              )}
              <button className="primary" type="submit" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : signup
                    ? "Create an Account"
                    : "Sign in"}
              </button>
            </form>
            {error && <p role="alert">{error}</p>}
            <div className="account-alternatives">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode(undefined);
                  setError("");
                }}
              >
                <ArrowLeft size={16} /> Back
              </button>
            </div>
            <small className="signin-notice">
              The owner can see your account ID, name, login email and up to 90
              days of sign-ins, tab visits and selected actions. Activity logs
              exclude passwords, searches and locations.
            </small>
          </>
        )}
      </div>
      <CityStudy />
    </section>
  );
}

export function AccountWorkspace() {
  const [user, setUser] = useState<Profile | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [revision, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<Profile>("users/me", "GET", undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setUser(result);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setUser(null);
        if (!(e instanceof ApiError && e.status === 401)) setError(message(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => retry((n) => n + 1), 8000);
    return () => window.clearTimeout(timer);
  }, [error, retry]);
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setLoading(true);
        retry((n) => n + 1);
      }
    };
    const channel =
      "BroadcastChannel" in window
        ? new BroadcastChannel("urbantwin-session")
        : null;
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data === "signed-out") {
          setLoading(true);
          retry((n) => n + 1);
        }
      };
    const expire = () => setUser(null);
    window.addEventListener(sessionExpired, expire);
    window.addEventListener("pageshow", restore);
    return () => {
      channel?.close();
      window.removeEventListener(sessionExpired, expire);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return (
    <>
      <header>
        <nav>
          <span className="brand">
            <Box size={28} />
            UrbanTwin <b>AI</b>
          </span>
          {user && (
            <a className="api" href="/city">
              <ArrowLeft size={14} /> City overview
            </a>
          )}
        </nav>
      </header>
      <main className="account-page">
        {loading ? (
          <LoadingPanel label="Opening workspace…" />
        ) : error ? (
          <LoadError
            error={`${error} Retrying automatically in a few seconds.`}
            retry={() => retry((n) => n + 1)}
          />
        ) : user ? (
          <Suspense fallback={<LoadingPanel label="Opening workspace…" />}>
            <PrivateView
              user={user}
              onProfile={setUser}
              onExit={clearSession}
            />
          </Suspense>
        ) : (
          <AuthForm onLogin={setUser} />
        )}
      </main>
    </>
  );
  function clearSession() {
    setUser(null);
  }
}
