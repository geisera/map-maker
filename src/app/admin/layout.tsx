import type { Metadata } from "next";

export const metadata: Metadata = { title: "Orders admin — Map Maker Atelier", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">{children}</main>;
}
