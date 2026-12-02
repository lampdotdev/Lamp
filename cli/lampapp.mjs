// A Lamp app file (`.lampapp`, what Lamp's Share… makes and a lamp.dev link carries): a zip of the app's own files and
// lamp-app.json, which says what it is, with none of Lamp's own files in it (the Mac that opens it writes its own).
// Unpacked into a folder lamp runs; Lamp's app reads the same file with its review and checks (`Sharing.open`).

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";
import { Problem, RESOURCES, manifestOf, projectOf, stateOf } from "./state.mjs";
import { LIMITS, nameOf, zipOf } from "./share.mjs";
import { isID } from "../site/lib/shared-wishes.js";
import { ignoredFor, ignoredIn } from "./ignore.mjs";

// What a Lamp app file may hold, written once in Resources/share-rules.json, which Lamp's app reads too (`ShareRules`):
// the sizes another Lamp opens, the names a license goes by, and the shapes of keys a shared file never carries.
const RULES = JSON.parse(readFileSync(join(RESOURCES, "share-rules.json"), "utf8"));
export const MAX_FILES = RULES.limits.files, MAX_UNPACKED = RULES.limits.unpackedBytes, MAX_ARCHIVE = RULES.limits.archiveBytes;

/**
 * The files of a zip, by path: each a regular file's bytes, in the folder it names. A path that leaves the folder, a
 * link, or a file packed some way other than stored or deflated isn't taken; nor is a zip bigger than a Lamp app file
 * is let be, unpacked or not.
 */
export function unzipped(zip) {
  if (zip.length > MAX_ARCHIVE) throw new Problem("it's bigger than a Lamp app file is let be");
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--) if (zip.readUInt32LE(at) === 0x06054b50) { end = at; break; }
  if (end < 0) throw new Problem("it isn't a Lamp app file: it isn't a zip");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16), total = 0;
  if (count > MAX_FILES) throw new Problem(`it holds more than a Lamp app would (over ${MAX_FILES} files)`);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Problem("it isn't a Lamp app file: its zip can't be read");
    const method = zip.readUInt16LE(at + 10), packed = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28), extra = zip.readUInt16LE(at + 30), comment = zip.readUInt16LE(at + 32);
    const unix = zip.readUInt32LE(at + 38) >>> 16, local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extra + comment;
    // A folder is made with its files, and a Mac's own records (__MACOSX, .DS_Store) aren't the app's.
    if (name.endsWith("/") || name.startsWith("__MACOSX/") || basename(name) === ".DS_Store") continue;
    const parts = name.split("/");
    if (name.startsWith("/") || name.includes("\\") || parts.some((part) => part === ".." || part === "" || part === ".")) throw new Problem(`it names a file outside its folder (${name})`);
    if ((unix & 0o170000) === 0o120000) continue;
    total += size;
    if (total > MAX_UNPACKED) throw new Problem("it holds more than a Lamp app would (over 256 MB unpacked)");
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28), data = zip.subarray(start, start + packed);
    const bytes = method === 0 ? Buffer.from(data) : method === 8 ? inflateRawSync(data, { maxOutputLength: size + 1 }) : null;
    if (!bytes || bytes.length !== size) throw new Problem(`it holds a file lamp can't unpack (${name})`);
    files.set(name, bytes);
  }
  return files;
}

/**
 * Unpacks a Lamp app file into `folder` (a new folder beside the file, named for it, when none is given), and answers
 * what the folder is to lamp. The folder must be new or empty: nothing of anyone's is written over. A file of a kind
 * lamp doesn't run is unpacked all the same, with the reason, so it can be opened in Lamp's app.
 */
export function unpack(file, folder = null) {
  const path = resolve(file);
  let zip;
  try { zip = readFileSync(path); } catch { throw new Problem(`${path} can't be read`); }
  const files = unzipped(zip);
  // A file Lamp made holds its app at its top, or (from some Macs) inside one folder.
  const tops = new Set([...files.keys()].map((name) => name.split("/")[0]));
  const inner = !files.has("lamp-app.json") && tops.size === 1 && files.has(`${[...tops][0]}/lamp-app.json`) ? `${[...tops][0]}/` : "";
  if (!files.has(`${inner}lamp-app.json`)) throw new Problem("it isn't a Lamp app file: it has no lamp-app.json");
  const target = resolve(folder ?? join(dirname(path), basename(path).replace(/\.lampapp$/i, "")));
  if (existsSync(target) && readdirSync(target).length) throw new Problem(`${target} already has things in it`);
  for (const [name, bytes] of files) {
    if (!name.startsWith(inner)) continue;
    const out = join(target, ...name.slice(inner.length).split("/"));
    if (!out.startsWith(target + sep)) continue;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, bytes);
  }
  const manifest = manifestOf(target);
  let project = null, refused = null;
  try { project = projectOf(target); } catch (error) { if (!(error instanceof Problem)) throw error; refused = error.message; }
  return { folder: target, name: typeof manifest?.name === "string" ? manifest.name : basename(target), project, refused };
}

