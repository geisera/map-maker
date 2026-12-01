import type { Metadata } from "next";
import "./globals.css";
import Link from "next/link";
import { copy } from "@/content/copy";

export const metadata: Metadata = {
  title: "Map Maker Atelier — Fantasy Map Studio",
  description: "Turn a hand-drawn fantasy map into a world of your own.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}<footer className="atelier"><nav>{Object.entries(copy.policies).map(([path,label]) => <Link key={path} href={"/"+path}>{label}</Link>)}</nav></footer></body>
    </html>
  );
}
