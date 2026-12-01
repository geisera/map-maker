export function createSampleSketch(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <rect width="1200" height="800" fill="#d7e0d4"/>
    <path d="M0 0h1200v800H0z" fill="#d9e3da"/>
    <path d="M171 336c21-99 96-153 182-167 52-83 158-101 231-42 85-55 206-22 237 73 91 5 152 77 147 161 57 77 24 179-41 215-40 83-145 98-220 69-87 55-192 33-237-28-89 16-185-37-196-117-83-19-130-91-103-164Z" fill="#c6c8a9" stroke="#525c4a" stroke-width="8"/>
    <path d="M286 405c91-58 126-102 181-95 54 7 82 66 139 52 51-12 75-73 152-53 47 12 74 53 130 49" fill="none" stroke="#727c62" stroke-width="5"/>
    <path d="M399 260c44 33 51 84 42 122m155-202c-15 58-4 99 30 127m169 99c-50 13-84 47-105 91m-306 24c51-12 81-2 111 33" fill="none" stroke="#8a9270" stroke-width="4" stroke-dasharray="9 10"/>
    <path d="M452 458c37-49 57-54 96-66 44-14 68-30 90-57 18 42 9 74-24 96-24 16-34 46-42 73-25 39-77 30-120-46Z" fill="none" stroke="#55756f" stroke-width="9"/>
    <g fill="#7c8665" stroke="#4e5948" stroke-width="4">
      <path d="m285 347 36-83 36 83h-24l31 54h-87l31-54z"/>
      <path d="m354 311 31-72 31 72h-20l26 45h-75l26-45z"/>
      <path d="m760 302 35-82 35 82h-23l29 50h-82l29-50z"/>
      <path d="m810 350 31-73 31 73h-20l27 46h-75l27-46z"/>
      <path d="m601 244 34-80 34 80h-22l28 47h-80l28-47z"/>
    </g>
    <g fill="#6f8061" stroke="#4c5c49" stroke-width="3">
      <circle cx="356" cy="505" r="17"/><circle cx="382" cy="515" r="17"/><circle cx="370" cy="488" r="17"/>
      <circle cx="695" cy="488" r="17"/><circle cx="721" cy="500" r="17"/><circle cx="709" cy="474" r="17"/>
      <circle cx="830" cy="454" r="17"/><circle cx="856" cy="466" r="17"/><circle cx="844" cy="440" r="17"/>
    </g>
    <g fill="#d9d0b4" stroke="#535c4b" stroke-width="5">
      <path d="M534 389h43v38h-43z"/><path d="M527 385h57l-28-25z"/><path d="M549 404h12v23h-12z"/>
      <path d="M324 541h33v28h-33z"/><path d="M318 538h45l-22-20z"/>
    </g>
    <g fill="none" stroke="#59634f" stroke-width="4">
      <path d="M945 172v104m-25-81 25-23 25 23m-42 36 42-36"/>
      <circle cx="945" cy="224" r="52"/>
    </g>
    <g fill="#59634f" font-family="Georgia,serif" font-size="24" font-style="italic">
      <text x="278" y="607" transform="rotate(-13 278 607)">Oak…</text>
      <text x="575" y="148">North peak</text>
      <text x="792" y="621">The old woods</text>
      <text x="62" y="733" font-size="17">rough island study — 4th day of spring</text>
    </g>
    <path d="M75 110c119 9 151 35 225 28m641 557c69-35 104-37 171-27M50 520c53 3 82-8 119-35" fill="none" stroke="#697762" stroke-width="3" stroke-dasharray="4 11" opacity=".8"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
