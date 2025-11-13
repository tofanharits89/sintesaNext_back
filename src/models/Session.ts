import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

export class Session extends Model<InferAttributes<Session>, InferCreationAttributes<Session>> {
  // Primary key
  declare id: CreationOptional<string>;

  // Session identifier
  declare sid: string;

  // User association
  declare userId: string;

  // Session metadata
  declare role: string;
  declare rememberMe: boolean | null;

  // CSRF token version for race condition prevention
  declare csrfTokenVersion: number;

  // Timestamps
  declare createdAt: CreationOptional<Date>;
  declare lastActivity: Date;

  // Expiry (timestamp - for backward compatibility with existing schema)
  declare expiresAt: Date;

  // Absolute expiry (epoch milliseconds)
  declare absoluteExpiresAt: number;

  // Device and socket tracking
  declare deviceFingerprint: string | null;
  declare socketConnected: boolean | null;
  declare socketId: string | null;

  // CSRF token hash for DB fallback
  declare csrfTokenHash: string | null;

  // Timestamps
  declare updatedAt: CreationOptional<Date>;
}

Session.init(
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    sid: {
      type: DataTypes.STRING(64),
      allowNull: false,
      unique: true,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: 'users', key: 'id' },
      onDelete: 'CASCADE',
    },
    role: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    rememberMe: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false,
    },
    csrfTokenVersion: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      field: 'csrfTokenVersion',  // Explicitly set column name to match database
      comment: 'CSRF token version to prevent race conditions',
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    lastActivity: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      comment: 'Session expiry timestamp (backward compatibility)',
    },
    absoluteExpiresAt: {
      type: DataTypes.BIGINT,
      allowNull: false,
      comment: 'Epoch milliseconds when session expires',
    },
    deviceFingerprint: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    socketConnected: {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: false,
    },
    socketId: {
      type: DataTypes.STRING(128),
      allowNull: true,
    },
    csrfTokenHash: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: 'csrf_token_hash',
      comment: 'CSRF token hash for DB fallback when Redis unavailable',
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: 'sessions',
    modelName: 'Session',
    indexes: [
      {
        unique: true,
        fields: ['sid'],
      },
      {
        fields: ['userId'],
      },
      {
        fields: ['deviceFingerprint'],
      },
      {
        fields: ['userId', 'deviceFingerprint'],
      },
      {
        fields: ['absoluteExpiresAt'],
      },
      {
        fields: ['lastActivity'],
      },
      {
        fields: ['csrfTokenVersion'],
        using: 'btree',
      },
      {
        fields: ['csrf_token_hash'],
        name: 'idx_sessions_csrf_token_hash',
        using: 'btree',
      },
    ],
  }
);

export default Session;
