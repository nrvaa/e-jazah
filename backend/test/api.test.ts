import request from "supertest";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src/crypto";
import { makePdf, sampleMeta, setup } from "./helpers";

function issue(app: ReturnType<typeof setup>["app"], token: string, pdf = makePdf(), meta = sampleMeta) {
  const req = request(app).post("/api/ijazah").set("Authorization", `Bearer ${token}`);
  for (const [k, v] of Object.entries(meta)) req.field(k, v);
  return req.attach("file", pdf, { filename: "ijazah.pdf", contentType: "application/pdf" });
}

describe("health & security headers", () => {
  it("healthz ok, header keamanan terpasang, x-powered-by hilang", async () => {
    const { app } = setup();
    const res = await request(app).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("readyz 503 kalau blockchain mati", async () => {
    const { app, ledger } = setup();
    expect((await request(app).get("/readyz")).status).toBe(200);
    ledger.down = true;
    expect((await request(app).get("/readyz")).status).toBe(503);
  });

  it("metrics tersedia dalam format prometheus", async () => {
    const { app } = setup();
    const res = await request(app).get("/metrics");
    expect(res.text).toContain("vault_login_failures_total");
  });

  it("counter keamanan punya baseline 0 agar serangan cepat pertama tetap terdeteksi alert", async () => {
    const { app } = setup();
    const res = await request(app).get("/metrics");
    for (const series of [
      'vault_login_failures_total{reason="unknown_user"}',
      'vault_authz_denied_total{reason="missing_token"}',
      'vault_verifications_total{result="NOT_FOUND"}',
      'vault_verifications_total{result="TAMPERED"}',
      'vault_ijazah_operations_total{op="revoke",status="ok"}',
    ]) {
      expect(res.text).toContain(series);
    }
  });
});

describe("auth", () => {
  it("login sukses mengembalikan JWT", async () => {
    const { login } = setup();
    expect(await login()).toMatch(/^ey/);
  });

  it("login gagal tidak membedakan user tidak ada vs password salah", async () => {
    const { app } = setup();
    const a = await request(app).post("/api/auth/login").send({ username: "admin", password: "salah" });
    const b = await request(app).post("/api/auth/login").send({ username: "tidakada", password: "salah" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error).toBe(b.body.error);
  });

  it("username berisi payload XSS ditolak dan tidak masuk audit log", async () => {
    const { app, login } = setup();
    const res = await request(app).post("/api/auth/login").send({ username: "<script>alert(1)</script>", password: "x" });
    expect(res.status).toBe(401);
    const audit = await request(app).get("/api/audit").set("Authorization", `Bearer ${await login()}`);
    expect(JSON.stringify(audit.body)).not.toContain("<script>");
  });

  it("akun terkunci setelah 5 kali gagal", async () => {
    const { app, login } = setup();
    for (let i = 0; i < 5; i++) await request(app).post("/api/auth/login").send({ username: "admin", password: "x" });
    const res = await request(app).post("/api/auth/login").send({ username: "admin", password: "Test-Password-123" });
    expect(res.status).toBe(423);
    expect(await login()).toBeUndefined();
  });

  it("endpoint terproteksi menolak tanpa token / token palsu / alg none", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/ijazah")).status).toBe(401);
    expect((await request(app).get("/api/ijazah").set("Authorization", "Bearer abc.def.ghi")).status).toBe(401);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(
      '{"sub":"admin","role":"admin"}',
    ).toString("base64url")}.`;
    expect((await request(app).get("/api/audit").set("Authorization", `Bearer ${none}`)).status).toBe(401);
  });

  it("issuer tidak boleh akses endpoint admin", async () => {
    const { app, login } = setup();
    const admin = await login();
    const created = await request(app)
      .post("/api/auth/users")
      .set("Authorization", `Bearer ${admin}`)
      .send({ username: "staf.baak", password: "Staf-Password-1", role: "issuer" });
    expect(created.status).toBe(201);
    const issuer = await login("staf.baak", "Staf-Password-1");
    expect((await request(app).get("/api/audit").set("Authorization", `Bearer ${issuer}`)).status).toBe(403);
    expect((await request(app).get("/api/ijazah").set("Authorization", `Bearer ${issuer}`)).status).toBe(200);
  });

  it("password lemah ditolak", async () => {
    const { app, login } = setup();
    const res = await request(app)
      .post("/api/auth/users")
      .set("Authorization", `Bearer ${await login()}`)
      .send({ username: "lemah", password: "password", role: "issuer" });
    expect(res.status).toBe(400);
  });
});

describe("penerbitan & verifikasi ijazah", () => {
  it("alur lengkap: terbit -> verifikasi VALID -> cabut -> REVOKED", async () => {
    const { app, login } = setup();
    const token = await login();
    const pdf = makePdf("budi");
    const res = await issue(app, token, pdf);
    expect(res.status).toBe(201);
    const hash = sha256Hex(pdf);
    expect(res.body.ijazah.docHash).toBe(hash);
    expect(res.body.verifyUrl).toContain(hash);

    const v = await request(app).get(`/api/verify/${hash}`);
    expect(v.body.status).toBe("VALID");
    expect(v.body.ijazah.nim).toBe("22******01"); // NIM disamarkan

    const byFile = await request(app).post("/api/verify").attach("file", pdf, "x.pdf");
    expect(byFile.body.status).toBe("VALID");

    const rv = await request(app)
      .post(`/api/ijazah/${res.body.ijazah.id}/revoke`)
      .set("Authorization", `Bearer ${token}`)
      .send({ reason: "Salah cetak nama" });
    expect(rv.status).toBe(200);
    const v2 = await request(app).get(`/api/verify/${hash}`);
    expect(v2.body.status).toBe("REVOKED");
    expect(v2.body.ijazah.revokeReason).toBe("Salah cetak nama");
  });

  it("dokumen yang diubah 1 byte = NOT_FOUND", async () => {
    const { app, login } = setup();
    await issue(app, await login(), makePdf("asli"));
    const v = await request(app).post("/api/verify").attach("file", makePdf("palsu"), "x.pdf");
    expect(v.body.status).toBe("NOT_FOUND");
    expect(v.body.ijazah).toBeNull();
  });

  it("metadata di database diubah langsung = TAMPERED", async () => {
    const { app, db, login } = setup();
    const pdf = makePdf("tamper");
    await issue(app, await login(), pdf);
    db.db.prepare("UPDATE ijazah SET nama = 'Orang Lain'").run();
    const v = await request(app).get(`/api/verify/${sha256Hex(pdf)}`);
    expect(v.body.status).toBe("TAMPERED");
  });

  it("menolak file non-PDF, duplikat, dan input berbahaya", async () => {
    const { app, login } = setup();
    const token = await login();
    const notPdf = await issue(app, token, Buffer.from("<script>alert(1)</script>"));
    expect(notPdf.status).toBe(415);

    expect((await issue(app, token)).status).toBe(201);
    expect((await issue(app, token)).status).toBe(409);

    const xss = await issue(app, token, makePdf("b"), { ...sampleMeta, nomorIjazah: "X/1", nama: "<img src=x onerror=1>" });
    expect(xss.status).toBe(400);
    const xssProdi = await issue(app, token, makePdf("c"), { ...sampleMeta, nomorIjazah: "X/2", prodi: "<script>x</script>" });
    expect(xssProdi.status).toBe(400);
  });

  it("multipart rusak dibalas 400, bukan 500", async () => {
    const { app } = setup();
    const res = await request(app)
      .post("/api/verify")
      .set("Content-Type", "multipart/form-data; boundary=XYZ")
      .send('--XYZ\r\nContent-Disposition: form-data; name="file"; filename=";"\r\n;\r\n');
    expect(res.status).toBe(400);
  });

  it("hash tidak valid ditolak", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/verify/' OR 1=1--")).status).toBe(400);
  });

  it("blockchain mati: penerbitan 502, verifikasi 503", async () => {
    const { app, ledger, login } = setup();
    const token = await login();
    ledger.down = true;
    expect((await issue(app, token)).status).toBe(502);
    expect((await request(app).get(`/api/verify/${"a".repeat(64)}`)).status).toBe(503);
  });

  it("file tersimpan terenkripsi dan bisa diunduh utuh oleh issuer", async () => {
    const { app, login } = setup();
    const token = await login();
    const pdf = makePdf("download");
    const res = await issue(app, token, pdf);
    const dl = await request(app)
      .get(`/api/ijazah/${res.body.ijazah.id}/file`)
      .set("Authorization", `Bearer ${token}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, pdf)).toBe(0);
  });

  it("aksi penting tercatat di audit log", async () => {
    const { app, login } = setup();
    const token = await login();
    await issue(app, token);
    const audit = await request(app).get("/api/audit").set("Authorization", `Bearer ${token}`);
    const actions = audit.body.items.map((i: { action: string }) => i.action);
    expect(actions).toContain("LOGIN_SUCCESS");
    expect(actions).toContain("IJAZAH_ISSUED");
  });
});
