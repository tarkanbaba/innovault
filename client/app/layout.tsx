import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Workspace } from "../components/workspace";
import { NotificationStack } from "../components/notifications";
import { restoreTheme } from "../lib/theme";
import "./styles.css";
import "./appearance.css";
import "./notifications.css";
import "./account.css";
import "./personal.css";
import "./refinements.css";

export const metadata: Metadata = {
  title: "InnoVault",
  applicationName: "InnoVault",
  description: "Innova uygulama, sunucu ve veritabanı erişim kasası.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="tr" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: restoreTheme }} /></head><body><Workspace />{children}<NotificationStack /></body></html>;
}
