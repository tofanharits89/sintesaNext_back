import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the Session model interface
interface SessionModel extends Model<InferAttributes<SessionModel>, InferCreationAttributes<SessionModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  user_id: string;
  expires_at: Date;
  
  // Optional fields with defaults
  is_active: CreationOptional<boolean>;
  last_activity: CreationOptional<Date>;
  
  // Optional fields
  token_hash?: string | null;
  refresh_token_hash?: string | null;
  user_agent?: string | null;
  ip_address?: string | null;
}

const Session = sequelize.define<SessionModel>(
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
export type { SessionModel };