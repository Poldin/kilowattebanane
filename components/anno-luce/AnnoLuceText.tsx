import { Fragment } from "react";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";

const BRAND = "Stima Luce";
const DEFAULT_BRAND_CLASS = "align-baseline text-[0.86em] leading-none";

export function AnnoLuceText({
  text,
  brandClassName = DEFAULT_BRAND_CLASS,
}: {
  text: string;
  brandClassName?: string;
}) {
  const parts = text.split(BRAND);
  if (parts.length === 1) return text;

  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? <AnnoLuceBrand className={brandClassName} /> : null}
        </Fragment>
      ))}
    </>
  );
}
