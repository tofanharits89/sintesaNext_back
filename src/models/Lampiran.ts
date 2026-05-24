import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelizeMonev.js";

/**
 * Lampiran SPM Model - maps to laporan_2023.dispensasi_spm_lampiran
 */
interface LampiranModel
  extends Model<InferAttributes<LampiranModel>, InferCreationAttributes<LampiranModel>> {
  id: CreationOptional<number>;
  id_dispensasi?: string | null;
  thang?: string | null;
  kdsatker?: string | null;
  tgpermohonan?: CreationOptional<Date | null>;
  nopermohonan?: CreationOptional<string | null>;
  nospm?: CreationOptional<string | null>;
  tgspm?: CreationOptional<Date | null>;
  nilspm?: CreationOptional<number | null>;
  nobast?: CreationOptional<string | null>;
  tgbast?: CreationOptional<Date | null>;
  status?: CreationOptional<string | null>;
  created_at?: CreationOptional<Date | null>;
  updated_at?: CreationOptional<Date | null>;
  cara_upload?: CreationOptional<string | null>;
  kd_dispensasi?: CreationOptional<string | null>;
}

const Lampiran = sequelize.define<LampiranModel>(
  "dispensasi_spm_lampiran",
  {
    id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      primaryKey: true,
      autoIncrement: true,
      comment: "Primary identifier",
    },
    id_dispensasi: {
      type: DataTypes.CHAR(250),
      allowNull: true,
      comment: "Foreign id to dispensasi record (id_dispensasi)",
    },
    thang: {
      type: DataTypes.CHAR(4),
      allowNull: true,
      comment: "Budget year",
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
      allowNull: true,
      comment: "Satker code",
    },
    tgpermohonan: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Tanggal permohonan",
    },
    nopermohonan: {
      type: DataTypes.CHAR(250),
      allowNull: true,
      comment: "Nomor permohonan",
    },
    nospm: {
      type: DataTypes.CHAR(150),
      allowNull: true,
      comment: "Nomor SPM",
    },
    tgspm: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Tanggal SPM",
    },
    nilspm: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      comment: "Nilai SPM",
    },
    nobast: {
      type: DataTypes.CHAR(150),
      allowNull: true,
      comment: "Nomor BAST",
    },
    tgbast: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Tanggal BAST",
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: true,
      comment: "Status",
    },
    cara_upload: {
      type: DataTypes.STRING(10),
      allowNull: true,
      comment: "Cara upload",
    },
    kd_dispensasi: {
      type: DataTypes.STRING(2),
      allowNull: true,
      comment: "Kode dispensasi",
    },
  },
  {
    tableName: "dispensasi_spm_lampiran",
    schema: "laporan_2023",
    timestamps: true,
    underscored: true,
    indexes: [
      {
        name: "idx_dispensasi_spm_lampiran_id_dispensasi",
        fields: ["id_dispensasi"],
      },
    ],
    comment: "Table for dispensasi SPM lampiran records",
  },
);

export default Lampiran;
export type { LampiranModel };
