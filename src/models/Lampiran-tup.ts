import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelizeMonev.js";

/**
 * Lampiran TUP Model - maps to laporan_2023.dispensasi_tup_lampiran
 */
interface LampiranTupModel
  extends Model<InferAttributes<LampiranTupModel>, InferCreationAttributes<LampiranTupModel>> {
  id: CreationOptional<number>;
  id_dispensasi?: string | null;
  thang?: string | null;
  kdsatker?: string | null;
  tgpermohonan?: CreationOptional<Date | null>;
  nopermohonan?: CreationOptional<string | null>;
  notup?: CreationOptional<string | null>;
  tgtup?: CreationOptional<Date | null>;
  niltup?: CreationOptional<number | null>;
  uraian?: CreationOptional<string | null>;
  status?: CreationOptional<string | null>;
  created_at?: CreationOptional<Date | null>;
  updated_at?: CreationOptional<Date | null>;
  cara_upload?: CreationOptional<string | null>;
  kd_dispensasi?: CreationOptional<string | null>;
}

const LampiranTup = sequelize.define<LampiranTupModel>(
  "dispensasi_tup_lampiran",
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
    notup: {
      type: DataTypes.CHAR(150),
      allowNull: true,
      comment: "Nomor TUP",
    },
    tgtup: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Tanggal TUP",
    },
    niltup: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      comment: "Nilai TUP",
    },
    uraian: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Uraian",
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
    tableName: "dispensasi_tup_lampiran",
    schema: "laporan_2023",
    timestamps: true,
    underscored: true,
    indexes: [
      {
        name: "idx_dispensasi_tup_lampiran_id_dispensasi",
        fields: ["id_dispensasi"],
      },
    ],
    comment: "Table for dispensasi TUP lampiran records",
  },
);

export default LampiranTup;
export type { LampiranTupModel };
