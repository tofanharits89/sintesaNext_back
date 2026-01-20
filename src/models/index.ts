import User from "./User.js";
import Conversation from "./Conversation.js";
import Message from "./Message.js";
import ConversationParticipant from "./ConversationParticipant.js";
import Notification from "./Notification.js";
import NotificationRead from "./NotificationRead.js";
import UserLoginHistory from "./UserLoginHistory.js";
import PasswordHistory from "./PasswordHistory.js";
import Session from "./Session.js";
import MenuUsage from "./MenuUsage.js";
import Carisatker from "./Carisatker.js";
import SavedQuery from "./SavedQuery.js";
import TokenNadine from "./Token-nadine.js";
import SettingNadine from "./Setting-nadine.js";
import Dispensasi from "./Dispensasi.js";
import Prognosis from "./Prognosis.js";
import Harmonisasi from "./Harmonisasi.js";
import Pnbp from "./Pnbp.js";
import logger from "../config/logger.js";

// Define associations with proper cascade behavior and constraints

// Modern Messaging System Associations

// Conversation -> ConversationParticipant (One to Many)
Conversation.hasMany(ConversationParticipant, {
  foreignKey: "conversation_id",
  as: "participants",
  onDelete: "CASCADE",
});
ConversationParticipant.belongsTo(Conversation, {
  foreignKey: "conversation_id",
  as: "conversation",
  onDelete: "CASCADE",
});

// Conversation -> User (BelongsTo aliases for participant1 and participant2)
Conversation.belongsTo(User, {
  foreignKey: "participant1_id",
  as: "user1",
  onDelete: "CASCADE",
});
Conversation.belongsTo(User, {
  foreignKey: "participant2_id",
  as: "user2",
  onDelete: "CASCADE",
});

// User -> ConversationParticipant (One to Many)
User.hasMany(ConversationParticipant, {
  foreignKey: "user_id",
  as: "conversationParticipants",
});
ConversationParticipant.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
  onDelete: "CASCADE",
});

// Conversation -> Message (One to Many)
Conversation.hasMany(Message, {
  foreignKey: "conversation_id",
  as: "messages",
  onDelete: "CASCADE",
});
Message.belongsTo(Conversation, {
  foreignKey: "conversation_id",
  as: "conversation",
  onDelete: "CASCADE",
});

// User -> Message (One to Many - as sender)
User.hasMany(Message, {
  foreignKey: "sender_id",
  as: "sentMessages",
  onDelete: "CASCADE",
});
Message.belongsTo(User, {
  foreignKey: "sender_id",
  as: "sender",
  onDelete: "CASCADE",
});

// Many-to-Many: User <-> Conversation through ConversationParticipant
User.belongsToMany(Conversation, {
  through: ConversationParticipant,
  foreignKey: "user_id",
  otherKey: "conversation_id",
  as: "conversations",
});
Conversation.belongsToMany(User, {
  through: ConversationParticipant,
  foreignKey: "conversation_id",
  otherKey: "user_id",
  as: "users",
});

// User -> Notification (One to Many - as sender)
User.hasMany(Notification, {
  foreignKey: "sender_id",
  as: "sentNotifications",
});
Notification.belongsTo(User, {
  foreignKey: "sender_id",
  as: "sender",
});

// Notification -> NotificationRead (One to Many)
Notification.hasMany(NotificationRead, {
  foreignKey: "notification_id",
  as: "reads",
});
NotificationRead.belongsTo(Notification, {
  foreignKey: "notification_id",
  as: "notification",
});

// User -> NotificationRead (One to Many)
User.hasMany(NotificationRead, {
  foreignKey: "user_id",
  as: "notificationReads",
});
NotificationRead.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

// User -> UserLoginHistory (One to Many)
User.hasMany(UserLoginHistory, {
  foreignKey: "user_id",
  as: "loginHistory",
});
UserLoginHistory.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

// User -> MenuUsage (One to Many)
User.hasMany(MenuUsage, {
  foreignKey: "user_id",
  as: "menuUsage",
  onDelete: "CASCADE",
});
MenuUsage.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

// User -> SavedQuery (One to Many)
User.hasMany(SavedQuery, {
  foreignKey: "user_id",
  as: "savedQueries",
  onDelete: "CASCADE",
});
SavedQuery.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
  onDelete: "CASCADE",
});

// Additional database integrity and performance optimizations
// These associations ensure proper data consistency and query performance

// Export all models with enhanced associations
export {
  User,
  Conversation,
  Message,
  ConversationParticipant,
  Notification,
  NotificationRead,
  UserLoginHistory,
  PasswordHistory,
  Session,
  MenuUsage,
  Carisatker,
  SavedQuery,
  TokenNadine,
  SettingNadine,
  Dispensasi,
  Prognosis,
  Harmonisasi,
};

// Export a function to sync all models with proper foreign key constraints
export const syncModels = async (options: { force?: boolean } = {}): Promise<void> => {
  try {
    // Sync models in the correct order to handle foreign key dependencies
    await User.sync(options);
    await Session.sync(options);
    await Conversation.sync(options);
    await ConversationParticipant.sync(options);
    await Message.sync(options);
    await Notification.sync(options);
    await NotificationRead.sync(options);
    await UserLoginHistory.sync(options);
    await MenuUsage.sync(options);
    await Carisatker.sync(options);
    await SavedQuery.sync(options);
    await Dispensasi.sync(options);
    await Prognosis.sync(options);

    await TokenNadine.sync(options);
    await SettingNadine.sync(options);
    await Harmonisasi.sync(options);

    logger.info("All models synced successfully with proper associations");
  } catch (error) {
    console.error("Error syncing models:", error);
    throw error;
  }
};

// Export a function to validate model associations
export const validateAssociations = (): Record<string, string[]> => {
  const associations = {
    User: Object.keys(User.associations),
    Conversation: Object.keys(Conversation.associations),
    Message: Object.keys(Message.associations),
    ConversationParticipant: Object.keys(ConversationParticipant.associations),
    Notification: Object.keys(Notification.associations),
    NotificationRead: Object.keys(NotificationRead.associations),
    UserLoginHistory: Object.keys(UserLoginHistory.associations),
    MenuUsage: Object.keys(MenuUsage.associations),
    Dispensasi: Object.keys(Dispensasi.associations),

    TokenNadine: Object.keys(TokenNadine.associations),
    SettingNadine: Object.keys(SettingNadine.associations),
    Harmonisasi: Object.keys(Harmonisasi.associations),
  };

  if (process.env.NODE_ENV === "development") {
    logger.debug("Model associations:", associations);
  }
  return associations;
};
