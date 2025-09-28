import { Request, Response } from "express";
import { BaseController } from "../../../core/base-classes/BaseController.js";
import { ConversationService } from "../services/ConversationService.js";
import { ServiceFactory } from "../../../core/factories/ServiceFactory.js";
import { GetConversationsQuery } from "../types/index.js";

export class ConversationController extends BaseController {
  private service: ConversationService;

  constructor() {
    super();
    this.service = ServiceFactory.getConversationService();
  }

  getConversations = async (req: Request, res: Response): Promise<Response> => {
    try {
      const userId = (req as any).user.id;
      const query: GetConversationsQuery = {
        limit: Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20)),
        cursor: req.query.cursor as string,
      };

      const data = await this.service.getConversations(userId, query);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };

  getUnreadCount = async (req: Request, res: Response): Promise<Response> => {
    try {
      const userId = (req as any).user.id;
      const data = await this.service.getUnreadCount(userId);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };
}