import { useEffect, useState } from "react";
import { api, type AuditItem, type Role, type User } from "../api";

export default function AdminPage() {
  const [users, setUsers] = useState<(User & { id: number; created_at: string })[]>([]);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ username: "", password: "", role: "issuer" as Role });

  const load = () => {
    api.users().then((r) => setUsers(r.users)).catch((e) => setError(e.message));
    api.audit().then((r) => setAudit(r.items)).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.createUser(form.username, form.password, form.role);
      setForm({ username: "", password: "", role: "issuer" });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <section className="card">
        <h1>Akun petugas</h1>
        <form onSubmit={create} className="grid">
          <label>
            Username
            <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
          </label>
          <label>
            Password (min. 12, huruf besar, kecil, angka)
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Peran
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              <option value="issuer">Issuer (penerbit)</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <div className="full">
            <button>Tambah akun</button>
          </div>
        </form>
        {error && <p className="alert bad">{error}</p>}
        <ul className="plain">
          {users.map((u) => (
            <li key={u.id}>
              <strong>{u.username}</strong> <span className="tag">{u.role}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Jejak audit</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Aktor</th>
                <th>Aksi</th>
                <th>Target</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.at).toLocaleString("id-ID")}</td>
                  <td>{a.actor}</td>
                  <td>
                    <span className={`tag ${a.action.includes("FAILED") || a.action.includes("REVOKED") ? "bad" : ""}`}>
                      {a.action}
                    </span>
                  </td>
                  <td className="mono">{a.target ? `${a.target.slice(0, 16)}…` : "-"}</td>
                  <td>{a.ip ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