// MARK: Making one

// Lamp's own files beside a page, by their path in the page: the Mac that opens the file writes its own
// (`GameFiles.isLamps`, `ScreenFiles.isLamps`).
const GAME_LAMPS = (path) => ["lamp-game.js", "lamp.js", "lamp-controllers.js", "lamp-phaser.js", "lamp-device.js", "lamp-build.js"].includes(path)
  || path.startsWith("phaser/") || path.startsWith("three/");
const SCREEN_LAMPS = (path) => path === "lamp.js";
// Lamp's own record of an app, beside a page at a folder's top that has no `.lamp-wish/` (a page lamp made): it goes as
// itself, never in the page. Anything else there, an Assets/ or an icon.png included, is the page's.
const WISH_FILES = new Set(["APP.md", "about.json", "icon.json", "icon-glass.json", "icon-art.png", "credits.json", "lamp-app.json", "capabilities.json"]);
// The hidden files at a page's top that a web server reads, which go with a site (`ScreenFiles.servedHidden`).
const SERVED_HIDDEN = new Set([".nojekyll", ".well-known"]);
// The Mac app's own Swift beside Lamp's (`Template`'s support files), which stays behind.
const SWIFT_LAMPS = new Set(["LampSupport.swift", "LampScene.swift", "LampWidgetSupport.swift", "LampShareSupport.swift"]);

// Shapes of keys and tokens whoever's they are (`ShareCheck.tokenShapes`).
const TOKEN_SHAPES = RULES.tokenShapes.map((shape) => new RegExp(shape.pattern));

/** A license text by its name (`Credits.isLicenceFile`): LICENSE, LICENCE, COPYING, NOTICE or UNLICENSE, never code. */
export function isLicenceFile(path) {
  if (typeof path !== "string" || !path || path.startsWith("/") || path.split("/").some((part) => !part || part === ".." || part === ".")) return false;
  const name = path.split("/").pop(), dot = name.lastIndexOf("."), ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const rules = RULES.licenseFiles;
  return rules.startsWith.some((start) => name.toUpperCase().startsWith(start))
    && ext.length <= rules.longestExtension && /^[a-z0-9]*$/.test(ext) && !rules.neverExtensions.includes(ext);
}

/**
 * Whether a license expression gives no license (`ShareCheck.licence` is `.none`): nothing said, or an expression that
 * isn't one (SPDX ids joined by AND, OR and WITH, in brackets as needed). Any id, known or not, is a license its
 * author chose.
 */
export function noLicense(expression) {
  const text = String(expression ?? "").trim();
  if (!text) return true;
  const tokens = text.match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;
  const word = (token) => token?.toUpperCase();
  const term = () => {
    const token = tokens[at++];
    if (token === undefined) return false;
    if (token === "(") { if (!or() || tokens[at] !== ")") return false; at++; }
    else if (["AND", "OR", "WITH", ")"].includes(word(token))) return false;
    // An exception only loosens a license: the license itself is what's read.
    while (word(tokens[at]) === "WITH") { at++; const exception = tokens[at++]; if (exception === undefined || exception === "(" || exception === ")") return false; }
    return true;
  };
  const and = () => { if (!term()) return false; while (word(tokens[at]) === "AND") { at++; if (!term()) return false; } return true; };
  const or = () => { if (!and()) return false; while (word(tokens[at]) === "OR") { at++; if (!and()) return false; } return true; };
  return !(or() && at === tokens.length);
}

/**
 * What an app declares, as Lamp reads it (`Template.Capabilities.checked`): only what passes each field's check, and
 * null where nothing does, so a file carries nothing Lamp wouldn't write into an app's Info.plist.
 */
