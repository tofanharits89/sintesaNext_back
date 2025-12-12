import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import { sequelizeNadine } from "../config/sequelize.js";

interface SettingNadineModel
  extends Model<InferAttributes<SettingNadineModel>, InferCreationAttributes<SettingNadineModel>> {
  id: CreationOptional<number>;
  key: string;
  value?: string | null;
  group?: string | null;
  description?: string | null;
  status?: CreationOptional<string>;
  createdAt: CreationOptional<Date>;
  updatedAt: CreationOptional<Date>;
}

const SettingNadine = sequelizeNadine.define<SettingNadineModel>(
  "setting",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    key: {
      type: DataTypes.STRING(120),
      allowNull: false,
      unique: true,
    },
    value: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    group: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    description: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: "active",
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: "setting",
    indexes: [
      {
        fields: ["key"],
        unique: true,
      },
      { fields: ["group"] },
    ],
  },
);

export default SettingNadine;
export type { SettingNadineModel };
