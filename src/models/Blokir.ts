import { DataTypes, Model, InferAttributes, InferCreationAttributes } from "sequelize";
import sequelize from "../config/sequelizeMonev.js";

/**
 * BlokirPerjadinSatker Model - maps to laporan_2023.blokir_perjadin_satker
 * This table stores blocking data for individual satkers (organizational units)
 * related to perjadin (official travel) transactions.
 */
interface BlokirPerjadinSatkerModel extends Model<
  InferAttributes<BlokirPerjadinSatkerModel>,
  InferCreationAttributes<BlokirPerjadinSatkerModel>
> {
  kddept: string | null;
  kdunit: string | null;
  kdsatker: string | null;
  blokir_7: number | null;
  blokir_a: number | null;
  total: number | null;
}

const BlokirPerjadinSatker = sequelize.define<BlokirPerjadinSatkerModel>(
  "blokir_perjadin_satker",
  {
    kddept: {
      type: DataTypes.CHAR(3),
      allowNull: true,
      comment: "Kode Kementerian/Lembaga",
      primaryKey: false,
    },
    kdunit: {
      type: DataTypes.CHAR(2),
      allowNull: true,
      comment: "Kode Unit Eselon I",
      primaryKey: false,
    },
    kdsatker: {
      type: DataTypes.CHAR(6),
      allowNull: true,
      comment: "Kode Satuan Kerja",
      primaryKey: false,
    },
    blokir_7: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      defaultValue: 0,
      comment: "Nilai Blokir Jenis 7",
    },
    blokir_a: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      defaultValue: 0,
      comment: "Nilai Blokir Jenis A",
    },
    total: {
      type: DataTypes.DECIMAL(20, 0),
      allowNull: true,
      defaultValue: 0,
      comment: "Total Nilai Blokir (blokir_7 + blokir_a)",
    },
  },
  {
    tableName: "blokir_perjadin_satker",
    schema: "laporan_2023",
    timestamps: false,
    indexes: [
      {
        fields: ["kddept", "kdunit", "kdsatker"],
        name: "kddept",
      },
    ],
  },
);

export default BlokirPerjadinSatker;
