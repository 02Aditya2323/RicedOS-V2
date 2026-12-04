import { lazy, Suspense, useEffect, useState } from "react";
import { ArrowRight, LockKeyhole, UserRound } from "lucide-react";
import { RicedLogo } from "./AppIcon";
import { BatGlyph, HauntedLayer, PumpkinMark } from "./shell/HauntedLayer";
import { hauntedSaved } from "../workspace/haunted";
import { useGraphics } from "../workspace/graphics";
import "../styles/haunted.css";
import {
  createLocalProfile,
  localProfileName,
  verifyLocalProfile,
} from "../workspace/localAccount";

const App = lazy(() => import("../App"));

export function LocalAuthGate() {
  const [profile, setProfile] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The seasonal look follows the saved rice; a new browser starts Haunted.
  const [haunted] = useState(hauntedSaved);
  const graphics = useGraphics();

  useEffect(() => {
    let mounted = true;
    void localProfileName()
      .then((name) => {
        if (mounted) {
          setProfile(name);
          setUsername(name || "");
        }
      })
      .catch((cause) => {
        if (mounted)
          setError(`Cannot open local sign-in data: ${String(cause)}`);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const create = !profile;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || loading) return;
    setError("");
    if (create && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (create) {
        await createLocalProfile(username.trim(), password);
        setProfile(username.trim());
      } else if (!(await verifyLocalProfile(username.trim(), password))) {
        throw new Error("Incorrect username or password.");
      }
      setPassword("");
      setConfirmPassword("");
      setStarted(true);
      setUnlocked(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Local sign-in failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {started && (
        <div
          className={unlocked ? "desktop-session" : "desktop-session locked"}
          inert={!unlocked}
          aria-hidden={!unlocked}
        >
          <Suspense fallback={<div className="desktop-loading">Opening RicedOS…</div>}>
            <App
              username={profile || username}
              locked={!unlocked}
              onLock={() => {
                setPassword("");
                setConfirmPassword("");
                setUnlocked(false);
              }}
            />
          </Suspense>
        </div>
      )}
      {!unlocked && (
        <main className={`login-screen ${haunted ? "haunted" : ""}`} data-fx={graphics.level}>
          <div className="login-wallpaper" />
          <div className="login-shade" />
          {haunted && graphics.level !== "performance" && <HauntedLayer />}
          <div className="login-brand">
            <span className="login-brand-mark">{haunted ? <PumpkinMark size={22} /> : <RicedLogo size={20} />}</span>
            <span>RicedOS</span>
            <small>Personal desktop</small>
          </div>
          <form className="login-card" onSubmit={(event) => void submit(event)}>
            <div className="login-avatar">
              {haunted ? <PumpkinMark size={34} /> : <UserRound size={28} strokeWidth={1.6} />}
            </div>
            <p className="login-eyebrow">
              {haunted ? "KIROWEEN · " : ""}{create ? "FIRST-TIME SETUP" : "WELCOME BACK"}
            </p>
            <h1>
              {create
                ? haunted ? "Summon your desktop." : "Make this desktop yours."
                : haunted ? `The night is young, ${profile}.` : `Hello, ${profile}.`}
            </h1>
            <p className="login-description">
              {create
                ? "Create a local profile to open your RicedOS workspace. Your files and sign-in data stay in this browser."
                : "Unlock your local workspace. No account or network sign-in is involved."}
            </p>
            <label className="login-field">
              <span>Username</span>
              <input
                autoComplete="username"
                autoFocus={!loading}
                disabled={busy || loading || !create}
                maxLength={24}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Choose a username"
                required
              />
            </label>
            <label className="login-field">
              <span>Password</span>
              <input
                type="password"
                autoComplete={create ? "new-password" : "current-password"}
                disabled={busy || loading}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  create ? "At least 8 characters" : "Enter your password"
                }
                required
              />
            </label>
            {create && (
              <label className="login-field">
                <span>Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  disabled={busy || loading}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Repeat password"
                  required
                />
              </label>
            )}
            {error && (
              <p className="login-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="login-submit"
              type="submit"
              disabled={busy || loading}
            >
              <span>
                {loading
                  ? "Opening local profile…"
                  : busy
                    ? "Please wait…"
                    : create
                      ? "Create profile"
                      : "Unlock desktop"}
              </span>
              {create ? <ArrowRight size={18} /> : <LockKeyhole size={17} />}
            </button>
            <p className="login-footnote">
              Stored locally in SQLite · Browser-only session
            </p>
          </form>
          <div className="login-corner">
            {haunted ? <>SOMETHING WICKED THIS WAY BOOTS <span><BatGlyph size={16} /></span></> : <>RICE YOUR SPACE <span>✦</span></>}
          </div>
        </main>
      )}
    </>
  );
}
