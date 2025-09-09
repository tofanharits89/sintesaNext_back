import type { Server as IOServer } from "socket.io";

declare global {
  namespace Express {
    interface Request {
      // Populated by auth middleware; refine later
      user?: any;
    }

    interface Application {
      // Allow app.get("io") to return the Socket.IO server instance
      get(name: "io"): IOServer;
    }
  }
}

export {};

