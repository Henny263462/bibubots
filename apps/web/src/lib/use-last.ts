import { useState } from "react";

/**
 * The last non-null value. Lets a closing dialog keep showing what it showed while it animates
 * out, instead of flashing a fallback once its open state is cleared.
 */
export function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
