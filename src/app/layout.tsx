import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { DIAGRAM_CSS } from './logic/style.ts'
import './globals.css'

export const metadata: Metadata = {
  title: 'RTTI class diagrams',
  description: 'Interactive UML class diagrams recovered from MSVC run-time type information.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%23155e75'/%3E%3Cpath d='M8 3 L12 8 H4 Z M7.3 8 H8.7 V13 H7.3 Z' fill='%23fff'/%3E%3C/svg%3E",
  },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

// Applied before first paint so a stored choice does not flash.
const THEME = "try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}"

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        <style dangerouslySetInnerHTML={{ __html: DIAGRAM_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
