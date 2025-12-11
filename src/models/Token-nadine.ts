import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
} from "sequelize";
import { sequelizeNadine } from "../config/sequelize.js";

interface TokenNadineModel
  extends Model<InferAttributes<TokenNadineModel>, InferCreationAttributes<TokenNadineModel>> {
  id: CreationOptional<number>;
  token: string;
  expiry: Date;
  created_at: CreationOptional<Date>;
}

const TokenNadine = sequelizeNadine.define<TokenNadineModel>(
  "tokens",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    token: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    expiry: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: DataTypes.NOW,
      field: "created_at",
    },
  },
  {
    tableName: "tokens",
    timestamps: false,
    underscored: true,
  },
);

export default TokenNadine;
export type { TokenNadineModel };
