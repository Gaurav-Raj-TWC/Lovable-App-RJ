import horizontalColor from "@/assets/won-company-4c-sm.svg.asset.json";
import horizontalWhite from "@/assets/won-company-wht-lg.svg.asset.json";
import stackedColor from "@/assets/won-company-stacked-4c-lg.svg.asset.json";
import stackedWhite from "@/assets/won-company-stacked-wht-lg.svg.asset.json";
import { cn } from "@/lib/utils";

type Variant =
  | "horizontal"
  | "stacked"
  | "horizontal-reverse"
  | "stacked-reverse"
  | "oneline-reverse";

/** The Wonderful Company approved logos; ratio = width / height from each SVG viewBox. */
const MAP: Record<Variant, { url: string; ratio: number }> = {
  horizontal: { url: horizontalColor.url, ratio: 100.8 / 11.52 },
  stacked: { url: stackedColor.url, ratio: 213.67 / 99.13 },
  "horizontal-reverse": { url: horizontalWhite.url, ratio: 437.4 / 50.4 },
  "stacked-reverse": { url: stackedWhite.url, ratio: 213.67 / 99.13 },
  "oneline-reverse": { url: horizontalWhite.url, ratio: 437.4 / 50.4 },
};

interface Props {
  variant?: Variant;
  height?: number;
  className?: string;
}

export function BrandLogo({ variant = "horizontal", height = 32, className }: Props) {
  const { url, ratio } = MAP[variant];
  return (
    <img
      src={url}
      alt="The Wonderful Company"
      height={height}
      width={Math.round(height * ratio)}
      style={{ height, width: "auto" }}
      className={cn("block select-none", className)}
      draggable={false}
    />
  );
}
