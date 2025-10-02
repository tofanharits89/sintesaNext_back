import { DataTypes, Model } from "sequelize";
import sequelize from "../config/sequelize.js";

export class PasswordHistory extends Model {
  public id!: number;
  public user_id!: string; // UUID string to match users.id
  public password_hash!: string;
  public created_at!: Date;
}

PasswordHistory.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    user_id: {
      type: DataTypes.UUID, // Match users.id type
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    password_hash: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: "password_history",
    timestamps: false,
    indexes: [
      {
        fields: ["user_id", "created_at"],
      },
    ],
  }
);

export default PasswordHistory;
