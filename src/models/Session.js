import { DataTypes } from "sequelize";
import sequelize from "../config/sequelize.js";

const Session = sequelize.define(
  "sessions",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
    },

    token_hash: {
      type: DataTypes.CHAR(64),
      allowNull: true,
    },
    refresh_token_hash: {
      type: DataTypes.CHAR(64),
      allowNull: true,
    },
    user_agent: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    ip_address: {
      type: DataTypes.STRING(45),
      allowNull: true,
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    last_activity: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
    is_active: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    },
  },
  {
    indexes: [
      {
        fields: ["user_id"],
      },
      {
        fields: ["expires_at"],
      },
      {
        fields: ["is_active"],
      },
      {
        fields: ["token_hash"],
      },
      {
        fields: ["refresh_token_hash"],
      },
    ],
  },
);

export default Session;
