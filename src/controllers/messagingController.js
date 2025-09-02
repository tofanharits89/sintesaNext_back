import { Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import sequelize from "../config/sequelize.js";
import {
  Conversation,
  Message,
  ConversationParticipant,
  User,
} from "../models/index.js";
import logger from "../config/logger.js";

/**
 * Get all conversations for the authenticated user
 */
export const getConversations = async (req, res) => {
  try {
    const userId = req.user.id;

    const conversations = await Conversation.findAll({
      include: [
        {
          model: ConversationParticipant,
          as: "participants",
          include: [
            {
              model: User,
              as: "user",
              attributes: ["id", "username", "name", "role"],
            },
          ],
        },
        {
          model: Message,
          as: "messages",
          limit: 1,
          order: [["created_at", "DESC"]],
          include: [
            {
              model: User,
              as: "sender",
              attributes: ["id", "username", "name"],
            },
          ],
        },
      ],
      where: {
        id: {
          [Op.in]: await ConversationParticipant.findAll({
            where: { user_id: userId },
            attributes: ["conversation_id"],
          }).then((participants) => participants.map((p) => p.conversation_id)),
        },
      },
      order: [["last_message_at", "DESC"]],
    });

    // Calculate unread counts for each conversation based on opened_status (with fallback to read_status)
    const conversationIds = conversations.map((c) => c.id);
    let unreadCounts;

    try {
      // Try using opened_status first
      unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
        ],
        where: {
          conversation_id: { [Op.in]: conversationIds },
          recipient_id: userId,
          is_deleted: false,
          [Op.or]: [
            { opened_status: null },
            {
              opened_status: {
                [Op.notLike]: `%"${userId}":%`,
              },
            },
          ],
        },
        group: ["conversation_id"],
        raw: true,
      });
    } catch (error) {
      console.warn(
        "opened_status column not found, falling back to read_status:",
        error.message
      );
      // Fallback to read_status if opened_status column doesn't exist
      unreadCounts = await Message.findAll({
        attributes: [
          "conversation_id",
          [sequelize.fn("COUNT", sequelize.col("id")), "unread_count"],
        ],
        where: {
          conversation_id: { [Op.in]: conversationIds },
          recipient_id: userId,
          is_deleted: false,
          [Op.or]: [
            { read_status: null },
            {
              read_status: {
                [Op.notLike]: `%"${userId}":%`,
              },
            },
          ],
        },
        group: ["conversation_id"],
        raw: true,
      });
    }

    // Create a map for quick lookup
    const unreadCountMap = {};
    unreadCounts.forEach((item) => {
      unreadCountMap[item.conversation_id] = parseInt(item.unread_count) || 0;
    });

    // Format conversations for frontend
    const formattedConversations = conversations.map((conversation) => {
      const otherParticipant = conversation.participants.find(
        (p) => p.user_id !== userId
      );
      const lastMessage = conversation.messages[0];

      return {
        id: conversation.id,
        otherParticipant: otherParticipant ? otherParticipant.user : null,
        lastMessage: lastMessage
          ? {
              id: lastMessage.id,
              content: lastMessage.content,
              timestamp: lastMessage.timestamp || lastMessage.created_at,
              sender: lastMessage.sender,
              isRead: lastMessage.read_status[userId] ? true : false,
              // For opened status: if user is sender, check if recipient opened it
              isOpened: (() => {
                const isSender = lastMessage.sender_id === userId;
                const otherUserId = isSender
                  ? lastMessage.recipient_id
                  : lastMessage.sender_id;
                const openedCheckUserId = isSender ? otherUserId : userId;
                return lastMessage.opened_status[openedCheckUserId]
                  ? true
                  : false;
              })(),
              openedAt: (() => {
                const isSender = lastMessage.sender_id === userId;
                const otherUserId = isSender
                  ? lastMessage.recipient_id
                  : lastMessage.sender_id;
                const openedCheckUserId = isSender ? otherUserId : userId;
                return lastMessage.opened_status[openedCheckUserId] || null;
              })(),
            }
          : null,
        updatedAt: conversation.updated_at,
        lastMessageAt: conversation.last_message_at,
        unread_count: unreadCountMap[conversation.id] || 0,
      };
    });

    res.json({
      success: true,
      data: { conversations: formattedConversations },
    });
  } catch (error) {
    logger.error("Error fetching conversations:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch conversations",
    });
  }
};

/**
 * Get messages for a specific conversation
 */
