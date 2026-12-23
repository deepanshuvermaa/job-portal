/** "Ravi Kumar" → "RK"; a name in Devanagari gives its first letter only, since joined Hindi initials read as a word. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const first = (word: string) => Array.from(word)[0] ?? '';
  if (!/^[A-Za-z]/.test(words[0])) return first(words[0]);
  return (first(words[0]) + (words.length > 1 ? first(words[words.length - 1]) : '')).toUpperCase();
}
