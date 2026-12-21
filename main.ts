// The program lives in run.mjs; this file only imports it. Node strips
// types from a .ts file at every start and that work grows with the file,
// so main.ts stays at one line and the code sits in a .mjs file that is
// parsed as-is.
import './run.mjs';
