export type Role = "admin" | "issuer";
export interface User {
  username: string;
  role: Role;
}

export interface Ijazah {
  id: number;
  docHash: string;
  nomorIjazah: string;
  nama: string;
  nim: string;
  prodi: string;
  tanggalLulus: string;
  fileName: string;
  txHash: string;
  issuedBy: string;
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface VerifyResult {
  status: "VALID" | "REVOKED" | "NOT_FOUND" | "TAMPERED";
  docHash: string;
  onChain: { issuer: string; issuedAt: string | null; revokedAt: string | null };
  ijazah: {
    nomorIjazah: string;
    nama: string;
    nim: string;
    prodi: string;
    tanggalLulus: string;
    revokeReason: string | null;
  } | null;
}

export interface AuditItem {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  ip: string | null;
  details: string | null;
}

// Token disimpan di sessionStorage (hilang saat tab ditutup), bukan localStorage.
const TOKEN_KEY = "vault.token";
export const session = {
  get token() {
    return sessionStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    sessionStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    sessionStorage.removeItem(TOKEN_KEY);
  },
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (session.token) headers.set("Authorization", `Bearer ${session.token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const res = await fetch(`/api${path}`, { ...init, headers });
  if (res.status === 401 && session.token) {
    session.clear();
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  login: (username: string, password: string) =>
    call<{ token: string; user: User }>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  me: () => call<{ user: User }>("/auth/me"),
  listIjazah: () => call<{ items: Ijazah[] }>("/ijazah"),
  issue: (form: FormData) => call<{ ijazah: Ijazah; verifyUrl: string }>("/ijazah", { method: "POST", body: form }),
  revoke: (id: number, reason: string) =>
    call<{ ijazah: Ijazah }>(`/ijazah/${id}/revoke`, { method: "POST", body: JSON.stringify({ reason }) }),
  download: async (id: number) => {
    const res = await fetch(`/api/ijazah/${id}/file`, { headers: { Authorization: `Bearer ${session.token}` } });
    if (!res.ok) throw new Error("Gagal mengunduh");
    return res.blob();
  },
  verifyHash: (hash: string) => call<VerifyResult>(`/verify/${encodeURIComponent(hash)}`),
  audit: () => call<{ items: AuditItem[] }>("/audit"),
  users: () => call<{ users: (User & { id: number; created_at: string })[] }>("/auth/users"),
  createUser: (username: string, password: string, role: Role) =>
    call<{ user: User }>("/auth/users", { method: "POST", body: JSON.stringify({ username, password, role }) }),
};

/** Hash SHA-256 dihitung di browser: file ijazah tidak perlu dikirim ke server untuk verifikasi. */
export async function sha256File(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
