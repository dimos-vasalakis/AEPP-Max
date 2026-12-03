import * as Sentry from "@sentry/nextjs";
import type { LoggerProvider } from "@opentelemetry/sdk-logs";
import { dataCollection, tracesSampleRate } from "@/lib/sentry";

let postHogLoggerProvider: LoggerProvider | null = null;
let hasWarnedMissingPostHogLogsConfig = false;

function warnMissingPostHogLogsConfig(variableName: string) {
  if (!hasWarnedMissingPostHogLogsConfig && process.env.NODE_ENV !== "production") {
    hasWarnedMissingPostHogLogsConfig = true;
    console.warn(
      `${variableName} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variableName} is configured`,
    );
  }
}

async function initializePostHogLogs() {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(/\/$/, "");

  if (!token) {
    warnMissingPostHogLogsConfig("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN");
    return;
  }
  if (!host) {
    warnMissingPostHogLogsConfig("NEXT_PUBLIC_POSTHOG_HOST");
    return;
  }

  // Load Node-only exporters after the runtime check so Edge keeps Sentry support.
  const [sdkLogs, exporterLogs, resources] = await Promise.all([
    import("@opentelemetry/sdk-logs"),
    import("@opentelemetry/exporter-logs-otlp-http"),
    import("@opentelemetry/resources"),
  ]);
  postHogLoggerProvider = new sdkLogs.LoggerProvider({
    resource: resources.resourceFromAttributes({ "service.name": "aepp-max-frontend" }),
    processors: [
      new sdkLogs.BatchLogRecordProcessor({
        exporter: new exporterLogs.OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }),
      }),
    ],
  });
}

// Server and edge side of Sentry; the browser's is instrumentation-client.ts.
export async function register() {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    dataCollection,
    tracesSampleRate,
  });

  if (process.env.NEXT_RUNTIME === "nodejs") await initializePostHogLogs().catch(() => {});
}

// Do not use the global Logs API: this dedicated provider exports only records added here.
export function getPostHogLogger() {
  return postHogLoggerProvider?.getLogger("posthog-nextjs-logs");
}

export async function flushPostHogLogs() {
  await postHogLoggerProvider?.forceFlush().catch(() => {});
}

export const onRequestError = Sentry.captureRequestError;
