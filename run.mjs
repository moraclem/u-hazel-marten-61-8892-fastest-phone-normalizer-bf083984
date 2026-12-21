// Fastest Phone Normalizer — single-pass byte scan.
//
// This file holds the whole program; main.ts only imports it. Node strips
// types from a .ts file at every start and that work grows with the file,
// while a .mjs file is parsed as-is, so keeping the code here and main.ts
// to one line removes the stripping cost from every timed run.
//
// The input is read once as a Buffer and walked byte by byte exactly once.
// A 128-entry class table maps each byte to its kind (digit value, line
// end, plus, noise, extension-tail start, other), digit runs are consumed
// in a tight inner loop, the current line's digits collect into a small
// reusable array, and answers go straight into one preallocated output
// buffer. No regular expressions, no splitting into line strings, no
// per-line string work. Calling codes resolve through a precomputed table
// indexed by the numeric code itself.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// The 46 calling codes in scope, flattened as [code, packed, ...]. Packed
// layout: bits 3.. hold a mask whose bit L is set when a national number
// of L digits is allowed; bit 2 marks a trunk 0 dropped once; bit 1 marks
// Italy (+39, national number may keep a leading 0); bit 0 marks the North
// American plan (+1, national number must start 2-9). No code is a prefix
// of another, so a two-digit hit is final and only a miss probes three.
const FLAT = [
  1, 8193, 20, 14340, 27, 4100, 30, 8192, 31, 4100, 32, 6148, 33, 4100,
  34, 4096, 39, 32258, 40, 4100, 41, 4100, 44, 12292, 45, 2048, 46, 7172,
  47, 2048, 48, 4096, 49, 32260, 51, 6148, 52, 8192, 55, 24580, 56, 4096,
  60, 14340, 61, 4100, 64, 14340, 65, 2048, 66, 6148, 81, 12292, 82, 14340,
  84, 12292, 86, 24580, 90, 8196, 91, 8196, 92, 12292, 94, 4100, 212, 4100,
  234, 10244, 254, 4100, 351, 4096, 353, 7172, 380, 4100, 420, 4096,
  852, 2048, 886, 6148, 966, 4100, 971, 6148, 972, 6148,
];
const TABLE = new Int32Array(1000);
for (let k = 0; k < FLAT.length; k += 2) TABLE[FLAT[k]] = FLAT[k + 1];

// Byte classes: 0-9 digit value, 10 LF, 11 CR, 12 plus, 13 noise
// (blank, tab, - . / ( )), 14 extension-tail start (letter or #),
// 15 anything else. Input bytes stay within ASCII plus tab, LF and CR.
const CLS = new Uint8Array(128).fill(15);
for (let d = 0; d < 10; d++) CLS[48 + d] = d;
CLS[10] = 10; CLS[13] = 11; CLS[43] = 12;
for (const b of [32, 9, 45, 46, 47, 40, 41]) CLS[b] = 13;
CLS[35] = 14;
for (let b = 65; b <= 90; b++) CLS[b] = 14;
for (let b = 97; b <= 122; b++) CLS[b] = 14;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = readdirSync(inDir);
let name = names[0];
for (let k = 0; k < names.length; k++) {
  if (names[k].endsWith('.in')) { name = names[k]; break; }
}
const buf = readFileSync(inDir + '/' + name);
const len = buf.length;

// Answers run shorter than the lines they came from except for empty or
// near-empty lines (INVALID is 7 bytes), so start at the input size and
// double only if a test is mostly blank lines.
let out = Buffer.allocUnsafe(len + 64);
let o = 0;

const digits = new Uint8Array(128); // digit values of the current line
let nd = 0;    // how many digits collected
let plus = 0;  // a '+' was seen in the number part
let bad = 0;   // the line is already known INVALID

function grow() {
  const bigger = Buffer.allocUnsafe(out.length * 2);
  out.copy(bigger, 0, 0, o);
  out = bigger;
}

function writeInvalid() {
  if (o + 8 > out.length) grow();
  out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
  out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
  o += 8;
}

