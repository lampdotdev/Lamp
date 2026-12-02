// A link to the page on lamp.dev: anyone who opens it plays the page there, and can send its maker an idea. The page
// zipped as the site takes it, then the link's words and picture and the page sent in parts, through the site's API
// as link.mjs speaks it (the same for Lamp's app's Share Link card).
//
// The link's secret, which is what lets it be changed or taken down, is kept with lamp's own state for the folder,
// never in the folder: a folder is committed and published, and the secret is whoever shared it's alone.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { deflateRawSync } from "node:zlib";
import { NOTES_FILE, Problem, stateOf } from "./state.mjs";
import { ANY_BROWSER, CONTROLLERS, CONTROLLERS_FILE, DEVICE_FILE, lampJS, LIBRARIES } from "./dev.mjs";
import { LIMITS, FILE_LIMITS, PAGE_LIMITS } from "../site/lib/shared-wishes.js";
import { ideasOf, makerOf, pageUp, publishLink, removeFile, removeIdea, removeLink, replyIdea, sendFile, siteOrigin } from "./link.mjs";
import { exportApp, ownReleases, recordRelease, sourceLinkOf, takenLinksOf } from "./lampapp.mjs";
import { scaled, sizeOf } from "./png.mjs";
import { ignoredFor } from "./ignore.mjs";

export { siteOrigin };

const linkFileOf = (folder) => join(stateOf(folder), "link.json");
/** A link by its id alone, which the site sends on to its address now: what a file names, so a rename never breaks it. */
const stableLink = (site, id) => `${site}/w/${id}`;


/**
 * The maker's account on a site, as lamp keeps it (`lamp account`): `{ username, key }`, the key sent with every share
 * so a link goes under the username (lamp.dev/<username>/<app>). Kept with lamp's state, never in a folder.
 */
const accountsFile = () => join(process.env.LAMP_DEV_HOME || join(homedir(), ".lamp", "dev"), "account.json");
export function accountFor(site = siteOrigin()) {
  try { const kept = JSON.parse(readFileSync(accountsFile(), "utf8"))[site]; return kept?.key ? kept : null; } catch { return null; }
}
export function keepAccount(site, account) {
  let all = {};
  try { all = JSON.parse(readFileSync(accountsFile(), "utf8")) || {}; } catch {}
  all[site] = account;
  mkdirSync(dirname(accountsFile()), { recursive: true });
  writeFileSync(accountsFile(), JSON.stringify(all, null, 2), { mode: 0o600 });
}

/** The folder's link, as it was last shared: its address, its secret and the words it went out with. */
export function readLink(folder) {
  try { return JSON.parse(readFileSync(linkFileOf(folder), "utf8")); } catch { return null; }
}
/** Forgets the folder's link here, leaving it on the site (one Lamp's app let go of, say). */
export function forgetLink(folder) { rmSync(linkFileOf(folder), { force: true }); }
export function writeLink(folder, link) {
  mkdirSync(stateOf(folder), { recursive: true });
  writeFileSync(linkFileOf(folder), JSON.stringify(link, null, 2), { mode: 0o600 });
}

