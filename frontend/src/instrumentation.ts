import * as Sentry from "@sentry/nextjs";
import { SeverityNumber } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { dataCollection, tracesSampleRate } from "@/lib/sentry";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
const logsEndpoint = posthogHost ? `${posthogHost.replace(/\/$/, "")}/i/v1/logs` : null;

// This provider is deliberately dedicated to the purpose-written logs below. Existing
// console and Sentry output remains unchanged and is not exported to PostHog Logs.
export const posthogLoggerProvider =
  posthogToken && logsEndpoint
    ? new LoggerProvider({
        resource: resourceFromAttributes({ "service.name": "aepp-max-frontend" }),
        processors: [
          new BatchLogRecordProcessor({
            exporter: new OTLPLogExporter({
              url: logsEndpoint,
              headers: {
                Authorization: `Bearer ${posthogToken}`,
                "Content-Type": "application/json",
              },
            }),
          }),
        ],
      })
    : null;

// Obtain this logger from the provider above rather than the global Logs API.
export const posthogLogger = posthogLoggerProvider?.getLogger("aepp-max.posthog");
export { SeverityNumber };

// Server and edge side of Sentry; the browser's is instrumentation-client.ts.
export function register() {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    dataCollection,
    tracesSampleRate,
  });

  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    !posthogLoggerProvider &&
    process.env.NODE_ENV !== "production"
  ) {
    const missingVariable = posthogToken
      ? "NEXT_PUBLIC_POSTHOG_HOST"
      : "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN";
    console.warn(
      `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
    );
  }
}

export const onRequestError = Sentry.captureRequestError;
