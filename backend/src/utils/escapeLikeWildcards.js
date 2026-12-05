export function escapeLikeWildcards(value) {
  return value.replace(/[!%_]/g, '!$&');
}
