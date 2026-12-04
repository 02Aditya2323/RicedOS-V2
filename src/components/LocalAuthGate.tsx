import { lazy, Suspense, useEffect, useState } from "react";
import { ArrowRight, Box, Check, Cpu, Eye, EyeOff, HardDrive, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { RicedLogo } from "./AppIcon";
import { BatGlyph, HauntedLayer, PumpkinMark } from "./shell/HauntedLayer";
import { hauntedSaved } from "../workspace/haunted";
import { useGraphics } from "../workspace/graphics";
import "../styles/login.css";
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
  const [reveal, setReveal] = useState(false);
  const [caps, setCaps] = useState(false);
  const capsCheck = (event: React.KeyboardEvent) => setCaps(event.getModifierState?.("CapsLock") ?? false);
  // A rough guide only: length plus character variety, shown while choosing a password.
  const strength = password.length < 8 ? 0
    : Math.min(4, 1 + [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length - (password.length < 12 ? 1 : 0));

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
        cause instanceof Error || cause instanceof DOMException
          ? cause.message || cause.name
          : `Local sign-in failed${cause ? `: ${String(cause)}` : "."}`,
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
        <main className={`login-screen ${haunted ? "haunted" : ""} ${started ? "relock" : ""}`} data-fx={graphics.level}>
          <div className="login-wallpaper" />
          <div className="login-shade" />
          {haunted && graphics.level !== "performance" && <HauntedLayer />}
          <header className="login-brand">
            <span className="login-brand-mark">{haunted ? <PumpkinMark size={22} /> : <RicedLogo size={20} />}</span>
            <span>RicedOS</span>
            <small>Personal desktop</small>
          </header>

          <div className="login-stage">
            <LoginClock haunted={haunted} />
            <form className="login-card" onSubmit={(event) => void submit(event)} noValidate={false}>
              <div className="login-avatar">
                {haunted ? <PumpkinMark size={34} /> : <UserRound size={28} strokeWidth={1.6} />}
              </div>
              <p className="login-eyebrow">
                {haunted ? "KIROWEEN · " : ""}{create ? "FIRST-TIME SETUP" : started ? "LOCKED" : "WELCOME BACK"}
              </p>
              <h1>
                {create
                  ? haunted ? "Summon your desktop." : "Make this desktop yours."
                  : haunted ? `The night is young, ${profile}.` : `Hello, ${profile}.`}
              </h1>
              <p className="login-description">
                {create
                  ? "Create a local profile. A real Linux boots right here in this tab, and your files and sign-in stay in this browser."
                  : started
                    ? "Linux is still running behind this screen. Unlock to carry on where you left off."
                    : "Unlock your local workspace. No account or network sign-in is involved."}
              </p>

              <label className="login-field">
                <span>Username</span>
                <div className="login-input">
                  <UserRound size={15} aria-hidden />
                  <input
                    autoComplete="username"
                    autoFocus={!loading && create}
                    disabled={busy || loading || !create}
                    maxLength={24}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="Choose a username"
                    spellCheck={false}
                    required
                  />
                </div>
              </label>
              <label className="login-field">
                <span>Password</span>
                <div className="login-input">
                  <LockKeyhole size={15} aria-hidden />
                  <input
                    type={reveal ? "text" : "password"}
                    autoComplete={create ? "new-password" : "current-password"}
                    autoFocus={!loading && !create}
                    disabled={busy || loading}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyUp={capsCheck}
                    onKeyDown={capsCheck}
                    placeholder={create ? "At least 8 characters" : "Enter your password"}
                    required
                  />
                  <span
                    className="login-reveal"
                    role="button"
                    tabIndex={0}
                    aria-label={reveal ? "Hide password" : "Show password"}
                    aria-pressed={reveal}
                    title={reveal ? "Hide password" : "Show password"}
                    onClick={() => setReveal((v) => !v)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setReveal((v) => !v); } }}
                  >
                    {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
                  </span>
                </div>
                {create && password && (
                  <span className={`login-strength s${strength}`} aria-live="polite">
                    <i /><i /><i /><i />
                    <em>{["Too short", "Weak", "Fair", "Good", "Strong"][strength]}</em>
                  </span>
                )}
              </label>
              {create && (
                <label className="login-field">
                  <span>Confirm password</span>
                  <div className="login-input">
                    <LockKeyhole size={15} aria-hidden />
                    <input
                      type={reveal ? "text" : "password"}
                      autoComplete="new-password"
                      disabled={busy || loading}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      onKeyUp={capsCheck}
                      placeholder="Repeat password"
                      required
                    />
                    {confirmPassword && (
                      <span className={`login-match ${confirmPassword === password ? "ok" : ""}`} aria-hidden>
                        {confirmPassword === password ? <Check size={15} /> : null}
                      </span>
                    )}
                  </div>
                </label>
              )}
              {caps && <p className="login-caps" role="status">Caps Lock is on</p>}
              {error && (
                <p className="login-error" role="alert">
                  {error}
                </p>
              )}
              <button className={`login-submit ${busy ? "busy" : ""}`} type="submit" disabled={busy || loading}>
                <span>
                  {loading
                    ? "Opening local profile…"
                    : busy
                      ? create ? "Creating your profile…" : "Unlocking…"
                      : create
                        ? "Create profile"
                        : "Unlock desktop"}
                </span>
                {busy || loading ? <i className="login-spinner" aria-hidden /> : create ? <ArrowRight size={18} /> : <LockKeyhole size={17} />}
              </button>
              <p className="login-footnote">
                <ShieldCheck size={12} aria-hidden /> Stored locally in SQLite · nothing leaves this browser
              </p>
            </form>
          </div>

          <footer className="login-chips" aria-label="What runs here">
            <span><Cpu size={13} aria-hidden /> Real Linux 6.8 kernel</span>
            <span><Box size={13} aria-hidden /> x86 PC emulated in WebAssembly</span>
            <span><HardDrive size={13} aria-hidden /> Debian, saved in your browser</span>
          </footer>
          <div className="login-corner">
            {haunted ? <>SOMETHING WICKED THIS WAY BOOTS <span><BatGlyph size={16} /></span></> : <>RICE YOUR SPACE <span>✦</span></>}
          </div>
        </main>
      )}
    </>
  );
}

/** The lock-screen clock: large time, date and a greeting for the hour. */
function LoginClock({ haunted }: { haunted: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => { setNow(new Date()); timer = setTimeout(tick, 60000 - (Date.now() % 60000)); };
    timer = setTimeout(tick, 60000 - (Date.now() % 60000));
    return () => clearTimeout(timer);
  }, []);
  const hour = now.getHours();
  // The locale decides 12 or 24 hours; AM/PM is drawn small beside the digits.
  const parts = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).formatToParts(now);
  const period = parts.find((p) => p.type === "dayPeriod")?.value;
  const greeting = haunted
    ? hour < 5 ? "The witching hour" : hour < 12 ? "A haunted morning" : hour < 18 ? "A spooky afternoon" : "A wicked evening"
    : hour < 5 ? "Up late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <section className="login-hero" aria-label="Clock">
      <span className="login-greeting">{greeting}</span>
      <time className="login-time" dateTime={now.toISOString()}>
        {parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim()}
        {period && <small>{period}</small>}
      </time>
      <span className="login-date">{now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</span>
    </section>
  );
}
