import { cookies } from "next/headers";
import RouteMessages from "@/i18n/route-messages";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { shellMessages } from "./_components/console-messages";
import Sidebar from "./_components/sidebar";
import ConsoleScopeProvider, { ScopedPage } from "./_components/console-scope";
import ConsoleUserProvider from "./_components/console-user";
import BuildStatusProvider from "./_components/build-status";
import AutoUpdateNotice from "./_components/auto-update-notice";
import IgnoreAutofill from "./_components/ignore-autofill";
import { consoleScopeOf, sessionAccessKey } from "@/lib/auth/console-scope";
import { requireAuth } from "@/lib/auth/guards";
import { currentBuild } from "@/lib/updates/build";
import { SIDEBAR_COOKIE, sidebarCollapsed } from "@/lib/utils/sidebar-cookie";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAuth();
  const scope = await consoleScopeOf(session);
  const collapsed = sidebarCollapsed((await cookies()).get(SIDEBAR_COOKIE)?.value);
  const user = { email: session.user.email, username: session.user.username };
  const access = sessionAccessKey(session);

  return (
    <RouteMessages selection={shellMessages(session.permissions, scope)}>
      <ConsoleUserProvider key={access} user={user} permissions={session.permissions}>
        <ConsoleScopeProvider access={access} initial={scope}>
          <BuildStatusProvider canReadUpdates={hasPerm(session.permissions, PERMISSIONS.SETTINGS_READ)} version={currentBuild()}>
            <IgnoreAutofill />
            <Sidebar initialCollapsed={collapsed}>
              <main className="min-h-0 flex-1 scroll-pt-4 overflow-auto bg-background p-4 sm:scroll-pt-6 sm:p-6 lg:scroll-pt-8 lg:px-8 lg:py-8 has-[[data-fill-page]]:flex has-[[data-fill-page]]:flex-col has-[[data-fill-page]]:p-0 has-[[data-fill-page]]:px-0 has-[[data-fill-page]]:py-0">
                <div className="mx-auto max-w-[1400px] has-[[data-fill-page]]:flex has-[[data-fill-page]]:min-h-0 has-[[data-fill-page]]:w-full has-[[data-fill-page]]:max-w-none has-[[data-fill-page]]:flex-1 has-[[data-fill-page]]:flex-col">
                  <AutoUpdateNotice />
                  <ScopedPage>{children}</ScopedPage>
                </div>
              </main>
            </Sidebar>
          </BuildStatusProvider>
        </ConsoleScopeProvider>
      </ConsoleUserProvider>
    </RouteMessages>
  );
}
