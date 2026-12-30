import { Bungee } from "next/font/google";

const bungee = Bungee({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-bungee",
  display: "swap",
});

export default function AnnoLuceSectionLayout({ children }: LayoutProps<"/stima-luce">) {
  return <div className={`${bungee.variable} contents`}>{children}</div>;
}
