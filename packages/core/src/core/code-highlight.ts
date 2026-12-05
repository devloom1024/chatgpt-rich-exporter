export type HighlightTokenKind =
  | "plain"
  | "key"
  | "string"
  | "number"
  | "literal"
  | "keyword"
  | "comment"
  | "fn"
  | "type"
  | "punct";

export type HighlightToken = {
  kind: HighlightTokenKind;
  value: string;
};

const COMMON_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue",
  "debugger", "default", "defer", "def", "del", "delete", "do", "elif", "else",
  "enum", "except", "export", "extends", "extern", "finally", "fn", "for", "from",
  "func", "function", "global", "go", "goto", "if", "impl", "implements", "import",
  "in", "instanceof", "interface", "is", "lambda", "let", "loop", "match", "mod",
  "mut", "namespace", "new", "nonlocal", "not", "of", "or", "override", "package",
  "pass", "private", "protected", "pub", "public", "raise", "readonly", "ref",
  "return", "self", "Self", "static", "struct", "super", "switch", "synchronized",
  "this", "throw", "throws", "trait", "try", "type", "typeof", "unsafe", "use",
  "using", "val", "var", "void", "where", "while", "with", "yield", "and"
]);

const SQL_KEYWORDS = new Set([
  "select", "from", "where", "join", "left", "right", "inner", "outer", "full",
  "on", "as", "and", "or", "not", "in", "is", "null", "insert", "into", "values",
  "update", "set", "delete", "create", "table", "index", "view", "drop", "alter",
  "add", "column", "primary", "key", "foreign", "references", "group", "order",
  "by", "asc", "desc", "limit", "offset", "having", "distinct", "union", "all",
  "case", "when", "then", "else", "end", "exists", "between", "like", "count",
  "sum", "avg", "min", "max"
]);

const SHELL_KEYWORDS = new Set([
  "if", "then", "else", "elif", "fi", "for", "while", "do", "done", "case", "esac",
  "in", "function", "export", "local", "return", "exit", "echo", "cd", "set", "unset"
]);

const LITERALS = new Set(["true", "false", "null", "undefined", "None", "True", "False", "nil", "NaN", "Infinity"]);

function normalizeLanguage(language?: string): string {
  const raw = (language || "").trim().toLowerCase();
  if (raw === "json5" || raw === "jsonc" || raw === "jsonl") return "json";
  if (raw === "yml") return "yaml";
  if (raw === "sh" || raw === "zsh" || raw === "shell") return "bash";
  if (raw === "py") return "python";
  if (raw === "js" || raw === "mjs" || raw === "cjs") return "javascript";
  if (raw === "ts" || raw === "mts" || raw === "cts") return "typescript";
  if (raw === "xml" || raw === "svg") return "html";
  return raw;
}

function pushToken(tokens: HighlightToken[], kind: HighlightTokenKind, value: string): void {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind) {
    last.value += value;
  } else {
    tokens.push({ kind, value });
  }
}

function tokenizeJson(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}\[\],:])/g;
  let cursor = 0;
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) pushToken(tokens, "plain", code.slice(cursor, index));
    if (match[1]) {
      pushToken(tokens, "comment", match[1]);
    } else if (match[2]) {
      if (match[3]) {
        pushToken(tokens, "key", match[2]);
        pushToken(tokens, "plain", match[3].slice(0, -1));
        pushToken(tokens, "punct", ":");
      } else {
        pushToken(tokens, "string", match[2]);
      }
    } else if (match[4]) {
      pushToken(tokens, "number", match[4]);
    } else if (match[5]) {
      pushToken(tokens, "literal", match[5]);
    } else if (match[6]) {
      pushToken(tokens, "punct", match[6]);
    }
    cursor = index + match[0].length;
  }
  if (cursor < code.length) pushToken(tokens, "plain", code.slice(cursor));
  return tokens;
}

