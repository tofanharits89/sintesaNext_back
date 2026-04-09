import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelize from "../config/sequelize.js";

/**
 * IkuKontrak Model - maps to iku.iku_kontrak
 */
interface IkuKontrakModel extends Model<
  InferAttributes<IkuKontrakModel>,
  InferCreationAttributes<IkuKontrakModel>
> {
  id: number;
  kddept?: string | null;
  nmdept?: string | null;
  kdunit?: string | null;
  nmunit?: string | null;
  kdsatker?: string | null;
  nmsatker?: string | null;
  subdit?: string | null;
  seksi?: string | null;
  jenbel?: string | null;
  periode?: string | null;
  kontrak?: CreationOptional<number | null>;
  pagu?: CreationOptional<number | null>;
}

const IkuKontrak = sequelize.define<IkuKontrakModel>(
  "IkuKontrak",
  {
    id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      primaryKey: true,
      comment: "Primary identifier",
    },
    kddept: {
      type: DataTypes.CHAR(3),
      allowNull: true,
      comment: "Kode kementerian/lembaga",
    },
    nmdept: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Nama kementerian/lembaga",
    },
    kdunit: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Kode unit eselon I",
    },
    nmunit: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Nama unit eselon I",
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
      allowNull: true,
      comment: "Kode satuan kerja",
    },
    nmsatker: {
      type: DataTypes.STRING(255),
      allowNull: true,
      comment: "Nama satuan kerja",
    },
    subdit: {
      type: DataTypes.STRING(100),
      allowNull: true,
      comment: "Nama subdit pembina",
    },
    seksi: {
      type: DataTypes.STRING(100),
      allowNull: true,
      comment: "Nama seksi pembina",
    },
    jenbel: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Jenis belanja (kode 2 digit)",
    },
    periode: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Periode/triwulan (01–04)",
    },
    kontrak: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      comment: "Nilai kontrak",
    },
    pagu: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      comment: "Nilai pagu anggaran",
    },
  },
  {
    tableName: "iku_kontrak",
    schema: "iku",
    timestamps: false,
    underscored: true,
    comment: "Tabel IKI kontraktual – realisasi kontrak per satker dan periode",
  },
);

export default IkuKontrak;
export type { IkuKontrakModel };
