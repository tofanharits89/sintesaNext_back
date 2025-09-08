import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const Carisatker = sequelize.define(
  "carisatker",
  {
    kdsatker: {
      type: DataTypes.STRING(10),
      primaryKey: true,
      allowNull: false,
    },
    nmsatker: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    kddept: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmdept: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    kdunit: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmunit: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    kddekon: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmdekon: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    kdkanwil: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmkanwil: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    kdkppn: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    nmkppn: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    thang: {
      type: DataTypes.STRING(4),
      allowNull: true,
    },
    kpa: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    bendahara: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    ppspm: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    npwp: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    statusblu: {
      type: DataTypes.STRING(1),
      allowNull: true,
      defaultValue: "0",
    },
    kdjendok: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
  },
  {
    timestamps: false,
    underscored: true,
    indexes: [
      {
        fields: ["kdsatker"],
        name: "idx_carisatker_kdsatker",
      },
      {
        fields: ["nmsatker"],
        name: "idx_carisatker_nmsatker",
      },
    ],
  },
);

export default Carisatker;
