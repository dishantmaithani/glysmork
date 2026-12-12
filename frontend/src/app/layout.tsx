import type { Metadata } from "next";
import { Outfit, Inter } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
  preload: false, // only used for small monospace bits
});


export const metadata: Metadata = {
  metadataBase: new URL("https://www.glysmork.com"),
  title: "Glysmork — Find Exactly Who You Need",
  description: "The Universal Connection Engine. Describe the person you need, and our AI finds them from the community. Not dating. Not random. Precise.",
  applicationName: "Glysmork",
  keywords: ["Glysmork", "networking", "find co-founder", "AI networking", "meet people", "professional networking India"],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: "https://www.glysmork.com",
    siteName: "Glysmork",
    title: "Glysmork — Find Exactly Who You Need",
    description: "Describe the person you need, and our AI finds them from the community.",
    images: [{ url: "/logo.png", alt: "Glysmork" }],
  },
  twitter: {
    card: "summary",
    title: "Glysmork — Find Exactly Who You Need",
    description: "Describe the person you need, and our AI finds them from the community.",
    images: ["/logo.png"],
  },
  // To verify the site in Google Search Console with the "HTML tag" method,
  // set NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION to the code Google gives you.
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
};

import { ThemeProvider } from "@/components/ThemeProvider";
import NotificationProvider from "@/components/NotificationProvider";
import CallProvider from "@/components/CallProvider";
import IncomingCallUI from "@/components/IncomingCallUI";
import ActiveCallUI from "@/components/ActiveCallUI";
import RouteChangeDispatcher from "@/components/RouteChangeDispatcher";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${outfit.variable} ${inter.variable} antialiased`}
        style={{ backgroundColor: '#FFFFFF', overflowX: 'hidden' }}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          forcedTheme="light"
          enableSystem={false}
          disableTransitionOnChange
        >
          <NotificationProvider>
            <RouteChangeDispatcher />
            <CallProvider>
              <div className="flex flex-col min-h-screen">
                <main className="flex-1 flex flex-col">
                  {children}
                </main>
                <footer className="w-full py-4 px-6 text-center text-xs font-medium bg-white border-t border-slate-200 flex flex-wrap justify-center gap-x-6 gap-y-1 mt-auto shrink-0 relative z-40">
                  <a href="/privacy" className="text-slate-600 hover:text-black transition-colors whitespace-nowrap">Privacy Policy</a>
                  <a href="/terms" className="text-slate-600 hover:text-black transition-colors whitespace-nowrap">Terms of Service</a>
                  <span className="text-slate-400">© {new Date().getFullYear()} Glysmork</span>
                </footer>
              </div>
              <IncomingCallUI />
              <ActiveCallUI />
            </CallProvider>
          </NotificationProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
