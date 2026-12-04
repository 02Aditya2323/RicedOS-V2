// Folder and document icons for Files, drawn on a 64×64 grid in the same soft style as
// the app icons. Markup only, so React renders it and tools can preview it.

export type FolderEmblem = "none" | "home" | "downloads" | "documents" | "pictures" | "music" | "videos" | "desktop" | "code" | "system" | "temporary" | "kernel" | "root" | "public";
export type DocKind = "text" | "code" | "markdown" | "image" | "video" | "audio" | "pdf" | "archive" | "binary" | "database" | "package" | "font" | "web" | "device" | "unknown";

export interface FileVisual { kind: "folder"; emblem: FolderEmblem; link?: boolean }
export interface DocVisual { kind: DocKind; label: string; color: string; ink: string; link?: boolean }

const BADGES: Record<string, [label: string, color: string, ink?: string]> = {
  js: ["JS", "#f0c93a", "#2b2400"], mjs: ["JS", "#f0c93a", "#2b2400"], cjs: ["JS", "#f0c93a", "#2b2400"], jsx: ["JSX", "#5ad3f0", "#06222b"],
  ts: ["TS", "#3178c6"], tsx: ["TSX", "#3178c6"], py: ["PY", "#3b7bbf"], c: ["C", "#5c6bc0"], h: ["H", "#7e57c2"],
  cpp: ["C++", "#00599c"], cc: ["C++", "#00599c"], hpp: ["H++", "#7e57c2"], rs: ["RS", "#c4532d"], go: ["GO", "#00a7d0"],
  java: ["JAVA", "#e76f00"], kt: ["KT", "#8f63e8"], rb: ["RB", "#cc342d"], php: ["PHP", "#6f73b4"], lua: ["LUA", "#2c2d72"],
  sh: ["SH", "#43a047"], bash: ["SH", "#43a047"], zsh: ["SH", "#43a047"], fish: ["SH", "#43a047"], pl: ["PL", "#3d6a8e"],
  sql: ["SQL", "#d17a00"], json: ["{ }", "#8d6e63"], yml: ["YML", "#cb4b4b"], yaml: ["YML", "#cb4b4b"], toml: ["TOML", "#9c4221"],
  xml: ["XML", "#f08b2c"], ini: ["INI", "#607d8b"], conf: ["CONF", "#607d8b"], cfg: ["CFG", "#607d8b"], env: ["ENV", "#607d8b"],
  css: ["CSS", "#2b6de8"], scss: ["SCSS", "#c6538c"], vue: ["VUE", "#3fb27f"], svelte: ["SV", "#ff3e00"], asm: ["ASM", "#6d4c41"],
  s: ["ASM", "#6d4c41"], make: ["MAKE", "#6d7a8a"], mk: ["MAKE", "#6d7a8a"], dockerfile: ["DOCK", "#2496ed"], diff: ["DIFF", "#5e8d3a"], patch: ["DIFF", "#5e8d3a"],
};
const KINDS: Record<string, DocKind> = {};
for (const ext of ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "svg", "tif", "tiff"]) KINDS[ext] = "image";
for (const ext of ["mp4", "webm", "mkv", "mov", "m4v", "avi", "ogv"]) KINDS[ext] = "video";
for (const ext of ["mp3", "wav", "ogg", "oga", "flac", "m4a", "aac", "opus"]) KINDS[ext] = "audio";
for (const ext of ["zip", "tar", "gz", "tgz", "xz", "bz2", "7z", "rar", "zst", "lz4", "ricedos"]) KINDS[ext] = "archive";
for (const ext of ["db", "sqlite", "sqlite3", "db3"]) KINDS[ext] = "database";
for (const ext of ["deb", "rpm", "apk", "whl"]) KINDS[ext] = "package";
for (const ext of ["ttf", "otf", "woff", "woff2"]) KINDS[ext] = "font";
for (const ext of ["html", "htm"]) KINDS[ext] = "web";
for (const ext of ["md", "markdown", "rst"]) KINDS[ext] = "markdown";
for (const ext of ["txt", "log", "csv", "tsv", "nfo"]) KINDS[ext] = "text";
for (const ext of ["so", "o", "a", "bin", "exe", "elf", "pyc", "class", "wasm"]) KINDS[ext] = "binary";
KINDS.pdf = "pdf";

