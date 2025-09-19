import { DataTypes, Model, InferAttributes, InferCreationAttributes, CreationOptional } from "sequelize";
import sequelize from "../config/sequelize.js";

// Define the Conversation model interface
interface ConversationModel extends Model<InferAttributes<ConversationModel>, InferCreationAttributes<ConversationModel>> {
  // Primary key
  id: CreationOptional<string>;
  
  // Legacy schema support: participant columns
  participant1_id: string;
  participant2_id: string;
  
  // Denormalized pointer to the latest message for fast listing
  last_message_id?: string | null;
  last_message_at?: Date | null;
}

const Conversation = sequelize.define<ConversationModel>(
  "conversations",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    // Legacy schema support: participant columns
    participant1_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    participant2_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    // Denormalized pointer to the latest message for fast listing
    last_message_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    last_message_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    timestamps: true,
    underscored: true,
    indexes: [
      {
        fields: ["last_message_at"],
        name: "idx_conversations_last_message_at",
      },
      {
        fields: ["created_at"],
        name: "idx_conversations_created_at",
      },
    ],
  },
);

export default Conversation;
export type { ConversationModel };