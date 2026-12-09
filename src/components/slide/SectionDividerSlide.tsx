import dividerShw from "@/assets/divider-shw.jpg.asset.json";
import dividerPeople from "@/assets/divider-people.jpg.asset.json";
import dividerCustomers from "@/assets/divider-customers.jpg.asset.json";
import dividerCi from "@/assets/divider-ci.jpg.asset.json";
import dividerPhilanthropy from "@/assets/divider-philanthropy.jpg.asset.json";
import dividerFallback from "@/assets/divider-bg.png.asset.json";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { confidentialCopyrightLine } from "./SlideChrome";

/** Photo background per pillar, keyed by the category name rendered on the slide. */
const PILLAR_BACKGROUNDS: Record<string, string> = {
  "Safety, Health & Wellness": dividerShw.url,
  "Our People": dividerPeople.url,
  "Our Customers": dividerCustomers.url,
  "Continuous Improvement": dividerCi.url,
  Philanthropy: dividerPhilanthropy.url,
};

/** Preloadable list of every divider background (used by the PDF export). */
export const DIVIDER_BACKGROUND_URLS = Object.values(PILLAR_BACKGROUNDS);

interface Props {
  sectionName: string;
  quarter: string;
}

export function SectionDividerSlide({ sectionName, quarter }: Props) {
  const background = PILLAR_BACKGROUNDS[sectionName] ?? dividerFallback.url;

  return (
    <div
      className="relative overflow-hidden bg-black"
      style={{
        width: 1920,
        height: 1080,
        fontFamily: "var(--font-sans)",
        backgroundImage: `url(${background})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {/* Scrim keeps the white title legible over busy photography. */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.52) 42%, rgba(0,0,0,0.52) 66%, rgba(0,0,0,0.22) 100%)",
        }}
      />

      <div
        className="absolute left-1/2 flex -translate-x-1/2 flex-col items-center text-center"
        style={{ top: 430, width: 1760 }}
      >
        <h1
          className="font-black uppercase leading-[1] text-white"
          style={{ fontSize: 132, letterSpacing: "-0.02em", textWrap: "balance" }}
        >
          {sectionName}
        </h1>
        <div className="mt-12">
          <BrandLogo variant="oneline-reverse" height={40} />
        </div>
      </div>

      <span
        className="absolute left-0 right-0 text-center font-semibold text-white/70"
        style={{ bottom: 32, fontSize: 20 }}
      >
        {confidentialCopyrightLine(quarter)}
      </span>
    </div>
  );
}

/** Returns "Q{n} {year}" for the given date (defaults to now). */
export function currentQuarterLabel(d: Date = new Date()): string {
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `Q${q} ${d.getFullYear()}`;
}
