const { expect } = require("chai");
const { ethers } = require("hardhat");

const h = (s) => ethers.sha256(ethers.toUtf8Bytes(s));

describe("IjazahRegistry", () => {
  let registry, admin, issuer, attacker;

  beforeEach(async () => {
    [admin, issuer, attacker] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("IjazahRegistry");
    registry = await Registry.deploy(admin.address);
    await registry.grantRole(await registry.ISSUER_ROLE(), issuer.address);
  });

  it("issuer bisa menerbitkan dan publik bisa verifikasi", async () => {
    await expect(registry.connect(issuer).issue(h("doc1"), h("meta1")))
      .to.emit(registry, "IjazahIssued")
      .withArgs(h("doc1"), h("meta1"), issuer.address, (v) => v > 0n);

    const r = await registry.connect(attacker).verify(h("doc1"));
    expect(r.valid).to.equal(true);
    expect(r.exists).to.equal(true);
    expect(r.issuer).to.equal(issuer.address);
    expect(r.metaHash).to.equal(h("meta1"));
    expect(await registry.totalIssued()).to.equal(1n);
  });

  it("dokumen tidak dikenal = tidak valid", async () => {
    const r = await registry.verify(h("palsu"));
    expect(r.valid).to.equal(false);
    expect(r.exists).to.equal(false);
  });

  it("menolak akun tanpa ISSUER_ROLE", async () => {
    await expect(registry.connect(attacker).issue(h("doc1"), h("meta1"))).to.be.revertedWithCustomError(
      registry,
      "AccessControlUnauthorizedAccount",
    );
  });

  it("menolak hash kosong dan penerbitan ganda", async () => {
    await expect(registry.issue(ethers.ZeroHash, h("m"))).to.be.revertedWithCustomError(registry, "InvalidHash");
    await registry.issue(h("doc1"), h("meta1"));
    await expect(registry.issue(h("doc1"), h("meta2"))).to.be.revertedWithCustomError(registry, "AlreadyIssued");
  });

  it("revoke membuat ijazah tidak valid dan tidak bisa diulang", async () => {
    await registry.connect(issuer).issue(h("doc1"), h("meta1"));
    await expect(registry.connect(issuer).revoke(h("doc1"), "Data salah"))
      .to.emit(registry, "IjazahRevoked")
      .withArgs(h("doc1"), issuer.address, "Data salah", (v) => v > 0n);

    const r = await registry.verify(h("doc1"));
    expect(r.valid).to.equal(false);
    expect(r.revoked).to.equal(true);
    await expect(registry.connect(issuer).revoke(h("doc1"), "lagi")).to.be.revertedWithCustomError(
      registry,
      "AlreadyRevoked",
    );
    expect(await registry.totalRevoked()).to.equal(1n);
  });

  it("revoke butuh alasan dan dokumen yang ada", async () => {
    await expect(registry.revoke(h("x"), "alasan")).to.be.revertedWithCustomError(registry, "NotFound");
    await registry.issue(h("doc1"), h("meta1"));
    await expect(registry.revoke(h("doc1"), "")).to.be.revertedWithCustomError(registry, "ReasonRequired");
  });

  it("pause (kill-switch) menghentikan issue/revoke, hanya admin", async () => {
    await expect(registry.connect(issuer).pause()).to.be.revertedWithCustomError(
      registry,
      "AccessControlUnauthorizedAccount",
    );
    await registry.pause();
    await expect(registry.connect(issuer).issue(h("doc1"), h("meta1"))).to.be.revertedWithCustomError(
      registry,
      "EnforcedPause",
    );
    await registry.unpause();
    await registry.connect(issuer).issue(h("doc1"), h("meta1"));
  });
});
