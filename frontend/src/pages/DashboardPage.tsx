import { useEffect, useState } from "react";
import { api, type Ijazah } from "../api";

export default function DashboardPage() {
  const [items, setItems] = useState<Ijazah[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ url: string; nomor: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .listIjazah()
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      const res = await api.issue(new FormData(form));
      setNotice({ url: res.verifyUrl, nomor: res.ijazah.nomorIjazah });
      form.reset();
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(item: Ijazah) {
    const reason = window.prompt(`Alasan mencabut ijazah ${item.nomorIjazah}? (min. 5 karakter)`);
    if (!reason) return;
    try {
      await api.revoke(item.id, reason);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function download(item: Ijazah) {
    try {
      const blob = await api.download(item.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <section className="card">
        <h1>Terbitkan ijazah</h1>
        <form onSubmit={submit} className="grid">
          <label>
            Nomor ijazah
            <input name="nomorIjazah" required placeholder="UNIV/2026/0001" />
          </label>
          <label>
            Nama lengkap
            <input name="nama" required />
          </label>
          <label>
            NIM
            <input name="nim" required />
          </label>
          <label>
            Program studi
            <input name="prodi" required />
          </label>
          <label>
            Tanggal lulus
            <input name="tanggalLulus" type="date" required />
          </label>
          <label>
            File PDF ijazah
            <input name="file" type="file" accept="application/pdf" required />
          </label>
          <div className="full">
            <button disabled={busy}>{busy ? "Mencatat ke blockchain..." : "Terbitkan"}</button>
          </div>
        </form>
        {error && <p className="alert bad">{error}</p>}
        {notice && (
          <p className="alert ok">
            Ijazah {notice.nomor} tercatat di blockchain. Tautan verifikasi:{" "}
            <a href={notice.url} className="mono">
              {notice.url}
            </a>
          </p>
        )}
      </section>

      <section className="card">
        <h2>Daftar ijazah</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nomor</th>
                <th>Nama</th>
                <th>Prodi</th>
                <th>Lulus</th>
                <th>Status</th>
                <th>Tx</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.nomorIjazah}</td>
                  <td>{i.nama}</td>
                  <td>{i.prodi}</td>
                  <td>{i.tanggalLulus}</td>
                  <td>{i.revokedAt ? <span className="tag bad">Dicabut</span> : <span className="tag ok">Aktif</span>}</td>
                  <td className="mono" title={i.txHash}>
                    {i.txHash.slice(0, 10)}…
                  </td>
                  <td className="actions">
                    <a href={`/verify/${i.docHash}`}>Cek</a>
                    <button className="link" onClick={() => download(i)}>
                      Unduh
                    </button>
                    {!i.revokedAt && (
                      <button className="link danger" onClick={() => revoke(i)}>
                        Cabut
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted">
                    Belum ada ijazah.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
