import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { requestSchema } from "./questionnaire.js";
import { studentFeedbackRequestSchema } from "./student-feedback.js";
import { HttpError } from "./errors.js";

export function createApp({
  generateQuestionnaire,
  generateRecommendations,
  generateAssessment,
  rateLimitMax = 20,
  logger = console,
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "16kb" }));
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  const generationRateLimit = rateLimit({
    windowMs: 60_000,
    limit: rateLimitMax,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Try again in a minute.",
      },
    },
  });

  function registerGenerationRoute(path, schema, generate, label) {
    app.post(path, generationRateLimit, async (req, res) => {
      if (!req.is("application/json")) {
        throw new HttpError(
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "Send the request as application/json.",
        );
      }
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: `Invalid ${label} request.`,
            details: parsed.error.issues.map((issue) => ({
              field: issue.path.join("."),
              message: issue.message,
            })),
          },
        });
      }
      res.json({ data: await generate(parsed.data) });
    });
  }

  registerGenerationRoute(
    "/api/questionnaires",
    requestSchema,
    generateQuestionnaire,
    "questionnaire",
  );
  if (generateRecommendations) {
    registerGenerationRoute(
      "/api/recommendations",
      studentFeedbackRequestSchema,
      generateRecommendations,
      "recommendation",
    );
  }
  if (generateAssessment) {
    registerGenerationRoute(
      "/api/assessments",
      studentFeedbackRequestSchema,
      generateAssessment,
      "assessment",
    );
  }
  app.use((_req, _res, next) =>
    next(new HttpError(404, "NOT_FOUND", "Route not found.")),
  );
  app.use((err, req, res, _next) => {
    let status = 500;
    let code = "INTERNAL_ERROR";
    let message = "An unexpected error occurred.";
    if (err instanceof HttpError) {
      ({ status, code, message } = err);
    } else if (err.type === "entity.parse.failed") {
      status = 400;
      code = "INVALID_JSON";
      message = "Request body must be valid JSON.";
    } else if (err.type === "entity.too.large") {
      status = 413;
      code = "PAYLOAD_TOO_LARGE";
      message = "Request body exceeds 16 KB.";
    } else if (err.status === 429) {
      status = 503;
      code = "UPSTREAM_RATE_LIMITED";
      message = "Generation is temporarily unavailable. Please retry later.";
    } else if (err.name === "TimeoutError" || err.status === 504) {
      status = 504;
      code = "GENERATION_TIMEOUT";
      message = "Generation timed out. Please retry.";
    } else if (
      err.name === "GeminiError" ||
      err.status ||
      err instanceof SyntaxError ||
      err.name === "ZodError"
    ) {
      status = 502;
      code = "UPSTREAM_ERROR";
      message = "The generation service could not complete the request.";
    }
    if (status >= 500) {
      logger.error({
        code,
        status,
        route: req.route?.path,
        ...(err.upstreamStatus && { upstreamStatus: err.upstreamStatus }),
        ...(err.upstreamFailure && { upstreamFailure: err.upstreamFailure }),
        ...(err.networkCode && { networkCode: err.networkCode }),
        ...(err.request_id && { requestId: err.request_id }),
        ...(err.timeoutSource && {
          timeoutSource: err.timeoutSource,
          timeoutMs: err.timeoutMs,
          elapsedMs: err.elapsedMs,
        }),
      });
    }
    res.status(status).json({ error: { code, message } });
  });
  return app;
}