const NAMED_FOLDERS: Record<string, FolderEmblem> = {
  "/home/user": "home", "/root": "home", "/": "root", "/tmp": "temporary", "/etc": "system", "/proc": "kernel", "/sys": "kernel",
  "/dev": "kernel", "/usr": "system", "/var": "system", "/srv": "public",
};
const FOLDER_NAMES: Record<string, FolderEmblem> = {
  downloads: "downloads", documents: "documents", docs: "documents", pictures: "pictures", photos: "pictures", images: "pictures",
  music: "music", videos: "videos", movies: "videos", desktop: "desktop", projects: "code", code: "code", src: "code", dev: "code",
  public: "public", www: "public", site: "public",
};

export function folderVisual(path: string, link = false): FileVisual {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  return { kind: "folder", emblem: NAMED_FOLDERS[path] ?? FOLDER_NAMES[name] ?? "none", link };
}

export function docVisual(name: string, options: { link?: boolean; executable?: boolean; path?: string } = {}): DocVisual {
  const lower = name.toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop()! : lower === "makefile" ? "make" : lower === "dockerfile" ? "dockerfile" : "";
  const badge = BADGES[ext];
  if (options.path?.startsWith("/dev/")) return { kind: "device", label: "", color: "#64748b", ink: "#fff", link: options.link };
  if (badge) return { kind: "code", label: badge[0], color: badge[1], ink: badge[2] ?? "#fff", link: options.link };
  const kind = KINDS[ext] ?? (options.executable ? "binary" : !ext && /^(readme|license|copying|changelog|authors)/.test(lower) ? "text" : "unknown");
  const colors: Record<DocKind, string> = {
    text: "#8b93a7", code: "#6b7280", markdown: "#546e7a", image: "#e86f9a", video: "#8b5cf6", audio: "#ec4899", pdf: "#e5484d",
    archive: "#a47148", binary: "#2b3042", database: "#3f9f5c", package: "#e87a2c", font: "#6366f1", web: "#e44d26", device: "#64748b", unknown: "#8b93a7",
  };
  const labels: Partial<Record<DocKind, string>> = { pdf: "PDF", markdown: "MD", web: "HTML", font: "Aa", package: ext.toUpperCase() };
  return { kind, label: labels[kind] ?? "", color: colors[kind], ink: "#fff", link: options.link };
}

// ---- Markup -----------------------------------------------------------------------------

const EMBLEMS: Record<Exclude<FolderEmblem, "none">, string> = {
  home: '<path d="M25 41v-7.5l7-6 7 6V41h-4.5v-5h-5v5Z"/>',
  downloads: '<path d="M32 27v10m-5-4.5 5 5 5-5M26 42h12" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  documents: '<path d="M27 26.5h7l4 4V42H27Z"/><path d="M29.5 34h6M29.5 37.5h6" fill="none" stroke-width="1.6" stroke-linecap="round" opacity=".5"/>',
  pictures: '<rect x="25" y="28" width="14" height="12" rx="2"/><path d="m26.5 38.5 4-4.5 2.5 2.5 2-2 3 4Z" opacity=".55"/>',
  music: '<path d="M30 39.5a2.5 2.5 0 1 1-1.5-2.3V28l9-2v10.5a2.5 2.5 0 1 1-1.5-2.3V29.6l-6 1.4Z"/>',
  videos: '<rect x="25" y="28.5" width="14" height="11" rx="2"/><path d="M30.5 31.2v5.6l4.5-2.8Z" opacity=".5"/>',
  desktop: '<rect x="24.5" y="27.5" width="15" height="10" rx="1.5"/><path d="M29 41h6" fill="none" stroke-width="2" stroke-linecap="round"/>',
  code: '<path d="m28.5 30.5-4 4 4 4m7-8 4 4-4 4m-2-10-3 12" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  system: '<circle cx="32" cy="34.5" r="3.2" fill="none" stroke-width="2.4"/><path d="M32 27.5v2.2m0 9.6v2.2m7-7h-2.2m-9.6 0H25m11.9-4.9-1.6 1.6m-6.6 6.6-1.6 1.6m9.8 0-1.6-1.6m-6.6-6.6-1.6-1.6" fill="none" stroke-width="2" stroke-linecap="round"/>',
  temporary: '<circle cx="32" cy="34.5" r="6.5" fill="none" stroke-width="2.2"/><path d="M32 31v3.8l2.5 1.6" fill="none" stroke-width="2.2" stroke-linecap="round"/>',
  kernel: '<rect x="26.5" y="29" width="11" height="11" rx="2"/><path d="M29 27v2m6-2v2m-6 11v2m6-2v2m-10.5-9h2m11 0h2m-15 5h2m11 0h2" fill="none" stroke-width="1.6" stroke-linecap="round"/>',
  root: '<rect x="24.5" y="30" width="15" height="9" rx="2"/><circle cx="35.5" cy="34.5" r="1.1" opacity=".45"/>',
  public: '<circle cx="32" cy="34.5" r="6.5" fill="none" stroke-width="2"/><path d="M25.5 34.5h13M32 28c-2.5 3.5-2.5 9.5 0 13m0-13c2.5 3.5 2.5 9.5 0 13" fill="none" stroke-width="1.6"/>',
};

