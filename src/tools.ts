import {
  Braces,
  CalendarClock,
  Code2,
  FileDiff,
  Fingerprint,
  Hash,
  KeyRound,
  Link2,
  type LucideIcon,
} from "lucide-react";

export type Tool = {
  id: string;
  name: string;
  description: string;
  group: string;
  icon: LucideIcon;
  modes: { value: string; label: string }[];
  placeholder: string;
};

export const tools: Tool[] = [
  {
    id: "json",
    name: "JSON",
    description: "Format, validate, and minify",
    group: "Format",
    icon: Braces,
    modes: [
      { value: "format", label: "Format" },
      { value: "minify", label: "Minify" },
      { value: "validate", label: "Validate" },
    ],
    placeholder: '{ "hello": "world" }',
  },
  {
    id: "base64",
    name: "Base64",
    description: "Encode or decode text",
    group: "Encode & decode",
    icon: Code2,
    modes: [
      { value: "encode", label: "Encode" },
      { value: "decode", label: "Decode" },
    ],
    placeholder: "Enter text to encode",
  },
  {
    id: "hex",
    name: "Hex",
    description: "Convert ASCII and hexadecimal",
    group: "Encode & decode",
    icon: Code2,
    modes: [
      { value: "encode", label: "ASCII → Hex" },
      { value: "decode", label: "Hex → ASCII" },
    ],
    placeholder: "Enter ASCII text to convert",
  },
  {
    id: "url",
    name: "URL",
    description: "Parse, encode, or decode",
    group: "Inspect",
    icon: Link2,
    modes: [
      { value: "parse", label: "Parse" },
      { value: "encode", label: "Encode" },
      { value: "decode", label: "Decode" },
    ],
    placeholder: "https://example.com/path?key=value",
  },
  {
    id: "jwt",
    name: "JWT",
    description: "Inspect token claims",
    group: "Inspect",
    icon: KeyRound,
    modes: [{ value: "inspect", label: "Inspect" }],
    placeholder: "Paste a JWT",
  },
  {
    id: "time",
    name: "Unix time",
    description: "Convert a timestamp or date",
    group: "Inspect",
    icon: CalendarClock,
    modes: [{ value: "auto", label: "Convert" }],
    placeholder: "1704067200 or 2024-01-01T00:00:00Z",
  },
  {
    id: "diff",
    name: "Text diff",
    description: "Compare two pieces of text",
    group: "Inspect",
    icon: FileDiff,
    modes: [{ value: "compare", label: "Compare" }],
    placeholder: "Paste original text",
  },
  {
    id: "hash",
    name: "Hash",
    description: "Generate a message digest",
    group: "Generate",
    icon: Hash,
    modes: [
      { value: "sha256", label: "SHA-256" },
      { value: "sha512", label: "SHA-512" },
      { value: "sha1", label: "SHA-1" },
      { value: "md5", label: "MD5" },
      { value: "keccak256", label: "Keccak-256" },
    ],
    placeholder: "Enter text to hash",
  },
  {
    id: "ids",
    name: "UUID / ULID",
    description: "Generate and inspect identifiers",
    group: "Generate",
    icon: Fingerprint,
    modes: [
      { value: "uuid", label: "Generate UUID" },
      { value: "ulid", label: "Generate ULID" },
      { value: "decode", label: "Decode" },
    ],
    placeholder: "Paste an identifier to decode",
  },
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
      /* Invalid JSON can still be validated manually. */
    }
  }
  if (/^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(value))
    candidates.push("jwt");
  if (/^https?:\/\//i.test(value)) candidates.push("url");
  if (/^\d{10}(?:\d{3})?$/.test(value)) candidates.push("time");
  if (
    value.length >= 8 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    candidates.push("base64");
  return candidates;
}
