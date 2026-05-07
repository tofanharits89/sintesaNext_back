import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load kddept data for mapping names
let kddeptData: any[] = [];
try {
  const kddeptPath = path.resolve(__dirname, "../../../data/kddept.json");
  if (fs.existsSync(kddeptPath)) {
    kddeptData = JSON.parse(fs.readFileSync(kddeptPath, "utf-8"));
  }
} catch (error) {
  console.error("Failed to load kddept.json for KKP aggregation", error);
}

const kdToNmDept = new Map(kddeptData.map((d) => [d.kddept, d.nmdept]));

export function aggregateKkpDashboardData(rows: any[]) {
  // Quick Stats
  const totalSatker = rows.length;
  const totalKartu = rows.reduce((s, r) => s + Number(r.jumlah_kartu || 0), 0);
  const totalUpKkp = rows.reduce((s, r) => s + Number(r.nilai_up_kkp || 0), 0);
  const totalTagihan = rows.reduce((s, r) => s + Number(r.nilai_tagihan || 0), 0);
  const totalTransaksi = rows.reduce((s, r) => s + Number(r.nilai_trans_sp2d || 0), 0);
  const satkerBelumTransaksi = rows.filter((r) => Number(r.nilai_trans_sp2d || 0) === 0).length;

  const quickStats = {
    totalSatker,
    totalKartu,
    totalUpKkp,
    totalTagihan,
    totalTransaksi,
    satkerBelumTransaksi,
  };

  // KPPN Rankings
  const kppnMap = new Map<string, any>();
  for (const r of rows) {
    const key = String(r.kdkppn || "").trim();
    if (!key) continue;
    const existing = kppnMap.get(key) || {
      nmkppn: r.nmkppn || key,
      transaksi: 0,
      tagihan: 0,
      kartu: 0,
    };
    existing.transaksi += Number(r.nilai_trans_sp2d || 0);
    existing.tagihan += Number(r.nilai_tagihan || 0);
    existing.kartu += Number(r.jumlah_kartu || 0);
    kppnMap.set(key, existing);
  }

  const toRanked = (extractor: (v: any) => number) => {
    const entries = [...kppnMap.entries()].map(([, v]) => ({
      name: v.nmkppn,
      value: extractor(v),
    }));
    const total = entries.reduce((s, e) => s + e.value, 0);
    return entries
      .sort((a, b) => b.value - a.value)
      .map((e) => ({
        ...e,
        percentage: total > 0 ? (e.value / total) * 100 : 0,
      }));
  };

  const kppnRankings = {
    transaksi: toRanked((v) => v.transaksi),
    tagihan: toRanked((v) => v.tagihan),
    kartu: toRanked((v) => v.kartu),
  };

  // Bank Distribution
  const bankMap = new Map<string, number>();
  for (const r of rows) {
    const bank = String(r.bank_penerbit || "Tidak Diketahui").trim();
    bankMap.set(bank, (bankMap.get(bank) || 0) + 1);
  }
  const bankTotal = rows.length;
  const bankDistribution = [...bankMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([bank, count]) => ({
      bank,
      count,
      percentage: bankTotal > 0 ? (count / bankTotal) * 100 : 0,
    }));

  // Transaksi per KL (top 10)
  const klMap = new Map<string, number>();
  for (const r of rows) {
    const key = String(r.kddept || "").trim();
    if (!key) continue;
    klMap.set(key, (klMap.get(key) || 0) + Number(r.nilai_trans_sp2d || 0));
  }

  const transaksiPerKL = [...klMap.entries()]
    .map(([kddept, totalTransaksi]) => ({
      kddept,
      nmdept: kdToNmDept.get(kddept) || `K/L ${kddept}`,
      totalTransaksi,
    }))
    .sort((a, b) => b.totalTransaksi - a.totalTransaksi)
    .slice(0, 10);

  // Transaksi per Satker (top 10)
  const satkerMap = new Map<string, any>();
  for (const r of rows) {
    const key = String(r.kdsatker || "").trim();
    if (!key) continue;
    const existing = satkerMap.get(key) || { nmsatker: r.nmsatker || key, total: 0 };
    existing.total += Number(r.nilai_trans_sp2d || 0);
    satkerMap.set(key, existing);
  }

  const transaksiPerSatker = [...satkerMap.entries()]
    .map(([kdsatker, v]) => ({
      kdsatker,
      nmsatker: v.nmsatker,
      totalTransaksi: v.total,
    }))
    .sort((a, b) => b.totalTransaksi - a.totalTransaksi)
    .slice(0, 10);

  // Kendala Distribution
  const kendalaMap = new Map<string, number>();
  for (const r of rows) {
    const rawKendala = String(r.kendala || "").trim();
    if (!rawKendala) continue;

    const categories = rawKendala.split(/[,;]/);
    for (const cat of categories) {
      const kategori = cat.trim();
      if (kategori) {
        kendalaMap.set(kategori, (kendalaMap.get(kategori) || 0) + 1);
      }
    }
  }
  const kendalaTotal = [...kendalaMap.values()].reduce((s, v) => s + v, 0);
  const kendalaStats = [...kendalaMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kategori, count]) => ({
      kategori,
      count,
      percentage: kendalaTotal > 0 ? (count / kendalaTotal) * 100 : 0,
    }));

  // Word Cloud Logic (Simplified/Optimized for Backend)
  const wordCloud = generateWordCloud(rows);

  return {
    quickStats,
    kppnRankings,
    bankDistribution,
    transaksiPerKL,
    transaksiPerSatker,
    kendalaStats,
    detilKendalaWords: wordCloud,
    nmlokasi: rows.length > 0 ? (rows[0]?.nmlokasi || null) : null,
  };
}

