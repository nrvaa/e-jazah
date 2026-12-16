import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Hash dalam format bytes32 untuk smart contract. */
export function toBytes32(hex: string): string {
  return `0x${hex.toLowerCase().replace(/^0x/, "")}`;
}

export interface IjazahMetadata {
  nomorIjazah: string;
  nama: string;
  nim: string;
  prodi: string;
  tanggalLulus: string;
}

/** Hash metadata dengan urutan field tetap agar hasilnya deterministik. */
export function metadataHash(m: IjazahMetadata): string {
  const canonical = JSON.stringify([m.nomorIjazah, m.nama, m.nim, m.prodi, m.tanggalLulus]);
  return sha256Hex(canonical);
}

/** AES-256-GCM. Format: iv(12) | authTag(16) | ciphertext */
export function encrypt(plain: Buffer, keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decrypt(blob: Buffer, keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const ct = blob.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

export function maskNim(nim: string): string {
  if (nim.length <= 4) return "*".repeat(nim.length);
  return `${nim.slice(0, 2)}${"*".repeat(nim.length - 4)}${nim.slice(-2)}`;
}
