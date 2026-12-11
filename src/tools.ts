import {
  Braces,
  FileCode,
  Paintbrush,
  FileJson,
  Gem,
  Variable,
  Palette,
  Workflow,
  Database,
  ListFilter,
  FileInput,
  FileOutput,
  Table2,
  TableProperties,
  Binary,
  CaseSensitive,
  SwatchBook,
  ArrowDownToLine,
  ArrowUpFromLine,
  FileKey,
  Image,
  ArrowRightToLine,
  ArrowLeftToLine,
  Link2,
  Ampersand,
  Slash,
  LockKeyhole,
  LockKeyholeOpen,
  Link2Off,
  KeyRound,
  CalendarClock,
  Regex,
  PanelTop,
  FileDiff,
  TextSearch,
  BookOpenText,
  CalendarDays,
  BadgeCheck,
  Fingerprint,
  TextQuote,
  QrCode,
  Hash,
  Dices,
  CodeXml,
  FileImage,
  Terminal,
  FileType2,
  FileTerminal,
  SquareTerminal,
  Cpu,
  Activity,
  Globe,
  Route,
  Gauge,
  type LucideIcon,
} from "lucide-react";

import { phpRunnerVersionLabel, phpRunnerVersions } from "./php-runner/versions";

type Group =
  "Format" | "Run Code" | "Convert" | "Network" | "Encode & decode" | "Inspect" | "Generate" | "Code";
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

