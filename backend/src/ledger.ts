import fs from "node:fs";
import { Contract, JsonRpcProvider, Wallet, type Signer } from "ethers";
import type { Config } from "./config";
import { toBytes32 } from "./crypto";

export interface OnChainRecord {
  valid: boolean;
  exists: boolean;
  revoked: boolean;
  issuer: string;
  issuedAt: number;
  revokedAt: number;
  metaHash: string;
}

/** Abstraksi blockchain agar bisa di-mock saat unit test. */
export interface Ledger {
  issue(docHashHex: string, metaHashHex: string): Promise<{ txHash: string }>;
  revoke(docHashHex: string, reason: string): Promise<{ txHash: string }>;
  verify(docHashHex: string): Promise<OnChainRecord>;
  health(): Promise<{ ok: boolean; blockNumber?: number; contract?: string; error?: string }>;
}

const ABI = [
  "function issue(bytes32 docHash, bytes32 metaHash)",
  "function revoke(bytes32 docHash, string reason)",
  "function verify(bytes32 docHash) view returns (bool valid, bool exists, bool revoked, address issuer, uint64 issuedAt, uint64 revokedAt, bytes32 metaHash)",
  "function paused() view returns (bool)",
];

export class EthersLedger implements Ledger {
  private provider: JsonRpcProvider;
  private contractPromise?: Promise<Contract>;

  constructor(private cfg: Config) {
    this.provider = new JsonRpcProvider(cfg.RPC_URL, undefined, { staticNetwork: true });
  }

  private async contract(): Promise<Contract> {
    if (!this.contractPromise) {
      this.contractPromise = (async () => {
        const raw = fs.readFileSync(this.cfg.DEPLOYMENT_FILE, "utf8");
        const { address } = JSON.parse(raw) as { address: string };
        let signer: Signer;
        if (this.cfg.SIGNER_PRIVATE_KEY) {
          signer = new Wallet(this.cfg.SIGNER_PRIVATE_KEY, this.provider);
        } else {
          // Akun unlocked di node lokal (simulasi). Di produksi pakai SIGNER_PRIVATE_KEY dari Vault/K8s Secret.
          signer = await this.provider.getSigner(this.cfg.SIGNER_INDEX);
        }
        return new Contract(address, ABI, signer);
      })().catch((err) => {
        this.contractPromise = undefined; // coba lagi di request berikutnya
        throw err;
      });
    }
    return this.contractPromise;
  }

  async issue(docHashHex: string, metaHashHex: string) {
    const c = await this.contract();
    const tx = await c.getFunction("issue")(toBytes32(docHashHex), toBytes32(metaHashHex));
    const receipt = await tx.wait();
    return { txHash: receipt.hash as string };
  }

  async revoke(docHashHex: string, reason: string) {
    const c = await this.contract();
    const tx = await c.getFunction("revoke")(toBytes32(docHashHex), reason);
    const receipt = await tx.wait();
    return { txHash: receipt.hash as string };
  }

  async verify(docHashHex: string): Promise<OnChainRecord> {
    const c = await this.contract();
    const r = await c.getFunction("verify")(toBytes32(docHashHex));
    return {
      valid: r[0],
      exists: r[1],
      revoked: r[2],
      issuer: r[3],
      issuedAt: Number(r[4]),
      revokedAt: Number(r[5]),
      metaHash: String(r[6]).replace(/^0x/, ""),
    };
  }

  async health() {
    try {
      const c = await this.contract();
      const [blockNumber] = await Promise.all([this.provider.getBlockNumber(), c.getFunction("paused")()]);
      return { ok: true, blockNumber, contract: await c.getAddress() };
    } catch (err) {
      return { ok: false, error: (err as Error).message.slice(0, 200) };
    }
  }
}

/** Ledger in-memory untuk test (perilakunya meniru kontrak). */
export class InMemoryLedger implements Ledger {
  private records = new Map<string, OnChainRecord>();
  private n = 0;
  public down = false;

  private tx() {
    this.n += 1;
    return `0x${this.n.toString(16).padStart(64, "0")}`;
  }

  async issue(docHashHex: string, metaHashHex: string) {
    if (this.down) throw new Error("chain unreachable");
    if (this.records.has(docHashHex)) throw new Error("AlreadyIssued");
    this.records.set(docHashHex, {
      valid: true,
      exists: true,
      revoked: false,
      issuer: "0x0000000000000000000000000000000000000001",
      issuedAt: Math.floor(Date.now() / 1000),
      revokedAt: 0,
      metaHash: metaHashHex,
    });
    return { txHash: this.tx() };
  }

  async revoke(docHashHex: string) {
    if (this.down) throw new Error("chain unreachable");
    const r = this.records.get(docHashHex);
    if (!r) throw new Error("NotFound");
    if (r.revoked) throw new Error("AlreadyRevoked");
    r.revoked = true;
    r.valid = false;
    r.revokedAt = Math.floor(Date.now() / 1000);
    return { txHash: this.tx() };
  }

  async verify(docHashHex: string): Promise<OnChainRecord> {
    if (this.down) throw new Error("chain unreachable");
    return (
      this.records.get(docHashHex) ?? {
        valid: false,
        exists: false,
        revoked: false,
        issuer: "0x0000000000000000000000000000000000000000",
        issuedAt: 0,
        revokedAt: 0,
        metaHash: "0".repeat(64),
      }
    );
  }

  async health() {
    return this.down ? { ok: false, error: "down" } : { ok: true, blockNumber: this.n, contract: "in-memory" };
  }
}
