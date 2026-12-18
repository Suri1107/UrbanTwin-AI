import { lazy, Suspense, useState, useEffect, type FormEvent } from "react";
import { ArrowLeft, Box, UserRound, UserPlus, ShieldCheck } from "lucide-react";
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

function AuthForm({ onLogin }: { onLogin: (user: Profile) => void }) {
  const [signup, setSignup] = useState(false);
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
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const admin = !signup && submitter?.getAttribute("value") === "admin";
    await open(signup ? "signup" : "signin", values, admin);
  }
  async function open(action: string, body?: unknown, admin = false) {
    setError("");
    setBusy(true);
    try {
      const profile = await api<Profile>(
        "auth/" + action + (admin ? "?admin=true" : ""),
        "POST",
        body,
      );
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
        <h1>{signup ? "Create account" : "Sign in"}</h1>
        <p>
          {signup
            ? "Create a user account for your Bengaluru workspace."
            : "Enter your email and password, then choose your dashboard."}
        </p>
        <form onSubmit={submit} key={String(signup)}>
          {signup && (
            <label>
              Display name
              <input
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
          {signup ? (
            <button className="primary" disabled={busy}>
              <UserPlus size={17} /> Create account
            </button>
          ) : (
            <div className="signin-actions">
              <button
                className="primary"
                type="submit"
                value="user"
                disabled={busy}
              >
                <UserRound size={17} /> Sign in as user
              </button>
              <button type="submit" value="admin" disabled={busy}>
                <ShieldCheck size={17} /> Sign in as admin
              </button>
            </div>
          )}
        </form>
        {error && <p role="alert">{error}</p>}
        <div className="account-alternatives">
          <button
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError("");
            }}
          >
            {signup ? (
              <>
                <ArrowLeft size={16} /> Back to sign in
              </>
            ) : (
              <>
                <UserPlus size={16} /> Create account
              </>
            )}
          </button>
          <button disabled={busy} onClick={() => open("demo")}>
            Try a demo
          </button>
        </div>
        <small className="signin-notice">
          The owner can see your account ID, name, login email and up to 90 days
          of sign-ins, tab visits and selected actions. Demo activity is
          anonymous. Activity logs exclude passwords, searches and locations.
        </small>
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
          <a className="brand" href="/">
            <Box size={28} />
            UrbanTwin <b>AI</b>
          </a>
          <a className="api" href="/city">
            <ArrowLeft size={14} /> City overview
          </a>
        </nav>
      </header>
      <main className="account-page">
        {loading ? (
          <LoadingPanel label="Opening workspace…" />
        ) : error ? (
          <LoadError error={error} retry={() => retry((n) => n + 1)} />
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
