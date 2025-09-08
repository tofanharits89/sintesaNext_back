import logger from "./logger.js";

// In-memory database (in production, replace with actual database)
class Database {
  constructor() {
    this.users = new Map();
    this.messages = new Map();
    this.notifications = new Map();
    this.sessions = new Map();
    this.refreshTokens = new Map();
    this.initializeData();
  }

  initializeData() {
    // Initialize with test users (passwords will be hashed)
    const testUsers = [
      {
        id: this.generateId(),
        name: "Super Administrator",
        username: "superadmin",
        email: "superadmin@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere", // Will be replaced with actual hash
        role: "super_admin",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: this.generateId(),
        name: "Budi Santoso",
        username: "coadmin",
        email: "coadmin@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere",
        role: "co_admin",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: this.generateId(),
        name: "Siti Nurhaliza",
        username: "kantorpusat",
        email: "kantorpusat@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere",
        role: "kantor_pusat",
        limitKodeBA: "015",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: this.generateId(),
        name: "Ahmad Fauzi",
        username: "kanwil",
        email: "kanwil@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere",
        role: "kanwil_djpb",
        kdkanwil: "31",
        nmkanwil: "Kanwil DJPb Provinsi DKI Jakarta",
        limitKodeBA: "015,042",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: this.generateId(),
        name: "Dewi Lestari",
        username: "kppn",
        email: "kppn@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere",
        role: "kppn",
        kdkanwil: "31",
        nmkanwil: "Kanwil DJPb Provinsi DKI Jakarta",
        kdkppn: "001",
        nmkppn: "KPPN Jakarta I",
        limitKodeBA: "015",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: this.generateId(),
        name: "Andi Wijaya",
        username: "user",
        email: "user@kemenkeu.go.id",
        password: "$2a$10$YourHashedPasswordHere",
        role: "lainnya",
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    // Store users
    testUsers.forEach((user) => {
      this.users.set(user.id, user);
    });

    logger.info(`Database initialized with ${this.users.size} test users`);
  }

  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  // User methods
  getAllUsers() {
    return Array.from(this.users.values());
  }

  getUserById(id) {
    return this.users.get(id);
  }

  getUserByUsername(username) {
    return Array.from(this.users.values()).find((u) => u.username === username);
  }

  getUserByEmail(email) {
    return Array.from(this.users.values()).find((u) => u.email === email);
  }

  createUser(userData) {
    const id = this.generateId();
    const user = {
      id,
      ...userData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    return user;
  }

  updateUser(id, updates) {
    const user = this.users.get(id);
    if (!user) return null;

    const updatedUser = {
      ...user,
      ...updates,
      id: user.id, // Prevent ID change
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, updatedUser);
    return updatedUser;
  }

  deleteUser(id) {
    return this.users.delete(id);
  }

  // Session methods
  createSession(sessionData) {
    const id = this.generateId();
    const session = {
      id,
      ...sessionData,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(id, session);
    return session;
  }

  getSession(id) {
    return this.sessions.get(id);
  }

  deleteSession(id) {
    return this.sessions.delete(id);
  }

  deleteUserSessions(userId) {
    const sessions = Array.from(this.sessions.entries());
    sessions.forEach(([id, session]) => {
      if (session.userId === userId) {
        this.sessions.delete(id);
      }
    });
  }

  // Refresh token methods
  saveRefreshToken(token, userId) {
    this.refreshTokens.set(token, {
      userId,
      createdAt: new Date().toISOString(),
    });
  }

  getRefreshToken(token) {
    return this.refreshTokens.get(token);
  }

  deleteRefreshToken(token) {
    return this.refreshTokens.delete(token);
  }

  deleteUserRefreshTokens(userId) {
    const tokens = Array.from(this.refreshTokens.entries());
    tokens.forEach(([token, data]) => {
      if (data.userId === userId) {
        this.refreshTokens.delete(token);
      }
    });
  }

  // Message methods
  getMessagesForUser(userId) {
    return Array.from(this.messages.values()).filter((m) => m.userId === userId);
  }

  createMessage(messageData) {
    const id = this.generateId();
    const message = {
      id,
      ...messageData,
      createdAt: new Date().toISOString(),
      unread: true,
    };
    this.messages.set(id, message);
    return message;
  }

  markMessageAsRead(messageId) {
    const message = this.messages.get(messageId);
    if (message) {
      message.unread = false;
      this.messages.set(messageId, message);
      return true;
    }
    return false;
  }

  deleteMessage(messageId) {
    return this.messages.delete(messageId);
  }

  // Notification methods
  getAllNotifications() {
    return Array.from(this.notifications.values());
  }

  getNotificationsForUser(username) {
    return Array.from(this.notifications.values()).filter((n) => {
      if (n.recipients === "all") return true;
      return n.recipients.includes(username);
    });
  }

  createNotification(notificationData) {
    const id = this.generateId();
    const notification = {
      id,
      ...notificationData,
      createdAt: new Date().toISOString(),
      readBy: [],
    };
    this.notifications.set(id, notification);
    return notification;
  }

  markNotificationAsRead(notificationId, username) {
    const notification = this.notifications.get(notificationId);
    if (notification && !notification.readBy.includes(username)) {
      notification.readBy.push(username);
      this.notifications.set(notificationId, notification);
      return true;
    }
    return false;
  }

  deleteNotification(notificationId) {
    return this.notifications.delete(notificationId);
  }
}

// Create singleton instance
const db = new Database();

export default db;
