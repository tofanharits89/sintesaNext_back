import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelizeMonev.js";

/**
 * TUP Model - maps to laporan_2023.dispensasi_tup
 */
interface TupModel extends Model<InferAttributes<TupModel>, InferCreationAttributes<TupModel>> {
  id: CreationOptional<number>;
  thang?: string | null;
  kddept?: string | null;
  kdunit?: string | null;
  kdsatker?: string | null;
  kdlokasi?: string | null;
  kdkanwil?: string | null;
  kdkppn?: string | null;
  tgpermohonan?: CreationOptional<Date | null>;
  nopermohonan?: CreationOptional<string | null>;
  halpermohonan?: CreationOptional<string | null>;
  tgpersetujuan?: CreationOptional<Date | null>;
  nopersetujuan?: CreationOptional<string | null>;
  created_at?: CreationOptional<Date | null>;
  updated_at?: CreationOptional<Date | null>;
  uraian?: CreationOptional<string | null>;
  jmltup?: CreationOptional<number | null>;
  kd_dispensasi?: CreationOptional<string | null>;
  file?: CreationOptional<string | null>;
  username?: CreationOptional<string | null>;
  kdkanwil_upload?: CreationOptional<string | null>;
}

const Tup = sequelize.define<TupModel>(
  "dispensasi_tup",
  {
    id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      primaryKey: true,
      comment: "Primary identifier",
    },
    thang: {
      type: DataTypes.CHAR(4),
      allowNull: true,
      comment: "Budget year",
    },
    kddept: {
      type: DataTypes.CHAR(3),
      allowNull: true,
      comment: "Department code",
    },
    kdunit: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Unit code",
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
      allowNull: true,
      comment: "Satker code",
    },
    kdlokasi: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Location code",
    },
    kdkanwil: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Kanwil code",
    },
    kdkppn: {
      type: DataTypes.CHAR(3),
      allowNull: true,
      comment: "KPPN code",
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
    halpermohonan: {
      type: DataTypes.STRING(500),
      allowNull: true,
      comment: "Halaman permohonan",
    },
    tgpersetujuan: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Tanggal persetujuan",
    },
    nopersetujuan: {
      type: DataTypes.CHAR(150),
      allowNull: true,
      comment: "Nomor persetujuan",
    },
    uraian: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: "Uraian / Keterangan",
    },
    jmltup: {
      type: DataTypes.INTEGER,
      allowNull: true,
      comment: "Jumlah TUP",
    },
    kd_dispensasi: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Kode alasan dispensasi",
    },
    file: {
      type: DataTypes.STRING(400),
      allowNull: true,
      comment: "Nama file lampiran",
    },
    username: {
      type: DataTypes.STRING(384),
      allowNull: true,
      comment: "Username pengunggah",
    },
    kdkanwil_upload: {
      type: DataTypes.CHAR(3),
      allowNull: true,
      comment: "Kode kanwil tempat upload",
    },
  },
  {
    tableName: "dispensasi_tup",
    schema: "laporan_2023",
    timestamps: true,
    underscored: true,
    indexes: [
      {
        name: "dispensasi_tup_pkey",
        unique: true,
        fields: ["id"],
      },
    ],
    comment: "Table for dispensasi TUP records",
  },
);

export default Tup;
export type { TupModel };
