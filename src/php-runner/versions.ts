export const phpRunnerVersions = ["8.6.0", "8.5", "8.4", "8.3", "8.2", "8.1", "8.0", "7.4"] as const;
export type PhpRunnerVersion = typeof phpRunnerVersions[number];

export function phpRunnerVersionLabel(version: PhpRunnerVersion): string {
  return version === "8.6.0" || version === "8.5"
    ? `PHP ${version} · Included`
    : `PHP ${version} · Download on first run`;
}
