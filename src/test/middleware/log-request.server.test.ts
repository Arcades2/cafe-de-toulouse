import { redirect } from "@tanstack/react-router";
import { describe, expect, test } from "vitest";
import { logRequest } from "@/middleware/log-request.server";
import { captureLog } from "@/test/capture-log";

const request = new Request("https://example.com/invoices?q=secret", {
  headers: { "x-request-id": "chosen-by-the-client" },
});
const uuid = expect.stringMatching(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/);

describe("logRequest", () => {
  test("logs the request without its query string", async () => {
    const { log, lines } = captureLog();
    const result = { response: new Response(null, { status: 204 }) };

    await expect(logRequest(log, request, async () => result)).resolves.toBe(
      result,
    );

    expect(lines).toMatchObject([
      {
        level: "info",
        event: "http.request",
        requestId: uuid,
        method: "GET",
        path: "/invoices",
        status: 204,
      },
    ]);
  });

  test("gives each request its own id", async () => {
    const { log, lines } = captureLog();
    const answer = () => ({ response: new Response() });

    await logRequest(log, request, answer);
    await logRequest(log, request, answer);

    expect(lines[0]?.requestId).not.toBe(lines[1]?.requestId);
  });

  test("logs an unexpected error and throws it again", async () => {
    const { log, lines } = captureLog();
    const error = new Error("boom");

    await expect(
      logRequest(log, request, () => Promise.reject(error)),
    ).rejects.toBe(error);

    expect(lines).toMatchObject([
      { event: "http.unexpected_error", requestId: uuid },
      { event: "http.request", status: 500 },
    ]);
    expect(lines[1]?.requestId).toBe(lines[0]?.requestId);
  });

  test("throws a redirect again without logging an error", async () => {
    const { log, lines } = captureLog();
    const sent = redirect({ to: "/" });

    await expect(
      logRequest(log, request, () => Promise.reject(sent)),
    ).rejects.toBe(sent);

    expect(lines).toMatchObject([{ event: "http.request" }]);
  });
});
