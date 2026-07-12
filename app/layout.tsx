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

const siteUrl =
  process.env.NEXT_PUBLIC_APP_URL || "https://nowww-enterprise.vercel.app";

export const metadata: Metadata = {
  title: {
    default: "nowww | Anything, Anytime, Anywhere",
    template: "%s | nowww",
  },
  description:
    "South Africa's AI super app for rides, food, deliveries and more. Customers, drivers and merchants - one marketplace.",
  applicationName: "nowww",
  metadataBase: new URL(siteUrl),
  keywords: [
    "nowww",
    "South Africa",
    "super app",
    "rides",
    "delivery",
    "groceries",
    "Ozow",
    "Instant EFT",
  ],
  openGraph: {
    title: "nowww | Anything, Anytime, Anywhere",
    description:
      "AI-powered super app for South Africa. Rides, food, deliveries and more.",
    siteName: "nowww",
    type: "website",
    url: siteUrl,
    images: [{ url: "/logo.svg", width: 280, height: 64, alt: "nowww" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "nowww",
    description: "Anything. Anytime. Anywhere.",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icon.svg",
  },
  manifest: "/site.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#070708",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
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
      <body className="flex min-h-[100dvh] flex-col bg-bg text-white">
        {children}
      </body>
    </html>
  );
}
