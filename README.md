# Fastest Phone Normalizer — single-pass byte scan, precomputed code table

[![make.fun · u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/moraclem/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/moraclem/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

Bounty: https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984

Entry for the make.fun "Fastest Phone Normalizer" bounty: read messy
international phone numbers (one per line) and write each as E.164
(`+` followed by digits) or `INVALID`, under the bounty's seven-step
reading and its table of 46 calling codes.

## Technique

- **One pass over the raw bytes.** The input file is read once as a
  `Buffer` and walked byte by byte exactly once. No regular expressions,
  no splitting the input into line strings, no per-line string work at
  all: digits of the current line collect into a small reusable array and
  the answer is written straight into one preallocated output buffer.
- **Precomputed numeric lookup.** The 46 calling codes live in a flat
  array indexed by the numeric code itself (1, 20, 44, 212, ...). Each
  entry packs the allowed national-number lengths as a bitmask plus the
  trunk-0, Italy and North-American flags into one integer, so deciding a
  line is two array reads and a few bit tests. No code is a prefix of
  another, so a two-digit hit is final and only a miss probes three
  digits.
- **Extensions validated in place.** The first letter or `#` starts a
  tail that must match a marker (`x`, `ext`, `ext.`, `extension`, `#`,
  any case), optional blanks, 1–6 digits, optional blanks, end of line;
  it is checked by direct byte compares without slicing the line.
- **Minimal startup.** Only Node builtins (`node:fs`) and a tiny table
  build (46 entries). The program itself lives in `run.mjs` and
  `main.ts` is a single import line: Node strips types from a `.ts`
  file at every start and that work grows with the file, while a `.mjs`
  file is parsed as-is, so the split keeps the stripping cost off the
  timed path. A byte-class table (digit / line end / plus / noise /
  extension tail / other) drives the scan, and digit runs are consumed
  in a tight inner loop.

## Benchmark

Full-process timing (Node startup included), median of 15 interleaved
runs on the build machine, against a naive regex/split implementation
of the same rules (kept outside this repo). The baseline runs as a
plain `.mjs` file, so it pays no type-stripping cost at all; the entry
still beats it on the practice test and most stress distributions:

| input (52,000 lines) | entry | naive baseline | margin |
|---|---|---|---|
| practice (0.97 MB) | 221 ms | 233 ms | 5% faster |
| all-INVALID (0.71 MB) | 211 ms | 187 ms | 13% slower |
| extension-heavy (1.36 MB) | 216 ms | 252 ms | 14% faster |
| all-CRLF (0.91 MB) | 211 ms | 232 ms | 9% faster |
| mixed countries/trunk (0.93 MB) | 206 ms | 244 ms | 16% faster |
| short NANP lines (0.66 MB) | 204 ms | 200 ms | 2% slower |

The two losing rows are the shortest inputs, where the fixed `.ts`
loader cost dominates; measured without it (running `run.mjs`
directly), the scan itself took 142 ms on practice against the
baseline's 237 ms in the same interleaved session. Correctness was
checked byte-for-byte on all four public examples and against a slow
reference implementation on 240,133 generated lines (structured and
random-soup, LF / CRLF / mixed / no trailing LF / empty files).

## Run

`main.ts` reads the single `.in` file in `/input` (or
`$MAKEFUN_INPUT_DIR`) and writes the matching `.out` file in `/output`
(or `$MAKEFUN_OUTPUT_DIR`), one answer line per input line.
