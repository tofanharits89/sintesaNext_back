import { Model, ModelCtor, WhereOptions, CreateOptions, UpdateOptions, DestroyOptions } from 'sequelize';

export abstract class BaseRepository<T extends Model> {
  constructor(protected model: ModelCtor<T>) {}

  async findById(id: string): Promise<T | null> {
    return this.model.findByPk(id);
  }

  async findOne(options: WhereOptions): Promise<T | null> {
    return this.model.findOne({ where: options });
  }

  async findAll(options: WhereOptions = {}): Promise<T[]> {
    return this.model.findAll({ where: options });
  }

  async create(data: Partial<T>, options?: CreateOptions): Promise<T> {
    return this.model.create(data as any, options);
  }

  async update(id: string, data: Partial<T>, options?: UpdateOptions): Promise<[number]> {
    return this.model.update(data, { where: { id }, ...options });
  }

  async delete(id: string, options?: DestroyOptions): Promise<number> {
    return this.model.destroy({ where: { id }, ...options });
  }

  async count(options: WhereOptions = {}): Promise<number> {
    return this.model.count({ where: options });
  }

  async findWithPagination(
    options: WhereOptions = {},
    page: number = 1,
    limit: number = 10
  ): Promise<{ rows: T[]; count: number; page: number; totalPages: number }> {
    const offset = (page - 1) * limit;
    const { rows, count } = await this.model.findAndCountAll({
      where: options,
      limit,
      offset,
    });

    return {
      rows,
      count,
      page,
      totalPages: Math.ceil(count / limit),
    };
  }
}