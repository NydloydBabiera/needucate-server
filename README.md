# Education API

Node.js 22+ and Express API that generates educational questionnaires from a topic using Google Gemini. No database is required.

## Generate weekly student feedback

Send `Content-Type: application/json` to either endpoint.

| Endpoint | Fields returned for each student |
| --- | --- |
| `POST /api/recommendations` | `recommendations`, up to three suggested learning activities or teaching actions |
| `POST /api/assessments` | `performanceSummary`, `evidenceLimitations`, and `formativeChecks`, each with a `task` and `successCriteria` |

Both endpoints accept the same request body.

```json
{
  "melc": "Compare fractions with unlike denominators",
  "students": [
    {
      "name": "Ana Santos",
      "scores": [
        { "label": "Equivalent fractions quiz", "score": 7, "maxScore": 10 },
        { "label": "Comparing fractions exit ticket", "score": 3, "maxScore": 5 }
      ]
    }
  ]
}
```

Supply `melc`, `topic`, or both, and include 1 to 12 students with 1 to 10 scores each. Scores must be between zero and the positive `maxScore`. Use activity labels that describe what was scored.

The response's `data` contains the supplied weekly context and a `students` array in request order. Each entry contains the original name and scores alongside the generated feedback. The server uses a fixed introductory prompt and sends scores and request-local student IDs to Gemini. Student names are added to the response locally. The generation endpoints share a rate limit of 20 requests per minute per IP.

## Run

```powershell
npm.cmd install
Copy-Item .env.example .env
# Edit .env and set GEMINI_API_KEY to your own API key.
npm.cmd run dev
```

Use `npm start` to run without file watching. On PowerShell installations that block npm.ps1, use `npm.cmd start`. Keep your API key on the server and never commit `.env`.

Environment variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| GEMINI_API_KEY | Required Google Gemini API key | none |
| GEMINI_MODEL | Gemini model for questionnaires | gemini-3.8-flash |
| GEMINI_FEEDBACK_MODEL | Gemini model for assessments and recommendations | gemini-3.5-flash-lite |
| GEMINI_TIMEOUT_MS | Server deadline for a Gemini request, in milliseconds | 120000 |
| PORT | HTTP port | 3000 |

## Generate a questionnaire

`POST /api/questionnaires` with `Content-Type: application/json`:

```json
{
  "topic": "JavaScript fundamentals",
  "questionCount": 5,
  "difficulty": "medium",
  "questionType": "multiple_choice",
  "language": "English"
}
```

Only `topic` is required (1–500 characters). `questionCount` defaults to 5 and allows 1–20. Difficulty is `easy`, `medium`, or `hard`. Question type is `multiple_choice` or `short_answer`. Language defaults to English. Unknown fields are rejected.

PowerShell example:

```powershell
Invoke-RestMethod -Uri http://localhost:3000/api/questionnaires -Method Post -ContentType 'application/json' -Body '{"topic":"JavaScript fundamentals","questionCount":1}'
```

Example response:

```json
{
  "data": {
    "topic": "JavaScript fundamentals",
    "questionCount": 1,
    "difficulty": "medium",
    "questionType": "multiple_choice",
    "language": "English",
    "title": "JavaScript fundamentals quiz",
    "questions": [{
      "question": "Which keyword declares a constant binding?",
      "options": ["const", "let", "var", "def"],
      "answer": "const",
      "explanation": "A const binding cannot be reassigned."
    }]
  }
}
```

Short answer questions return `options: []`. Answers and explanations are always included, so this endpoint is intended for quiz authors; remove the answer key in your application before distributing questions to learners.

`GET /health` returns `{"status":"ok"}` as a liveness check; it does not contact Google Gemini.

Errors use `{"error":{"code":"...","message":"..."}}`. Validation errors also include `details`. Status codes: 400 invalid input/JSON, 413 oversized body, 415 unsupported content type, 422 model refusal, 429 local rate limit, 502 failed/invalid upstream generation, 503 upstream rate limit, 504 timeout. Requests are limited to 20 per minute per IP, with a 16 KB body limit. No automatic upstream retries are performed.

For a 504, check the server log for `timeoutSource` and `elapsedMs`. If the request reached the server's Gemini deadline, increase `GEMINI_TIMEOUT_MS` in `.env` and restart the server. If Gemini returned HTTP 504, retry with a smaller student batch. Any caller or reverse proxy waiting for the result needs a deadline longer than the server's Gemini deadline.

For a 502, the server log includes `upstreamStatus` when Gemini returned an HTTP error. A transport failure logs `upstreamFailure: "gemini_transport"` and includes a `networkCode` when available.

## Verify

```powershell
npm.cmd test
```

Tests use a mocked Gemini client and do not spend API credits. Real generation requires a valid key and access to the configured model. Generated content can contain factual errors; review it before use.

This starter has no authentication or persistent storage. Add access control before exposing the paid generation endpoint publicly. The rate limiter uses process memory; multi-instance deployments need a shared store. Configure Express `trust proxy` for your specific proxy topology before relying on client IP limits behind a proxy.

Integration uses the official [Gemini generateContent API](https://ai.google.dev/api/generate-content) with a JSON schema derived from Zod, then validates question counts and answer options before returning data.