const LINK_BADGE = '<g transform="translate(4 40)"><circle cx="9" cy="9" r="8.5" fill="#fff" stroke="#1c2233" stroke-opacity=".15"/><path d="M6 12.5c0-4 2.5-6 6.5-6m-2.5-2.5 2.5 2.5-2.5 2.5" fill="none" stroke="#1c2233" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>';

export function folderMarkup(visual: FileVisual, uid: string) {
  const id = (s: string) => `${uid}-${s}`;
  const emblem = visual.emblem === "none" ? "" : `<g fill="#2f74c8" stroke="#2f74c8" fill-opacity=".55" stroke-opacity=".55">${EMBLEMS[visual.emblem]}</g>`;
  return `
    <defs>
      <linearGradient id="${id("back")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5eaaf3"/><stop offset="1" stop-color="#3c88da"/></linearGradient>
      <linearGradient id="${id("front")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93cdfc"/><stop offset="1" stop-color="#6ab2f7"/></linearGradient>
      <filter id="${id("s")}" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-color="#06101f" flood-opacity=".35"/></filter>
    </defs>
    <g filter="url(#${id("s")})">
      <path d="M6 15.5A3.5 3.5 0 0 1 9.5 12h13.2a3 3 0 0 1 2.1.9l4 4h25.7a3.5 3.5 0 0 1 3.5 3.5V50H6Z" fill="url(#${id("back")})"/>
      <path d="M6 23.5A3.5 3.5 0 0 1 9.5 20h45a3.5 3.5 0 0 1 3.5 3.5V49a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4Z" fill="url(#${id("front")})"/>
      <path d="M9.5 20.6h45" stroke="#fff" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round"/>
      ${emblem}
    </g>
    ${visual.link ? LINK_BADGE : ""}`;
}

const PAGE = "M15 5h24.5L51 16.5V56a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z";

