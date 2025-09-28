import { DauTransaksiService } from "../../domains/transfer-daerah/services/DauTransaksiService.js";
import { DauTransaksiRepository } from "../../domains/transfer-daerah/repositories/DauTransaksiRepository.js";
import { ConversationService } from "../../domains/messaging/services/ConversationService.js";
import { ConversationRepository } from "../../domains/messaging/repositories/ConversationRepository.js";
import { SocketAuthService } from "../../domains/socket/services/SocketAuthService.js";

export class ServiceFactory {
  private static instances: Map<string, any> = new Map();

  static getDauTransaksiService(): DauTransaksiService {
    if (!this.instances.has('DauTransaksiService')) {
      const repository = new DauTransaksiRepository();
      this.instances.set('DauTransaksiService', new DauTransaksiService(repository));
    }
    return this.instances.get('DauTransaksiService');
  }

  static getConversationService(): ConversationService {
    if (!this.instances.has('ConversationService')) {
      const repository = new ConversationRepository();
      this.instances.set('ConversationService', new ConversationService(repository));
    }
    return this.instances.get('ConversationService');
  }

  static getSocketAuthService(): SocketAuthService {
    if (!this.instances.has('SocketAuthService')) {
      this.instances.set('SocketAuthService', new SocketAuthService());
    }
    return this.instances.get('SocketAuthService');
  }

  static clearInstances(): void {
    this.instances.clear();
  }
}