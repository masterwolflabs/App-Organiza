/**
 * An app's icon inline (chips, lists, menus). `hub_apps.icon` is an emoji or, for apps with their own
 * logo (Master Planner, 2026-11-16), an image link: then it shows the image instead of the link text.
 */
export const isImageIcon = (icon?: string | null) => !!icon && (icon.startsWith("http") || icon.startsWith("/"));
/** For plain text (e.g. <option>): the emoji, or nothing when the icon is an image. */
export const iconText = (icon?: string | null, fallback = "") => (isImageIcon(icon) ? fallback : icon ?? fallback);

export function AppGlyph({ icon, fallback = "", className = "h-4 w-4" }: { icon?: string | null; fallback?: string; className?: string }) {
  if (isImageIcon(icon))
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={icon!} alt="" aria-hidden="true" className={`inline-block shrink-0 rounded-[22%] object-cover align-[-0.15em] ${className}`} />;
  return <span aria-hidden="true">{icon ?? fallback}</span>;
}
