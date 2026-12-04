// Curated Debian 10 (i386) packages for the Software app. `check` is the command the
// app looks for after installing; `packages` is what apt installs.
export type Category = "Developer" | "Languages" | "Utilities" | "Network" | "Fun";
export interface CatalogEntry { id: string; name: string; packages: string[]; category: Category; description: string; large?: boolean; try?: string }

export const CATALOG: CatalogEntry[] = [
  { id: "git", name: "Git", packages: ["git"], category: "Developer", description: "Version control. Clone repositories and commit from Code's Git panel.", try: "git --version" },
  { id: "htop", name: "htop", packages: ["htop"], category: "Developer", description: "Interactive process viewer for the terminal.", try: "htop" },
  { id: "tmux", name: "tmux", packages: ["tmux"], category: "Developer", description: "Terminal multiplexer: split panes and keep sessions running.", try: "tmux" },
  { id: "jq", name: "jq", packages: ["jq"], category: "Developer", description: "Slice, filter and pretty-print JSON on the command line.", try: "echo '{\"rice\":\"os\"}' | jq ." },
  { id: "ripgrep", name: "ripgrep", packages: ["ripgrep"], category: "Developer", description: "Very fast recursive search (rg).", try: "rg --version" },
  { id: "tree", name: "tree", packages: ["tree"], category: "Developer", description: "Show folders as an indented tree.", try: "tree -L 2 ~" },
  { id: "sqlite3", name: "SQLite CLI", packages: ["sqlite3"], category: "Developer", description: "The sqlite3 shell. Pairs with SQLite Studio on the desktop.", try: "sqlite3 --version" },
  { id: "nano", name: "nano", packages: ["nano"], category: "Developer", description: "A friendly terminal text editor.", try: "nano" },
  { id: "neovim", name: "Neovim", packages: ["neovim"], category: "Developer", description: "Modern Vim, ready for your rice.", try: "nvim" },
  { id: "gpp", name: "C++ compiler", packages: ["g++"], category: "Developer", description: "g++ 8 (gcc and make are already installed).", try: "g++ --version" },
  { id: "gdb", name: "GDB", packages: ["gdb"], category: "Developer", description: "The GNU debugger.", try: "gdb --version" },
  { id: "strace", name: "strace", packages: ["strace"], category: "Developer", description: "Trace the system calls a program makes.", try: "strace -c ls" },
  { id: "cmake", name: "CMake", packages: ["cmake"], category: "Developer", description: "Cross-platform build system generator.", try: "cmake --version" },
  { id: "pip", name: "pip and venv", packages: ["python3-pip", "python3-venv"], category: "Languages", description: "Install Python packages; create virtual environments.", try: "pip3 --version" },
  { id: "npm", name: "npm", packages: ["npm"], category: "Languages", description: "Package manager for the preinstalled Node.js 10.", try: "npm --version", large: true },
  { id: "go", name: "Go", packages: ["golang-go"], category: "Languages", description: "The Go toolchain (1.11).", try: "go version", large: true },
  { id: "rust", name: "Rust", packages: ["rustc", "cargo"], category: "Languages", description: "rustc and cargo from Debian.", try: "cargo --version", large: true },
  { id: "php", name: "PHP", packages: ["php-cli"], category: "Languages", description: "PHP 7.3 command line, with a built-in web server.", try: "php -S 0.0.0.0:8080" },
  { id: "lua", name: "Lua 5.3", packages: ["lua5.3"], category: "Languages", description: "Small, fast scripting language (LuaJIT is already installed).", try: "lua5.3" },
  { id: "wget", name: "wget", packages: ["wget"], category: "Utilities", description: "Download files from the web.", try: "wget --version | head -1" },
  { id: "p7zip", name: "7-Zip", packages: ["p7zip-full"], category: "Utilities", description: "Open .7z and most other archive formats.", try: "7z" },
  { id: "rsync", name: "rsync", packages: ["rsync"], category: "Utilities", description: "Fast, incremental file copying.", try: "rsync --version | head -1" },
  { id: "bc", name: "bc", packages: ["bc"], category: "Utilities", description: "Arbitrary-precision calculator.", try: "echo '2^100' | bc" },
  { id: "imagemagick", name: "ImageMagick", packages: ["imagemagick"], category: "Utilities", description: "Convert and edit images from the command line; view results in the Viewer.", try: "convert -version | head -1", large: true },
  { id: "poppler", name: "PDF tools", packages: ["poppler-utils"], category: "Utilities", description: "pdftotext, pdfinfo, pdfimages and friends.", try: "pdftotext -v" },
  { id: "exiftool", name: "ExifTool", packages: ["libimage-exiftool-perl"], category: "Utilities", description: "Read and edit photo metadata.", try: "exiftool -ver" },
  { id: "qrencode", name: "qrencode", packages: ["qrencode"], category: "Utilities", description: "Make QR codes, even as text art in the terminal.", try: "qrencode -t ansiutf8 https://example.com" },
  { id: "ssh", name: "OpenSSH client", packages: ["openssh-client"], category: "Network", description: "ssh, scp and sftp to other machines.", try: "ssh -V" },
  { id: "dnsutils", name: "dig", packages: ["dnsutils"], category: "Network", description: "DNS lookups with dig and nslookup.", try: "dig example.com +short" },
  { id: "nmap", name: "Nmap", packages: ["nmap"], category: "Network", description: "Network scanner. Scan only hosts you are allowed to.", try: "nmap --version" },
  { id: "whois", name: "whois", packages: ["whois"], category: "Network", description: "Look up domain registration records.", try: "whois example.com" },
  { id: "lynx", name: "Lynx", packages: ["lynx"], category: "Network", description: "Browse the web in the terminal.", try: "lynx https://example.com" },
  { id: "w3m", name: "w3m", packages: ["w3m"], category: "Network", description: "Text-mode web browser with tables and tabs.", try: "w3m https://example.com" },
  { id: "aria2", name: "aria2", packages: ["aria2"], category: "Network", description: "Multi-connection downloader.", try: "aria2c --version | head -1" },
  { id: "irssi", name: "irssi", packages: ["irssi"], category: "Network", description: "Chat on IRC from the terminal.", try: "irssi" },
  { id: "neofetch", name: "neofetch", packages: ["neofetch"], category: "Fun", description: "The classic system summary for rice screenshots.", try: "neofetch" },
  { id: "cmatrix", name: "cmatrix", packages: ["cmatrix"], category: "Fun", description: "Digital rain, Matrix style.", try: "cmatrix" },
  { id: "sl", name: "sl", packages: ["sl"], category: "Fun", description: "A steam locomotive for when you mistype ls.", try: "sl" },
  { id: "figlet", name: "FIGlet and toilet", packages: ["figlet", "toilet"], category: "Fun", description: "Big text banners.", try: "figlet RicedOS" },
  { id: "fortune", name: "fortune", packages: ["fortune-mod", "fortunes-min"], category: "Fun", description: "Random quotes. Try fortune | cowsay.", try: "fortune | cowsay" },
  { id: "lolcat", name: "lolcat", packages: ["lolcat"], category: "Fun", description: "Rainbow-coloured output.", try: "ricefetch | lolcat" },
  { id: "bastet", name: "Bastet", packages: ["bastet"], category: "Fun", description: "Tetris in the terminal (the evil version).", try: "bastet" },
  { id: "ninvaders", name: "nInvaders", packages: ["ninvaders"], category: "Fun", description: "Space Invaders in ncurses.", try: "ninvaders" },
  { id: "moonbuggy", name: "Moon Buggy", packages: ["moon-buggy"], category: "Fun", description: "Drive across the moon, jump the craters.", try: "moon-buggy" },
];

export const CATEGORIES: Category[] = ["Developer", "Languages", "Utilities", "Network", "Fun"];
export const CATEGORY_TINT: Record<Category, string> = {
  Developer: "#ab9cff", Languages: "#82aaff", Utilities: "#6fdccb", Network: "#ffb366", Fun: "#f49ac0",
};