function tokenizeYaml(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const lines = code.split("\n");
  lines.forEach((line, idx) => {
    if (idx > 0) pushToken(tokens, "plain", "\n");
    const commentOnly = /^(\s*)(#.*)$/.exec(line);
    if (commentOnly) {
      pushToken(tokens, "plain", commentOnly[1]);
      pushToken(tokens, "comment", commentOnly[2]);
      return;
    }
    const kv = /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')(\s*:\s*)(.*)$/.exec(line);
    if (kv) {
      pushToken(tokens, "plain", kv[1]);
      pushToken(tokens, "key", kv[2]);
      pushToken(tokens, "punct", kv[3]);
      const rest = kv[4];
      if (!rest) return;
      if (/^(true|false|null|~)$/i.test(rest.trim())) pushToken(tokens, "literal", rest);
      else if (/^-?\d+(?:\.\d+)?$/.test(rest.trim())) pushToken(tokens, "number", rest);
      else if (/^["'].*["']$/.test(rest.trim())) pushToken(tokens, "string", rest);
      else pushToken(tokens, "string", rest);
      return;
    }
    pushToken(tokens, "plain", line);
  });
  return tokens;
}

function tokenizeHtml(code: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const pattern = /(<!--[\s\S]*?-->)|(<\/?[A-Za-z][\w:-]*)|(\/?>)|([A-Za-z_:][\w:.-]*)(?=\s*=)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
  let cursor = 0;
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) pushToken(tokens, "plain", code.slice(cursor, index));
    if (match[1]) pushToken(tokens, "comment", match[1]);
    else if (match[2]) pushToken(tokens, "keyword", match[2]);
    else if (match[3]) pushToken(tokens, "punct", match[3]);
    else if (match[4]) pushToken(tokens, "key", match[4]);
    else if (match[5]) pushToken(tokens, "string", match[5]);
    cursor = index + match[0].length;
  }
  if (cursor < code.length) pushToken(tokens, "plain", code.slice(cursor));
  return tokens;
}

function tokenizeGeneric(code: string, lang: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const isHashCommentLang = lang === "python" || lang === "bash" || lang === "ruby" || lang === "toml" || lang === "ini" || lang === "dockerfile";
  const isSql = lang === "sql";
  const isCss = lang === "css" || lang === "scss";

  const commentPart = isHashCommentLang
    ? "(#[^\\n]*)"
    : isSql
      ? "(--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)"
      : "(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)";

  const pattern = new RegExp(
    `${commentPart}|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(@[A-Za-z_][\\w.]*)|\\b(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?(?:px|rem|em|vh|vw|%)?)\\b|([A-Za-z_$][\\w$-]*)`,
    "g"
  );

  let cursor = 0;
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) pushToken(tokens, "plain", code.slice(cursor, index));
    if (match[1]) {
      pushToken(tokens, "comment", match[1]);
    } else if (match[2]) {
      pushToken(tokens, "string", match[2]);
    } else if (match[3]) {
      pushToken(tokens, "type", match[3]);
    } else if (match[4]) {
      pushToken(tokens, "number", match[4]);
    } else if (match[5]) {
      const word = match[5];
      const nextChar = code[index + word.length];
      if (isCss && nextChar === ":") {
        pushToken(tokens, "key", word);
      } else if (isSql && SQL_KEYWORDS.has(word.toLowerCase())) {
        pushToken(tokens, "keyword", word);
      } else if (lang === "bash" && SHELL_KEYWORDS.has(word)) {
        pushToken(tokens, "keyword", word);
      } else if (LITERALS.has(word)) {
        pushToken(tokens, "literal", word);
      } else if (!isCss && COMMON_KEYWORDS.has(word)) {
        pushToken(tokens, "keyword", word);
      } else if (nextChar === "(") {
        pushToken(tokens, "fn", word);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1) {
        pushToken(tokens, "type", word);
      } else {
        pushToken(tokens, "plain", word);
      }
    }
    cursor = index + match[0].length;
  }
  if (cursor < code.length) pushToken(tokens, "plain", code.slice(cursor));
  return tokens;
}

export function highlightCode(code: string, language?: string): HighlightToken[] {
  if (!code) return [];
  const lang = normalizeLanguage(language);
  if (lang === "json") return tokenizeJson(code);
  if (lang === "yaml") return tokenizeYaml(code);
  if (lang === "html") return tokenizeHtml(code);
  if (lang === "text" || lang === "plaintext" || lang === "txt") {
    return [{ kind: "plain", value: code }];
  }
  return tokenizeGeneric(code, lang);
}
