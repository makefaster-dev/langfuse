/**
 * Lazily-loaded PostHog client.
 *
 * The analytics SDK (core + session recorder + surveys) is one of the largest
 * third-party payloads in the boot bundle, yet nothing needs it to paint the
 * page. Loading it on demand keeps it off the boot critical path entirely —
 * and deployments without analytics configured (e.g. self-hosted without a
 * key) never download it at all.
 *
 * All call sites go through `whenPostHog()` and operate on the resolved
 * client, so events fired before the SDK finishes loading are delivered once
 * it has (the returned promise resolves after init).
 */

import type { PostHog } from "posthog-js";

const isConfigured =
  typeof window !== "undefined" &&
  Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY) &&
  Boolean(process.env.NEXT_PUBLIC_POSTHOG_HOST);

let clientPromise: Promise<PostHog | null> | null = null;

/**
 * Resolves with the initialized PostHog client, or `null` when analytics is
 * not configured (or on the server). The SDK is downloaded on first call.
 */
export function whenPostHog(): Promise<PostHog | null> {
  if (!isConfigured) return Promise.resolve(null);
  if (!clientPromise) {
    // Never rejects: a failed SDK download degrades to "analytics off".
    clientPromise = import("posthog-js")
      .then(({ default: posthog }) => {
        posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY as string, {
          api_host:
            process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.posthog.com",
          ui_host: "https://eu.posthog.com",
          // Enable debug mode in development
          loaded: (loadedPosthog) => {
            if (process.env.NODE_ENV === "development") loadedPosthog.debug();
          },
          session_recording: {
            maskAllInputs: true,
            maskTextSelector: "*",
            maskCapturedNetworkRequestFn(request) {
              request.requestBody = request.requestBody
                ? "REDACTED"
                : undefined;
              request.responseBody = request.responseBody
                ? "REDACTED"
                : undefined;
              return request;
            },
          },
          autocapture: false,
          enable_heatmaps: true,
          persistence: "cookie",
        });
        return posthog;
      })
      .catch(() => null);
  }
  return clientPromise;
}

/** Whether analytics is configured for this deployment (client-side only). */
export function isPostHogConfigured(): boolean {
  return isConfigured;
}
