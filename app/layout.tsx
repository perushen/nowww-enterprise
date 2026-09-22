import type { Metadata, Viewport } from "next";
import { Outfit, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { OfflineStatus } from "@/components/site/offline-status";

/** Display + UI sans - geometric, modern, premium */
const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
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
    "South Africa's AI super app for rides, food, liquor, deliveries and more. Customers, drivers and merchants - one marketplace.",
  applicationName: "nowww",
  metadataBase: new URL(siteUrl),
  keywords: [
    "nowww",
    "South Africa",
    "super app",
    "rides",
    "delivery",
    "groceries",
    "liquor delivery",
  ],
  openGraph: {
    title: "nowww | Anything, Anytime, Anywhere",
    description:
      "AI-powered super app for South Africa. Rides, food, liquor, deliveries and more.",
    siteName: "nowww",
    type: "website",
    url: siteUrl,
    images: [
      {
        url: "/nowww-logo.png",
        width: 1200,
        height: 400,
        alt: "nowww",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "nowww",
    description: "Anything. Anytime. Anywhere.",
    images: ["/nowww-logo.png"],
  },
  manifest: "/site.webmanifest",
};

export const viewport: Viewport = {
  // The light --bg from app/globals.css. Static metadata cannot read a custom
  // property, so this is the one place the value is repeated; tests/theme-tokens.mts
  // asserts it still matches.
  themeColor: "#f6f7f9",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en" suppressHydrationWarning
      className={`${outfit.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head><script src="/legacy-app-recovery.js?v=20260908" defer /><script dangerouslySetInnerHTML={{ __html: `(function(){try{var p=localStorage.getItem("nowww-theme");var t=p==="dark"||p==="light"?p:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t}catch(e){}})()` }} /></head>
      <body className="flex min-h-[100dvh] flex-col bg-bg font-sans text-foreground">
        <ThemeProvider><a className="skip-link" href="#main-content">Skip to content</a><OfflineStatus />{children}</ThemeProvider>
      </body>
    </html>
  );
}
