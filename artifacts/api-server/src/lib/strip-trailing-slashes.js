/**
 * Removes every trailing "/" from a string.
 *
 * A regular expression such as /\/+$/ rescans the whole run of slashes from each start position, so a long run of
 * slashes takes quadratic time. This loop is linear.
 */
export function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}
