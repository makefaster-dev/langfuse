/**
 * Container that owns everything only authenticated views need: the filtered
 * navigation (whose route registry pulls in nav widgets, icons and their
 * transitive dependencies) and layout metadata.
 *
 * It exists so AppLayout does not have to import that graph on every page —
 * this module is loaded lazily together with AuthenticatedLayout, keeping the
 * navigation registry off the entry bundle for signed-out visitors.
 */

import type { PropsWithChildren } from "react";
import type { Session } from "next-auth";

import { signOutCleanly } from "@/src/features/auth/lib/signOut";
import { useQueryProjectOrOrganization } from "@/src/features/projects/hooks";

import { AuthenticatedLayout } from "./AuthenticatedLayout";
import { useFilteredNavigation } from "../hooks/useFilteredNavigation";
import { useLayoutMetadata } from "../hooks/useLayoutMetadata";

export function AuthenticatedLayoutContainer({
  session,
  children,
}: PropsWithChildren<{ session: Session }>) {
  const { organization } = useQueryProjectOrOrganization();

  const navigation = useFilteredNavigation(session, organization);
  const activePathName = navigation.navigation.find(
    (item) => item.isActive,
  )?.title;
  const metadata = useLayoutMetadata(activePathName, navigation.navigation);

  return (
    <AuthenticatedLayout
      session={session}
      navigation={navigation}
      metadata={metadata}
      onSignOut={signOutCleanly}
    >
      {children}
    </AuthenticatedLayout>
  );
}
