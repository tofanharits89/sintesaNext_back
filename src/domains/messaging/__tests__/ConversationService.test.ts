import { ConversationService } from "../services/ConversationService";
import { ConversationRepository } from "../repositories/ConversationRepository";

jest.mock("../repositories/ConversationRepository");

describe("ConversationService", () => {
  let service: ConversationService;
  let mockRepository: jest.Mocked<ConversationRepository>;

  beforeEach(() => {
    mockRepository = {
      getUserConversations: jest.fn(),
      getConversationsWithPagination: jest.fn(),
      getOtherParticipants: jest.fn(),
      getLastMessages: jest.fn(),
      getUnreadCounts: jest.fn(),
    } as any;
    service = new ConversationService(mockRepository);
  });

  describe("getConversations", () => {
    it("should return empty result when user has no conversations", async () => {
      mockRepository.getUserConversations.mockResolvedValue([]);

      const result = await service.getConversations("user1", { limit: 20 });

      expect(result).toEqual({ conversations: [], nextCursor: null });
    });

    it("should return formatted conversations", async () => {
      const mockParticipants = [{ conversation_id: "conv1" }];
      const mockConversations = [{ id: "conv1", last_message_at: "2024-01-01", updated_at: "2024-01-01" }];
      const mockOtherParticipants = { conv1: { id: "user2", username: "test" } };
      const mockLastMessages = { conv1: { id: "msg1", content: "hello" } };
      const mockUnreadCounts = { conv1: 2 };

      mockRepository.getUserConversations.mockResolvedValue(mockParticipants);
      mockRepository.getConversationsWithPagination.mockResolvedValue(mockConversations);
      mockRepository.getOtherParticipants.mockResolvedValue(mockOtherParticipants);
      mockRepository.getLastMessages.mockResolvedValue(mockLastMessages);
      mockRepository.getUnreadCounts.mockResolvedValue(mockUnreadCounts);

      const result = await service.getConversations("user1", { limit: 20 });

      expect(result.conversations).toHaveLength(1);
      expect(result.conversations[0]).toMatchObject({
        id: "conv1",
        unreadCount: 2,
        otherParticipant: { id: "user2", username: "test" },
      });
    });
  });
});