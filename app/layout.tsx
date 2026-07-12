import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "nowww | Anything, Anytime, Anywhere",
    template: "%s | nowww",
  },
  description:
    "AI-powered super app for South Africa. Rides, food, deliveries and more. Powered by Grok.",
  applicationName: "nowww",
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ),
  openGraph: {
    title: "nowww | Anything, Anytime, Anywhere",
    description:
      "AI-powered super app for South Africa. Rides, food, deliveries and more.",
    siteName: "nowww",
    type: "website",
  },
  icons: {
    icon: "/nowww-icon.png",
    apple: "/nowww-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-[100dvh] flex flex-col bg-bg text-white">
        {children}
      </body>
    </html>
  );
}
