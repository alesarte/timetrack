import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Timetrack", template: "%s · Timetrack" },
  robots: { index: false, follow: false },
};

const metropolis = localFont({
  variable: "--font-metropolis",
  src: [
    { path: "../assets/fonts/metropolis-400.woff2", weight: "400" },
    { path: "../assets/fonts/metropolis-500.woff2", weight: "500" },
    { path: "../assets/fonts/metropolis-600.woff2", weight: "600" },
    { path: "../assets/fonts/metropolis-700.woff2", weight: "700" },
  ],
});

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read here, not in the browser, so the page never flashes the wrong colours.
  const saved = (await cookies()).get("tt-theme")?.value;
  const theme = saved === "light" || saved === "dark" ? saved : undefined;
  return (
    <html lang="en-CA" className={`h-full ${metropolis.variable}`} data-theme={theme} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
