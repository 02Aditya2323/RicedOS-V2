import { useId, useMemo } from "react";
import { appIconMarkup, LOGO_MARKUP, type IconName } from "../workspace/appIcons";

/** A colour app icon from the RicedOS icon set (src/workspace/appIcons.ts). */
export function AppIcon({ name, size = 40, className = "" }: { name: IconName; size?: number; className?: string }) {
  const uid = `ai${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const markup = useMemo(() => appIconMarkup(name, uid), [name, uid]);
  return <svg className={`app-icon ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markup }} />;
}

/** The RicedOS mark (rice bowl), drawn in currentColor. */
export function RicedLogo({ size = 20, className = "" }: { size?: number; className?: string }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGO_MARKUP }} />;
}
