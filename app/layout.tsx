import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OpenSuperChat",
  description:
    "Self-hosted Super Chat — send a paid message straight to the creator's stream. 0% platform fee.",
};

export const viewport: Viewport = {
  themeColor: "#0B0D12",
};

// The few rules the pages can't do without. Everything else is styled inline, so
// if globals.css ever fails to load (a dropped request on a viewer's phone, a
// deploy mid-visit) the tip page still lays out and stays readable.
const CRITICAL_CSS = `*,::before,::after{box-sizing:border-box}
html,body{margin:0;background:#0b0d12;color:#f2f4f8;font-family:"Space Grotesk",system-ui,sans-serif}
.tp-desktop{display:flex}.tp-mobile{display:none}
@media (max-width:639px){.tp-desktop{display:none}.tp-mobile{display:flex}}`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <style dangerouslySetInnerHTML={{ __html: CRITICAL_CSS }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
