import type { Request, RequestHandler } from 'express';
import * as z from 'zod';

interface ValidationIssue {
  path: string;
  message: string;
}

interface ValidationErrorResponse {
  success: false;
  error: {
    message: string;
    details: ValidationIssue[];
  };
}

/** Request type for route handlers following validateBody(schema). */
export type ValidatedRequest<TSchema extends z.ZodType> = Request<
  Record<string, string>,
  unknown,
  z.output<TSchema>
>;

/**
 * Validates and replaces req.body with the schema's parsed output before the
 * next handler runs. Annotate downstream handlers with ValidatedRequest<typeof schema>
 * to use the parsed body without reparsing or unsafe casts.
 */
export function validateBody<TSchema extends z.ZodType>(
  schema: TSchema,
): RequestHandler<Record<string, string>, ValidationErrorResponse, unknown> {
  return (request, response, next) => {
    const result = schema.safeParse(request.body);

    if (!result.success) {
      const body: ValidationErrorResponse = {
        success: false,
        error: {
          message: 'Request validation failed',
          details: result.error.issues.map((issue) => ({
            path: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)',
            message: issue.message,
          })),
        },
      };

      response.status(400).json(body);
      return;
    }

    request.body = result.data;
    next();
  };
}
