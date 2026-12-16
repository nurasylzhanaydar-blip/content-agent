import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Контент агенті",
  description: "Посттар, контент жоспары және суреттер жасайтын ИИ-агент",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="kk">
      <body>{children}</body>
    </html>
  );
}
