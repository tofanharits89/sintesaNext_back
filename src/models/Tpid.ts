import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import sequelizeMonev from "../config/sequelizeMonev.js";

// Define the Tpid model interface
interface TpidModel extends Model<InferAttributes<TpidModel>, InferCreationAttributes<TpidModel>> {
  // Primary key
  id: CreationOptional<number>;

  // Fields
  thang: string | null;
  triwulan: string | null;
  kdkanwil: string | null;
  proker: string | null;

  // K/L Columns
  ket1_kl: string | null;
  rekom1_kl: string | null;
  ket2_kl: string | null;
  rekom2_kl: string | null;
  ket3_kl: string | null;
  rekom3_kl: string | null;
  ket4_kl: string | null;
  rekom4_kl: string | null;
  ket5_kl: string | null;
  rekom5_kl: string | null;
  ket6_kl: string | null;
  rekom6_kl: string | null;

  // TKD Columns
  ket7_tkd: string | null;
  rekom7_tkd: string | null;
  ket8_tkd: string | null;
  rekom8_tkd: string | null;
  ket9_tkd: string | null;
  rekom9_tkd: string | null;
  ket10_tkd: string | null;
  rekom10_tkd: string | null;
  ket11_tkd: string | null;
  rekom11_tkd: string | null;
  ket12_tkd: string | null;
  rekom12_tkd: string | null;

  // Timestamps
  createdat: CreationOptional<Date>;
  updatedat: CreationOptional<Date>;
}

const Tpid = sequelizeMonev.define<TpidModel>(
  "permasalahan_inflasi",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    thang: {
      type: DataTypes.CHAR(12),
      allowNull: true,
    },
    triwulan: {
      type: DataTypes.CHAR(9),
      allowNull: true,
    },
    kdkanwil: {
      type: DataTypes.CHAR(18),
      allowNull: true,
    },
    proker: {
      type: DataTypes.STRING(900),
      allowNull: true,
    },
    // K/L Fields
    ket1_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom1_kl: { type: DataTypes.TEXT, allowNull: true },
    ket2_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom2_kl: { type: DataTypes.TEXT, allowNull: true },
    ket3_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom3_kl: { type: DataTypes.TEXT, allowNull: true },
    ket4_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom4_kl: { type: DataTypes.TEXT, allowNull: true },
    ket5_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom5_kl: { type: DataTypes.TEXT, allowNull: true },
    ket6_kl: { type: DataTypes.TEXT, allowNull: true },
    rekom6_kl: { type: DataTypes.TEXT, allowNull: true },
    // TKD Fields
    ket7_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom7_tkd: { type: DataTypes.TEXT, allowNull: true },
    ket8_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom8_tkd: { type: DataTypes.TEXT, allowNull: true },
    ket9_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom9_tkd: { type: DataTypes.TEXT, allowNull: true },
    ket10_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom10_tkd: { type: DataTypes.TEXT, allowNull: true },
    ket11_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom11_tkd: { type: DataTypes.TEXT, allowNull: true },
    ket12_tkd: { type: DataTypes.TEXT, allowNull: true },
    rekom12_tkd: { type: DataTypes.TEXT, allowNull: true },

    createdat: {
      type: DataTypes.DATE(6),
      allowNull: true,
      defaultValue: DataTypes.NOW,
    },
    updatedat: {
      type: DataTypes.DATE(6),
      allowNull: true,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    schema: "laporan_2023",
    timestamps: false, // Using custom timestamp fields
  },
);

export default Tpid;
export type { TpidModel };
