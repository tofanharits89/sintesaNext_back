import logger from "./logger.js";

// Type definitions for database entities
export interface UserData {
  id: string;
  name: string;
  username: string;
  email: string;
  password: string;
  role: 'super_admin' | 'co_admin' | 'kantor_pusat' | 'kanwil_djpb' | 'kppn' | 'lainnya';
  status: 'active' | 'inactive';
  limitKodeBA?: string;
  kdkanwil?: string;
  nmkanwil?: string;
  kdkppn?: string;
  nmkppn?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionData {
  id: string;
  userId: string;
  token?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
  expiresAt?: string;
}

export interface RefreshTokenData {
  userId: string;
  createdAt: string;
}

export interface MessageData {
  id: string;
  userId: string;
  content: string;
  type?: string;
  sender?: string;
  recipient?: string;
  conversationId?: string;
  createdAt: string;
  unread: boolean;
}

export interface NotificationData {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'error' | 'success';
  recipients: string | string[];
  createdAt: string;
  readBy: string[];
  priority?: 'low' | 'medium' | 'high';
}

export interface CreateUserInput {
  name: string;
  username: string;
  email: string;
  password: string;
  role: UserData['role'];
  status?: UserData['status'];
  limitKodeBA?: string;
  kdkanwil?: string;
  nmkanwil?: string;
  kdkppn?: string;
  nmkppn?: string;
}

export interface UpdateUserInput {
  name?: string;
  username?: string;
  email?: string;
  password?: string;
  role?: UserData['role'];
  status?: UserData['status'];
  limitKodeBA?: string;
  kdkanwil?: string;
  nmkanwil?: string;
  kdkppn?: string;
  nmkppn?: string;
}

export interface CreateSessionInput {
  userId: string;
  token?: string;
  ipAddress?: string;
  userAgent?: string;
  expiresAt?: string;
}

export interface CreateMessageInput {
  userId: string;
  content: string;
  type?: string;
  sender?: string;
  recipient?: string;
  conversationId?: string;
}

export interface CreateNotificationInput {
  title: string;
  message: string;
  type: NotificationData['type'];
  recipients: string | string[];
  priority?: NotificationData['priority'];
}

// In-memory database (in production, replace with actual database)
class Database {
  private users: Map<string, UserData>;
  private messages: Map<string, MessageData>;
  private notifications: Map<string, NotificationData>;
  private sessions: Map<string, SessionData>;
  private refreshTokens: Map<string, RefreshTokenData>;

  constructor() {
    this.users = new Map();
    this.messages = new Map();
    this.notifications = new Map();
    this.sessions = new Map();
    this.refreshTokens = new Map();
    this.initializeData();
  }

  private initializeData(): void {
    // Initialize with test users (passwords will be hashed)
    const testUsers: UserData[] = [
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

  private generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  // User methods
  getAllUsers(): UserData[] {
    return Array.from(this.users.values());
  }

  getUserById(id: string): UserData | undefined {
    return this.users.get(id);
  }

  getUserByUsername(username: string): UserData | undefined {
    return Array.from(this.users.values()).find((u) => u.username === username);
  }

  getUserByEmail(email: string): UserData | undefined {
    return Array.from(this.users.values()).find((u) => u.email === email);
  }

  createUser(userData: CreateUserInput): UserData {
    const id = this.generateId();
    const user: UserData = {
      id,
      ...userData,
      status: userData.status || 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    return user;
  }

  updateUser(id: string, updates: UpdateUserInput): UserData | null {
    const user = this.users.get(id);
    if (!user) return null;

    const updatedUser: UserData = {
      ...user,
      ...updates,
      id: user.id, // Prevent ID change
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, updatedUser);
    return updatedUser;
  }

  deleteUser(id: string): boolean {
    return this.users.delete(id);
  }

  // Session methods
  createSession(sessionData: CreateSessionInput): SessionData {
    const id = this.generateId();
    const session: SessionData = {
      id,
      ...sessionData,
      createdAt: new Date().toISOString(),
    };
    this.sessions.set(id, session);
    return session;
  }

  getSession(id: string): SessionData | undefined {
    return this.sessions.get(id);
  }

  deleteSession(id: string): boolean {
    return this.sessions.delete(id);
  }

  deleteUserSessions(userId: string): void {
    const sessions = Array.from(this.sessions.entries());
    sessions.forEach(([id, session]) => {
      if (session.userId === userId) {
        this.sessions.delete(id);
      }
    });
  }

  // Refresh token methods
  saveRefreshToken(token: string, userId: string): void {
    this.refreshTokens.set(token, {
      userId,
      createdAt: new Date().toISOString(),
    });
  }

  getRefreshToken(token: string): RefreshTokenData | undefined {
    return this.refreshTokens.get(token);
  }

  deleteRefreshToken(token: string): boolean {
    return this.refreshTokens.delete(token);
  }

  deleteUserRefreshTokens(userId: string): void {
    const tokens = Array.from(this.refreshTokens.entries());
    tokens.forEach(([token, data]) => {
      if (data.userId === userId) {
        this.refreshTokens.delete(token);
      }
    });
  }

  // Message methods
  getMessagesForUser(userId: string): MessageData[] {
    return Array.from(this.messages.values()).filter((m) => m.userId === userId);
  }

  createMessage(messageData: CreateMessageInput): MessageData {
    const id = this.generateId();
    const message: MessageData = {
      id,
      ...messageData,
      createdAt: new Date().toISOString(),
      unread: true,
    };
    this.messages.set(id, message);
    return message;
  }

  markMessageAsRead(messageId: string): boolean {
    const message = this.messages.get(messageId);
    if (message) {
      message.unread = false;
      this.messages.set(messageId, message);
      return true;
    }
    return false;
  }

  deleteMessage(messageId: string): boolean {
    return this.messages.delete(messageId);
  }

  // Notification methods
  getAllNotifications(): NotificationData[] {
    return Array.from(this.notifications.values());
  }

  getNotificationsForUser(username: string): NotificationData[] {
    return Array.from(this.notifications.values()).filter((n) => {
      if (n.recipients === "all") return true;
      if (Array.isArray(n.recipients)) {
        return n.recipients.includes(username);
      }
      return n.recipients === username;
    });
  }

  createNotification(notificationData: CreateNotificationInput): NotificationData {
    const id = this.generateId();
    const notification: NotificationData = {
      id,
      ...notificationData,
      createdAt: new Date().toISOString(),
      readBy: [],
    };
    this.notifications.set(id, notification);
    return notification;
  }

  markNotificationAsRead(notificationId: string, username: string): boolean {
    const notification = this.notifications.get(notificationId);
    if (notification && !notification.readBy.includes(username)) {
      notification.readBy.push(username);
      this.notifications.set(notificationId, notification);
      return true;
    }
    return false;
  }

  deleteNotification(notificationId: string): boolean {
    return this.notifications.delete(notificationId);
  }
}

// Create singleton instance
const db = new Database();

export default db;
export { Database };