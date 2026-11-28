import { loadEnvFile } from "node:process";
import { createGeminiClient, defaultGeminiTimeoutMs } from "./gemini.js";
import { createStudentFeedbackGenerators } from "./student-feedback.js";
import { createApp } from "./app.js";
import { createQuestionnaireGenerator } from "./questionnaire.js";

try {
  loadEnvFile(new URL("../.env", import.meta.url));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const apiKey = process.env.GEMINI_API_KEY?.trim();
if (!apiKey || apiKey === "your_gemini_api_key_here") {
  throw new Error("Set GEMINI_API_KEY in .env before starting the server.");
}
const host = process.env.HOST?.trim() || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("PORT must be an integer between 1 and 65535.");
const timeout = Number(process.env.GEMINI_TIMEOUT_MS ?? defaultGeminiTimeoutMs);
if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647)
  throw new Error(
    "GEMINI_TIMEOUT_MS must be an integer between 1 and 2147483647.",
  );
const client = createGeminiClient({
  apiKey,
  timeout,
});
const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const feedbackModel =
  process.env.GEMINI_FEEDBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
const app = createApp({
  generateQuestionnaire: createQuestionnaireGenerator(client, model),
  ...createStudentFeedbackGenerators(client, feedbackModel),
});
const server = app.listen(port, host, () =>
  console.log(`Questionnaire API listening on http://${host}:${port}`),
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