export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user.id;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const offset = (page - 1) * limit;

    // Verify user is participant in conversation
    const participant = await ConversationParticipant.findOne({
      where: {
        conversation_id: conversationId,
        user_id: userId,
      },
    });

    if (!participant) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    const messages = await Message.findAndCountAll({
      where: { conversation_id: conversationId },
      include: [
        {
          model: User,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
      ],
      order: [["created_at", "DESC"]],
      limit,
      offset,
    });

    const formattedMessages = messages.rows.map((message) => {
      // For opened status: if user is sender, check if recipient opened it
      // If user is recipient, check if they opened it
      const isSender = message.sender_id === userId;
      const otherUserId = isSender ? message.recipient_id : message.sender_id;

      // For sender: check if recipient opened the message (for double checkmarks)
      // For recipient: check if they opened it themselves
      const openedCheckUserId = isSender ? otherUserId : userId;

      return {
        id: message.id,
        content: message.content,
        timestamp: message.timestamp || message.created_at,
        sender: message.sender,
        senderType: message.sender_type,
        isRead: message.read_status[userId] ? true : false,
        readAt: message.read_status[userId] || null,
        isOpened: message.opened_status[openedCheckUserId] ? true : false,
        openedAt: message.opened_status[openedCheckUserId] || null,
        isDelivered: message.delivered_status[userId] ? true : false,
        deliveredAt: message.delivered_status[userId] || null,
      };
    });

    res.json({
      success: true,
      data: {
        messages: formattedMessages.reverse(), // Show oldest first
        pagination: {
          page,
          limit,
          total: messages.count,
          hasMore: offset + limit < messages.count,
        },
      },
    });
  } catch (error) {
    logger.error("Error fetching messages:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch messages",
    });
  }
};

/**
 * Send a new message
 */
export const sendMessage = async (req, res) => {
  try {
    const { recipientId, content, conversationId } = req.body;
    const senderId = req.user.id;

    if (!content || content.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: "Message content is required",
      });
    }

    if (!recipientId && !conversationId) {
      return res.status(400).json({
        success: false,
        error: "Either recipientId or conversationId is required",
      });
    }

    // Validate recipient existence when recipientId is provided
    let recipient = null;
    if (recipientId) {
      recipient = await User.findByPk(recipientId);
      if (!recipient) {
        return res.status(400).json({
          success: false,
          error: "Recipient not found",
        });
      }
      // Regular users can only message admin users
      if (req.user.role === "lainnya" && !["super_admin", "co_admin"].includes(recipient.role)) {
        return res.status(403).json({
          success: false,
          error: "You can only send messages to admin users",
        });
      }
    }

    let conversation;

    if (conversationId) {
      // Use existing conversation
      conversation = await Conversation.findByPk(conversationId);
      if (!conversation) {
        return res.status(404).json({
          success: false,
          error: "Conversation not found",
        });
      }
    } else {
      // Find or create conversation
      const existingParticipants = await ConversationParticipant.findAll({
        where: {
          user_id: { [Op.in]: [senderId, recipientId] },
        },
        group: ["conversation_id"],
        having: sequelize.literal("COUNT(DISTINCT user_id) = 2"),
      });

      if (existingParticipants.length > 0) {
        conversation = await Conversation.findByPk(
          existingParticipants[0].conversation_id
        );
      } else {
        // Create new conversation (support legacy schema with participant1_id/participant2_id)
        const newId = uuidv4();
        try {
          // Try legacy schema first via raw SQL (model doesn't include legacy cols)
          await sequelize.query(
            `INSERT INTO conversations (id, participant1_id, participant2_id, created_at, updated_at)
             VALUES (:id, :p1, :p2, NOW(), NOW())`
            , { replacements: { id: newId, p1: senderId, p2: recipientId } }
          );
          conversation = await Conversation.findByPk(newId);
        } catch (e) {
          // Fallback to modern schema
          conversation = await Conversation.create({ id: newId });
        }

        // Add participants (modern schema). Wrap in try/catch in case table doesn't exist in legacy DB.
        try {
          const senderIsAdmin = ["super_admin", "co_admin"].includes(req.user.role);
          const recipientRole = recipient?.role || "user";
          await ConversationParticipant.bulkCreate([
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: senderId,
              user_type: senderIsAdmin ? "admin" : "user",
            },
            {
              id: uuidv4(),
              conversation_id: conversation.id,
              user_id: recipientId,
              user_type: ["super_admin", "co_admin"].includes(recipientRole)
                ? "admin"
                : "user",
            },
          ]);
        } catch {}
      }
    }

    // Determine recipient_id
    let actualRecipientId = recipientId;
    if (!actualRecipientId && conversationId) {
      // For existing conversations, find the other participant
      const participants = await ConversationParticipant.findAll({
        where: { conversation_id: conversationId },
        attributes: ["user_id"],
      });
      actualRecipientId = participants.find(
        (p) => p.user_id !== senderId
      )?.user_id;
    }

    if (!actualRecipientId) {
      return res.status(400).json({
        success: false,
        error: "Could not determine recipient",
      });
    }

    // Create the message
    const message = await Message.create({
      id: uuidv4(),
      conversation_id: conversation.id,
      sender_id: senderId,
      recipient_id: actualRecipientId,
      sender_type: ["super_admin", "co_admin"].includes(req.user.role)
        ? "admin"
        : "user",
      content: content.trim(),
      // Store as object; model setter will stringify
      read_status: { [senderId]: new Date().toISOString() },
    });

    // Update conversation timestamp
    await conversation.update({
      last_message_at: message.created_at,
    });

    // Load message with sender info
    const fullMessage = await Message.findByPk(message.id, {
      include: [
        {
          model: User,
          as: "sender",
          attributes: ["id", "username", "name", "role"],
        },
      ],
    });

    res.status(201).json({
      success: true,
      data: {
        message: {
          id: fullMessage.id,
          content: fullMessage.content,
          timestamp: fullMessage.created_at,
          sender: fullMessage.sender,
          senderType: fullMessage.sender_type,
          conversationId: conversation.id,
        },
        conversationId: conversation.id,
      },
    });
  } catch (error) {
    logger.error("Error sending message:", error);
    res.status(500).json({
      success: false,
      error: process.env.NODE_ENV === "production" ? "Failed to send message" : `Failed to send message: ${error.message}`,
    });
  }
};

