import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans, JetBrains_Mono, Noto_Sans_Kannada } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ variable: "--font-display", subsets: ["latin"], weight: ["500", "600", "700", "800"] });
const ui = Instrument_Sans({ variable: "--font-ui", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"], weight: ["400", "600"] });
const kn = Noto_Sans_Kannada({ variable: "--font-kn", subsets: ["kannada"], weight: ["400", "600", "700"] });

export const metadata: Metadata = {
  title: "Minchu · ಮಿಂಚು — the lightning alert that reaches the field",
  description:
    "Last-mile lightning early warning for rural Karnataka: storm nowcasting, free Telegram and app alerts with a Kannada voice note, I'm-safe confirmations, volunteer check-ons and village siren beacons.",
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Minchu", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0a0e13",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable} ${mono.variable} ${kn.variable} h-full antialiased`}>
      <body className="min-h-full bg-bg text-text">{children}</body>
    </html>
  );
}
