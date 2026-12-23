// Membuat PDF ijazah DUMMY untuk demo verifikasi. Institusi dan nama FIKTIF, ditandai "SPESIMEN".
//   node scripts/make-dummy-ijazah.mjs [folder-output]   (default: demo/ijazah)
// Tanpa dependency: PDF ditulis langsung (font standar PDF, landscape A4).
import fs from "node:fs";
import path from "node:path";

const OUT = process.argv[2] || "demo/ijazah";

// Data ijazah. "palsu" = salinan "valid" yang namanya diedit, persis seperti pemalsu mengubah PDF asli.
export const IJAZAH = {
  valid: {
    file: "ijazah-valid.pdf",
    nomorIjazah: "UCN/2026/TI/000123",
    nama: "Rina Ayu Lestari",
    nim: "2201234567",
    prodi: "Teknik Informatika",
    gelar: "Sarjana Komputer (S.Kom.)",
    tanggalLulus: "2026-08-28",
    tanggalTeks: "28 Agustus 2026",
  },
  dicabut: {
    file: "ijazah-dicabut.pdf",
    nomorIjazah: "UCN/2026/SI/000077",
    nama: "Dimas Pratama Wijaya",
    nim: "2202765432",
    prodi: "Sistem Informasi",
    gelar: "Sarjana Komputer (S.Kom.)",
    tanggalLulus: "2026-08-28",
    tanggalTeks: "28 Agustus 2026",
  },
};
IJAZAH.palsu = { ...IJAZAH.valid, file: "ijazah-palsu.pdf", nama: "Rina Ayu Lestary" };
// "baru" sengaja TIDAK diterbitkan oleh skrip: dipakai untuk demo penerbitan langsung lewat web.
IJAZAH.baru = {
  file: "ijazah-baru.pdf",
  nomorIjazah: "UCN/2026/TI/000124",
  nama: "Ahmad Fauzan Hidayat",
  nim: "2201234568",
  prodi: "Teknik Informatika",
  gelar: "Sarjana Komputer (S.Kom.)",
  tanggalLulus: "2026-08-28",
  tanggalTeks: "28 Agustus 2026",
};

const esc = (s) => s.replace(/[\\()]/g, (c) => "\\" + c);
// Lebar glyph (per 1000 unit) font standar PDF, untuk rata tengah yang tepat.
const AFM = {
  F1: { ' ': 278, '(': 333, ')': 333, '-': 333, '.': 278, ',': 278, '/': 278, ':': 278, d: 556,
    A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833,
    N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
    a: 556, b: 556, c: 500, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833,
    n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500 },
  F2: { ' ': 278, '(': 333, ')': 333, '-': 333, '.': 278, ',': 278, '/': 278, ':': 333, d: 556,
    A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833,
    N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
    a: 556, b: 611, c: 556, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889,
    n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500 },
  F3: { ' ': 250, '(': 333, ')': 333, '-': 333, '.': 250, ',': 250, '/': 278, ':': 333, d: 500,
    A: 722, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 778, I: 389, J: 500, K: 778, L: 667, M: 944,
    N: 722, O: 778, P: 611, Q: 778, R: 722, S: 556, T: 667, U: 722, V: 722, W: 1000, X: 722, Y: 722, Z: 667,
    a: 500, b: 556, c: 444, e: 444, f: 333, g: 500, h: 556, i: 278, j: 333, k: 556, l: 278, m: 833,
    n: 556, o: 500, p: 556, q: 556, r: 444, s: 389, t: 333, u: 556, v: 500, w: 722, x: 500, y: 500, z: 444 },
};
const width = (s, size, font) =>
  ([...s].reduce((sum, ch) => sum + (AFM[font][/[0-9]/.test(ch) ? 'd' : ch] ?? 556), 0) * size) / 1000;

function page(d) {
  const W = 842, H = 595, cx = W / 2;
  const ops = [];
  const text = (s, size, font, y, { x, color = "0.10 0.15 0.30" } = {}) => {
    const tx = x ?? cx - width(s, size, font) / 2;
    ops.push(`BT ${color} rg /${font} ${size} Tf ${tx.toFixed(1)} ${y} Td (${esc(s)}) Tj ET`);
  };

  // Bingkai ganda
  ops.push("0.10 0.25 0.45 RG 3 w 24 24 794 547 re S 1 w 34 34 774 527 re S");
  // Watermark diagonal
  ops.push("q /GS1 gs 0.75 0.10 0.10 rg BT /F2 88 Tf 0.866 0.5 -0.5 0.866 170 120 Tm (SPESIMEN) Tj ET Q");

  text("UNIVERSITAS CONTOH NUSANTARA", 24, "F2", 520);
  text("(institusi fiktif untuk demonstrasi)", 10, "F1", 503, { color: "0.4 0.4 0.4" });
  text("I J A Z A H", 34, "F3", 450);
  text(`Nomor: ${d.nomorIjazah}`, 12, "F1", 425);
  text("Dengan ini menyatakan bahwa", 13, "F1", 385);
  text(d.nama, 28, "F3", 345);
  text(`NIM ${d.nim}`, 13, "F1", 320);
  text(`telah menyelesaikan seluruh persyaratan pendidikan pada Program Studi ${d.prodi}`, 13, "F1", 285);
  text(`dan kepadanya diberikan gelar ${d.gelar}`, 13, "F1", 265);
  text(`beserta segala hak dan kewajiban yang melekat pada gelar tersebut. Lulus tanggal ${d.tanggalTeks}.`, 13, "F1", 245);

  // Tanda tangan (fiktif)
  ops.push("0.2 0.2 0.2 RG 0.8 w 120 130 m 320 130 l S 522 130 m 722 130 l S");
  text("Dekan", 12, "F2", 112, { x: 202 });
  text("Rektor", 12, "F2", 112, { x: 602 });
  text("Prof. Contoh Dekan", 11, "F1", 96, { x: 172 });
  text("Prof. Contoh Rektor", 11, "F1", 96, { x: 570 });

  text("DOKUMEN DEMO - BUKAN IJAZAH SAH. Keaslian diperiksa di Vault Ijazah (http://localhost:8080/verify).", 9, "F1", 50, {
    color: "0.6 0.1 0.1",
  });
  return ops.join("\n");
}

function buildPdf(d) {
  const content = page(d);
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> /ExtGState << /GS1 8 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>",
    "<< /Type /ExtGState /ca 0.12 >>",
    `<< /Title (Ijazah ${esc(d.nomorIjazah)} - SPESIMEN) /Producer (vault-ijazah demo) >>`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/").replace(/^([A-Za-z]):/, "/$1:")}` || process.argv[1]?.endsWith("make-dummy-ijazah.mjs")) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const d of Object.values(IJAZAH)) {
    fs.writeFileSync(path.join(OUT, d.file), buildPdf(d));
    console.log(`  ${path.join(OUT, d.file)}  (${d.nama}, ${d.nomorIjazah})`);
  }
  // Metadata untuk skrip penerbitan
  fs.writeFileSync(path.join(OUT, "data.json"), JSON.stringify(IJAZAH, null, 2));
}
