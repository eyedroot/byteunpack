import {
  Braces,
  CalendarClock,
  Code2,
  FileDiff,
  FileText,
  Fingerprint,
  Hash,
  Image,
  KeyRound,
  Link2,
  QrCode,
  Shuffle,
  Type,
  type LucideIcon,
} from "lucide-react";

type Group =
  "Format" | "Convert" | "Encode & decode" | "Inspect" | "Generate" | "Code";
type Mode = { value: string; label: string };

export type Tool = {
  id: string;
  name: string;
  description: string;
  group: Group;
  icon: LucideIcon;
  modes: Mode[];
  placeholder: string;
};

const formatModes = [
  { value: "format", label: "Format" },
  { value: "minify", label: "Minify" },
];
const codecModes = [
  { value: "encode", label: "Encode" },
  { value: "decode", label: "Decode" },
];
const jsonModes = [
  { value: "format", label: "Format" },
  { value: "minify", label: "Minify" },
];
const mode = (value: string, label: string): Mode => ({ value, label });

function tool(
  id: string,
  name: string,
  description: string,
  group: Group,
  icon: LucideIcon,
  placeholder: string,
  modes: Mode[] = [mode("", "Run")],
): Tool {
  return { id, name, description, group, icon, placeholder, modes };
}

export const tools: Tool[] = [
  tool(
    "json",
    "JSON",
    "Format, validate, and minify",
    "Format",
    Braces,
    '{ "hello": "world" }',
    [
      ...formatModes,
      mode("validate", "Validate"),
      mode("sort", "Sort keys"),
      mode("path", "JSONPath"),
      mode("jsonl", "JSON lines"),
    ],
  ),
  tool(
    "html-format",
    "HTML",
    "Format or compact HTML",
    "Format",
    Code2,
    "<p>Hello</p>",
    formatModes,
  ),
  tool(
    "css-format",
    "CSS",
    "Format or minify CSS",
    "Format",
    Code2,
    "body { color: navy; }",
    formatModes,
  ),
  tool(
    "js-format",
    "JavaScript",
    "Format or minify JavaScript",
    "Format",
    Code2,
    "const answer = 42;",
    formatModes,
  ),
  tool(
    "erb-format",
    "ERB",
    "Format or compact embedded Ruby templates",
    "Format",
    Code2,
    "<p><%= name %></p>",
    formatModes,
  ),
  tool(
    "less-format",
    "LESS",
    "Format or minify LESS",
    "Format",
    Code2,
    "@accent: #005fa3;",
    formatModes,
  ),
  tool(
    "scss-format",
    "SCSS",
    "Format or minify SCSS",
    "Format",
    Code2,
    "$accent: #005fa3;",
    formatModes,
  ),
  tool(
    "xml-format",
    "XML",
    "Format or compact XML",
    "Format",
    Code2,
    "<root><item /></root>",
    formatModes,
  ),
  tool(
    "sql-format",
    "SQL",
    "Format a SQL query",
    "Format",
    Code2,
    "select id from events;",
    [
      mode("generic", "Generic"),
      mode("mysql", "MySQL"),
      mode("mariadb", "MariaDB"),
      mode("postgres", "PostgreSQL"),
      mode("plsql", "PL/SQL"),
    ],
  ),
  tool(
    "lines",
    "Line sort & dedupe",
    "Sort, reverse, and remove duplicate lines",
    "Format",
    Type,
    "Enter one item per line",
    [
      mode("sort", "Sort"),
      mode("reverse", "Reverse"),
      mode("dedupe", "Dedupe"),
      mode("sort-dedupe", "Sort & dedupe"),
    ],
  ),

  tool(
    "yaml-json",
    "YAML to JSON",
    "Convert YAML to JSON",
    "Convert",
    Shuffle,
    "name: ByteUnpack",
    jsonModes,
  ),
  tool(
    "json-yaml",
    "JSON to YAML",
    "Convert JSON to YAML",
    "Convert",
    Shuffle,
    '{"name":"ByteUnpack"}',
  ),
  tool(
    "json-csv",
    "JSON to CSV",
    "Convert JSON records to a CSV table",
    "Convert",
    Shuffle,
    '[{"name":"ByteUnpack","offline":true}]',
  ),
  tool(
    "csv-json",
    "CSV to JSON",
    "Convert CSV rows to JSON",
    "Convert",
    Shuffle,
    "name,offline\nByteUnpack,true",
    jsonModes,
  ),
  tool(
    "number-base",
    "Number base",
    "Convert integers between bases",
    "Convert",
    Hash,
    "255 or 0xFF",
    [
      mode("hex", "Hexadecimal"),
      mode("bin", "Binary"),
      mode("oct", "Octal"),
      mode("dec", "Decimal"),
    ],
  ),
  tool(
    "case",
    "String case",
    "Convert naming styles",
    "Convert",
    Type,
    "Example text",
    [
      mode("camel", "camelCase"),
      mode("pascal", "PascalCase"),
      mode("snake", "snake_case"),
      mode("kebab", "kebab-case"),
      mode("constant", "CONSTANT_CASE"),
      mode("title", "Title Case"),
      mode("lower", "lower"),
      mode("upper", "UPPER"),
    ],
  ),
  tool(
    "color",
    "Color",
    "Convert color formats and inspect channels",
    "Convert",
    Shuffle,
    "#7a66d9 or rgb(122, 102, 217)",
  ),
  tool(
    "php-json",
    "PHP to JSON",
    "Convert a PHP data literal to JSON",
    "Convert",
    Shuffle,
    "['name' => 'ByteUnpack']",
  ),
  tool(
    "json-php",
    "JSON to PHP",
    "Convert JSON to a PHP data literal",
    "Convert",
    Shuffle,
    '{"name":"ByteUnpack"}',
  ),

  tool(
    "base64",
    "Base64",
    "Encode or decode text",
    "Encode & decode",
    Code2,
    "Enter text or Base64",
    codecModes,
  ),
  tool(
    "base64-image",
    "Base64 image",
    "Encode an image or preview Base64 image data",
    "Encode & decode",
    Image,
    "Choose an image or paste a Base64 image",
    codecModes,
  ),
  tool(
    "hex",
    "ASCII to Hex",
    "Encode ASCII text as hexadecimal",
    "Encode & decode",
    Code2,
    "Enter ASCII text",
    [mode("encode", "Encode")],
  ),
  tool(
    "hex-ascii",
    "Hex to ASCII",
    "Decode ASCII from hexadecimal",
    "Encode & decode",
    Code2,
    "48656c6c6f",
    [mode("decode", "Decode")],
  ),
  tool(
    "url-codec",
    "URL encode & decode",
    "Percent-encode and decode URL components",
    "Encode & decode",
    Link2,
    "Enter a URL component",
    [...codecModes, mode("decode-form", "Decode form")],
  ),
  tool(
    "html-entity",
    "HTML entities",
    "Encode or decode HTML entities",
    "Encode & decode",
    Code2,
    "<p>&</p>",
    codecModes,
  ),
  tool(
    "escape",
    "Backslash escape",
    "Escape or unescape backslash sequences",
    "Encode & decode",
    Code2,
    "Enter text or escaped text",
    codecModes,
  ),
  tool(
    "php-serialize",
    "PHP serialize",
    "Serialize a PHP data literal",
    "Encode & decode",
    Code2,
    "['name' => 'ByteUnpack']",
  ),
  tool(
    "php-unserialize",
    "PHP unserialize",
    "Inspect serialized PHP arrays and scalar values",
    "Encode & decode",
    Code2,
    's:10:"ByteUnpack";',
  ),

  tool(
    "url",
    "URL parser",
    "Inspect URL components and query parameters",
    "Inspect",
    Link2,
    "https://example.com/path?key=value",
    [mode("parse", "Parse URL"), mode("query", "Query to JSON")],
  ),
  tool(
    "jwt",
    "JWT",
    "Inspect claims or verify a signature with a local key",
    "Inspect",
    KeyRound,
    "Paste a JWT",
    [
      mode("inspect", "Inspect"),
      ...[
        "HS256",
        "HS384",
        "HS512",
        "RS256",
        "RS384",
        "RS512",
        "PS256",
        "PS384",
        "PS512",
        "ES256",
        "ES384",
        "EdDSA",
      ].map((algorithm) =>
        mode(algorithm.toLowerCase(), `Verify ${algorithm}`),
      ),
    ],
  ),
  tool(
    "time",
    "Unix time",
    "Convert a timestamp or date",
    "Inspect",
    CalendarClock,
    "1704067200 or 2024-01-01T00:00:00Z",
    [
      mode("auto", "Auto"),
      mode("seconds", "Seconds"),
      mode("milliseconds", "Milliseconds"),
      mode("microseconds", "Microseconds"),
      mode("nanoseconds", "Nanoseconds"),
    ],
  ),
  tool(
    "regex",
    "Regex tester",
    "Find matches and capture groups or replace text",
    "Inspect",
    Braces,
    "Text to match",
    [mode("find", "Find matches"), mode("replace", "Replace")],
  ),
  tool(
    "html-preview",
    "HTML preview",
    "Render HTML locally",
    "Inspect",
    FileText,
    "<h1>Hello</h1>",
    [mode("", "Preview")],
  ),
  tool(
    "diff",
    "Text diff",
    "Compare two pieces of text",
    "Inspect",
    FileDiff,
    "Paste original text",
    [mode("compare", "Compare")],
  ),
  tool(
    "string-inspect",
    "String inspector",
    "Count characters, bytes, lines, and words",
    "Inspect",
    Type,
    "Enter text to inspect",
  ),
  tool(
    "markdown-preview",
    "Markdown preview",
    "Render Markdown locally",
    "Inspect",
    FileText,
    "# Hello",
    [mode("", "Preview")],
  ),
  tool(
    "cron",
    "Cron parser",
    "List upcoming executions for a schedule",
    "Inspect",
    CalendarClock,
    "0 9 * * 1-5",
  ),
  tool(
    "x509",
    "X.509 certificate",
    "Inspect a certificate and its validity dates",
    "Inspect",
    KeyRound,
    "Paste a PEM certificate or Base64 DER",
  ),

  tool(
    "ids",
    "UUID, ULID & IDs",
    "Generate and inspect identifiers",
    "Generate",
    Fingerprint,
    "Paste an ID, enter a name, or set Nano ID length",
    [
      mode("uuid", "UUID v4"),
      mode("uuid-v1", "UUID v1"),
      mode("uuid-v3", "UUID v3"),
      mode("uuid-v5", "UUID v5"),
      mode("ulid", "ULID"),
      mode("objectid", "ObjectID"),
      mode("nanoid", "Nano ID"),
      mode("decode", "Decode"),
    ],
  ),
  tool(
    "lorem",
    "Lorem ipsum",
    "Generate placeholder text",
    "Generate",
    Type,
    "Enter a count (optional)",
    [
      mode("words", "Words"),
      mode("sentences", "Sentences"),
      mode("paragraphs", "Paragraphs"),
    ],
  ),
  tool(
    "qr",
    "QR code",
    "Generate a QR code or read it from an image",
    "Generate",
    QrCode,
    "Enter text or a URL",
    [mode("generate", "Generate"), mode("decode", "Read image")],
  ),
  tool(
    "hash",
    "Hash",
    "Generate a message digest",
    "Generate",
    Hash,
    "Enter text to hash",
    [
      "SHA-256",
      "SHA-224",
      "SHA-384",
      "SHA-512",
      "SHA-1",
      "MD5",
      "SHA3-224",
      "SHA3-256",
      "SHA3-384",
      "SHA3-512",
      "Keccak-256",
    ].map((label) =>
      mode(label.toLowerCase().replace(/^(sha|keccak)-/, "$1"), label),
    ),
  ),
  tool(
    "random",
    "Random string",
    "Generate a string with system randomness",
    "Generate",
    Fingerprint,
    "Enter a length (optional)",
    [
      mode("alphanumeric", "Alphanumeric"),
      mode("hex", "Hex"),
      mode("numeric", "Numeric"),
      mode("password", "Password"),
      mode("license", "License key"),
    ],
  ),

  tool(
    "html-jsx",
    "HTML to JSX",
    "Convert HTML markup to React JSX",
    "Code",
    Code2,
    '<div class="page">Hello</div>',
  ),
  tool(
    "svg-css",
    "SVG to CSS",
    "Create a CSS data URL from SVG",
    "Code",
    Code2,
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    [mode("url", "Percent-encoded"), mode("base64", "Base64")],
  ),
  tool(
    "curl-code",
    "cURL to code",
    "Convert a cURL command into request code",
    "Code",
    Code2,
    "curl https://example.com",
    [
      mode("fetch", "JavaScript · Fetch"),
      mode("node", "Node.js · Fetch"),
      mode("python", "Python"),
      mode("rust", "Rust"),
      mode("go", "Go"),
      mode("java", "Java"),
    ],
  ),
  tool(
    "json-code",
    "JSON to code",
    "Generate a type or value declaration",
    "Code",
    Code2,
    '{"name":"ByteUnpack"}',
    [
      mode("typescript", "TypeScript"),
      mode("python", "Python"),
      mode("rust", "Rust"),
    ],
  ),
];

export function suggestedTools(input: string): string[] {
  const value = input.trim();
  if (!value) return [];
  const candidates: string[] = [];
  if (/^[\[{]/.test(value)) {
    try {
      JSON.parse(value);
      candidates.push("json");
    } catch {
      /* Keep malformed JSON out of automatic suggestions. */
    }
  }
  if (/^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value))
    candidates.push("jwt");
  if (/^https?:\/\//i.test(value)) candidates.push("url");
  if (/^\d{10}(?:\d{3})?$/.test(value)) candidates.push("time");
  if (/^data:image\//i.test(value)) candidates.push("base64-image", "qr");
  if (/^-----BEGIN CERTIFICATE-----/.test(value)) candidates.push("x509");
  if (/^curl\s/.test(value)) candidates.push("curl-code");
  if (
    value.length >= 8 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    candidates.push("base64");
  return candidates;
}
