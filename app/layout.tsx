import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Playfair_Display, Poppins, Fraunces, Orbitron, Rajdhani, Barlow_Condensed, JetBrains_Mono, Inter } from "next/font/google";
import "./globals.css";
import SiteChrome from "@/components/SiteChrome";
import JsonLd, { organizationSchema } from "@/components/JsonLd";
import PWARegister from "@/components/PWARegister";
import FeedbackWidget from "@/components/FeedbackWidget";
import ProblemCatcher from "@/components/ProblemCatcher";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});
// Next Action dashboard redesign (2026-08-26, Asa's pick after a live
// mockup review): Playfair Display for her name/greeting, Poppins for the
// rest of that screen's UI text — the fitness+beauty pairing he chose.
// Scoped as CSS vars site-wide (cheap, same pattern as Geist above) but
// only actually used on the /plan dashboard for now.
const playfairDisplay = Playfair_Display({ subsets: ["latin"], weight: ["600", "700"], style: ["italic", "normal"], variable: "--font-playfair" });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-poppins" });
// Next Action circle's instruction font (2026-08-27, Asa's pick after a
// published mockup comparison) — the free equivalent of TAN Aegean, a
// premium font not available via Google Fonts. Warm, editorial serif,
// used italic specifically inside the circle (components/NextActionCard.tsx).
const fraunces = Fraunces({ subsets: ["latin"], weight: ["500", "600"], style: ["italic", "normal"], variable: "--font-fraunces" });
// For You page HUD redesign (2026-09-04, Asa's pick after a published mockup
// comparison — the "video game" direction over the plain isolated one):
// Orbitron for numbers/eyebrows/CTAs, Rajdhani for the quest-plate body text.
// Scoped as CSS vars site-wide (same pattern as the others) but only actually
// used on app/plan/today/page.tsx and its LifePatternCard/PlanEvolutionCard.
const orbitron = Orbitron({ subsets: ["latin"], weight: ["700", "900"], variable: "--font-orbitron" });
const rajdhani = Rajdhani({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-rajdhani" });
// New intake look (2026-10-25, Asa's pick after the INTVL-style mockup): big
// slanted Barlow Condensed headlines, JetBrains Mono for small labels and
// buttons, Inter for body text.
const barlow = Barlow_Condensed({ subsets: ["latin"], weight: ["800"], style: ["italic"], variable: "--font-barlow" });
const jbMono = JetBrains_Mono({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-jbmono" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-inter" });

export const metadata: Metadata = {
  metadataBase: new URL('https://www.asaluke.io'),
  title: {
    // Asa's call, part of the rebrand alongside the new crown/leaf icon —
    // the tab/share title drops "Life-Up Fitness by Asa Luke" for just the
    // new name. Descriptive copy (description/keywords/siteName below) is
    // left as-is — this is the name change specifically, not a copy rewrite.
    default: 'LYFE UP FITNESS',
    template: '%s | Asa Luke',
  },
  description: 'Workouts and meals, done for you. Lyfe Up Fitness by Asa Luke.',
  keywords: ['fitness coaching', 'workout app', 'meal plan app', 'personal training', 'weight loss app', 'Life-Up Fitness', 'Asa Luke', 'Los Angeles'],
  openGraph: {
    title: 'LYFE UP FITNESS',
    description: 'Workouts and meals, done for you.',
    url: 'https://www.asaluke.io',
    siteName: 'Asa Luke',
    type: 'website',
    locale: 'en_US',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Lyfe Up Fitness: a woman in workout clothes standing in a gym. Your workouts + meals, decided for you.' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'Lyfe Up Fitness: a woman in workout clothes standing in a gym. Your workouts + meals, decided for you.' }],
    title: 'LYFE UP FITNESS',
    description: 'Workouts and meals, done for you.',
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'LYFE UP FITNESS', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [{ url: '/favicon.png', sizes: '32x32', type: 'image/png' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#0b0b0f',
  // Required for the video feed to extend under the device's status bar/
  // notch once added to home screen (matches appleWebApp's black-
  // translucent status bar above) — without this, standalone mode still
  // leaves a blank margin at the very top instead of true full-bleed.
  // A regular browser tab can never get this effect regardless (no site
  // can hide the browser's own address bar), so this only changes
  // anything once installed.
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <JsonLd data={organizationSchema} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${playfairDisplay.variable} ${poppins.variable} ${fraunces.variable} ${orbitron.variable} ${rajdhani.variable} ${barlow.variable} ${jbMono.variable} ${inter.variable} antialiased bg-obsidian min-h-[100dvh] flex flex-col`}
      >
        <ProblemCatcher />
        <PWARegister />
        <SiteChrome>{children}</SiteChrome>
        <FeedbackWidget />
      </body>
    </html>
  );
}
