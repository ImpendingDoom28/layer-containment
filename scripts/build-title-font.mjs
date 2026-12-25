// One-off: convert the JetBrains Mono variable font (instantiated at the
// logo's weight, 200) into the three.js typeface.json format so `TextGeometry`
// can render real extruded letters.
//
// The woff2 must be decompressed to TTF first (opentype.js cannot read woff2):
//   PYTHONPATH=/tmp/pylibs python3 -c "from fontTools.ttLib import TTFont; \
//     f=TTFont('...woff2'); f.flavor=None; f.save('...ttf')"
//   (then instantiate the `wght` axis at 200 with fontTools.varLib.instancer)
//
// Usage: node scripts/build-title-font.mjs <path-to-latin-ttf> [path-to-cyrillic-ttf]
// Output: public/fonts/jetbrains-mono-title.typeface.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import opentype from "opentype.js";

const { parse } = opentype;

const ROOT = resolve(import.meta.dirname, "..");
const FONT_TTF = resolve(process.argv[2] ?? "/tmp/jetbrains-mono-w200.ttf");
const FONT_CYRILLIC_TTF = process.argv[3]
  ? resolve(process.argv[3])
  : null;
const OUT = resolve(ROOT, "public/fonts/jetbrains-mono-title.typeface.json");

const parseTtf = (path) => {
  const buf = readFileSync(path);
  return parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
};

const font = parseTtf(FONT_TTF);

const upm = font.unitsPerEm;
const scale = 1000 / upm;
const glyphs = {};

const addGlyph = (char, glyph) => {
  if (!glyph) return;
  const o = [];
  for (const cmd of glyph.path.commands) {
    if (cmd.type === "M") o.push("m", round(cmd.x), round(cmd.y));
    else if (cmd.type === "L") o.push("l", round(cmd.x), round(cmd.y));
    // three.js reads `q cx cy ex ey` (control point first, endpoint last) and
    // calls `quadraticCurveTo(cx, cy, ex, ey)`; opentype's Q command is the
    // opposite order (`x1 y1` control, `x y` endpoint), so swap them here.
    else if (cmd.type === "Q") o.push("q", round(cmd.x1), round(cmd.y1), round(cmd.x), round(cmd.y));
    // Same for `b`: three.js reads `b c1x c1y c2x c2y ex ey`; opentype gives
    // `x1 y1` (c1), `x2 y2` (c2), `x y` (endpoint), so the endpoint goes last.
    else if (cmd.type === "C") o.push("b", round(cmd.x1), round(cmd.y1), round(cmd.x2), round(cmd.y2), round(cmd.x), round(cmd.y));
    else if (cmd.type === "Z") o.push("");
  }
  glyphs[char] = {
    ha: round(glyph.advanceWidth),
    x_min: round(glyph.xMin ?? 0),
    x_max: round(glyph.xMax ?? 0),
    o: "",
  };
  glyphs[char].o = o.join(" ");
};

const round = (v) => Math.round(v * scale);

// The characters the title screen needs: A-Z, a-z, 0-9, and the punctuation
// used by the game name and the prompt (space, apostrophe, hyphen, period,
// comma, colon).
const CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,'-:!?";
// The Cyrillic prompt ("Нажмите любую клавишу, чтобы начать") needs the
// Cyrillic block; merge the cyrillic subset's glyphs when given.
const CYRILLIC_CHARS = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя";

const fontFor = (char) => {
  if (CYRILLIC_CHARS.includes(char) && cyrillicFont) return cyrillicFont;
  return font;
};

let cyrillicFont = null;
if (FONT_CYRILLIC_TTF) {
  try {
    cyrillicFont = parseTtf(FONT_CYRILLIC_TTF);
  } catch {
    cyrillicFont = null;
  }
}

for (const ch of CHARS + (cyrillicFont ? CYRILLIC_CHARS : "")) {
  addGlyph(ch, fontFor(ch).charToGlyph(ch));
}

const typeface = {
  glyphs,
  familyName: "JetBrains Mono",
  ascender: round(font.ascender),
  descender: round(font.descender),
  underlinePosition: round(font.underlinePosition ?? -100),
  underlineThickness: round(font.underlineThickness ?? 50),
  boundingBox: {
    xMin: round(font.tables?.head?.xMin ?? 0),
    xMax: round(font.tables?.head?.xMax ?? 0),
    yMin: round(font.tables?.head?.yMin ?? 0),
    yMax: round(font.tables?.head?.yMax ?? 0),
  },
  resolution: upm,
  original_font_information: {
    format: 0,
    fontFamily: "JetBrains Mono",
    fontSubfamily: "Regular",
    postScriptName: "JetBrainsMono-Regular",
  },
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(typeface));
console.log("wrote", OUT, "glyphs:", Object.keys(glyphs).length);