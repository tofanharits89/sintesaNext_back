import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the ConversationParticipant model interface
interface ConversationParticipantModel extends Model<InferAttributes<ConversationParticipantModel>, InferCreationAttributes<ConversationParticipantModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Required fields
  conversation_id: string;
  user_id: string;
  
  // Optional fields with defaults
  user_type: CreationOptional<"user" | "admin">;
  joined_at: CreationOptional<Date>;
}

const ConversationParticipant = sequelize.define<ConversationParticipantModel>(
  "conversation_participants",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    conversation_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "conversations",
        key: "id",
      },
      onDelete: "CASCADE",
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
    user_type: {
      type: DataTypes.ENUM("user", "admin"),
      defaultValue: "user",
    },
    joined_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    timestamps: false, // Using custom joined_at field
    underscored: true,
    indexes: [
      {
        fields: ["conversation_id"],
        name: "idx_participants_conversation_id",
      },
      {
        fields: ["user_id"],
        name: "idx_participants_user_id",
      },
      {
        fields: ["user_type"],
        name: "idx_participants_user_type",
      },
      {
        unique: true,
        fields: ["conversation_id", "user_id"],
        name: "unique_conversation_participant",
      },
    ],
  },
);

export default ConversationParticipant;
export type { ConversationParticipantModel };