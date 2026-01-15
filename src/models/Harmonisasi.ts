import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelizeMonev from "../config/sequelizeMonev.js";

// Define the Harmonisasi model interface
interface HarmonisasiModel extends Model<
  InferAttributes<HarmonisasiModel>,
  InferCreationAttributes<HarmonisasiModel>
> {
  // Primary key
  id: CreationOptional<number>;

  // Required fields
  thang: string;
  semester: string;
  kdkanwil: string;
  kddept: string;
  kdsatker: string;
  nmsatker: string;
  bidang_dak: string;
  jenis_tkd: string;
  kdkabkota: string;
  nmkabkota: string;
  kdlokasi: string;
  kdprogram: string;
  kdgiat: string;
  kdoutput: string;
  kdsoutput: string;
  ursoutput: string;
  vol: number;
  sat: string;
  pagu: number;

  // Realization fields (real1 to real12)
  real1: number;
  real2: number;
  real3: number;
  real4: number;
  real5: number;
  real6: number;
  real7: number;
  real8: number;
  real9: number;
  real10: number;
  real11: number;
  real12: number;

  // Physical realization fields (realfisik1 to realfisik12)
  realfisik1: number;
  realfisik2: number;
  realfisik3: number;
  realfisik4: number;
  realfisik5: number;
  realfisik6: number;
  realfisik7: number;
  realfisik8: number;
  realfisik9: number;
  realfisik10: number;
  realfisik11: number;
  realfisik12: number;

  // Text fields for various categories
  revisi_anggaran: string;
  blokir_anggaran: string;
  automatic_adjustment: string;
  halaman_3_dipa: string;
  sdana_sbsn: string;
  lainnya_anggaran: string;
  proses_lelang: string;
  lelang_dini: string;
  gagal_lelang: string;
  keterbatasan_penyedia: string;
  tkdn: string;
  ecatalog: string;
  lainnya_pbj: string;
  kekurangan_prasyarat: string;
  prasyarat_lahan: string;
  faktor_cuaca: string;
  kesiapan_pedum: string;
  penerimaan_bantuan: string;
  pembagian_bantuan: string;
  kenaikan_harga: string;
  lainnya_eksekusi: string;
  regulasi_kemenkeu: string;
  regulasi_kl: string;
  regulasi_pemda: string;
  lainnya_regulasi: string;
  pergantian_pejabat: string;
  kekurangan_sdm: string;
  pemahaman_aplikasi: string;
  lainnya_sdm: string;

  // Timestamps
  createdat: CreationOptional<Date>;
  updatedat: CreationOptional<Date>;

  // Percentage fields with defaults
  persen_real6: CreationOptional<number>;
  persen_real9: CreationOptional<number>;
}

const Harmonisasi = sequelizeMonev.define<HarmonisasiModel>(
  "pagu_output_2025_new_harmonis_smt1",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    thang: {
      type: DataTypes.CHAR(4),
      allowNull: false,
    },
    semester: {
      type: DataTypes.CHAR(3),
      allowNull: false,
    },
    kdkanwil: {
      type: DataTypes.CHAR(2),
      allowNull: false,
    },
    kddept: {
      type: DataTypes.CHAR(3),
      allowNull: false,
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
      allowNull: false,
    },
    nmsatker: {
      type: DataTypes.STRING(600),
      allowNull: false,
    },
    bidang_dak: {
      type: DataTypes.STRING(300),
      allowNull: false,
    },
    jenis_tkd: {
      type: DataTypes.STRING(750),
      allowNull: false,
    },
    kdkabkota: {
      type: DataTypes.CHAR(2),
      allowNull: false,
    },
    nmkabkota: {
      type: DataTypes.STRING(210),
      allowNull: false,
    },
    kdlokasi: {
      type: DataTypes.CHAR(2),
      allowNull: false,
    },
    kdprogram: {
      type: DataTypes.CHAR(2),
      allowNull: false,
    },
    kdgiat: {
      type: DataTypes.CHAR(4),
      allowNull: false,
    },
    kdoutput: {
      type: DataTypes.CHAR(3),
      allowNull: false,
    },
    kdsoutput: {
      type: DataTypes.CHAR(3),
      allowNull: false,
    },
    ursoutput: {
      type: DataTypes.STRING(1500),
      allowNull: false,
    },
    vol: {
      type: DataTypes.DECIMAL(39, 4),
      allowNull: false,
    },
    sat: {
      type: DataTypes.CHAR(105),
      allowNull: false,
    },
    pagu: {
      type: DataTypes.DECIMAL(43, 0),
      allowNull: false,
    },
    real1: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real2: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real3: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real4: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real5: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real6: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real7: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real8: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real9: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real10: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real11: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    real12: {
      type: DataTypes.DECIMAL(21, 0),
      allowNull: false,
    },
    realfisik1: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik2: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik3: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik4: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik5: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik6: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik7: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik8: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik9: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik10: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik11: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    realfisik12: {
      type: DataTypes.DECIMAL(22, 2),
      allowNull: false,
    },
    revisi_anggaran: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    blokir_anggaran: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    automatic_adjustment: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    halaman_3_dipa: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    sdana_sbsn: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lainnya_anggaran: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    proses_lelang: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lelang_dini: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    gagal_lelang: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    keterbatasan_penyedia: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    tkdn: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    ecatalog: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lainnya_pbj: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    kekurangan_prasyarat: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    prasyarat_lahan: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    faktor_cuaca: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    kesiapan_pedum: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    penerimaan_bantuan: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    pembagian_bantuan: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    kenaikan_harga: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lainnya_eksekusi: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    regulasi_kemenkeu: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    regulasi_kl: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    regulasi_pemda: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lainnya_regulasi: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    pergantian_pejabat: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    kekurangan_sdm: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    pemahaman_aplikasi: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    lainnya_sdm: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    createdat: {
      type: DataTypes.DATE(6),
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedat: {
      type: DataTypes.DATE(6),
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    persen_real6: {
      type: DataTypes.DECIMAL(20, 4),
      allowNull: false,
      defaultValue: 0.0,
    },
    persen_real9: {
      type: DataTypes.DECIMAL(20, 4),
      allowNull: false,
      defaultValue: 0.0,
    },
  },
  {
    schema: "monev2025",
    timestamps: false, // Since we have custom createdat/updatedat
  },
);

export default Harmonisasi;
export type { HarmonisasiModel };
