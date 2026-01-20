import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelizeMonev from "../config/sequelizeMonev.js";

interface PnbpModel extends Model<InferAttributes<PnbpModel>, InferCreationAttributes<PnbpModel>> {
  id: CreationOptional<number>;
  tahun: string | null;
  triwulan: string | null;
  kdkanwil: string | null;
  nmkanwil: string | null;
  kddept: string | null;
  kdsatker: string | null;
  nmsatker: string | null;
  target: number | null;
  setoran: number | null;
  persen_pnbp: number | null;
  mp_riil: number | null;
  pagu_belanja: number | null;
  mp_pnbp: number | null;
  kdmppnbp: string | null;
  real_belanja: number | null;
  persen_belanja: number | null;
  selisih_belanja_mp_riil: number | null;
  nd_kanwil: string | null;
  tgl_surat: Date | null;
  no_surat: string | null;
  file_surat: string | null;
  ringkasan: string | null;
  laporan: string | null;
  tgl_kirim: Date | null;
  tgl_upload_koord: Date | null;
  kesesuaian_pnbp: string | null;
  ketepatan_waktu: string | null;
  surat_dispensasi: string | null;
  kesesuaian_tarif: string | null;
  tambahan_kepatuhan: string | null;
  kesesuaian_kas: string | null;
  kesesuaian_nomor: string | null;
  ketepatan_lpj: string | null;
  kepatuhan_saldo: string | null;
  kesesuaian_transaksi: string | null;
  tambahan_pelaporan: string | null;
  tren_belanja: string | null;
  masalah_penganggaran: string | null;
  masalah_kegiatan: string | null;
  masalah_regulasi: string | null;
  masalah_mp: string | null;
  kesesuaian_real_rpd: string | null;
  kendala_belanja_lainnya: string | null;
  kendala_internal: string | null;
  kendala_eksternal: string | null;
  kendala_jaringan_app: string | null;
  kendala_lokasi: string | null;
  kesesuaian_pnbp_target: string | null;
  kendala_penerimaan_lainnya: string | null;
  rekomendasi: string | null;
  created_at: CreationOptional<Date>;
  updated_at: CreationOptional<Date>;
}

const Pnbp = sequelizeMonev.define<PnbpModel>(
  "monev_pnbp",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    tahun: {
      type: DataTypes.CHAR(4),
    },
    triwulan: {
      type: DataTypes.CHAR(3),
    },
    kdkanwil: {
      type: DataTypes.CHAR(2),
    },
    nmkanwil: {
      type: DataTypes.TEXT,
    },
    kddept: {
      type: DataTypes.CHAR(3),
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
    },
    nmsatker: {
      type: DataTypes.STRING(600),
    },
    target: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    setoran: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    persen_pnbp: {
      type: DataTypes.DECIMAL(20, 4),
      defaultValue: 0.0,
    },
    mp_riil: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    pagu_belanja: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    mp_pnbp: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    kdmppnbp: {
      type: DataTypes.CHAR(5),
    },
    real_belanja: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    persen_belanja: {
      type: DataTypes.DECIMAL(20, 4),
      defaultValue: 0.0,
    },
    selisih_belanja_mp_riil: {
      type: DataTypes.DECIMAL(21, 0),
      defaultValue: 0,
    },
    nd_kanwil: {
      type: DataTypes.STRING(400),
    },
    tgl_surat: {
      type: DataTypes.DATEONLY,
    },
    no_surat: {
      type: DataTypes.STRING(50),
    },
    file_surat: {
      type: DataTypes.STRING(400),
    },
    ringkasan: {
      type: DataTypes.TEXT,
    },
    laporan: {
      type: DataTypes.STRING(400),
    },
    tgl_kirim: {
      type: DataTypes.DATE,
    },
    tgl_upload_koord: {
      type: DataTypes.DATE,
    },
    kesesuaian_pnbp: {
      type: DataTypes.TEXT,
    },
    ketepatan_waktu: {
      type: DataTypes.TEXT,
    },
    surat_dispensasi: {
      type: DataTypes.TEXT,
    },
    kesesuaian_tarif: {
      type: DataTypes.TEXT,
    },
    tambahan_kepatuhan: {
      type: DataTypes.TEXT,
    },
    kesesuaian_kas: {
      type: DataTypes.TEXT,
    },
    kesesuaian_nomor: {
      type: DataTypes.TEXT,
    },
    ketepatan_lpj: {
      type: DataTypes.TEXT,
    },
    kepatuhan_saldo: {
      type: DataTypes.TEXT,
    },
    kesesuaian_transaksi: {
      type: DataTypes.TEXT,
    },
    tambahan_pelaporan: {
      type: DataTypes.TEXT,
    },
    tren_belanja: {
      type: DataTypes.TEXT,
    },
    masalah_penganggaran: {
      type: DataTypes.TEXT,
    },
    masalah_kegiatan: {
      type: DataTypes.TEXT,
    },
    masalah_regulasi: {
      type: DataTypes.TEXT,
    },
    masalah_mp: {
      type: DataTypes.TEXT,
    },
    kesesuaian_real_rpd: {
      type: DataTypes.TEXT,
    },
    kendala_belanja_lainnya: {
      type: DataTypes.TEXT,
    },
    kendala_internal: {
      type: DataTypes.TEXT,
    },
    kendala_eksternal: {
      type: DataTypes.TEXT,
    },
    kendala_jaringan_app: {
      type: DataTypes.TEXT,
    },
    kendala_lokasi: {
      type: DataTypes.TEXT,
    },
    kesesuaian_pnbp_target: {
      type: DataTypes.TEXT,
    },
    kendala_penerimaan_lainnya: {
      type: DataTypes.TEXT,
    },
    rekomendasi: {
      type: DataTypes.TEXT,
    },
    created_at: {
      type: DataTypes.DATE,
      field: "created_at",
    },
    updated_at: {
      type: DataTypes.DATE,
      field: "updated_at",
    },
  },
  {
    schema: "laporan_2023",
    tableName: "monev_pnbp",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    indexes: [
      {
        name: "monev_pnbp_unique_key",
        unique: true,
        fields: ["tahun", "triwulan", "kdsatker", "kdmppnbp"],
      },
      {
        name: "idx2",
        fields: ["kddept", "kdsatker"],
      },
      {
        name: "idx3",
        fields: ["triwulan", "kdkanwil", "kddept", "kdsatker"],
      },
    ],
  },
);

export default Pnbp;
