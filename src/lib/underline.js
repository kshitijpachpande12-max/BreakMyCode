/** Pick the code line a red-pen underline should point at. */
export function underlineTarget(lines, suspectLine) {
  if (!Number.isInteger(suspectLine) || suspectLine < 1 || suspectLine > lines.length) {
    return null;
  }

  const text = lines[suspectLine - 1] ?? '';
  if (!text.trim()) return null;

  return { line: suspectLine, text };
}