// Decide the finished line from its collected digits and append the answer.
function emit() {
  if (bad || nd === 0) { writeInvalid(); return; }
  let s = 0; // index in digits where calling code + national part begins
  if (!plus) {
    const d0 = digits[0];
    if (d0 === 0) {
      if (nd >= 2 && digits[1] === 0) s = 2;                    // 00 prefix
      else if (nd >= 3 && digits[1] === 1 && digits[2] === 1) s = 3; // 011
      else { writeInvalid(); return; }                          // lone trunk 0
    } else if (nd === 10 && d0 >= 2) {
      // Ten bare digits starting 2-9: North American national number.
      if (o + 13 > out.length) grow();
      out[o++] = 43; out[o++] = 49;
      for (let k = 0; k < 10; k++) out[o++] = digits[k] + 48;
      out[o++] = 10;
      return;
    }
  }
  const r = nd - s;
  if (r === 0) { writeInvalid(); return; }
  const c0 = digits[s];
  if (c0 === 0) { writeInvalid(); return; } // no calling code starts with 0
  let info, codeLen;
  if (c0 === 1) { info = TABLE[1]; codeLen = 1; }
  else if (r >= 2 && (info = TABLE[c0 * 10 + digits[s + 1]]) !== 0) codeLen = 2;
  else if (r >= 3 && (info = TABLE[c0 * 100 + digits[s + 1] * 10 + digits[s + 2]]) !== 0) codeLen = 3;
  else { writeInvalid(); return; }
  let ns = s + codeLen; // start of the national part
  if ((info & 4) !== 0 && ns < nd && digits[ns] === 0) ns++; // drop trunk 0 once
  const nlen = nd - ns;
  if (nlen > 11 || ((info >> (3 + nlen)) & 1) === 0) { writeInvalid(); return; }
  const first = digits[ns];
  if (first === 0 && (info & 2) === 0) { writeInvalid(); return; } // Italy exempt
  if ((info & 1) !== 0 && first < 2) { writeInvalid(); return; }    // +1 starts 2-9
  if (o + 18 > out.length) grow();
  out[o++] = 43;
  for (let k = s; k < s + codeLen; k++) out[o++] = digits[k] + 48;
  for (let k = ns; k < nd; k++) out[o++] = digits[k] + 48;
  out[o++] = 10;
}

// The first letter or '#' of a line starts a tail that must be an extension:
// marker x / ext / ext. / extension / # (any letter case), optional blanks,
// 1-6 digits, optional blanks, end of line. Validate it from index i, set
// `bad` if it is anything else, and return the index of the line's LF (or
// the end of the buffer). Peeking past the LF is safe: LF matches none of
// the marker letters, so a marker split by a line end never validates.
function scanTail(i) {
  let j = i;
  const b = buf[j];
  if (b === 35 || b === 120 || b === 88) {          // '#' or 'x' / 'X'
    j++;
  } else if (b === 101 || b === 69) {                // 'e' / 'E': ext family
    if ((buf[j + 1] | 32) === 120 && (buf[j + 2] | 32) === 116) {
      if (buf[j + 3] === 46) j += 4;                // ext.
      else if ((buf[j + 3] | 32) === 101 && (buf[j + 4] | 32) === 110 &&
               (buf[j + 5] | 32) === 115 && (buf[j + 6] | 32) === 105 &&
               (buf[j + 7] | 32) === 111 && (buf[j + 8] | 32) === 110) j += 9;
      else j += 3;                                  // ext
    } else {
      bad = 1;
    }
  } else {
    bad = 1;                                        // any other letter
  }
  if (!bad) {
    while (buf[j] === 32 || buf[j] === 9) j++;
    let k = 0;
    while (buf[j] >= 48 && buf[j] <= 57) { j++; k++; }
    if (k < 1 || k > 6) {
      bad = 1;
    } else {
      while (buf[j] === 32 || buf[j] === 9) j++;
      const e = buf[j];
      // End of line: LF, CR of a CR LF (or a trailing CR), or end of input.
      if (!(j >= len || e === 10 || (e === 13 && (j + 1 >= len || buf[j + 1] === 10)))) {
        bad = 1;
      }
    }
  }
  while (j < len && buf[j] !== 10) j++;
  return j;
}

let lineStart = 0; // index just past the last finished line
let i = 0;
while (i < len) {
  const c = CLS[buf[i]];
  if (c < 10) {                       // digit, then the rest of its run
    digits[nd++] = c;
    i++;
    while (i < len) {
      const b = buf[i];
      if (b < 48 || b > 57) break;
      digits[nd++] = b - 48;
      i++;
    }
  } else if (c === 13) {              // noise; swallow a blank run whole
    i++;
    while (i < len && (buf[i] === 32 || buf[i] === 9)) i++;
  } else if (c === 10) {              // LF: line done
    emit();
    nd = 0; plus = 0; bad = 0;
    i++;
    lineStart = i;
  } else if (c === 12) {              // '+': once, before any digit
    if (plus || nd > 0) bad = 1; else plus = 1;
    i++;
  } else if (c === 11 && (i + 1 >= len || buf[i + 1] === 10)) {
    emit();                           // CR of a CR LF line end
    nd = 0; plus = 0; bad = 0;
    i += i + 1 < len ? 2 : 1;
    lineStart = i;
  } else if (c === 14) {              // extension tail to end of line
    i = scanTail(i);
    emit();
    nd = 0; plus = 0; bad = 0;
    if (i < len) i++;                 // step over the LF
    lineStart = i;
  } else {
    bad = 1;                          // any other character
    i++;
  }
}
if (lineStart < len) emit(); // last line without a trailing LF

writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out.subarray(0, o));