// MARK: The page, as a zip

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of these files (`[path, bytes]`), each packed where that makes it smaller. */
export function zipOf(files) {
  const parts = [], listing = [];
  let offset = 0;
  for (const [path, bytes] of files) {
    const name = Buffer.from(path, "utf8"), packed = deflateRawSync(bytes), stored = packed.length >= bytes.length;
    const data = stored ? bytes : packed, sum = crc32(bytes);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);              // the name is UTF-8
    head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt32LE(sum, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(bytes.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    head.copy(entry, 8, 6, 30);                 // the same flags, method, sum, sizes and name length
    entry.writeUInt32LE(offset, 42);
    parts.push(head, name, data);
    listing.push(entry, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(listing), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/**
 * Every file of the page as it's played from the link: what's in its folder (nothing hidden, no link followed, the
 * app's notes left out), and for a game Lamp's own files beside it, as Lamp's app puts them in a copy it publishes
 * (`GamePage.stage`): the device a browser on any device is, the build's name, and what the folder has none of.
 * A copy for one device (place.mjs) is given that device in its place.
 */
export function pageFiles(layout, { device = ANY_BROWSER } = {}) {
  const files = new Map();
  // What the folder's .lampignore keeps to this computer (data too big to share, say) never goes.
  const ignored = ignoredFor(layout.root, layout.folder);
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.name.startsWith(".") || entry.name === "node_modules" || path === NOTES_FILE || ignored(path, entry.isDirectory())) continue;
      if (entry.isDirectory()) walk(join(dir, entry.name), path + "/");
      else if (entry.isFile()) files.set(path, readFileSync(join(dir, entry.name)));
    }
  };
  walk(layout.root, "");
  if (layout.game) {
    files.set(DEVICE_FILE, Buffer.from(device));
    if (!files.has(CONTROLLERS_FILE)) files.set(CONTROLLERS_FILE, readFileSync(CONTROLLERS));
    if (!files.has("lamp.js")) files.set("lamp.js", Buffer.from(lampJS(true)));
    // A library the page's import map names from beside it and the folder has none of: Lamp's copy.
    const map = /<script[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i.exec(String(files.get("index.html") ?? ""))?.[1] ?? "";
    for (const name of ["three", "phaser", "rapier"]) {
      if (!new RegExp(`:\\s*["'](?:\\./)?${name}/`).test(map) || [...files.keys()].some((path) => path.startsWith(`${name}/`))) continue;
      const from = join(LIBRARIES, name);
      if (!existsSync(from)) continue;
      const copy = (dir, prefix) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) copy(join(dir, entry.name), `${prefix}${entry.name}/`);
          else if (entry.isFile() && !lstatSync(join(dir, entry.name)).isSymbolicLink()) files.set(prefix + entry.name, readFileSync(join(dir, entry.name)));
        }
      };
      copy(from, `${name}/`);
    }
    // The build's name, for the runtime to tell a newer copy of the game by: named for the files as they are.
    files.delete("lamp-build.js");
    const hash = createHash("sha256");
    for (const path of [...files.keys()].sort()) hash.update(path).update(files.get(path));
    files.set("lamp-build.js", Buffer.from(`export default "${hash.digest("hex").slice(0, 16)}";\n`));
  }
  return [...files].sort(([a], [b]) => a.localeCompare(b));
}

// MARK: The site

/** The repository a git remote's address names on GitHub, as "owner/name", or null for any other place. */
export function githubRepoOf(remote) {
  const found = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(String(remote ?? "").trim());
  return found && found[2] !== "." && found[2] !== ".." ? `${found[1]}/${found[2]}` : null;
}

/**
 * The folder's repository on GitHub, for its link's page to point to: only when the folder is the top of a git
 * checkout whose origin is on GitHub, and GitHub, asked with no sign-in, says anyone can read it. Null otherwise, and
 * when git or GitHub can't answer, so nothing is linked that might not be public.
 */
