import { useEffect, useState, type ComponentType } from "react";
import { useSession } from "next-auth/react";
import type { InAppAiAgentProviderProps } from "./InAppAiAgentProvider";

/**
 * Boot-path stand-in for InAppAiAgentProvider.
 *
 * The assistant engine (agent protocol client, reactive streams, protobuf)
 * is a large payload that no signed-out page can ever use — the real
 * provider renders plain children until a project route and entitlement are
 * present anyway. This wrapper keeps the engine out of the entry bundle and
 * loads it only once a session is authenticated; until then consumers of
 * useInAppAiAgent get its no-op context fallback.
 *
 * Mount semantics match the real provider: it already remounts its subtree
 * when the session's user resolves (keyed inner provider), which is the same
 * moment the lazily-loaded module mounts here.
 */
export function InAppAiAgentLazyProvider({
  children,
  defaultOpen,
}: InAppAiAgentProviderProps) {
  const session = useSession();
  const [Provider, setProvider] =
    useState<ComponentType<InAppAiAgentProviderProps> | null>(null);

  useEffect(() => {
    if (session.status !== "authenticated" || Provider) {
      return;
    }
    let alive = true;
    import("./InAppAiAgentProvider")
      .then((mod) => {
        if (alive) {
          setProvider(() => mod.InAppAiAgentProvider);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session.status, Provider]);

  if (!Provider) {
    return <>{children}</>;
  }
  return <Provider defaultOpen={defaultOpen}>{children}</Provider>;
}
