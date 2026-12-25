import { HighlightItem, MatchOffset, MatchResult } from './models';

export const DEFAULT_MAX_MATCHES = 5000;

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function validatePattern(
  pattern: string,
  isRegex: boolean
): { valid: boolean; error?: string } {
  if (pattern.length === 0) {
    return { valid: false, error: '文字列が空です。' };
  }
  if (!isRegex) {
    return { valid: true };
  }
  try {
    new RegExp(pattern, 'g');
    return { valid: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { valid: false, error: message };
  }
}

export function compilePattern(
  pattern: string,
  options: { caseSensitive: boolean; isRegex: boolean }
): RegExp {
  const source = options.isRegex ? pattern : escapeRegExp(pattern);
  const flags = options.caseSensitive ? 'g' : 'gi';
  return new RegExp(source, flags);
}

/**
 * Finds all non-overlapping matches of a highlight item in the provided text.
 * Safely guards against invalid regular expressions, zero-length matches, and
 * excessive match counts.
 */
export function findMatches(
  text: string,
  item: Pick<HighlightItem, 'pattern' | 'caseSensitive' | 'isRegex'>,
  maxMatches: number = DEFAULT_MAX_MATCHES
): MatchResult {
  if (!item.pattern || text.length === 0) {
    return { matches: [], truncated: false };
  }

  let regex: RegExp;
  try {
    regex = compilePattern(item.pattern, {
      caseSensitive: item.caseSensitive,
      isRegex: item.isRegex,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { matches: [], error: message, truncated: false };
  }

  const limit = Math.max(1, maxMatches);
  const matches: MatchOffset[] = [];
  let truncated = false;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const matchedText = match[0];
    if (matchedText.length === 0) {
      // Advance by one code unit to avoid infinite loops on zero-length matches (e.g. `^`, `a*`).
      if (regex.lastIndex >= text.length) {
        break;
      }
      regex.lastIndex += 1;
      continue;
    }

    if (matches.length >= limit) {
      truncated = true;
      break;
    }

    matches.push({
      start: match.index,
      end: match.index + matchedText.length,
    });
  }

  return { matches, truncated };
}
