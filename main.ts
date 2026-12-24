import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

// Iterative RFC 8259 scanner over raw bytes, explicit container stack
// instead of recursion. A kept line is exactly one object value.
type Frame = { obj: boolean; phase: number };
// object phases: 0 key-or-end, 1 key, 2 colon, 3 value, 4 comma-or-end
// array phases:  0 value-or-end, 1 value, 4 comma-or-end

function scanObjectLine(b: Buffer): boolean {
  const n = b.length;
  let i = 0;
  const skipWs = () => {
    while (i < n && (b[i] === 32 || b[i] === 9 || b[i] === 13)) i++;
  };
  const isDigit = (c: number) => c >= 48 && c <= 57;

  function scanString(): boolean {
    i++; // opening quote
    while (i < n) {
      const c = b[i];
      if (c === 34) {
        i++;
        return true;
      }
      if (c < 32) return false;
      if (c !== 92) {
        i++;
        continue;
      }
      i++;
      if (i >= n) return false;
      const e = b[i];
      if (e === 117) {
        if (i + 4 >= n) return false;
        for (let k = 1; k <= 4; k++) {
          const h = b[i + k];
          const ok =
            isDigit(h) || (h >= 97 && h <= 102) || (h >= 65 && h <= 70);
          if (!ok) return false;
        }
        i += 5;
      } else if ("\"\\/bfnrt".includes(String.fromCharCode(e))) {
        i++;
      } else {
        return false;
      }
    }
    return false;
  }

  function scanNumber(): boolean {
    if (b[i] === 45) i++;
    if (i >= n) return false;
    if (b[i] === 48) i++;
    else if (b[i] >= 49 && b[i] <= 57) {
      while (i < n && isDigit(b[i])) i++;
    } else return false;
    if (i < n && b[i] === 46) {
      i++;
      if (i >= n || !isDigit(b[i])) return false;
      while (i < n && isDigit(b[i])) i++;
    }
    if (i < n && (b[i] === 101 || b[i] === 69)) {
      i++;
      if (i < n && (b[i] === 43 || b[i] === 45)) i++;
      if (i >= n || !isDigit(b[i])) return false;
      while (i < n && isDigit(b[i])) i++;
    }
    return true;
  }

  function scanLiteral(word: string): boolean {
    if (i + word.length > n) return false;
    for (let k = 0; k < word.length; k++) {
      if (b[i + k] !== word.charCodeAt(k)) return false;
    }
    i += word.length;
    return true;
  }

  skipWs();
  if (i >= n || b[i] !== 123) return false;
  const stack: Frame[] = [{ obj: true, phase: 0 }];
  i++;
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    skipWs();
    if (i >= n) return false;
    const c = b[i];
    if (top.obj) {
      if (top.phase === 0 || top.phase === 1) {
        if (c === 125 && top.phase === 0) {
          i++;
          stack.pop();
          continue;
        }
        if (c !== 34 || !scanString()) return false;
        top.phase = 2;
        continue;
      }
      if (top.phase === 2) {
        if (c !== 58) return false;
        i++;
        top.phase = 3;
        continue;
      }
      if (top.phase === 4) {
        if (c === 44) {
          i++;
          top.phase = 1;
          continue;
        }
        if (c === 125) {
          i++;
          stack.pop();
          continue;
        }
        return false;
      }
    } else {
      if (top.phase === 4) {
        if (c === 44) {
          i++;
          top.phase = 1;
          continue;
        }
        if (c === 93) {
          i++;
          stack.pop();
          continue;
        }
        return false;
      }
      if (c === 93 && top.phase === 0) {
        i++;
        stack.pop();
        continue;
      }
    }
    // A value is expected here (object phase 3, array phase 0 or 1).
    top.phase = 4;
    if (c === 123) {
      i++;
      stack.push({ obj: true, phase: 0 });
    } else if (c === 91) {
      i++;
      stack.push({ obj: false, phase: 0 });
    } else if (c === 34) {
      if (!scanString()) return false;
    } else if (c === 116) {
      if (!scanLiteral("true")) return false;
    } else if (c === 102) {
      if (!scanLiteral("false")) return false;
    } else if (c === 110) {
      if (!scanLiteral("null")) return false;
    } else if (!scanNumber()) {
      return false;
    }
  }
  skipWs();
  return i === n; // trailing junk or a second value drops the line
}

mkdirSync(outDir, { recursive: true });
const lf = Buffer.from([10]);
for (const name of readdirSync(inDir).filter((x) => x.endsWith(".in")).sort()) {
  const data = readFileSync(join(inDir, name));
  const parts: Buffer[] = [];
  let start = 0;
  while (start < data.length) {
    let end = data.indexOf(10, start);
    if (end < 0) end = data.length;
    const line = data.subarray(start, end);
    if (scanObjectLine(line)) parts.push(line, lf);
    start = end + 1;
  }
  writeFileSync(join(outDir, name.slice(0, -3) + ".out"), Buffer.concat(parts));
}
