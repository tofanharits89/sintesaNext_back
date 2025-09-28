import { Socket } from "socket.io";

export type UserInfo = {
  id: string;
  username: string;
  name: string;
  role: string;
  kanwil?: any;
  kppn?: any;
  status?: string;
  lastLoginAt?: string;
};

export type AuthenticatedSocket = Socket & {
  user?: UserInfo;
  token?: string;
  handshake: any;
};

export type AuthResult = {
  success: boolean;
  user?: UserInfo;
  token?: string;
  error?: string;
  message?: string;
};

export type SocketConfig = {
  HANDSHAKE_TIMEOUT: number;
  CLEANUP_INTERVAL: number;
  MAX_CONNECTIONS_PER_USER: number;
  RATE_LIMIT_WINDOW: number;
  RATE_LIMIT_MAX_REQUESTS: number;
};

export type ValidationResult = { 
  isValid: boolean; 
  error?: string; 
};

export type ErrorResponse = { 
  success: false; 
  error: { 
    code: string; 
    message: string; 
    details?: any; 
    timestamp: string; 
  }; 
};

export type SuccessResponse = { 
  success: true; 
  data: any; 
  message: string | null; 
  timestamp: string; 
};

export type DataUpdateFilter = { 
  kanwil?: string; 
  kppn?: string; 
  role?: string; 
};

export type NotificationData = any;