export const formatConversionToolIds = new Set([
  "yaml-json",
  "json-yaml",
  "json-csv",
  "csv-json",
  "php-json",
  "json-php",
  "hex",
  "hex-ascii",
  "html-jsx",
  "svg-css",
  "curl-code",
  "json-code",
]);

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
    FileCode,
    "<p>Hello</p>",
    formatModes,
  ),
  tool(
    "css-format",
    "CSS",
    "Format or minify CSS",
    "Format",
    Paintbrush,
    "body { color: navy; }",
    formatModes,
  ),
  tool(
    "js-format",
    "JavaScript",
    "Format or minify JavaScript",
    "Format",
    FileJson,
    "const answer = 42;",
    formatModes,
  ),
  tool(
    "erb-format",
    "ERB",
    "Format or compact embedded Ruby templates",
    "Format",
    Gem,
    "<p><%= name %></p>",
    formatModes,
  ),
  tool(
    "less-format",
    "LESS",
    "Format or minify LESS",
    "Format",
    Variable,
    "@accent: #005fa3;",
    formatModes,
  ),
  tool(
    "scss-format",
    "SCSS",
    "Format or minify SCSS",
    "Format",
    Palette,
    "$accent: #005fa3;",
    formatModes,
  ),
  tool(
    "xml-format",
    "XML",
    "Format or compact XML",
    "Format",
    Workflow,
    "<root><item /></root>",
    formatModes,
  ),
  tool(
    "sql-format",
    "SQL",
    "Format a SQL query",
    "Format",
    Database,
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
    ListFilter,
    "Enter one item per line",
    [
      mode("sort", "Sort"),
      mode("reverse", "Reverse"),
      mode("dedupe", "Dedupe"),
      mode("sort-dedupe", "Sort & dedupe"),
    ],
  ),

  tool(
    "php-runner",
    "PHP Runner",
    "Run PHP code locally",
    "Run Code",
    FileTerminal,
    "Enter PHP code",
    phpRunnerVersions.map((version) => mode(version, phpRunnerVersionLabel(version))),
  ),

  tool(
    "rust-runner",
    "Rust Runner",
    "Compile and run Rust code locally",
    "Run Code",
    Cpu,
    "Enter Rust code",
    [mode("stable", "Stable")],
  ),
  tool(
    "node-runner",
    "Node Runner",
    "Run a single-file snippet with Node.js 22.13 or later",
    "Run Code",
    SquareTerminal,
    "Enter JavaScript, TypeScript, or JSX",
    [mode("ts", "TypeScript"), mode("tsx", "TSX"), mode("jsx", "JSX"), mode("js", "JavaScript")],
  ),

  tool(
    "yaml-json",
    "YAML to JSON",
    "Convert YAML to JSON",
    "Convert",
    FileInput,
    "name: ByteUnpack",
    jsonModes,
  ),
  tool(
    "json-yaml",
    "JSON to YAML",
    "Convert JSON to YAML",
    "Convert",
    FileOutput,
    '{"name":"ByteUnpack"}',
  ),
  tool(
    "json-csv",
    "JSON to CSV",
    "Convert JSON records to a CSV table",
    "Convert",
    Table2,
    '[{"name":"ByteUnpack","offline":true}]',
  ),
  tool(
    "csv-json",
    "CSV to JSON",
    "Convert CSV rows to JSON",
    "Convert",
    TableProperties,
    "name,offline\nByteUnpack,true",
    jsonModes,
  ),
  tool(
    "number-base",
    "Number base",
    "Convert integers between bases",
    "Convert",
    Binary,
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
    CaseSensitive,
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
    SwatchBook,
    "#7a66d9 or rgb(122, 102, 217)",
  ),
  tool(
    "php-json",
    "PHP to JSON",
    "Convert a PHP data literal to JSON",
    "Convert",
    ArrowDownToLine,
    "['name' => 'ByteUnpack']",
  ),
  tool(
    "json-php",
    "JSON to PHP",
    "Convert JSON to a PHP data literal",
    "Convert",
    ArrowUpFromLine,
    '{"name":"ByteUnpack"}',
  ),

  tool(
    "dns-lookup",
    "DNS Lookup",
    "Look up DNS records",
    "Network",
    Globe,
    "example.com",
    ["A", "AAAA", "MX", "TXT", "NS", "CNAME", "SOA", "CAA", "SRV", "PTR"].map((record) => mode(record, record)),
  ),
  tool(
    "ping",
    "Ping",
    "Check latency and packet loss",
    "Network",
    Activity,
    "example.com",
  ),
  tool(
    "traceroute",
    "Traceroute",
    "Trace the route to a host",
    "Network",
    Route,
    "example.com",
  ),
  tool(
    "speed-test",
    "Internet Speed",
    "Measure internet connection quality",
    "Network",
    Gauge,
    "",
  ),

  tool(
    "base64",
    "Base64",
    "Encode or decode text",
    "Encode & decode",
    FileKey,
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
    ArrowRightToLine,
    "Enter ASCII text",
    [mode("encode", "Encode")],
  ),
  tool(
    "hex-ascii",
    "Hex to ASCII",
    "Decode ASCII from hexadecimal",
    "Encode & decode",
    ArrowLeftToLine,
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
    Ampersand,
    "<p>&</p>",
    codecModes,
  ),
  tool(
    "escape",
    "Backslash escape",
    "Escape or unescape backslash sequences",
    "Encode & decode",
    Slash,
    "Enter text or escaped text",
    codecModes,
  ),
  tool(
    "php-serialize",
    "PHP serialize",
    "Serialize a PHP data literal",
    "Encode & decode",
    LockKeyhole,
    "['name' => 'ByteUnpack']",
  ),
  tool(
    "php-unserialize",
    "PHP unserialize",
    "Inspect serialized PHP arrays and scalar values",
    "Encode & decode",
    LockKeyholeOpen,
    's:10:"ByteUnpack";',
  ),

  tool(
    "url",
    "URL parser",
    "Inspect URL components and query parameters",
    "Inspect",
    Link2Off,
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
    Regex,
    "Text to match",
    [mode("find", "Find matches"), mode("replace", "Replace")],
  ),
  tool(
    "html-preview",
    "HTML preview",
    "Render HTML locally",
    "Inspect",
    PanelTop,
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
    TextSearch,
    "Enter text to inspect",
  ),
  tool(
    "markdown-preview",
    "Markdown preview",
    "Render Markdown locally",
    "Inspect",
    BookOpenText,
    "# Hello",
    [mode("", "Preview")],
  ),
  tool(
    "cron",
    "Cron parser",
    "List upcoming executions for a schedule",
    "Inspect",
    CalendarDays,
    "0 9 * * 1-5",
  ),
  tool(
    "x509",
    "X.509 certificate",
    "Inspect a certificate and its validity dates",
    "Inspect",
    BadgeCheck,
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
    TextQuote,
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
    Dices,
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
    CodeXml,
    '<div class="page">Hello</div>',
  ),
  tool(
    "svg-css",
    "SVG to CSS",
    "Create a CSS data URL from SVG",
    "Code",
    FileImage,
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    [mode("url", "Percent-encoded"), mode("base64", "Base64")],
  ),
  tool(
    "curl-code",
    "cURL to code",
    "Convert a cURL command into request code",
    "Code",
    Terminal,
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
    FileType2,
    '{"name":"ByteUnpack"}',
    [
      mode("typescript", "TypeScript"),
      mode("python", "Python"),
      mode("rust", "Rust"),
    ],
  ),
];

export const networkToolIds = new Set(
  tools.filter((entry) => entry.group === "Network").map((entry) => entry.id),
);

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
