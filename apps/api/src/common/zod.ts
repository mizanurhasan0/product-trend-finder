import {
  BadRequestException,
  applyDecorators,
  Injectable,
  type PipeTransform,
} from "@nestjs/common";
import { ApiBody } from "@nestjs/swagger";
import { z } from "zod";

/** Validates a request payload with a Zod schema (shared with the web app via @gpi/validation). */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: "Validation failed",
        issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    return result.data;
  }
}

/** Documents a Zod-validated body in Swagger using the schema's JSON Schema. */
export function ApiZodBody(schema: z.ZodType) {
  const jsonSchema = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<
    string,
    unknown
  >;
  return applyDecorators(ApiBody({ schema: jsonSchema }));
}