/**
 * Mark messages as opened
 */
export const markAsOpened = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { messageIds } = req.body;
    const userId = req.user.id;

    console.log(`[markAsOpened] 🚨 DEBUG: markAsOpened endpoint called!`, {
      conversationId,
      messageIds,
      userId,
    });

    if (!messageIds || !Array.isArray(messageIds)) {
      return res.status(400).json({
        success: false,
        error: "messageIds array is required",
      });
    }

    // Verify user is participant
    const participant = await ConversationParticipant.findOne({
      where: {
        conversation_id: conversationId,
        user_id: userId,
      },
    });

    if (!participant) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    // Update opened status for messages
    const messages = await Message.findAll({
      where: {
        id: { [Op.in]: messageIds },
        conversation_id: conversationId,
      },
    });

    for (const message of messages) {
      console.log(
        `[messagingController] Processing message ${message.id} for opened status update`
      );

      // Ensure opened_status is properly parsed as an object
      let openedStatus;
      try {
        const rawOpenedStatus = message.getDataValue("opened_status");
        console.log(
          `[messagingController] Raw opened_status:`,
          rawOpenedStatus,
          typeof rawOpenedStatus
        );

        if (typeof rawOpenedStatus === "string") {
          openedStatus = JSON.parse(rawOpenedStatus);
        } else if (
          typeof rawOpenedStatus === "object" &&
          rawOpenedStatus !== null
        ) {
          openedStatus = rawOpenedStatus;
        } else {
          openedStatus = {};
        }

        console.log(
          `[messagingController] Parsed opened_status:`,
          openedStatus
        );
      } catch (e) {
        console.warn("Failed to parse opened_status, using empty object:", e);
        openedStatus = {};
      }

      openedStatus[userId] = new Date().toISOString();
      console.log(`[messagingController] Updated opened_status:`, openedStatus);

      await message.update({ opened_status: openedStatus });
      console.log(
        `[messagingController] Successfully updated message ${message.id}`
      );
    }

    res.json({
      success: true,
      data: { updatedCount: messages.length },
    });
  } catch (error) {
    logger.error("Error marking messages as opened:", error);
    res.status(500).json({
      success: false,
      error: "Failed to mark messages as opened",
    });
  }
};

/**
 * Mark messages as read
 */
export const markAsRead = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { messageIds } = req.body;
    const userId = req.user.id;

    if (!messageIds || !Array.isArray(messageIds)) {
      return res.status(400).json({
        success: false,
        error: "messageIds array is required",
      });
    }

    // Verify user is participant
    const participant = await ConversationParticipant.findOne({
      where: {
        conversation_id: conversationId,
        user_id: userId,
      },
    });

    if (!participant) {
      return res.status(403).json({
        success: false,
        error: "Access denied to this conversation",
      });
    }

    // Update read status for messages
    const messages = await Message.findAll({
      where: {
        id: { [Op.in]: messageIds },
        conversation_id: conversationId,
      },
    });

    for (const message of messages) {
      console.log(
        `[messagingController] Processing message ${message.id} for read status update`
      );

      // Ensure read_status is properly parsed as an object
      let readStatus;
      try {
        const rawReadStatus = message.getDataValue("read_status");
        console.log(
          `[messagingController] Raw read_status:`,
          rawReadStatus,
          typeof rawReadStatus
        );

        if (typeof rawReadStatus === "string") {
          readStatus = JSON.parse(rawReadStatus);
        } else if (
          typeof rawReadStatus === "object" &&
          rawReadStatus !== null
        ) {
          readStatus = rawReadStatus;
        } else {
          readStatus = {};
        }

        console.log(`[messagingController] Parsed read_status:`, readStatus);
      } catch (e) {
        console.warn("Failed to parse read_status, using empty object:", e);
        readStatus = {};
      }

      readStatus[userId] = new Date().toISOString();
      console.log(`[messagingController] Updated read_status:`, readStatus);

      await message.update({ read_status: readStatus });
      console.log(
        `[messagingController] Successfully updated message ${message.id}`
      );
    }

    res.json({
      success: true,
      data: { updatedCount: messages.length },
    });
  } catch (error) {
    logger.error("Error marking messages as read:", error);
    res.status(500).json({
      success: false,
      error: "Failed to mark messages as read",
    });
  }
};
