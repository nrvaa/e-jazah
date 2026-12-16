/* eslint-disable no-console */
// Deploy IjazahRegistry ke chain lokal dan tulis alamatnya ke file JSON yang dibaca backend.
// Memakai ethers + artifact hasil `hardhat compile`, tanpa runtime Hardhat, sehingga bisa
// berjalan di container read-only tanpa akses internet. Idempoten: kalau kontrak lama masih ada, skip.
const fs = require("node:fs");
const path = require("node:path");
const { ContractFactory, JsonRpcProvider } = require("ethers");

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8545";
const OUT = process.env.DEPLOYMENT_FILE || path.join(__dirname, "..", "deployments", "localchain.json");
const ARTIFACT = path.join(__dirname, "..", "artifacts", "contracts", "IjazahRegistry.sol", "IjazahRegistry.json");

async function waitForChain(provider, tries = 30) {
  for (let i = 1; i <= tries; i++) {
    try {
      return await provider.getNetwork();
    } catch {
      console.log(`Menunggu node blockchain (${i}/${tries})...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(`Node blockchain tidak terjangkau di ${RPC_URL}`);
}

async function main() {
  const provider = new JsonRpcProvider(RPC_URL);
  const network = await waitForChain(provider);

  if (fs.existsSync(OUT)) {
    const prev = JSON.parse(fs.readFileSync(OUT, "utf8"));
    const code = await provider.getCode(prev.address);
    if (code && code !== "0x") {
      console.log(`IjazahRegistry sudah ada di ${prev.address}, skip deploy.`);
      return;
    }
    console.log("File deployment ada tapi kontrak tidak ditemukan (chain di-reset). Deploy ulang.");
  }

  const { abi, bytecode } = JSON.parse(fs.readFileSync(ARTIFACT, "utf8"));
  // Akun #0 node lokal (unlocked) menjadi admin + issuer awal. Tidak ada private key di repo.
  const admin = await provider.getSigner(0);
  const adminAddress = await admin.getAddress();
  const registry = await new ContractFactory(abi, bytecode, admin).deploy(adminAddress);
  await registry.waitForDeployment();
  const address = await registry.getAddress();

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(
    OUT,
    JSON.stringify(
      { contract: "IjazahRegistry", address, admin: adminAddress, chainId: Number(network.chainId), abi, deployedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  console.log(`IjazahRegistry deployed ke ${address} (admin ${adminAddress}) -> ${OUT}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
