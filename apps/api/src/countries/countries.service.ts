import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { CreateCountryInput, UpdateCountryInput } from "@gpi/validation";
import { asc, eq } from "drizzle-orm";
import { rethrowConflict } from "../common/pg-errors.js";
import { DRIZZLE, type Database } from "../database/database.module.js";
import { countries } from "@gpi/db";

@Injectable()
export class CountriesService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  list(includeDisabled: boolean) {
    const q = this.db.select().from(countries).orderBy(asc(countries.name));
    return includeDisabled ? q : q.where(eq(countries.enabled, true));
  }

  async create(input: CreateCountryInput) {
    try {
      const [row] = await this.db.insert(countries).values(input).returning();
      return row!;
    } catch (err) {
      rethrowConflict(err, `Country ${input.code} already exists`);
    }
  }

  async update(id: string, input: UpdateCountryInput) {
    if (Object.keys(input).length === 0) {
      const [row] = await this.db.select().from(countries).where(eq(countries.id, id));
      if (!row) throw new NotFoundException("Country not found");
      return row;
    }
    const [row] = await this.db
      .update(countries)
      .set(input)
      .where(eq(countries.id, id))
      .returning();
    if (!row) throw new NotFoundException("Country not found");
    return row;
  }
}
