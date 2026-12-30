import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fuentes latinas incluidas en el repo: el build no depende de Google Fonts.
const body = localFont({
  src: "./fonts/instrument-sans-latin.woff2",
  variable: "--font-body-loaded",
  weight: "400 600",
  style: "normal",
  display: "swap",
});

const display = localFont({
  src: "./fonts/schibsted-grotesk-latin.woff2",
  variable: "--font-display-loaded",
  weight: "500 700",
  style: "normal",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "./fonts/dm-mono-400-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/dm-mono-500-latin.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-outlier-loaded",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mi carrera · Gestión de Negocios",
  description: "Avance, minors y planificación de materias del plan L20",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
    apple: ["/icon.svg"],
  },
};

const themeInitScript = `
  try {
    const savedTheme = localStorage.getItem("malla-curricular:theme:v1");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = savedTheme ? savedTheme === "dark" : prefersDark;
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch {}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${body.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