export function checkedCapabilities(said) {
  if (!said || typeof said !== "object" || Array.isArray(said)) return null;
  const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
  const modes = ["audio", "location", "fetch", "processing", "remote-notification", "bluetooth-central", "bluetooth-peripheral", "external-accessory", "nearby-interaction", "voip"];
  const kinds = [];
  for (const entry of list(said.opens)) {
    let name = entry.trim().toLowerCase();
    if (name.startsWith(".") && name.length > 1) name = name.slice(1);
    const plain = /^[a-z0-9]{1,16}$/.test(name), identifier = name.includes(".") && /^[a-z0-9][a-z0-9.-]{2,80}$/.test(name);
    if ((plain || identifier) && !kinds.includes(name) && kinds.length < 40) kinds.push(name);
  }
  const reason = typeof said.localNetwork === "string" ? said.localNetwork.trim() : "";
  const checked = {
    ...Object.fromEntries(["healthkit", "nfc", "siri", "background", "icloud", "weather", "homekit", "timeSensitive", "game"].filter((key) => said[key] === true).map((key) => [key, true])),
    backgroundModes: list(said.backgroundModes).filter((mode) => modes.includes(mode)),
    bonjourServices: list(said.bonjourServices).filter((service) => /^_[A-Za-z0-9-]{1,15}\._(tcp|udp)$/.test(service)),
    backgroundTasks: list(said.backgroundTasks).filter((task) => /^[A-Za-z0-9._-]+$/.test(task)),
    opens: kinds,
    ...(reason && [...reason].length <= 150 && /^[\p{L}\p{N} .,;:!?'’()–-]+$/u.test(reason) ? { localNetwork: reason } : {}),
  };
  for (const key of ["backgroundModes", "bonjourServices", "backgroundTasks", "opens"]) if (!checked[key].length) delete checked[key];
  return Object.keys(checked).length ? checked : null;
}

/**
 * What's new in each release, for the app's What's New in the copies made from it (`WishReleases.forApp`): those Lamp's
 * app recorded for a folder it made, those a file brought it, and those a file lamp unpacked brought (its releases.json),
 * newest first, each once, checked as the site checks them.
 */
function releasesOf(app) {
  const read = (path) => { try { const list = JSON.parse(readFileSync(path, "utf8")); return Array.isArray(list) ? list : []; } catch { return []; } };
  const tidy = (line) => String(line).split(/\s+/).join(" ").replace(/^[•\-*· ]+|[•\-*· ]+$/g, "").slice(0, LIMITS.releaseLine);
  const seen = new Set(), soon = Date.now() + 86_400_000;
  return [...read(join(app, ".lamp", "releases.json")), ...read(join(app, ".lamp", "releases-received.json")), ...read(join(app, "releases.json"))]
    .map((entry) => ({ date: new Date(entry?.date), lines: (Array.isArray(entry?.lines) ? entry.lines : []).flatMap((line) => String(line).split(/\r?\n/)).map(tidy).filter(Boolean).slice(0, LIMITS.releaseLines) }))
    .filter((entry) => entry.lines.length && !Number.isNaN(entry.date.getTime()) && entry.date.getTime() <= soon)
    .sort((a, b) => b.date - a.date)
    .filter((entry) => { const key = `${entry.date.getTime()} ${entry.lines.join("\n")}`; return !seen.has(key) && seen.add(key); })
    .slice(0, LIMITS.releases)
    .map((entry) => ({ date: entry.date.toISOString().replace(/\.\d+Z$/, "Z"), lines: entry.lines }));
}

/** Where an app's own record is: the folder, or `.lamp-wish/` beside a page laid out as Lamp puts one on GitHub. */
function recordFolderOf(given) {
  const folder = projectOf(given).folder;
  return existsSync(join(folder, ".lamp-wish", "lamp-app.json")) ? join(folder, ".lamp-wish") : folder;
}

/**
 * The app's own releases as its link shows them (`WishReleases.shown`): those that say something, newest first. Null when
 * it has never recorded one, so a share that doesn't say leaves what the link has.
 */
export function ownReleases(given) {
  const path = join(recordFolderOf(given), ".lamp", "releases.json");
  if (!existsSync(path)) return null;
  let list;
  try { list = JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
  if (!Array.isArray(list)) return null;
  return list.filter((entry) => Array.isArray(entry?.lines) && entry.lines.length && !Number.isNaN(new Date(entry.date).getTime()))
    .sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, LIMITS.releases)
    .map((entry) => ({ date: new Date(entry.date).toISOString().replace(/\.\d+Z$/, "Z"), lines: entry.lines }));
}

/**
 * Records a release with what's new in it, as Lamp's Release Update records one (`WishReleases.record`), so the link's page
 * shows it, the app's file carries it, and Lamp's app counts its next release from it: the version it was made at, when
 * it's dated (to the second, as Lamp reads dates), its lines tidied as the site takes them, and its number after the latest.
 * Answers it with `undo`, which takes this release back out of the record as it is then, keeping any recorded since.
 */
export function recordRelease(given, lines) {
  const app = recordFolderOf(given), path = join(app, ".lamp", "releases.json");
  const tidy = (line) => String(line).split(/\s+/).join(" ").replace(/^[•\-*· ]+|[•\-*· ]+$/g, "").slice(0, LIMITS.releaseLine);
  const said = lines.flatMap((line) => String(line).split(/\r?\n/)).map(tidy).filter(Boolean).slice(0, LIMITS.releaseLines);
  if (!said.length) return null;
  let all = [];
  try { const list = JSON.parse(readFileSync(path, "utf8")); if (Array.isArray(list)) all = list; } catch {}
  let version = "";
  try { version = execFileSync("git", ["-C", app, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {}
  const latest = all.reduce((most, entry) => Math.max(most, Number.isInteger(entry?.number) ? entry.number : 0), 0) || all.length;
  const release = { version, date: new Date().toISOString().replace(/\.\d+Z$/, "Z"), lines: said, number: latest + 1 };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify([release, ...all].slice(0, 200), null, 2));
  const undo = () => {
    let now;
    try { now = JSON.parse(readFileSync(path, "utf8")); } catch { return; }
    if (!Array.isArray(now)) return;
    const left = now.filter((entry) => !(entry?.date === release.date && entry?.number === release.number && JSON.stringify(entry?.lines) === JSON.stringify(release.lines)));
    if (left.length === now.length) return;
    if (left.length) writeFileSync(path, JSON.stringify(left, null, 2)); else rmSync(path, { force: true });
  };
  return { ...release, undo };
}

/** Every regular file under `dir`, by its path from `dir` (`prefix` before it), none hidden unless `hidden` lets it, no link followed. */
function filesUnder(dir, prefix = "", { hidden = () => false, skip = () => false } = {}) {
  const found = [];
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const entry of entries) {
    const path = prefix + entry.name;
    if ((entry.name.startsWith(".") && !hidden(path)) || skip(path, entry.isDirectory())) continue;
    if (entry.isDirectory()) found.push(...filesUnder(join(dir, entry.name), path + "/", { hidden: () => false, skip }));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

/**
 * Which app this is, the same in every file made from it (`Sharing.identity`): Lamp's app's for a folder it made,
 * else the one lamp keeps for the folder, else the one the folder came with in its lamp-app.json, kept from then on.
 */
function identityOf(folder) {
  const uuid = (text) => /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(String(text ?? "").trim()) ? String(text).trim().toUpperCase() : null;
  const read = (path) => { try { return uuid(readFileSync(path, "utf8")); } catch { return null; } };
  const kept = join(stateOf(folder), "share-id");
  const known = read(join(folder, ".lamp", "share-id")) ?? read(kept);
  if (known) return known;
  const id = uuid(manifestOf(folder)?.app) ?? randomUUID().toUpperCase();
  mkdirSync(stateOf(folder), { recursive: true });
  writeFileSync(kept, id);
  return id;
}

/**
 * The app's own files as a Lamp app file carries them, by their path in the file (`Web/…`, `Sources/…`, `Assets/…`,
 * `APP.md`): what `exportApp` packs, and what `lamp compare` holds two copies of an app side by side by, so Lamp's own
 * files, hidden ones and what the folder's .lampignore names count in neither. With its kind, whether it's a site, and
 * what a Mac app has beside its code.
 */
function ownFiles({ project, folder, manifest, app, wishFolder, name }) {
  const files = new Map(), from = (path) => readFileSync(join(app, path));
  // The folder's .lampignore covers the app's own files too (its code beside the page, Assets/), as they are from the
  // folder's top; a wish's own copy in .lamp-wish/ isn't the folder's, so its rules don't reach in there.
  const appIgnored = app === folder ? ignoredIn(folder) : () => false;
  const keep = (path) => !appIgnored(path);
  let kind, site = false, flags = {};
  if (project.kind === "page") {
    kind = typeof manifest?.platform === "string" ? manifest.platform : project.game ? "game" : "web-app";
    const lamps = kind === "game" ? GAME_LAMPS : SCREEN_LAMPS;
    // A page in Web/ goes as it is; a page at the folder's top (a plain site, or a page lamp made) is a site, whose
    // page is Web/ in the file and whose own files beside it go as themselves.
    // A site stays one at every export, whether its page is at the folder's top or (unpacked) in Web/.
    site = kind === "web-app" && (manifest?.site === true || !project.lamps);
    // What the folder's .lampignore keeps to this computer stays out of the file, as it does of the page.
    const ignored = ignoredFor(project.root, folder);
    for (const path of filesUnder(project.root, "", { hidden: (path) => site && SERVED_HIDDEN.has(path), skip: (path, dir) => path === "node_modules" || ignored(path, dir) || (!project.lamps && (wishFolder ? path === ".lamp-wish" || path === "LAMP-LICENSE.txt" : WISH_FILES.has(path))) })) {
      if (!lamps(path)) files.set(`Web/${path}`, readFileSync(join(project.root, path)));
    }
    if (project.lamps || wishFolder) {
      // The Swift beside the page that answers its calls of the device, and a game's phone page.
      for (const path of filesUnder(join(app, "Sources"), "Sources/")) if (keep(path) && path.endsWith(".swift") && (kind === "game" ? path === "Sources/Native.swift" : !["Sources/LampSupport.swift", "Sources/LampPage.swift", "Sources/LampControllerKit.swift", "Sources/LampScreen.swift", "Sources/LampWebApp.swift"].includes(path))) files.set(path, from(path));
      if (kind === "game") for (const path of [...filesUnder(join(app, "Phone"), "Phone/"), ...filesUnder(join(app, "src"), "src/")]) if (keep(path)) files.set(path, from(path));
    }
  } else {
    kind = "mac";
    for (const path of filesUnder(join(folder, "Sources"), "Sources/")) if (keep(path) && path.endsWith(".swift") && !SWIFT_LAMPS.has(basename(path))) files.set(path, from(path));
    for (const [extra, flag] of [["Widget", "widget"], ["Share", "share"]]) {
      const code = filesUnder(join(folder, extra), `${extra}/`).filter((path) => keep(path) && path.endsWith(".swift") && !SWIFT_LAMPS.has(basename(path)));
      for (const path of code) files.set(path, from(path));
      flags[flag] = code.length > 0;
    }
    flags.scene = [...files.keys()].some((path) => path.startsWith("Sources/") && /^\s*(@\w+\s+)?import\s+RealityKit\b/m.test(files.get(path).toString("utf8")));
  }
  if (![...files.keys()].some((path) => path.startsWith("Sources/") || path.startsWith("Web/"))) throw new Problem(`${name} has no code in it to share`);
  // Code that isn't text can't be read by Lamp's checks on the way in, and Lamp never writes any.
  for (const [path, bytes] of files) if (path.endsWith(".swift") && bytes.includes(0)) throw new Problem(`${name} can't be shared: ${path} isn't plain text`);

  // The app's own files, capped so a file stays small enough to send (`Sharing.maxAttachedBytes`).
  let attached = 0;
  // A page at the folder's top with no `.lamp-wish/` keeps an Assets/ there as its own: it went with the page.
  for (const path of project.kind === "page" && !project.lamps && !wishFolder ? [] : filesUnder(join(app, "Assets"), "Assets/")) {
    if (!keep(path)) continue;
    attached += statSync(join(app, path)).size;
    if (attached > MAX_ARCHIVE - 8 * 1024 * 1024) throw new Problem(`${name} is too big to share: its pictures and other files come to over ${Math.floor((MAX_ARCHIVE - 8 * 1024 * 1024) / 1_000_000)} MB`);
    files.set(path, from(path));
  }
  if (keep("APP.md") && existsSync(join(app, "APP.md"))) files.set("APP.md", from("APP.md"));
  return { files, kind, site, flags, keep, from };
}

/**
 * The app's own files in a folder, by their path in its Lamp app file, as `ownFiles` reads them: what a share would carry
 * of it, for holding it beside another copy (`lamp compare`). Nothing is written.
 */
export function appFilesOf(given) {
  const project = projectOf(given), folder = project.folder, manifest = manifestOf(folder);
  const wishFolder = existsSync(join(folder, ".lamp-wish", "lamp-app.json")), app = wishFolder ? join(folder, ".lamp-wish") : folder;
  const name = String((typeof manifest?.name === "string" && manifest.name.trim()) || basename(folder)).trim().slice(0, 60) || "App";
  const files = ownFiles({ project, folder, manifest, app, wishFolder, name }).files;
  // What the app declares and its icon go with it too (as `exportApp` adds them): a feature taken from a copy may need
  // its capability, so a difference there is one to see.
  const ignored = app === folder ? ignoredIn(folder) : () => false;
  for (const extra of ["capabilities.json", "icon.json", "icon-glass.json", "icon-art.png", "icon.png"]) {
    if (extra === "icon.png" && project.kind === "page" && !project.lamps && !wishFolder) continue;
    if (!files.has(extra) && !ignored(extra) && existsSync(join(app, extra))) files.set(extra, readFileSync(join(app, extra)));
  }
  return files;
}

/**
 * The app in the folder as a Lamp app file (`Sharing.export`), as bytes, with its name: its own files as its kind
 * travels (a page's in Web/, a Mac app's Swift in Sources/ and its widget's and share extension's), Assets/, APP.md and
 * what it declares, its credits with this app added to the chain it came by, each license they name, its icon's design,
 * and lamp-app.json, which says what it is. Never Lamp's own files, which the Mac that opens it writes, nor anything
 * hidden. Refused when a license its credits name is gone, when something in it is shaped like a key, or when it's
 * more than another Lamp opens. Work its credits give no license for goes only with `anyway`: its author may not want
 * it passed on. `link` is the lamp.dev link the file goes up with (`share`), which this app's place in the chain carries,
 * so a copy of it shared on can say which link it came from (`sourceLinkOf`).
 */
export function exportApp(given, { anyway = false, link = null } = {}) {
  const project = projectOf(given), folder = project.folder, manifest = manifestOf(folder);
  // Where the app's own record is (its credits, licenses, notes, files and the Swift beside its page): the folder, or
  // for a site laid out as Lamp puts one on GitHub, `.lamp-wish/` beside the page (`StaticSite.layOut`).
  const wishFolder = existsSync(join(folder, ".lamp-wish", "lamp-app.json")), app = wishFolder ? join(folder, ".lamp-wish") : folder;
  const credits = (() => { try { return JSON.parse(readFileSync(join(app, "credits.json"), "utf8")); } catch { return {}; } })();
  const upstream = Array.isArray(credits?.upstream) ? credits.upstream.filter((source) => source && typeof source.name === "string") : [];
  const terms = (source) => [source.licenseFile, ...(Array.isArray(source.noticeFiles) ? source.noticeFiles : [])].filter((path) => typeof path === "string");
  const name = String((typeof manifest?.name === "string" && manifest.name.trim()) || (project.kind === "page" ? nameOf(project) : basename(folder))).replace(/[\r\n/:]+/g, " ").trim().slice(0, 60) || "App";
  for (const source of upstream) {
    const gone = terms(source).find((path) => !existsSync(join(app, path)));
    if (gone) throw new Problem(`${name} can't be shared: the license of ${source.name} is missing from it. Put ${gone} back.`);
  }
  // Work in the app that came with no license: the person is asked once, as Lamp's Share Link asks (`ShareCheck`), and
  // again only when the app takes in more. What it only fetches as it runs (`live`) isn't passed on, so it isn't asked of.
  // A copy shared on lamp.dev (its link, `/w/<id>`) was shared for anyone to make their own and take from, so taking
  // part of one never asks either (`lamp take`, Lamp's `shared_copy`).
  const sharedCopy = (source) => typeof source.url === "string" && /^https:\/\/lamp\.dev\/w\/[A-Za-z0-9]{10}(?:[-/?#]|$)/.test(source.url);
  const unlicensed = upstream.filter((source) => noLicense(source.license) && source.live !== true && !sharedCopy(source));
  const named = (source) => (source.author ? `${source.name} by ${source.author}` : source.name);
  // Agreed to by the work itself, as Lamp keeps it (`ShareCheck.fingerprint`): its name, address and commit, so another
  // work under the same name is asked about again.
  const work = (source) => [source.name, source.url ?? "", source.commit ?? ""].join("\u001f");
  const agreedFile = join(stateOf(folder), "unlicensed-agreed.json");
  let agreed = [];
  try { agreed = JSON.parse(readFileSync(agreedFile, "utf8")); } catch {}
  const asking = unlicensed.filter((source) => !agreed.includes(work(source)));
  if (asking.length && !anyway) {
    throw new Problem(`${name} uses work that came with no license (${asking.map(named).join(", ")}). Ask the person whether they're comfortable sharing it; --anyway shares it, and it isn't asked again for these.`);
  }
  if (anyway && asking.length) {
    try { mkdirSync(stateOf(folder), { recursive: true }); writeFileSync(agreedFile, JSON.stringify([...new Set([...agreed, ...unlicensed.map(work)])].sort(), null, 2)); } catch {}
  }

  const { files, kind, site, flags, keep, from } = ownFiles({ project, folder, manifest, app, wishFolder, name });
  // What the app declares; the Lamp that opens the file checks each of it again as it reads it.
  let declares = false;
  try {
    const checked = checkedCapabilities(JSON.parse(readFileSync(join(app, "capabilities.json"), "utf8")));
    if (checked) { files.set("capabilities.json", Buffer.from(JSON.stringify(sortedKeys(checked), null, 2))); declares = true; }
  } catch {}
  // Its icon's design, and the artwork drawn for it where the folder keeps it at its top (a file Lamp made does).
  // icon.png at the top of a page lamp made is the page's, which went with it.
  for (const icon of ["icon.json", "icon-glass.json", "icon-art.png", "icon.png"]) {
    if (icon === "icon.png" && project.kind === "page" && !project.lamps && !wishFolder) continue;
    if (keep(icon) && existsSync(join(app, icon))) files.set(icon, from(icon));
  }
  const releases = releasesOf(app);
  if (releases.length) files.set("releases.json", Buffer.from(JSON.stringify(releases, null, 2)));

  // Whoever opens the file is remixing this app: it's added to the chain its credits carry, as one link if it's
  // already the last (`Credits.remixed`).
  const me = { name, wish: identityOf(folder), ...(link ? { link } : {}) }, chain = Array.isArray(credits?.remixOf) ? credits.remixOf.filter((link) => link && typeof link.name === "string") : [];
  const last = chain.at(-1);
  if (last && (last.wish ? last.wish === me.wish : !last.starter && last.name === me.name)) chain[chain.length - 1] = { ...last, ...me, url: last.url, commit: last.commit };
  else chain.push(me);
  const carried = { remixOf: chain.slice(0, 32).map((link) => Object.fromEntries(Object.entries(link).filter(([, value]) => value != null))), upstream: upstream.slice(0, 32) };
  if (Array.isArray(credits?.generated) && credits.generated.length) carried.generated = credits.generated.filter((entry) => typeof entry?.file === "string" && existsSync(join(app, entry.file)));
  files.set("credits.json", Buffer.from(JSON.stringify(sortedKeys(carried), null, 2)));
  // Each license and notice the credits name goes with the work it covers.
  for (const source of upstream) for (const path of terms(source)) if (isLicenceFile(path) && !files.has(path)) files.set(path, from(path));

  let description = null;
  try { const said = JSON.parse(readFileSync(join(app, "about.json"), "utf8")).description; if (typeof said === "string" && said.trim() && !/[\r\n]/.test(said.trim())) description = said.trim(); } catch {}
  // The number a Lamp that opens it reads it by (`Sharing.format`): a web app or screen 12, a game 11, a Mac app by what it has.
  const format = kind === "web-app" || kind === "screen" ? 12 : kind === "game" ? 11 : flags.scene ? 8 : flags.share ? 7 : declares ? 4 : flags.widget ? 3 : 2;
  files.set("lamp-app.json", Buffer.from(JSON.stringify(sortedKeys({
    app: me.wish, ...(description ? { description } : {}), exportedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    format, name, platform: kind, ...(site ? { site: true } : {}),
  }), null, 2)));

  // Nothing of the person's goes with it: the app's own token and anything shaped like a key.
  const known = [join(folder, ".lamp", "token"), join(stateOf(folder), "app-token")].map((path) => { try { return readFileSync(path, "utf8").trim(); } catch { return ""; } }).filter((value) => value.length >= 16);
  const leaks = [...files].filter(([, bytes]) => { const text = bytes.toString("utf8"); return known.some((value) => text.includes(value)) || TOKEN_SHAPES.some((shape) => shape.test(text)); }).map(([path]) => path).sort();
  if (leaks.length) throw new Problem(`${name} can't be shared: it holds a key or a password, in ${leaks[0]}${leaks.length > 1 ? ` and ${leaks.length - 1} more` : ""}. Take it out and keep it out of the code.`);

  // Counted as another Lamp counts it on the way in: files and the folders they're in, and bytes unpacked.
  const folders = new Set([...files.keys()].flatMap((path) => path.split("/").slice(0, -1).map((_, n, parts) => parts.slice(0, n + 1).join("/"))));
  if (files.size + folders.size > MAX_FILES) throw new Problem(`${name} has too many files to share`);
  if ([...files.values()].reduce((sum, bytes) => sum + bytes.length, 0) > MAX_UNPACKED) throw new Problem(`${name} is too big to share`);
  const bytes = zipOf([...files].sort(([a], [b]) => a.localeCompare(b)));
  if (bytes.length > MAX_ARCHIVE) throw new Problem(`${name} is too big to share`);
  return { name, kind, bytes, files: files.size };
}

/**
 * The id of the link on `site` that the app in the folder came from, for a share to name (`from`): the last app in its
 * credits' chain that went up with a link there (`exportApp`'s `link`), other than `own`, the folder's own link. Null for
 * an app that came from no link. An unpacked copy keeps the app's identity, so its first share replaces that entry's
 * link in the file it sends; the folder's own credits still name the one it came from.
 */
export function sourceLinkOf(folder, site, own = null) {
  const app = existsSync(join(folder, ".lamp-wish", "lamp-app.json")) ? join(folder, ".lamp-wish") : folder;
  let chain;
  try { chain = JSON.parse(readFileSync(join(app, "credits.json"), "utf8"))?.remixOf; } catch { return null; }
  if (!Array.isArray(chain)) return null;
  let origin;
  try { origin = new URL(site).origin; } catch { return null; }
  for (const entry of [...chain].reverse()) {
    let url;
    try { url = new URL(entry?.link); } catch { continue; }
    const id = /^\/w\/([^/]+)$/.exec(url.pathname)?.[1];
    if (url.origin === origin && isID(id) && id !== own) return id;
  }
  return null;
}

/**
 * The ids of the links on `site` whose copies the app took changes from, which a share of its own names (`with`) so its
 * page says "with changes from" them: each `upstream` credit there by its link (`lamp take`, by id, with a name after it
 * or not), and each copy Lamp's app brought into a saved version (`shared_copy`, `.lamp/pulled-in.json`, which writes
 * lamp.dev's address whichever site it fetched from). Never the app's own link (`own`). The link it was made from
 * (`sourceLinkOf`) is named only when changes were taken from it again later, which is what such a credit says.
 */
export function takenLinksOf(folder, site, own = null) {
  const app = existsSync(join(folder, ".lamp-wish", "lamp-app.json")) ? join(folder, ".lamp-wish") : folder;
  const read = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
  let origin;
  try { origin = new URL(site).origin; } catch { return []; }
  const idOf = (link, anySite) => {
    let url;
    try { url = new URL(link); } catch { return null; }
    const id = /^\/w\/([^/]+)$/.exec(url.pathname)?.[1]?.slice(0, 10);
    const named = /^\/w\/[^/]{10}(?:-[^/]*)?$/.test(url.pathname);
    return (anySite || url.origin === origin) && named && isID(id) && id !== own ? id : null;
  };
  const upstream = read(join(app, "credits.json"))?.upstream;
  const pulled = read(join(folder, ".lamp", "pulled-in.json"));
  const ids = [
    ...(Array.isArray(upstream) ? upstream.map((source) => idOf(source?.url, false)) : []),
    ...(Array.isArray(pulled) ? pulled.filter((credit) => typeof credit?.version === "string").map((credit) => idOf(credit?.link, true)) : []),
  ];
  return [...new Set(ids.filter(Boolean))].slice(0, LIMITS.with);
}

/** An object with its keys in order, at every level, as Lamp's own encoder writes its files. */
function sortedKeys(value) {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedKeys(value[key])]));
}
