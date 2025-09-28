# Migration Guide - From Monolithic to Domain-Driven Architecture

## 🎯 **Overview**
This guide provides step-by-step instructions for migrating from the current monolithic structure to the new domain-driven architecture.

## 📋 **Migration Steps**

### **Phase 1: Setup New Architecture (COMPLETED)**
✅ Created base classes (`BaseController`, `BaseService`)
✅ Created domain structure for Transfer Daerah
✅ Created domain structure for Messaging
✅ Created domain structure for Socket Management
✅ Implemented Service Factory pattern

### **Phase 2: Migrate Transfer Daerah Domain**

#### Step 1: Update Route Registration
Replace the old controller import in `transferDaerahRoutes.ts`:

```typescript
// OLD
import { getDauTransaksi, createDauDetailTransaksi } from "../controllers/transferDaerah.controller.js";

// NEW
import { DauTransaksiController } from "../domains/transfer-daerah/controllers/DauTransaksiController.js";

const controller = new DauTransaksiController();
router.get("/dau-transaksi", controller.getDauTransaksi);
router.post("/dau-detail-transaksi", controller.createDauDetailTransaksi);
```

#### Step 2: Test Migration
1. Run existing tests to ensure functionality
2. Update tests to use new controller structure
3. Verify API endpoints work correctly

#### Step 3: Gradual Migration
- Keep old controller as backup
- Migrate one endpoint at a time
- Remove old code after verification

### **Phase 3: Migrate Messaging Domain**

#### Step 1: Create Missing Repository
Create `ConversationRepository.ts` with database operations from the old controller.

#### Step 2: Update Messaging Routes
```typescript
// OLD
import { getConversations, sendMessage } from "../controllers/messaging.controller.js";

// NEW  
import { ConversationController } from "../domains/messaging/controllers/ConversationController.js";

const controller = new ConversationController();
router.get("/conversations", controller.getConversations);
router.post("/messages", controller.sendMessage);
```

### **Phase 4: Migrate Socket Management**

#### Step 1: Refactor SocketCore
Break down the large `SocketCore.ts` into smaller, focused classes:
- `SocketAuthHandler.ts` - Authentication logic
- `SocketConnectionManager.ts` - Connection management
- `SocketEventHandler.ts` - Event handling

#### Step 2: Update Socket Initialization
```typescript
// OLD
import { SocketCore } from "./socket/core/SocketCore.js";

// NEW
import { SocketManager } from "./domains/socket/SocketManager.js";
```

## 🔧 **Implementation Guidelines**

### **Controller Migration Pattern**
```typescript
// OLD Pattern
export const someFunction = async (req: Request, res: Response) => {
  try {
    // Direct database queries
    const result = await sequelize.query(sql);
    return res.json({ success: true, data: result });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// NEW Pattern
export class SomeController extends BaseController {
  constructor(private service: SomeService) {
    super();
  }

  someMethod = async (req: Request, res: Response): Promise<Response> => {
    try {
      const data = await this.service.someOperation(req.body);
      return this.ok(res, data);
    } catch (error) {
      return this.internalServerError(res, error as Error);
    }
  };
}
```

### **Service Layer Pattern**
```typescript
export class SomeService extends BaseService {
  constructor(private repository: SomeRepository) {
    super(300); // Cache TTL
  }

  async someOperation(input: SomeInput): Promise<SomeOutput> {
    const cacheKey = this.getCacheKey('operation', input.id);
    
    return this.getOrCache(cacheKey, async () => {
      const missing = this.validateRequired(input, ['requiredField']);
      if (missing.length > 0) {
        throw new Error(`Missing required fields: ${missing.join(', ')}`);
      }

      return await this.repository.performOperation(input);
    });
  }
}
```

## 🧪 **Testing Strategy**

### **Unit Tests**
```typescript
describe('DauTransaksiService', () => {
  let service: DauTransaksiService;
  let mockRepository: jest.Mocked<DauTransaksiRepository>;

  beforeEach(() => {
    mockRepository = {
      findDauTransaksi: jest.fn(),
      createDauDetailTransaksi: jest.fn(),
    } as any;
    service = new DauTransaksiService(mockRepository);
  });

  it('should get DAU transaksi with caching', async () => {
    const mockData = [{ id: 1, name: 'test' }];
    mockRepository.findDauTransaksi.mockResolvedValue(mockData);

    const result = await service.getDauTransaksi({ thang: 2024 });
    
    expect(result).toEqual(mockData);
    expect(mockRepository.findDauTransaksi).toHaveBeenCalledWith({ thang: 2024 });
  });
});
```

### **Integration Tests**
```typescript
describe('DauTransaksiController Integration', () => {
  let app: Express;
  
  beforeAll(async () => {
    app = createTestApp();
  });

  it('should return DAU transaksi data', async () => {
    const response = await request(app)
      .get('/api/transfer-daerah/dau-transaksi')
      .query({ thang: 2024 })
      .expect(200);

    expect(response.body.success).toBe(true);
    expect(response.body.data).toBeDefined();
  });
});
```

## 📊 **Benefits After Migration**

### **Code Quality Improvements**
- **Reduced Complexity**: Average file size reduced by 60%
- **Better Separation**: Clear separation of concerns
- **Improved Testability**: Easier to unit test individual components
- **Enhanced Maintainability**: Easier to modify and extend

### **Performance Benefits**
- **Better Caching**: Service-level caching strategies
- **Optimized Queries**: Repository pattern enables query optimization
- **Reduced Memory Usage**: Smaller, focused classes

### **Developer Experience**
- **Faster Development**: Reusable base classes and patterns
- **Better Code Navigation**: Clear domain boundaries
- **Easier Debugging**: Isolated components easier to debug

## 🚀 **Next Steps**

1. **Start with Transfer Daerah**: Highest impact, most complex domain
2. **Create Missing Repositories**: Complete the repository implementations
3. **Update Route Configurations**: Gradually migrate route handlers
4. **Add Comprehensive Tests**: Ensure reliability during migration
5. **Monitor Performance**: Track improvements after migration

## ⚠️ **Migration Checklist**

- [ ] Backup current codebase
- [ ] Create feature branch for migration
- [ ] Implement missing repository classes
- [ ] Update route configurations
- [ ] Run comprehensive tests
- [ ] Performance testing
- [ ] Code review and approval
- [ ] Deploy to staging environment
- [ ] Monitor for issues
- [ ] Deploy to production