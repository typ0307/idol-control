import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const [, , version, inputPath, outputPath] = process.argv;

const META = {
  gemini: {
    label: "Gemini Ver.",
    badge: "✨ Gemini",
    accent: "#38bdf8",
    saveKey: "mobDefenseSave_gemini",
  },
  chatgpt: {
    label: "ChatGPT Ver.",
    badge: "⚡ ChatGPT",
    accent: "#fbbf24",
    saveKey: "mobDefenseSave_chatgpt",
  },
};

if (!META[version] || !inputPath || !outputPath) {
  console.error("Usage: node scripts/sync-version.mjs <gemini|chatgpt> <input.html> <output.html>");
  process.exit(1);
}

const info = META[version];
let html = fs.readFileSync(inputPath, "utf8");

// 1. Version-isolated localStorage save key
const saveKeyCount = (html.match(/"mobDefenseSave"/g) || []).length;
if (saveKeyCount === 0) {
  throw new Error(`Expected "mobDefenseSave" key in ${inputPath}`);
}
html = html.replaceAll('"mobDefenseSave"', `"${info.saveKey}"`);

// 2. Update title, canonical, og:url, JSON-LD url for subpath
const subUrl = `https://idol-control.vercel.app/${version}/`;
html = html.replace(
  /<title>([^<]+)<\/title>/,
  `<title>$1 [${info.label}]</title>`
);
html = html.replace(
  '<link rel="canonical" href="https://idol-control.vercel.app/">',
  `<link rel="canonical" href="${subUrl}">`
);
html = html.replace(
  '<meta property="og:url" content="https://idol-control.vercel.app/">',
  `<meta property="og:url" content="${subUrl}">`
);
html = html.replace(
  '"url": "https://idol-control.vercel.app/"',
  `"url": "${subUrl}"`
);

// 3. Inject non-intrusive back-to-version-selector button (visible on lobby/pause/over, hidden in combat)
const switchCss = `
  /* 버전 선택 복귀 버튼 (전투 중 자동 숨김) */
  #verSwitchBtn { position:fixed; top:max(8px,env(safe-area-inset-top)); left:50%; transform:translateX(-50%);
    z-index:9999; display:inline-flex; align-items:center; gap:6px; padding:5px 13px; border-radius:999px;
    background:rgba(12,20,44,.82); color:#fff; border:1.5px solid rgba(255,255,255,.35);
    font:800 12px/1.2 "Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif; text-decoration:none;
    backdrop-filter:blur(8px); box-shadow:0 4px 16px rgba(0,0,0,.35); white-space:nowrap;
    transition:transform .12s, background .15s, border-color .15s; }
  #verSwitchBtn:hover { background:rgba(20,34,74,.95); border-color:${info.accent}; }
  #verSwitchBtn:active { transform:translateX(-50%) scale(.96); }
  #verSwitchBtn b { color:${info.accent}; font-weight:900; }
  body:has(#overlay.hidden) #verSwitchBtn { display:none !important; }
  @media (max-width:640px) {
    .lobbyHead { padding-top:max(42px, calc(34px + env(safe-area-inset-top))) !important; }
    .launch { padding-top:max(44px, calc(36px + env(safe-area-inset-top))) !important; }
  }
</style>`;

const switchHtml = `<a id="verSwitchBtn" href="/" title="다른 버전으로 전환">← 버전 선택 <b>${info.badge}</b></a>
<script>try{localStorage.setItem("idolControlLastVersion","${version}");}catch(e){}</script>
</body>`;

if (!html.includes("</style>") || !html.includes("</body>")) {
  throw new Error(`Malformed HTML structure in ${inputPath}`);
}

// Guard against duplicate injection if already transformed
if (!html.includes('id="verSwitchBtn"')) {
  html = html.replace("</style>", switchCss);
  html = html.replace("</body>", switchHtml);
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, html, "utf8");

// 4. Verify module JS syntax & SPRITE_DATA integrity
const modMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!modMatch) {
  throw new Error(`Module script missing in ${outputPath}`);
}
const tmpCheck = path.join(path.dirname(outputPath), `.check-${version}.mjs`);
try {
  fs.writeFileSync(tmpCheck, modMatch[1], "utf8");
  execFileSync(process.execPath, ["--check", tmpCheck], { stdio: "pipe" });
} finally {
  if (fs.existsSync(tmpCheck)) fs.unlinkSync(tmpCheck);
}

const sdMatch = modMatch[1].match(/const SPRITE_DATA=(\{[^\r\n]+\});/);
if (!sdMatch) {
  throw new Error(`SPRITE_DATA missing in ${outputPath}`);
}
const spriteCount = Object.keys(JSON.parse(sdMatch[1])).length;

console.log(
  `Synced ${version} -> ${outputPath} (${html.length} bytes, saveKey=${info.saveKey}, replaced=${saveKeyCount}, sprites=${spriteCount})`
);
