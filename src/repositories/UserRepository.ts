import User, { UserModel } from '../models/User.js';
import { BaseRepository } from './BaseRepository.js';
import { Op } from 'sequelize';

export class UserRepository extends BaseRepository<UserModel> {
  constructor() {
    super(User);
  }

  async findByUsername(username: string): Promise<UserModel | null> {
    return this.findOne({ username });
  }

  async findByEmail(email: string): Promise<UserModel | null> {
    return this.findOne({ email });
  }

  async findByUsernameOrEmail(usernameOrEmail: string): Promise<UserModel | null> {
    return this.model.findOne({
      where: {
        [Op.or]: [
          { username: usernameOrEmail },
          { email: usernameOrEmail }
        ]
      }
    });
  }

  async findActiveUsers(): Promise<UserModel[]> {
    return this.findAll({ status: 'active' });
  }

  async findByRole(role: string): Promise<UserModel[]> {
    return this.findAll({ role });
  }

  async searchUsers(query: string, limit: number = 10): Promise<UserModel[]> {
    return this.model.findAll({
      where: {
        [Op.or]: [
          { username: { [Op.iLike]: `%${query}%` } },
          { email: { [Op.iLike]: `%${query}%` } },
          { name: { [Op.iLike]: `%${query}%` } }
        ],
        status: 'active'
      },
      limit,
      order: [['username', 'ASC']]
    });
  }

  async updateUserLastLogin(userId: string): Promise<void> {
    await this.update(userId, {
      last_login: new Date(),
    });
  }

  async updateUserPassword(userId: string, hashedPassword: string): Promise<void> {
    await this.update(userId, {
      password: hashedPassword,
    });
  }

  async deactivateUser(userId: string): Promise<void> {
    await this.update(userId, {
      status: 'disabled',
    });
  }

  async activateUser(userId: string): Promise<void> {
    await this.update(userId, {
      status: 'active',
    });
  }

  async findUsersExpiringWithin(days: number): Promise<UserModel[]> {
    // This method doesn't apply to the current User model as it doesn't have expiry
    return [];
  }

  async findInactiveUsers(days: number = 90): Promise<UserModel[]> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    return this.model.findAll({
      where: {
        last_login: {
          [Op.lt]: cutoffDate
        },
        status: 'active'
      }
    });
  }

  async getUserStats(): Promise<{
    total: number;
    active: number;
    inactive: number;
    byRole: Record<string, number>;
  }> {
    const total = await this.count();
    const active = await this.count({ isActive: true });
    const inactive = total - active;

    // Get users by role
    const usersByRole = await this.model.findAll({
      attributes: [
        'role',
        [this.model.sequelize!.fn('COUNT', this.model.sequelize!.col('id')), 'count']
      ],
      group: ['role'],
      raw: true
    });

    const byRole = usersByRole.reduce((acc: Record<string, number>, item: any) => {
      acc[item.role] = parseInt(item.count);
      return acc;
    }, {});

    return {
      total,
      active,
      inactive,
      byRole
    };
  }
}