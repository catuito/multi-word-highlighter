export interface HighlightItem {
  id: string;
  pattern: string;
  color: string;
  enabled: boolean;
  caseSensitive: boolean;
  isRegex: boolean;
}

export interface MatchOffset {
  start: number;
  end: number;
}

export interface MatchResult {
  matches: MatchOffset[];
  error?: string;
  truncated: boolean;
}

export interface NamedColor {
  label: string;
  hex: string;
}