export async function publicRepoOf(folder) {
  let top, remote;
  try {
    top = execFileSync("git", ["-C", folder, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    remote = execFileSync("git", ["-C", folder, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch { return null; }
  if (resolve(top) !== resolve(folder)) return null;
  const repo = githubRepoOf(remote);
  if (!repo) return null;
  try {
    const answer = await fetch(`https://api.github.com/repos/${repo}`, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(6000) });
    if (!answer.ok) return null;
    return (await answer.json())?.private === false ? repo : null;
  } catch { return null; }
}

const megabytes = (bytes) => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;

/**
 * Shares the page, or sends it again to the link the folder has: the link's words and picture, then the page. `words`
 * are what the link says (`name`, `words`, and `line`, `by` and `asks` when given), `picture` a PNG or JPEG of the
 * page or null, `shape` "fill" or the page's width over its height. Answers the link and what went up.
 */
/**
 * The app's own icon for its link: a square PNG the page has (icon.png or apple-touch-icon.png beside it, or a PNG its
 * index.html names as its icon), else the one Lamp keeps in its own app's folder (.lamp/icon.png). Made 512 pixels a side
 * when it's bigger than the site takes. Null when there's none that's square: a page's own picture is never squashed.
 */
export function iconOf(layout) {
  const names = ["icon.png", "apple-touch-icon.png"];
  try {
    const html = readFileSync(join(layout.root, "index.html"), "utf8");
    for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
      const href = /\bhref=["']([^"'?#]+\.png)["']/i.exec(tag)?.[1];
      if (/\brel=["'][^"']*\bicon\b/i.test(tag) && href && !/^[a-z]+:|^\/\//i.test(href)) names.push(href.replace(/^\.?\//, ""));
    }
  } catch {}
  const candidates = [...names.map((name) => join(layout.root, name)), join(layout.folder, ".lamp", "icon.png")];
  // Only a file really in the app's folder, links followed: a name like ../elsewhere.png or a link out of the folder
  // would put someone's other picture on a public page.
  let home;
  try { home = realpathSync(layout.folder); } catch { return null; }
  for (const file of candidates) {
    let real;
    try { real = realpathSync(file); } catch { continue; }
    if (!real.startsWith(home + sep)) continue;
    let bytes;
    try { bytes = readFileSync(real); } catch { continue; }
    const size = sizeOf(bytes);
    if (!size || size.width !== size.height || size.width < 16) continue;
    if (size.width <= 512 && bytes.length <= LIMITS.icon) return bytes;
    const smaller = scaled(bytes, 512);
    if (smaller && smaller.length <= LIMITS.icon) return smaller;
  }
  return null;
}

export async function share({ notes = [], ...given }) {
  // What's new in this share (`--notes`), recorded as Lamp's Release Update records it, before the app's file is made so
  // the file carries it too; taken back if the share fails before the link has it.
  const recorded = notes.length ? recordRelease(given.layout.folder, notes) : null;
  const progress = { published: false };
  try {
    return await shareNow(given, progress);
  } catch (error) {
    if (!progress.published) recorded?.undo();
    throw error;
  }
}

async function shareNow({ layout, words, picture = null, shape = "fill", site = siteOrigin(), said = () => {}, file = true, anyway = false, github, fromLamp = false }, progress) {
  // The folder's own link when it has one on this site, changed in place; a link that's gone is made again.
  let earlier = readLink(layout.folder);
  if (earlier && earlier.site !== site) earlier = null;
  // The app's own file goes with the link, as Lamp's Share Link sends it, so whoever follows the link can open it in
  // Lamp too: made first, with Share…'s checks, so a page that can't be shared (a key in it) puts nothing up. It names
  // the link it goes up with, so a copy shared on says it came from this one: made again below if that's a new link.
  let app = file ? exportApp(layout.folder, { anyway, link: earlier ? stableLink(site, earlier.id) : null }) : null;
  const files = pageFiles(layout);
  const unpacked = files.reduce((total, [, bytes]) => total + bytes.length, 0);
  if (!files.some(([path]) => path === "index.html")) throw new Problem("the page has no index.html at its top");
  if (files.length > PAGE_LIMITS.files) throw new Problem(`the page is ${files.length} files, and a link carries ${PAGE_LIMITS.files} at most`);
  if (unpacked > PAGE_LIMITS.total) throw new Problem(`the page is ${megabytes(unpacked)}, and a link carries ${megabytes(PAGE_LIMITS.total)} at most`);
  const zip = zipOf(files);
  if (zip.length > FILE_LIMITS.total) throw new Problem(`the page is ${megabytes(zip.length)} packed, and a link carries ${megabytes(FILE_LIMITS.total)} at most`);
  if (picture && picture.length > LIMITS.picture) picture = null;
  // The page links to the folder's public repository on GitHub, when it's one (`github` given in its place by a test).
  const repo = github === undefined ? await publicRepoOf(layout.folder) : github;

  const body = {
    name: words.name, words: words.words, shape,
    ...(words.line ? { line: words.line } : {}), ...(words.by ? { by: words.by } : {}),
    ...(words.asks?.length ? { asks: words.asks } : {}), ...(picture ? { picture: picture.toString("base64") } : {}),
    ...(repo ? { github: repo } : {}),
  };
  // What's new in each release, as Lamp's Share Link sends it; an app that never recorded one says nothing, so its link
  // keeps what it has.
  const releases = ownReleases(layout.folder);
  if (releases) body.releases = releases;
  // The app's icon, which its page shows beside its name and in the browser's tab, as Lamp's Share Link sends it.
  const icon = iconOf(layout);
  if (icon) body.icon = icon.toString("base64");
  // The link this app came from, when it's a copy of one shared there: its page says so.
  const from = sourceLinkOf(layout.folder, site, earlier?.id);
  if (from) body.from = from;
  // The copies on the site it took changes from: its page says "with changes from" them. None said keeps what it had.
  const taken = takenLinksOf(layout.folder, site, earlier?.id);
  if (taken.length) body.with = taken;
  // A file an earlier share sent stays on the record until it's taken away, so a retry after a failed removal tries again.
  // A link that's a Lamp's (`fromLamp`, the app in its own folder) stays so in every write, a share that fails partway too.
  const published = await publishLink({ site, body, earlier, account: accountFor(site)?.key });
  progress.published = true;
  let link = { site, ...published, ...words, shape, ...(earlier?.file ? { file: true } : {}),
    ...(fromLamp ? { fromLamp: true } : {}) };
  // Kept before the page goes up: a link whose page didn't make it is still this folder's to send again or take down.
  writeLink(layout.folder, link);

  // A new link (or one made again) has its id only now, which the file carries.
  if (app && link.id !== earlier?.id) app = exportApp(layout.folder, { anyway, link: stableLink(site, link.id) });
  // The file, or none: a link that carried one and shouldn't now has it taken away (and its page with it, sent next).
  if (app) {
    link.file = true;
    writeLink(layout.folder, link);
    await sendFile({ site, link, bytes: app.bytes, said });
  } else if (link.file) {
    await removeFile({ site, link });
    link.file = false;
    writeLink(layout.folder, link);
  }
  const version = await sendFile({ site, link, bytes: zip, page: true, said });
  link = { ...link, version, shared: new Date().toISOString() };
  writeLink(layout.folder, link);
  await pageUp({ site, id: link.id, version, said });
  return { url: link.url, version, files: files.length, bytes: zip.length, picture: !!picture, file: !!app, github: repo || null };
}

/** Takes the folder's link down, with its page and the ideas sent to it. */
export async function unshare(folder) {
  const link = readLink(folder);
  if (!link) throw new Problem("this folder has no link");
  await removeLink({ site: link.site, link });
  rmSync(linkFileOf(folder), { force: true });
  return link.url;
}

/** The ideas people playing the link have sent its maker and that are still open: each with its number. */
export async function ideas(folder, { earlier = false } = {}) {
  const link = readLink(folder);
  if (!link) throw new Problem("this folder has no link: lamp share makes one");
  return { url: link.url, ideas: await ideasOf({ site: link.site, link, earlier }) };
}

/** Says what became of an idea: it's in (the site writes to whoever asked to hear), or it's let go. */
export async function finishIdea(folder, n, built, note) {
  const link = readLink(folder);
  if (!link) throw new Problem("this folder has no link");
  return removeIdea({ site: link.site, link, n, built, note });
}

/** Says something more about an idea to whoever sent it; with no note, that their answer is seen to. */
export async function answerIdea(folder, n, note) {
  const link = readLink(folder);
  if (!link) throw new Problem("this folder has no link");
  return replyIdea({ site: link.site, link, n, note });
}

/** The maker's own address for the link's ideas, or, with `email`, given ("" takes it away). */
export async function makerEmail(folder, email) {
  const link = readLink(folder);
  if (!link) throw new Problem("this folder has no link: lamp share makes one");
  return makerOf({ site: link.site, link, email });
}

/** The page's name where nothing gave one: its title, or its folder's name. */
export function nameOf(layout) {
  try {
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(readFileSync(join(layout.root, "index.html"), "utf8"))?.[1]?.trim();
    if (title) return title.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').slice(0, LIMITS.name);
  } catch {}
  return basename(layout.folder).slice(0, LIMITS.name);
}

export { LIMITS };
