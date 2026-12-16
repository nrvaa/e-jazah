import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { decrypt, encrypt, maskNim, metadataHash } from "../src/crypto";
import { sampleMeta } from "./helpers";

describe("crypto", () => {
  const key = "b".repeat(64);

  it("enkripsi AES-GCM bolak-balik dan IV acak", () => {
    const plain = Buffer.from("rahasia");
    const a = encrypt(plain, key);
    const b = encrypt(plain, key);
    expect(a.equals(b)).toBe(false);
    expect(decrypt(a, key).toString()).toBe("rahasia");
  });

  it("ciphertext yang diubah gagal didekripsi (auth tag)", () => {
    const blob = encrypt(Buffer.from("rahasia"), key);
    blob[blob.length - 1] ^= 0xff;
    expect(() => decrypt(blob, key)).toThrow();
  });

  it("metadataHash deterministik dan sensitif terhadap perubahan", () => {
    expect(metadataHash(sampleMeta)).toBe(metadataHash({ ...sampleMeta }));
    expect(metadataHash(sampleMeta)).not.toBe(metadataHash({ ...sampleMeta, nama: "Budi Santosa" }));
  });

  it("maskNim", () => {
    expect(maskNim("2210511001")).toBe("22******01");
    expect(maskNim("123")).toBe("***");
  });
});

describe("config", () => {
  it("menolak secret lemah", () => {
    expect(() => loadConfig({ JWT_SECRET: "pendek", VAULT_ENCRYPTION_KEY: "a".repeat(64) })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ JWT_SECRET: "x".repeat(40), VAULT_ENCRYPTION_KEY: "zz" })).toThrow(/VAULT_ENCRYPTION_KEY/);
  });
});
