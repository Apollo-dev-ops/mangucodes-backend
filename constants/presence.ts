/**
 * One rule for the presence dot colour, so members, community home and the
 * commons profile show the same status in the same tone. The colours come from
 * the AETHER design tokens.
 */
export function presenceColor(
  presence: string | null | undefined,
  colors: { green: string; amber: string; red: string; muted: string },
): string {
  switch (presence) {
    case "online":
      return colors.green;
    case "away":
      return colors.amber;
    case "busy":
    case "dnd":
      return colors.red;
    default:
      return colors.muted;
  }
}
