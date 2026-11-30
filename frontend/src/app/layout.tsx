import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/contexts/AuthContext";
import { DiscordLinkFeedback } from "@/components/layout/DiscordLinkFeedback";
import { AppToaster } from "@/components/feedback/AppToaster";

export const metadata: Metadata = {
  title: "EduHub",
  description: "Plataforma de aprendizado com fluxo pedagógico configurável",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body suppressHydrationWarning>
        <AuthProvider>
          <DiscordLinkFeedback />
          {children}
          <AppToaster />
        </AuthProvider>
      </body>
    </html>
  );
}