export function docMarkup(visual: DocVisual, uid: string) {
  const id = (s: string) => `${uid}-${s}`;
  const dark = visual.kind === "binary";
  const paper = dark ? ["#3a4058", "#262b3d"] : ["#ffffff", "#e9edf4"];
  const lines = (color: string, from = 26, count = 5) => Array.from({ length: count }, (_, i) =>
    `<rect x="18" y="${from + i * 5.5}" width="${i === count - 1 ? 14 : 27}" height="2.2" rx="1.1" fill="${color}"/>`).join("");
  let art = "";
  switch (visual.kind) {
    case "text": case "unknown": case "device":
      art = visual.kind === "device" ? `<rect x="22" y="27" width="20" height="16" rx="3" fill="#64748b"/><path d="M25 25v2m5-2v2m5-2v2m5-2v2M25 43v2m5-2v2m5-2v2m5-2v2" stroke="#64748b" stroke-width="1.6" stroke-linecap="round"/>` : visual.kind === "text" ? lines("#c5ccd9") : "";
      break;
    case "code":
      art = `${lines("#d3d9e4", 18, 3)}<rect x="15.5" y="38" width="33" height="13" rx="3.5" fill="${visual.color}"/>` +
        `<text x="32" y="47.6" text-anchor="middle" font-family="Inter Variable, Inter, system-ui, sans-serif" font-weight="800" font-size="${visual.label.length > 3 ? 7.2 : 8.6}" fill="${visual.ink}" letter-spacing=".2">${visual.label}</text>`;
      break;
    case "markdown": case "pdf": case "web": case "package": case "font":
      art = (visual.kind === "pdf" ? `<path d="M12 8a3 3 0 0 1 3-3h24.5L46 11.5H12Z" fill="${visual.color}" opacity=".9"/>` : "") + lines("#d3d9e4", visual.kind === "pdf" ? 18 : 18, 3) +
        `<rect x="15.5" y="38" width="33" height="13" rx="3.5" fill="${visual.color}"/>` +
        `<text x="32" y="47.6" text-anchor="middle" font-family="Inter Variable, Inter, system-ui, sans-serif" font-weight="800" font-size="${visual.label.length > 3 ? 7.2 : 8.6}" fill="#fff">${visual.label}</text>`;
      break;
    case "image":
      art = `<defs><clipPath id="${id("pic")}"><rect x="17" y="22" width="30" height="26" rx="3"/></clipPath></defs><g clip-path="url(#${id("pic")})"><rect x="17" y="22" width="30" height="26" fill="#cde8ff"/><path d="M15 48l10-12 6 6 5-5 13 11Z" fill="#e86f9a"/><circle cx="40" cy="29" r="3.2" fill="#ffb86b"/></g>`;
      break;
    case "video":
      art = `<rect x="17" y="24" width="30" height="22" rx="4" fill="${visual.color}"/><path d="M29 30.5v9l7.5-4.5Z" fill="#fff"/>`;
      break;
    case "audio":
      art = `<circle cx="32" cy="36" r="12" fill="${visual.color}"/><path d="M29.5 41a2.3 2.3 0 1 1-1.3-2.1V30l8-1.8v9.6a2.3 2.3 0 1 1-1.3-2.1v-5.2l-5.4 1.2Z" fill="#fff"/>`;
      break;
    case "archive":
      art = `<rect x="28.5" y="5" width="7" height="34" fill="${visual.color}" opacity=".85"/>${Array.from({ length: 6 }, (_, i) => `<rect x="${i % 2 ? 31.5 : 28.5}" y="${7 + i * 5}" width="4" height="2.5" fill="#fff" opacity=".85"/>`).join("")}<rect x="27" y="38" width="10" height="11" rx="2.5" fill="${visual.color}"/><rect x="30" y="41" width="4" height="4" rx="1" fill="#fff" opacity=".8"/>`;
      break;
    case "binary":
      art = `<path d="m20 30 6 5-6 5" fill="none" stroke="#7ee787" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="29" y="38" width="13" height="2.6" rx="1.3" fill="#c9d1e8"/>`;
      break;
    case "database":
      art = `<path d="M21 26v16c0 2.4 4.9 4.4 11 4.4s11-2 11-4.4V26" fill="${visual.color}"/><ellipse cx="32" cy="26" rx="11" ry="4.4" fill="#8fe0a3"/><path d="M21 34c0 2.4 4.9 4.4 11 4.4s11-2 11-4.4" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.4"/>`;
      break;
  }
  return `
    <defs>
      <linearGradient id="${id("paper")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${paper[0]}"/><stop offset="1" stop-color="${paper[1]}"/></linearGradient>
      <filter id="${id("s")}" x="-15%" y="-10%" width="130%" height="125%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-color="#06101f" flood-opacity=".35"/></filter>
    </defs>
    <g filter="url(#${id("s")})">
      <path d="${PAGE}" fill="url(#${id("paper")})"/>
      <path d="M39.5 5v8.5a3 3 0 0 0 3 3H51" fill="${dark ? "#4a5170" : "#d5dbe6"}"/>
      ${art}
    </g>
    ${visual.link ? LINK_BADGE : ""}`;
}
