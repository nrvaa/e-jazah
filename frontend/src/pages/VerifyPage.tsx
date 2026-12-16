import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, sha256File, type VerifyResult } from "../api";

const LABEL: Record<VerifyResult["status"], { text: string; cls: string; desc: string }> = {
  VALID: { text: "Ijazah asli", cls: "ok", desc: "Sidik jari dokumen cocok dengan catatan di blockchain dan belum dicabut." },
  REVOKED: { text: "Ijazah dicabut", cls: "bad", desc: "Dokumen pernah diterbitkan tetapi sudah dicabut oleh penerbit." },
  NOT_FOUND: {
    text: "Tidak terdaftar",
    cls: "bad",
    desc: "Sidik jari dokumen tidak ada di blockchain. Dokumen mungkin palsu atau sudah diubah.",
  },
  TAMPERED: {
    text: "Data tidak konsisten",
    cls: "warn",
    desc: "Dokumen tercatat, tetapi data di database tidak cocok dengan blockchain. Hubungi bagian akademik.",
  },
};

export default function VerifyPage() {
  const { hash } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(hash ?? "");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function verify(h: string) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await api.verifyHash(h.trim()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (hash) verify(hash);
  }, [hash]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const h = await sha256File(file);
    setInput(h);
    navigate(`/verify/${h}`);
  }

  const label = result ? LABEL[result.status] : null;

  return (
    <section className="card narrow">
      <h1>Verifikasi keaslian ijazah</h1>
      <p className="muted">
        Pilih file PDF ijazah. Sidik jari (SHA-256) dihitung di browser Anda, jadi file tidak dikirim ke server.
      </p>

      <label className="drop">
        <input type="file" accept="application/pdf" onChange={onFile} />
        <span>Pilih file PDF ijazah</span>
      </label>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(`/verify/${input.trim()}`);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="atau tempel hash SHA-256 dari QR/tautan verifikasi"
          aria-label="Hash dokumen"
        />
        <button disabled={busy || !input}>Cek</button>
      </form>

      {busy && <p className="muted">Memeriksa blockchain...</p>}
      {error && <p className="alert bad">{error}</p>}

      {result && label && (
        <div className={`result ${label.cls}`}>
          <h2>{label.text}</h2>
          <p>{label.desc}</p>
          {result.ijazah && (
            <dl>
              <dt>Nomor ijazah</dt>
              <dd>{result.ijazah.nomorIjazah}</dd>
              <dt>Nama</dt>
              <dd>{result.ijazah.nama}</dd>
              <dt>NIM</dt>
              <dd>{result.ijazah.nim}</dd>
              <dt>Program studi</dt>
              <dd>{result.ijazah.prodi}</dd>
              <dt>Tanggal lulus</dt>
              <dd>{result.ijazah.tanggalLulus}</dd>
              {result.ijazah.revokeReason && (
                <>
                  <dt>Alasan dicabut</dt>
                  <dd>{result.ijazah.revokeReason}</dd>
                </>
              )}
            </dl>
          )}
          <details>
            <summary>Detail blockchain</summary>
            <dl>
              <dt>Hash dokumen</dt>
              <dd className="mono">{result.docHash}</dd>
              <dt>Alamat penerbit</dt>
              <dd className="mono">{result.onChain.issuer}</dd>
              <dt>Dicatat</dt>
              <dd>{result.onChain.issuedAt ?? "-"}</dd>
              {result.onChain.revokedAt && (
                <>
                  <dt>Dicabut</dt>
                  <dd>{result.onChain.revokedAt}</dd>
                </>
              )}
            </dl>
          </details>
        </div>
      )}
    </section>
  );
}
