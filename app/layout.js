import { Fraunces, Inter, Tiro_Devanagari_Hindi } from "next/font/google";
import "./globals.css";

const display = Fraunces({ subsets: ["latin"], variable: "--font-display" });
const body = Inter({ subsets: ["latin"], variable: "--font-body" });
const deva = Tiro_Devanagari_Hindi({ subsets: ["devanagari"], weight: "400", variable: "--font-deva" });

export const metadata = {
  title: "Arogya Vidya Vani — Health & Learning by Voice",
  description: "Ask health and education questions by voice or text, and find doctors and schools near you.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${deva.variable}`}>
      <body>{children}</body>
    </html>
  );
}
