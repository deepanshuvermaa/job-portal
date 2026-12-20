const files = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.{test,spec}.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Every non-test .ts/.tsx file under src as `[path relative to src, source text]`. */
export function sourceFiles(extensions: readonly string[] = ['.ts', '.tsx']): [string, string][] {
  return Object.entries(files)
    .filter(([path]) => extensions.some((ext) => path.endsWith(ext)))
    .map(([path, text]): [string, string] => [path.replace('/src/', ''), text]);
}
