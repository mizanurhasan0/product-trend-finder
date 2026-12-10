import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateCategoryInput, UpdateCategoryInput } from "@gpi/validation";
import { asc, eq } from "drizzle-orm";
import { rethrowConflict } from "../common/pg-errors.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { categories } from "@gpi/db";

export interface CategoryNode {
  id: string;
  parentId: string | null;
  slug: string;
  nameEn: string;
  nameBn: string | null;
  sortOrder: number;
  isActive: boolean;
  children: CategoryNode[];
}

@Injectable()
export class CategoriesService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async tree(includeInactive: boolean): Promise<CategoryNode[]> {
    const q = this.db
      .select()
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.nameEn));
    const rows = includeInactive ? await q : await q.where(eq(categories.isActive, true));
    const nodes = new Map<string, CategoryNode>(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          parentId: r.parentId,
          slug: r.slug,
          nameEn: r.nameEn,
          nameBn: r.nameBn,
          sortOrder: r.sortOrder,
          isActive: r.isActive,
          children: [],
        },
      ]),
    );
    const roots: CategoryNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }

  async create(input: CreateCategoryInput) {
    if (input.parentId) await this.assertExists(input.parentId);
    try {
      const [row] = await this.db
        .insert(categories)
        .values({ ...input, parentId: input.parentId ?? null })
        .returning();
      return row!;
    } catch (err) {
      rethrowConflict(err, `Category slug "${input.slug}" already exists`);
    }
  }

  async update(id: string, input: UpdateCategoryInput) {
    await this.assertExists(id);
    if (input.parentId) {
      await this.assertExists(input.parentId);
      await this.assertNoCycle(id, input.parentId);
    }
    if (Object.keys(input).length === 0) return this.get(id);
    try {
      const [row] = await this.db
        .update(categories)
        .set(input)
        .where(eq(categories.id, id))
        .returning();
      return row!;
    } catch (err) {
      rethrowConflict(err, `Category slug "${input.slug}" already exists`);
    }
  }

  private async get(id: string) {
    const [row] = await this.db.select().from(categories).where(eq(categories.id, id));
    if (!row) throw new NotFoundException("Category not found");
    return row;
  }

  private async assertExists(id: string): Promise<void> {
    await this.get(id);
  }

  /** A category cannot become its own ancestor. */
  private async assertNoCycle(id: string, newParentId: string): Promise<void> {
    let cursor: string | null = newParentId;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === id)
        throw new BadRequestException("A category cannot be moved under itself or its descendants");
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const row: { parentId: string | null } | undefined = (
        await this.db
          .select({ parentId: categories.parentId })
          .from(categories)
          .where(eq(categories.id, cursor))
      )[0];
      cursor = row?.parentId ?? null;
    }
  }
}
