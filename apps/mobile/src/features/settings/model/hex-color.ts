type Rgb = readonly [number, number, number];

function parseHex(value: string): Rgb {
  const hex = value.trim().replace("#", "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((part) => part + part)
          .join("")
      : hex.slice(0, 6);
  const number = Number.parseInt(full, 16);
  if (Number.isNaN(number)) return [0, 0, 0];
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

export function hexColor(value: string): `#${string}` | null {
  return value.startsWith("#") ? `#${value.slice(1)}` : null;
}

export function withAlpha(color: string, alpha: number): string {
  const [red, green, blue] = parseHex(color);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}
