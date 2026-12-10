// Shared extraction of explicit customer design constraints for every Builder path.
export function extractUserDesignConstraints(prompt) {
  const text = String(prompt || "").slice(0, 12000);
  const colorTerms = [
    "red", "blue", "green", "black", "white", "purple", "pink", "orange", "yellow", "gray", "grey", "brown",
    "أحمر", "حمراء", "احمر", "أزرق", "زرقاء", "ازرق", "أخضر", "خضراء", "اخضر",
    "أسود", "سوداء", "اسود", "أبيض", "بيضاء", "ابيض", "بنفسجي", "بنفسجية",
    "وردي", "وردية", "برتقالي", "برتقالية", "أصفر", "صفراء", "رمادي", "رمادية", "بني", "بنية"
  ];
  const normalized = text.toLocaleLowerCase();
  const foundColors = [...new Set(colorTerms.filter(color => normalized.includes(color.toLocaleLowerCase())))];
  const direction = /\\b(rtl|right[ -]?to[ -]?left)\\b|من اليمين إلى اليسار|يمين إلى يسار/i.test(text) ? "rtl"
    : /\\b(ltr|left[ -]?to[ -]?right)\\b|من اليسار إلى اليمين/i.test(text) ? "ltr" : null;
  const languageMatches = [...text.matchAll(/(?:باللغة|بلغة|language\\s*[:=])\\s*([\\p{L}][\\p{L}\\s-]{1,30})/giu)]
    .map(match => match[1].trim()).slice(0, 3);
  return {
    explicit_colors: foundColors,
    explicit_direction: direction,
    explicit_language_phrases: languageMatches,
    original_user_brief: text,
    precedence_rule: "The user's explicit requirements are binding. Do not replace, reinterpret, omit, or contradict requested colors, language, direction, layout, sections, or behavior. Make creative choices only where the user left freedom. If requirements conflict, ask a concise clarification instead of guessing."
  };
}