function generateWordCloud(rows: any[]) {
  const BOUNDARY_WORDS = new Set([
    "dan", "atau", "karena", "dikarenakan", "sebab", "sehingga", "maka",
    "namun", "tetapi", "serta", "sedangkan", "lalu", "kemudian", "maupun",
    "yaitu", "adalah", "bahwa", "padahal"
  ]);
  const JUNK_WORDS = new Set([
    "yang", "di", "ke", "dari", "untuk", "dengan", "pada", "ini", "itu",
    "juga", "sudah", "ada", "akan", "oleh", "sebagai", "dalam", "telah",
    "agar", "secara", "hal", "seperti", "lebih", "sesuai", "atas", "tersebut",
    "melalui", "antara", "perlu", "sedang", "saat", "setelah", "nya", "kami",
    "mereka", "biar", "kita", "sangat", "terkait", "tentang", "mengenai", "adanya",
    "terdapat", "mengalami", "demikian", "adapun", "beberapa", "lainnya", "lain"
  ]);
  const NEGATIVE_WORDS = new Set([
    "belum", "tidak", "masih", "susah", "sulit", "gagal", "rusak", "error",
    "lambat", "lama", "diblokir", "blokir", "ditolak", "tolak",
    "kurang", "kurangnya", "kendala", "masalah", "terhambat", "hambat", "hilang",
    "batas", "limit", "tutup", "kadaluarsa", "mati", "offline",
    "pergantian", "ganti", "revisi", "salah", "lamban", "menolak", "sedikit"
  ]);
  const WEAK_WORDS = new Set([
    "kkp", "masih", "belum", "tidak", "banyak", "sedikit", "cukup", "demikian",
    "terdapat", "adanya", "terbit", "berarti", "salah", "satu", "membuat",
    "menjadi", "proses", "kendala", "masalah", "kurang", "kurangnya", "pihak",
    "sangat", "hanya", "baru", "beberapa", "lama", "karena", "sebab", "terjadi", "lagi",
    "bisa", "dapat", "saat", "ini", "itu"
  ]);

  const wordFreq = new Map<string, number>();
  
  for (const r of rows) {
    const text = String(r.detil_kendala || "").trim().toLowerCase();
    if (!text) continue;

    const tokens = text.split(/[^a-zA-Z0-9]+/).filter((w) => w.length > 1);

    let currentChunk: string[] = [];
    const chunks: string[][] = [];

    for (const w of tokens) {
      if (BOUNDARY_WORDS.has(w)) {
        if (currentChunk.length > 0) {
          chunks.push(currentChunk);
          currentChunk = [];
        }
      } else if (!JUNK_WORDS.has(w)) {
        currentChunk.push(w);
      }
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    for (const chunk of chunks) {
      if (chunk.length >= 2 && chunk.length <= 8) {
        if (chunk.some(w => NEGATIVE_WORDS.has(w)) && !chunk.every(w => WEAK_WORDS.has(w))) {
          const phrase = chunk.join(" ");
          wordFreq.set(phrase, (wordFreq.get(phrase) || 0) + 1);
        }
      }
    }
  }

  return [...wordFreq.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .map(([text, value]) => ({ text, value }));
}
