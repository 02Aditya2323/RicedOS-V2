import { useState } from "react";
import { LockKeyhole, UserRound } from "lucide-react";
import { changeLocalPassword } from "../workspace/localAccount";

export function AccountSettings({
  username,
  onLock,
}: {
  username: string;
  onLock: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next !== confirm) {
      setMessage("New passwords do not match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await changeLocalPassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage("Password changed on this device.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not change password.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="account-settings">
      <div className="section-title-wrap">
        <h3>Local profile</h3>
        <p>
          Sign-in is kept in a browser-local SQLite database. It is a
          convenience lock for this device.
        </p>
      </div>
      <div className="account-summary">
        <UserRound size={21} />
        <div>
          <strong>{username}</strong>
          <span>Local RicedOS profile</span>
        </div>
        <button className="settings-btn-secondary" onClick={onLock}>
          <LockKeyhole size={14} /> Lock now
        </button>
      </div>
      <form
        className="account-password-form"
        onSubmit={(event) => void save(event)}
      >
        <h4>Change password</h4>
        <label>
          Current password
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
          />
        </label>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={next}
            onChange={(event) => setNext(event.target.value)}
            required
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
          />
        </label>
        {message && (
          <p className="account-message" role="status">
            {message}
          </p>
        )}
        <button className="settings-btn-primary" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Update password"}
        </button>
      </form>
    </section>
  );
}
