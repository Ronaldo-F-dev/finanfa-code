/**
 * Repeats fn over str until a pass makes no further change — needed
 * wherever a single-pass string transform (stripping tags, say) can be
 * bypassed by overlapping/nested input that only reassembles into the
 * thing being removed once an inner layer is stripped (e.g.
 * "<scr<script>ipt>" becomes "<script>" once the inner match is gone). By
 * definition the loop only stops once fn(str) === str, so whatever pattern
 * fn removes cannot still be present in the result.
 */
export function replaceToFixedPoint(str: string, fn: (s: string) => string): string {
  let current = str;
  let previous: string;
  do {
    previous = current;
    current = fn(current);
  } while (current !== previous);
  return current;
}
