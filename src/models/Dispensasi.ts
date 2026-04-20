import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from '../config/sequelizeMonev.js';

/**
 * Dispensasi Model - maps to laporan_2023.dispensasi_spm
 */
interface DispensasiModel
  extends Model<InferAttributes<DispensasiModel>, InferCreationAttributes<DispensasiModel>> {
  id: CreationOptional<number>;
  thang?: string | null;
  kddept?: string | null;
  kdunit?: string | null;
  kdsatker?: string | null;
  kdlokasi?: string | null;
  kdkanwil?: string | null;
  kdkppn?: string | null;
  halpermohonan?: CreationOptional<string | null>;
  tgpermohonan?: CreationOptional<Date | null>;
  nopermohonan?: CreationOptional<string | null>;
  kd_dispensasi?: CreationOptional<string | null>;
  tgpersetujuan?: CreationOptional<Date | null>;
  nopersetujuan?: CreationOptional<string | null>;
  uraian?: CreationOptional<string | null>;
  created_at?: CreationOptional<Date | null>;
  updated_at?: CreationOptional<Date | null>;
  rpata?: CreationOptional<string | null>;
  jmlspm?: CreationOptional<number | null>;
  file?: CreationOptional<string | null>;
}

const Dispensasi = sequelize.define<DispensasiModel>(
  "dispensasi_spm",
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
    halpermohonan: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Halaman permohonan",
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
    kd_dispensasi: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Kode alasan dispensasi",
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
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Keterangan/uraian dispensasi",
    },
    rpata: {
      type: DataTypes.STRING(6),
      allowNull: true,
      comment: "RPATA",
    },
    jmlspm: {
      type: DataTypes.INTEGER,
      allowNull: true,
      comment: "Jumlah SPM terkait",
    },
    file: {
      type: DataTypes.STRING(400),
      allowNull: true,
      comment: "Nama file lampiran",
    },
  },
  {
    tableName: "dispensasi_spm",
    schema: "laporan_2023",
    timestamps: true,
    underscored: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    freezeTableName: true,
    indexes: [
      {
        name: "idx_dispensasi_spm_id",
        fields: ["id"],
      },
      {
        name: "idx_dispensasi_spm_kdsatker",
        fields: ["kdsatker"],
      },
    ],
    comment: "Table for dispensasi SPM records",
  },
);

export default Dispensasi;
export type { DispensasiModel };
