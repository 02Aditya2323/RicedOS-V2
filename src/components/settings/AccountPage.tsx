import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { changeLocalPassword } from "../../workspace/localAccount";
import { Button, Group, Message, Page, Row } from "./ui";

export function AccountPage({ username, onLock }: { username: string; onLock: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "error" | "success" }>({ text: "", tone: "success" });
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next !== confirm) { setMessage({ text: "The new passwords do not match.", tone: "error" }); return; }
    setBusy(true);
    setMessage({ text: "", tone: "success" });
    try {
      await changeLocalPassword(current, next);
      setCurrent(""); setNext(""); setConfirm("");
      setMessage({ text: "Password changed on this device.", tone: "success" });
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : "Could not change the password.", tone: "error" }); }
    finally { setBusy(false); }
  };
  return (
    <Page title="Account">
      <div className="st-account-hero">
        <span className="st-avatar large">{username.slice(0, 1).toUpperCase() || "U"}</span>
        <div>
          <h3>{username}</h3>
          <p>Local profile · this browser only</p>
        </div>
        <Button onClick={onLock}><LockKeyhole size={13} /> Lock screen</Button>
      </div>
      <form onSubmit={(e) => void save(e)}>
        <Group title="Password" footer="Sign-in is checked against a salted hash in a browser-local SQLite database. It keeps a shared computer tidy; it is not encryption of your files.">
          <Row label="Current password">
            <input className="st-input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </Row>
          <Row label="New password" detail="At least 8 characters">
            <input className="st-input" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
          </Row>
          <Row label="Confirm new password">
            <input className="st-input" type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </Row>
        </Group>
        <div className="st-actions">
          <Message text={message.text} tone={message.tone} />
          <Button type="submit" kind="primary" disabled={busy || !current || !next || !confirm}>{busy ? "Saving…" : "Change password"}</Button>
        </div>
      </form>
    </Page>
  );
}
