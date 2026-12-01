import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Map Maker Atelier — Fantasy Map Studio",
  description: "Turn a hand-drawn fantasy map into a world of your own.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
