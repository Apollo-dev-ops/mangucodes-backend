import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import type { PropsWithChildren } from "react";

/**
 * Sets the stored theme before first paint so web never flashes the wrong palette.
 * Keep the two fallback colours in sync with theme.config.js background tokens.
 */
const BOOT_THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('mangucodes.theme.preference.v1');if(s!=='light'&&s!=='dark'){s=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}var d=document.documentElement;d.dataset.theme=s;d.classList.toggle('dark',s==='dark');d.classList.toggle('reduce-motion',localStorage.getItem('mangucodes.reduce-motion.v1')==='1');d.style.colorScheme=s;d.style.backgroundColor=s==='dark'?'#0F1115':'#F7F6F1';}catch(e){}})();`;

export default function Root({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="theme-color" content="#F7F6F1" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0F1115" media="(prefers-color-scheme: dark)" />
        <ScrollViewStyleReset />
        {headNodes}
        <script dangerouslySetInnerHTML={{ __html: BOOT_THEME_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: `html,body{overflow-x:clip;} body{background-color:#F7F6F1;} html[data-theme="dark"] body{background-color:#0F1115;} *:focus-visible{outline:2px solid currentColor;outline-offset:2px;} @media (prefers-reduced-motion: reduce){*{animation-duration:0.01ms !important;animation-iteration-count:1 !important;transition-duration:0.01ms !important;scroll-behavior:auto !important;}} html.reduce-motion *,html.reduce-motion *::before,html.reduce-motion *::after{animation-duration:0.01ms !important;animation-iteration-count:1 !important;transition-duration:0.01ms !important;scroll-behavior:auto !important;}` }} />
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
