import type { Metadata } from "next";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { TelegramWebAppRoot } from "@/components/telegram/telegram-web-app-root";
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Personal Agent",
  description: "AI-powered personal fitness tracker",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ru"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased bg-background`}
    >
      <head>
        <Script id="travelpayouts-drive" strategy="beforeInteractive">
          {`(function () {
      var script = document.createElement("script");
      script.async = 1;
      script.src = "https://emrldco.com/NjIxMjkz.js?t=621293";
      document.head.appendChild(script);
  })();`}
        </Script>
      </head>
      <body className="min-h-full flex flex-col bg-background">
        <TelegramWebAppRoot>{children}</TelegramWebAppRoot>
      </body>    </html>
  );
}
