import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, session } from "../api";
import { useAuth } from "../main";

export default function LoginPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.login(username, password);
      session.set(res.token);
      setUser(res.user);
      navigate("/dashboard");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Masuk petugas</h1>
      <p className="muted">Khusus petugas akademik yang berwenang menerbitkan ijazah.</p>
      <form onSubmit={submit} className="stack">
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="alert bad">{error}</p>}
        <button disabled={busy}>{busy ? "Memproses..." : "Masuk"}</button>
      </form>
    </section>
  );
}
